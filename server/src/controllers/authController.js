const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const QuizSubmission = require('../models/QuizSubmission');
const { effectivePermissions } = require('../constants/permissions');
const { writeAuditLog, clientIp } = require('../middleware/audit');
const { passwordProblem, currentPolicy } = require('../services/passwords');

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function signAccess(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role, type: 'access' }, process.env.JWT_SECRET, { expiresIn: '15m' });
}

function signRefresh(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role, type: 'refresh' }, process.env.JWT_SECRET, { expiresIn: '7d' });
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

async function startSession(res, user) {
  const accessToken = signAccess(user);
  const refreshToken = signRefresh(user);
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save();
  res.cookie('refreshToken', refreshToken, COOKIE_OPTS);
  return accessToken;
}

function config(req, res) {
  res.json({ selfRegistration: selfRegistrationOpen() });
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
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      authAudit(req, user, 'login-failed', false, { email, reason: user ? 'wrong password' : 'unknown email' });
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (user.status && user.status !== 'Active') {
      authAudit(req, user, 'login-failed', false, { statusCode: 403, reason: `account ${user.status.toLowerCase()}` });
      return res.status(403).json({ error: `Account is ${user.status.toLowerCase()}. Please contact the administration.`, code: 'ACCOUNT_INACTIVE' });
    }

    user.lastLoginAt = new Date();
    const accessToken = await startSession(res, user);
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

    const user = await User.findById(payload.sub);
    if (!user || user.refreshTokenHash !== hashToken(token))
      return res.status(401).json({ error: 'Token mismatch — please log in again' });
    if (user.status && user.status !== 'Active') {
      user.refreshTokenHash = null;
      await user.save();
      res.clearCookie('refreshToken');
      return res.status(401).json({ error: `Account is ${user.status.toLowerCase()}`, code: 'ACCOUNT_INACTIVE' });
    }

    const accessToken = await startSession(res, user);
    res.json({ accessToken });
  } catch (err) { next(err); }
}

async function logout(req, res, next) {
  try {
    await User.findByIdAndUpdate(req.user.sub, { refreshTokenHash: null });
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
    const accessToken = await startSession(res, user); // rotates the refresh token, so other devices are logged out
    authAudit(req, user, 'change-password', true);
    res.json({ accessToken, user: sessionUser(user) });
  } catch (err) { next(err); }
}

module.exports = { config, register, login, refresh, logout, me, changePassword, sessionUser };
