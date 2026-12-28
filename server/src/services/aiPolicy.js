/**
 * AI permissions (spec v2 Phase 13). The Super Admin turns AI on or off for teachers, students and Sub Admins and
 * picks which features each group may use. Every AI call goes through here:
 *  - allowedFeatures(user) / requireAi(feature): the check (Super Admin: always allowed);
 *  - aiToken(user, feature): a short-lived token of type "ai" naming that one feature. The AI engine accepts only
 *    these, so the settings cannot be bypassed by calling it directly, and ordinary API routes refuse them;
 *  - logAi(...): the usage record the Super Admin sees.
 */
const jwt = require('jsonwebtoken');
const AiUsage = require('../models/AiUsage');
const { getSettings } = require('./settings');
const { isSuperAdmin } = require('../constants/permissions');

const FEATURES = {
  quiz: 'AI quiz generator (teachers)',
  assistant: 'AI teaching assistant: questions, assignments, outlines, lesson plans, papers (teachers)',
  practice: 'AI practice quiz (students)',
  reports: 'My Reports: AI academic analysis (students)',
  chat: 'Feham AI chat assistant',
  sites: 'AI Site Studio: edit your personal website with AI (students)',
};
const GROUP_FEATURES = {
  Teacher: ['quiz', 'assistant', 'chat'],
  Student: ['practice', 'reports', 'chat', 'sites'],
  SubAdmin: ['chat'],
};

function groupOf(user) {
  if (!user) return null;
  if (user.role === 'Admin') return isSuperAdmin(user) ? 'SuperAdmin' : 'SubAdmin';
  return user.role === 'Teacher' || user.role === 'Student' ? user.role : null;
}

/** The stored policy with defaults filled in (all features on for teachers and students; Sub Admins off). */
function policyOf(settings) {
  const p = settings?.aiPolicy || {};
  const out = { publish: p.publish || 'review' };
  for (const [g, all] of Object.entries(GROUP_FEATURES)) {
    const stored = p[g] || {};
    out[g] = {
      enabled: stored.enabled ?? g !== 'SubAdmin',
      features: Array.isArray(stored.features) ? stored.features.filter((f) => all.includes(f)) : [...all],
    };
  }
  return out;
}

async function currentPolicy() {
  return policyOf(await getSettings());
}

async function allowedFeatures(user) {
  const group = groupOf(user);
  if (!group) return [];
  if (group === 'SuperAdmin') return ['chat'];
  const p = await currentPolicy();
  return p[group].enabled ? p[group].features : [];
}

async function logAi(user, feature, action, extra = {}) {
  try {
    await AiUsage.create({ userId: user._id || user.sub, role: groupOf(user) || user.role, feature, action: String(action).slice(0, 120), ...extra });
  } catch (err) {
    console.error('AI usage log failed:', err.message);
  }
}

/** Route guard: 403 AI_DISABLED (and a "blocked" usage record) when the user's group may not use the feature. */
const requireAi = (...features) => async (req, res, next) => {
  try {
    const allowed = await allowedFeatures(req.authUser);
    const feature = features.find((f) => allowed.includes(f));
    if (!feature) {
      await logAi(req.authUser, features[0], 'Blocked by the AI settings', { status: 'blocked' });
      return res.status(403).json({ error: 'This AI feature has been turned off for your account by the university.', code: 'AI_DISABLED' });
    }
    req.aiFeature = feature;
    return next();
  } catch (err) { return next(err); }
};

function aiToken(user, feature, minutes = 5) {
  return jwt.sign({ sub: String(user._id || user.sub), role: user.role, type: 'ai', ai: feature }, process.env.JWT_SECRET, { expiresIn: `${minutes}m` });
}

module.exports = { FEATURES, GROUP_FEATURES, groupOf, policyOf, currentPolicy, allowedFeatures, requireAi, aiToken, logAi };
