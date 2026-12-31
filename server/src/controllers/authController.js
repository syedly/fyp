const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const QuizSubmission = require('../models/QuizSubmission');
const { effectivePermissions } = require('../constants/permissions');
const { writeAuditLog, clientIp } = require('../middleware/audit');
const { passwordProblem, currentPolicy } = require('../services/passwords');
const { getSettings } = require('../services/settings');

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

// sid = the login session both tokens belong to; logging out ends that session (User.endedSessions).
function signAccess(user, sid) {
  return jwt.sign({ sub: user._id.toString(), role: user.role, type: 'access', sid }, process.env.JWT_SECRET, { expiresIn: '15m' });
}

// remember = "Keep me signed in": a 7-day cookie. Otherwise the cookie ends with the browser session (and the token after 12h).
// The same values and issue time (iat, seconds) always give the same token: see refresh().
function signRefresh(user, remember, sid, iat) {
  return jwt.sign({ sub: user._id.toString(), role: user.role, type: 'refresh', rem: remember, sid, iat }, process.env.JWT_SECRET, { expiresIn: remember ? '7d' : '12h' });
}

const nowSeconds = () => Math.floor(Date.now() / 1000);
// How long the replaced refresh token still works. A page that is reloaded before its answer arrives, or a second
// tab opened at the same moment, still holds that one.
const REFRESH_GRACE_SECONDS = 60;

/** The "Keep me signed in" choice of the current session (default: yes). */
function rememberOf(req) {
  const p = req.cookies?.refreshToken ? jwt.decode(req.cookies.refreshToken) : null;
  return p?.rem !== false;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Accounts are created by the university (Admin "Users" page, faculty profiles, later Admission).
// Student self-sign-up can be switched on for development with ALLOW_SELF_REGISTRATION=true; teachers never self-register.
function selfRegistrationOpen() {
  return process.env.ALLOW_SELF_REGISTRATION === 'true';
}

/** What the client gets about the logged-in user (same shape from login, register and /auth/me). */
function sessionUser(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    roles: user.roles?.length ? user.roles : [user.role],
    adminType: user.adminType || null,
    subAdminOffice: user.subAdminOffice || null,
    permissions: user.permissions || [],
    effectivePermissions: effectivePermissions(user),
    departmentId: user.departmentId || null,
    programId: user.programId || null,
    status: user.status || 'Active',
    mustChangePassword: !!user.mustChangePassword,
    streak: user.streak,
    totalStudyMinutes: user.totalStudyMinutes,
    lastLoginAt: user.lastLoginAt || null,
  };
}

function authAudit(req, user, action, success, extra = {}) {
  return writeAuditLog({
    actorId: user?._id || null,
    actorName: user?.name || '',
    actorEmail: user?.email || extra.email || '',
    actorRole: user?.role || '',
    actorAdminType: user?.adminType || '',
    action,
    method: req.method,
    path: req.originalUrl.split('?')[0],
    resource: 'auth',
    resourceId: user?._id ? String(user._id) : '',
    statusCode: extra.statusCode || (success ? 200 : 401),
    success,
    ip: clientIp(req),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    changes: extra.reason ? { reason: extra.reason } : null,
  });
}

async function startSession(res, user, remember = true, sid = crypto.randomUUID()) {
  const accessToken = signAccess(user, sid);
  const iat = nowSeconds();
  const refreshToken = signRefresh(user, remember, sid, iat);
  user.refreshTokenHash = hashToken(refreshToken);
  user.refreshIssuedAt = iat;
  user.previousRefreshHash = null; // a new login or password: no older token may be used
  await user.save();
  setRefreshCookie(res, refreshToken, remember);
  return accessToken;
}

function setRefreshCookie(res, refreshToken, remember) {
  const { maxAge, ...sessionOpts } = COOKIE_OPTS;
  res.cookie('refreshToken', refreshToken, remember ? COOKIE_OPTS : sessionOpts);
}

/** Replaces the presented refresh token by a new one. null = another request replaced it at the same moment. */
async function rotateRefresh(user, payload, presented) {
  const iat = nowSeconds();
  // Not again within the grace time: a request that is still on its way with the token before this one must find its successor.
  if (iat - (user.refreshIssuedAt || 0) <= REFRESH_GRACE_SECONDS) {
    const same = signRefresh(user, payload.rem !== false, payload.sid, user.refreshIssuedAt);
    if (hashToken(same) === presented) return same;
  }
  const next = signRefresh(user, payload.rem !== false, payload.sid, iat);
  // Straight to the collection: a Mongoose write would empty the response cache on every page load.
  const r = await User.collection.updateOne(
    { _id: user._id, refreshTokenHash: presented },
    { $set: { refreshTokenHash: hashToken(next), previousRefreshHash: presented, refreshIssuedAt: iat } },
  );
  return r.matchedCount ? next : null;
}

/** The current token of the session again, for a request that still holds the one just replaced; null when too old or another session's. */
function currentRefresh(user, payload, presented) {
  if (!user.previousRefreshHash || user.previousRefreshHash !== presented) return null;
  if (nowSeconds() - user.refreshIssuedAt > REFRESH_GRACE_SECONDS) return null;
  const current = signRefresh(user, payload.rem !== false, payload.sid, user.refreshIssuedAt);
  return hashToken(current) === user.refreshTokenHash ? current : null;
}

// Public: what the login page needs (no account data). The academic calendar is meant for everyone.
async function config(req, res) {
  const out = { selfRegistration: selfRegistrationOpen() };
  try {
    const s = await getSettings();
    out.university = {
      name: s.universityName, shortName: s.universityShortName,
      contactEmail: s.contactEmail || '', contactPhone: s.contactPhone || '', address: s.address || '',
    };
    out.admissionsOpen = s.admissionsOpen !== false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    out.calendar = (s.academicCalendar || [])
      .filter((e) => (e.endDate || e.startDate) >= today)
      .sort((a, b) => a.startDate - b.startDate)
      .slice(0, 8)
      .map((e) => ({ title: e.title, type: e.type, startDate: e.startDate, endDate: e.endDate || null }));
  } catch { /* the login page works without these */ }
  res.json(out);
}

async function register(req, res, next) {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password || !role) return res.status(400).json({ error: 'All fields required' });
    if (role !== 'Student' || !selfRegistrationOpen()) {
      return res.status(403).json({
        error: 'Accounts are created by the university. Please contact the Admission office.',
        code: 'REGISTRATION_CLOSED',
      });
    }
    const problem = passwordProblem(password, await currentPolicy());
    if (problem) return res.status(400).json({ error: problem });

    const existing = await User.findOne({ email });
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, passwordHash, role, lastLoginAt: new Date() });
    const accessToken = await startSession(res, user);
    authAudit(req, user, 'register', true, { statusCode: 201 });
    res.status(201).json({ accessToken, user: sessionUser(user) });
  } catch (err) { next(err); }
}

async function login(req, res, next) {
  try {
    const { email: id, password } = req.body;
    // An "@" means a university email; anything else is a student registration number.
    const email = id.includes('@') ? id.toLowerCase() : undefined;
    const user = email ? await User.findOne({ email }) : await User.findOne({ registrationNo: id.toUpperCase(), role: 'Student' });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      authAudit(req, user, 'login-failed', false, { email: email || id, reason: user ? 'wrong password' : (email ? 'unknown email' : 'unknown student ID') });
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (user.status && user.status !== 'Active') {
      authAudit(req, user, 'login-failed', false, { statusCode: 403, reason: `account ${user.status.toLowerCase()}` });
      return res.status(403).json({ error: `Account is ${user.status.toLowerCase()}. Please contact the administration.`, code: 'ACCOUNT_INACTIVE' });
    }

    user.lastLoginAt = new Date();
    const accessToken = await startSession(res, user, req.body.remember !== false);
    authAudit(req, user, 'login', true);
    res.json({ accessToken, user: sessionUser(user) });
  } catch (err) { next(err); }
}

async function refresh(req, res, next) {
  try {
    const token = req.cookies?.refreshToken;
    // No cookie = simply not logged in (every page load checks this), so it's not an error. Bad cookies still get 401.
    if (!token) return res.status(204).end();

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (payload.type !== 'refresh') throw new Error('not a refresh token');
    }
    catch { return res.status(401).json({ error: 'Invalid or expired refresh token' }); }

    const presented = hashToken(token);
    const load = () => User.findById(payload.sub).select('+endedSessions +previousRefreshHash +refreshIssuedAt');
    const ended = (u) => !u || !u.refreshTokenHash || (payload.sid && u.endedSessions?.includes(payload.sid));
    const sayEnded = () => res.status(401).json({ error: 'Your session has ended. Please log in again.', code: 'SESSION_ENDED' });
    let user = await load();
    if (ended(user)) return sayEnded();

    let refreshToken = null;
    if (user.refreshTokenHash === presented && (!user.status || user.status === 'Active')) {
      refreshToken = await rotateRefresh(user, payload, presented);
      if (!refreshToken) { // another tab was faster
        user = await load();
        if (ended(user)) return sayEnded();
      }
    }
    refreshToken ||= currentRefresh(user, payload, presented);
    // One session per account: a newer login (or a password change) replaced this one.
    if (!refreshToken && user.refreshTokenHash !== presented) {
      return res.status(401).json({
        error: 'You were logged out because this account was used to log in on another device or browser. Please log in again.',
        code: 'SESSION_REPLACED',
      });
    }
    if (user.status && user.status !== 'Active') {
      user.refreshTokenHash = null;
      await user.save();
      res.clearCookie('refreshToken');
      return res.status(401).json({ error: `Account is ${user.status.toLowerCase()}`, code: 'ACCOUNT_INACTIVE' });
    }

    setRefreshCookie(res, refreshToken, payload.rem !== false);
    res.json({ accessToken: signAccess(user, payload.sid) });
  } catch (err) { next(err); }
}

async function logout(req, res, next) {
  try {
    await User.findByIdAndUpdate(req.user.sub, {
      $set: { refreshTokenHash: null },
      ...(req.user.sid ? { $push: { endedSessions: { $each: [req.user.sid], $slice: -20 } } } : {}),
    });
    res.clearCookie('refreshToken');
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function me(req, res, next) {
  try {
    const user = await User.findById(req.user.sub).select('-passwordHash -refreshTokenHash');
    if (!user) return res.status(404).json({ error: 'User not found' });
    const quizzesTaken = await QuizSubmission.countDocuments({ studentId: user._id });
    res.json({ user: sessionUser(user), stats: { quizzesTaken, streak: user.streak, totalStudyMinutes: user.totalStudyMinutes } });
  } catch (err) { next(err); }
}

/** Logged-in user changes their own password (required after an admin created or reset it). Other sessions end. */
async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user.sub);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      authAudit(req, user, 'change-password', false, { statusCode: 400, reason: 'wrong current password' });
      return res.status(400).json({ error: 'Current password is incorrect', code: 'WRONG_PASSWORD' });
    }
    const problem = passwordProblem(newPassword, await currentPolicy());
    if (problem) return res.status(400).json({ error: problem, code: 'WEAK_PASSWORD' });
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'Choose a password different from the current one', code: 'SAME_PASSWORD' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.mustChangePassword = false;
    const accessToken = await startSession(res, user, rememberOf(req)); // rotates the refresh token, so other devices are logged out
    authAudit(req, user, 'change-password', true);
    res.json({ accessToken, user: sessionUser(user) });
  } catch (err) { next(err); }
}

module.exports = { config, register, login, refresh, logout, me, changePassword, sessionUser };
