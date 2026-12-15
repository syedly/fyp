const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const QuizSubmission = require('../models/QuizSubmission');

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

async function register(req, res, next) {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password || !role) return res.status(400).json({ error: 'All fields required' });
    if (!/^(?=.*[a-zA-Z])(?=.*\d).{8,}$/.test(password))
      return res.status(400).json({ error: 'Password must be 8+ chars with a letter and number' });
    if (!['Student', 'Teacher'].includes(role)) return res.status(400).json({ error: 'Invalid role' });

    const existing = await User.findOne({ email });
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, passwordHash, role });

    const accessToken = signAccess(user);
    const refreshToken = signRefresh(user);
    user.refreshTokenHash = hashToken(refreshToken);
    await user.save();

    res.cookie('refreshToken', refreshToken, COOKIE_OPTS);
    res.status(201).json({ accessToken, user: { _id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (err) { next(err); }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user || !(await bcrypt.compare(password, user.passwordHash)))
      return res.status(401).json({ error: 'Invalid credentials' });
    if (user.status && user.status !== 'Active') {
      return res.status(403).json({ error: `Account is ${user.status.toLowerCase()}` });
    }

    const accessToken = signAccess(user);
    const refreshToken = signRefresh(user);
    user.refreshTokenHash = hashToken(refreshToken);
    await user.save();

    res.cookie('refreshToken', refreshToken, COOKIE_OPTS);
    res.json({
      accessToken,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        roles: user.roles || [user.role],
        adminType: user.adminType || null,
        permissions: user.permissions || [],
        departmentId: user.departmentId || null,
        status: user.status || 'Active',
      },
    });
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

    const accessToken = signAccess(user);
    const newRefreshToken = signRefresh(user);
    user.refreshTokenHash = hashToken(newRefreshToken);
    await user.save();

    res.cookie('refreshToken', newRefreshToken, COOKIE_OPTS);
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
    res.json({ user, stats: { quizzesTaken, streak: user.streak, totalStudyMinutes: user.totalStudyMinutes } });
  } catch (err) { next(err); }
}

module.exports = { register, login, refresh, logout, me };
