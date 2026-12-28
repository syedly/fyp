/**
 * Admin AI assistant API (/api/admin-agent). The AI engine calls the tools with the signed-in user's own token,
 * so every rule here is checked against the real account on every call:
 *  - GET  /tools                  the tools this user's AI may use (non-admins: none)
 *  - POST /tools/:name            run a tool: read tools answer at once (non-admins: own data only);
 *                                 write tools are admin-only, and high-risk ones return a proposal to confirm
 *  - GET  /proposals/:id          a proposal card's current state (its owner only)
 *  - POST /proposals/:id/confirm  run it: only from the app (never from the AI engine), by the admin who asked
 *  - POST /proposals/:id/cancel
 *  - GET  /audit                  the append-only audit log
 * Every write attempt (run, proposed, confirmed, cancelled, refused, failed) is written to admin_agent_audit_logs.
 */
const { z } = require('zod');
const AdminAgentProposal = require('../models/AdminAgentProposal');
const AdminAgentAuditLog = require('../models/AdminAgentAuditLog');
const User = require('../models/User');
const { BY_NAME, mayUse, declarationsFor } = require('../services/adminAgent/tools');
const { audit } = require('../services/adminAgent/audit');
const { AgentError, T, isAdmin, can, isObjectId } = require('../services/adminAgent/common');

const PROPOSAL_MINUTES = 15;
// The AI engine marks its tool calls with this header; a proposal can never be confirmed through it.
const AGENT_HEADER = 'x-feham-agent';

function zodMessage(error) {
  const issue = error.issues?.[0];
  if (!issue) return 'The tool input is not valid.';
  const path = issue.path?.length ? `${issue.path.join('.')}: ` : '';
  return `${path}${issue.message}`;
}

function sendError(res, err) {
  if (err instanceof AgentError) return res.status(err.status === 207 ? 502 : err.status).json({ error: err.message, code: err.code });
  console.error('[admin-agent]', err);
  return res.status(500).json({ error: 'The action failed on the server.', code: 'ACTION_FAILED' });
}

function proposalCard(p) {
  return {
    id: String(p._id), tool: p.tool, title: p.title, summary: p.summary, risk: p.risk, status: p.status,
    expiresAt: p.expiresAt, decidedAt: p.decidedAt, result: p.result, error: p.error || '',
  };
}

function listTools(req, res) {
  res.json({ tools: declarationsFor(req.authUser) });
}

/** Run one tool for the signed-in user. */
async function runTool(req, res) {
  const actor = req.authUser;
  const tool = BY_NAME.get(req.params.name);
  if (!tool) return res.status(404).json({ error: 'That tool does not exist.', code: 'TOOL_NOT_FOUND' });
  const raw = req.body?.arguments && typeof req.body.arguments === 'object' ? req.body.arguments : {};
  const ctx = { actor, app: req.app };

  if (!mayUse(actor, tool)) {
    const adminOnly = !isAdmin(actor);
    if (tool.kind === 'write') {
      await audit({ actor, action: tool.name, payload: raw, resultStatus: 'denied', error: adminOnly ? 'not an admin' : 'missing permission' });
    }
    return res.status(403).json(adminOnly
      ? { error: 'This is an admin tool. You can only see and change your own account.', code: 'ADMIN_ONLY' }
      : { error: 'Your admin permissions do not allow this.', code: 'MISSING_PERMISSION', required: tool.permissions });
  }

  const parsed = tool.schema.safeParse(raw);
  if (!parsed.success) {
    return res.status(400).json({ error: zodMessage(parsed.error), code: 'VALIDATION_ERROR' });
  }
  const args = parsed.data;
  if (tool.allowed && !tool.allowed(actor, args)) {
    await audit({ actor, action: tool.name, payload: args, resultStatus: 'denied', error: 'missing permission for these fields' });
    return res.status(403).json({ error: 'Your admin permissions do not allow this change.', code: 'MISSING_PERMISSION' });
  }

  if (tool.kind === 'read') {
    try {
      const data = await tool.run(ctx, args);
      if (tool.audit) {
        await audit({ actor, action: tool.name, targetType: 'user', targetId: data?.studentId || args.userId || args.email || '', payload: args, resultStatus: 'success' });
      }
      // A tool that made a file answers with its own status ("created") and the file; others wrap their data.
      return res.json(data?.status === 'created' ? data : { status: 'ok', data });
    } catch (err) {
      if (tool.audit) {
        await audit({ actor, action: tool.name, targetType: 'user', targetId: args.userId || args.email || '', payload: args, resultStatus: err instanceof AgentError && err.status === 403 ? 'denied' : 'failed', error: err.message });
      }
      return sendError(res, err);
    }
  }

  let plan;
  try {
    plan = await tool.action.assess(ctx, args);
  } catch (err) {
    await audit({ actor, action: tool.name, payload: args, resultStatus: err instanceof AgentError && err.status === 403 ? 'denied' : 'failed', error: err.message });
    return sendError(res, err);
  }

  if (plan.confirm) {
    const proposal = await AdminAgentProposal.create({
      adminId: actor._id, tool: tool.name, args, title: plan.title.slice(0, 160), summary: (plan.summary || '').slice(0, 2000),
      risk: (plan.risk || '').slice(0, 300), targetType: plan.targetType, targetId: plan.targetId,
      expiresAt: new Date(Date.now() + PROPOSAL_MINUTES * 60 * 1000),
    });
    await audit({ actor, action: tool.name, targetType: plan.targetType, targetId: plan.targetId, payload: args, resultStatus: 'pending_confirmation', proposalId: proposal._id });
    return res.json({
      status: 'confirmation_required',
      proposal: proposalCard(proposal),
      message: 'Nothing has been done yet. The admin must press Confirm on the card in the chat; it expires in 15 minutes.',
    });
  }

  try {
    const outcome = await tool.action.run(ctx, args);
    await audit({ actor, action: tool.name, targetType: plan.targetType, targetId: outcome.targetId || plan.targetId, payload: args, resultStatus: 'success' });
    return res.json({ status: 'done', result: outcome.result });
  } catch (err) {
    await audit({ actor, action: tool.name, targetType: plan.targetType, targetId: plan.targetId, payload: args, resultStatus: 'failed', error: err.message });
    return sendError(res, err);
  }
}

async function ownProposal(req) {
  if (!isObjectId(req.params.id)) throw new AgentError(404, 'Proposal not found.', 'NOT_FOUND');
  const proposal = await AdminAgentProposal.findOne({ _id: req.params.id, adminId: req.authUser._id });
  if (!proposal) throw new AgentError(404, 'Proposal not found.', 'NOT_FOUND');
  if (proposal.status === 'pending' && proposal.expiresAt < new Date()) {
    proposal.status = 'expired';
    proposal.decidedAt = new Date();
    await proposal.save();
    await audit({ actor: req.authUser, action: proposal.tool, targetType: proposal.targetType, targetId: proposal.targetId, payload: proposal.args, resultStatus: 'expired', via: 'confirmation', proposalId: proposal._id });
  }
  return proposal;
}

async function getProposal(req, res) {
  try {
    res.json({ proposal: proposalCard(await ownProposal(req)) });
  } catch (err) { sendError(res, err); }
}

async function confirmProposal(req, res) {
  const actor = req.authUser;
  if (req.get(AGENT_HEADER)) {
    return res.status(403).json({ error: 'Only the admin can confirm, with the Confirm button in the app.', code: 'CONFIRM_IN_APP' });
  }
  let proposal;
  try {
    proposal = await ownProposal(req);
  } catch (err) { return sendError(res, err); }
  if (proposal.status !== 'pending') {
    return res.status(409).json({ error: `This proposal is already ${proposal.status}.`, code: 'NOT_PENDING', proposal: proposalCard(proposal) });
  }
  // Lock it first, so a double click cannot run it twice.
  const locked = await AdminAgentProposal.findOneAndUpdate(
    { _id: proposal._id, status: 'pending' },
    { $set: { status: 'confirmed', decidedAt: new Date() } },
    { new: true },
  );
  if (!locked) return res.status(409).json({ error: 'This proposal was already handled.', code: 'NOT_PENDING' });

  const tool = BY_NAME.get(locked.tool);
  const base = { actor, action: locked.tool, targetType: locked.targetType, targetId: locked.targetId, payload: locked.args, via: 'confirmation', proposalId: locked._id };
  const fail = async (err, statusWord = 'failed') => {
    locked.status = 'failed';
    locked.error = err.message.slice(0, 2000);
    await locked.save();
    await audit({ ...base, resultStatus: statusWord, error: err.message });
    const status = err instanceof AgentError ? (err.status === 207 ? 502 : err.status) : 500;
    return res.status(status).json({ error: err.message, code: err.code || 'ACTION_FAILED', proposal: proposalCard(locked) });
  };
  // Permissions and input are checked again now: they may have changed since the proposal was made.
  if (!tool || !mayUse(actor, tool) || (tool.allowed && !tool.allowed(actor, locked.args))) {
    return fail(new AgentError(403, 'Your admin permissions no longer allow this.', 'MISSING_PERMISSION'), 'denied');
  }
  const parsed = tool.schema.safeParse(locked.args);
  if (!parsed.success) return fail(new AgentError(400, zodMessage(parsed.error), 'VALIDATION_ERROR'));
  try {
    await tool.action.assess({ actor, app: req.app }, parsed.data);
    const outcome = await tool.action.run({ actor, app: req.app }, parsed.data);
    locked.result = outcome.result ?? null;
    if (outcome.targetId) locked.targetId = String(outcome.targetId).slice(0, 120);
    await locked.save();
    await audit({ ...base, targetId: locked.targetId, resultStatus: 'success' });
    // A one-time password goes back to the admin in this response only: it is never stored or logged.
    return res.json({ proposal: proposalCard(locked), ...(outcome.secret ? { secret: outcome.secret } : {}) });
  } catch (err) {
    if (err instanceof AgentError && err.partial) locked.result = err.partial;
    return fail(err);
  }
}

async function cancelProposal(req, res) {
  try {
    const proposal = await ownProposal(req);
    if (proposal.status !== 'pending') return res.status(409).json({ error: `This proposal is already ${proposal.status}.`, code: 'NOT_PENDING', proposal: proposalCard(proposal) });
    proposal.status = 'cancelled';
    proposal.decidedAt = new Date();
    await proposal.save();
    await audit({ actor: req.authUser, action: proposal.tool, targetType: proposal.targetType, targetId: proposal.targetId, payload: proposal.args, resultStatus: 'cancelled', via: 'confirmation', proposalId: proposal._id });
    res.json({ proposal: proposalCard(proposal) });
  } catch (err) { sendError(res, err); }
}

const auditQuery = z.object({
  action: z.string().trim().max(60).optional(),
  status: z.enum(AdminAgentAuditLog.RESULT_STATUS).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z.string().datetime().optional(),
}).strict();

async function listAudit(req, res) {
  const actor = req.authUser;
  if (!can(actor, 'audit.logs.view', 'admin.integrations.manage')) {
    return res.status(403).json({ error: 'You do not have permission to view the AI audit log.', code: 'MISSING_PERMISSION' });
  }
  const parsed = auditQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: zodMessage(parsed.error), code: 'VALIDATION_ERROR' });
  const { action, status, limit = 50, before } = parsed.data;
  const filter = {};
  if (action) filter.action = action;
  if (status) filter.resultStatus = status;
  if (before) filter.createdAt = T({ $lt: new Date(before) });
  const rows = await AdminAgentAuditLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
  const admins = await User.find({ _id: T({ $in: [...new Set(rows.map((r) => String(r.adminId)))] }) }).select('name email role').lean();
  const byId = new Map(admins.map((a) => [String(a._id), a]));
  res.json({
    logs: rows.map((r) => ({
      id: String(r._id), at: r.createdAt, action: r.action, targetType: r.targetType, targetId: r.targetId,
      resultStatus: r.resultStatus, error: r.error, via: r.via, proposalId: r.proposalId ? String(r.proposalId) : null,
      payload: (() => { try { return JSON.parse(r.payloadJson); } catch { return {}; } })(),
      actor: byId.get(String(r.adminId)) ? { name: byId.get(String(r.adminId)).name, email: byId.get(String(r.adminId)).email, role: byId.get(String(r.adminId)).role } : null,
    })),
  });
}

/* ---------- Admin → Schedules page (same rules as the AI's manage_schedule; the page asks before deleting) ---------- */

const { getSchedules } = require('../services/adminAgent/read');
const scheduleAction = require('../services/adminAgent/actions').manage_schedule;
const scheduleSchema = BY_NAME.get('manage_schedule').schema;

async function listAllSchedules(req, res) {
  const actor = req.authUser;
  if (!can(actor, 'admin.users.view', 'admin.users.edit')) return res.status(403).json({ error: 'You do not have permission to see everyone\'s schedules.', code: 'MISSING_PERMISSION' });
  const parsed = z.object({
    userId: z.string().regex(/^[a-f0-9]{24}$/i).optional(), status: z.enum(['active', 'paused']).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }).strict().safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: zodMessage(parsed.error), code: 'VALIDATION_ERROR' });
  try {
    res.json(await getSchedules(actor, parsed.data));
  } catch (err) { sendError(res, err); }
}

async function changeSchedule(req, res) {
  const actor = req.authUser;
  if (!can(actor, 'admin.users.edit')) return res.status(403).json({ error: 'You do not have permission to change schedules.', code: 'MISSING_PERMISSION' });
  const parsed = scheduleSchema.safeParse({ ...req.body, ...(req.params.id ? { scheduleId: req.params.id } : {}) });
  if (!parsed.success) return res.status(400).json({ error: zodMessage(parsed.error), code: 'VALIDATION_ERROR' });
  try {
    await scheduleAction.assess({ actor, app: req.app }, parsed.data);
    const outcome = await scheduleAction.run({ actor, app: req.app }, parsed.data);
    res.json(outcome.result);
  } catch (err) { sendError(res, err); }
}

/* ---------- Admin → Connected Apps page ---------- */

const { TOOLKITS, ACTIONS, TEST_ACTIONS } = require('../services/adminAgent/composioCatalog');
const { runComposioAction } = require('../services/adminAgent/engineBridge');

function composioCatalog(req, res) {
  if (!can(req.authUser, 'admin.integrations.manage')) return res.status(403).json({ error: 'Connected Apps is for admins with the Connected Apps permission.', code: 'MISSING_PERMISSION' });
  res.json({
    toolkits: Object.entries(TOOLKITS).map(([slug, label]) => ({ slug, label, testable: !!TEST_ACTIONS[slug] })),
    actions: Object.entries(ACTIONS).map(([slug, a]) => ({ slug, ...a })),
  });
}

async function testConnectedApp(req, res) {
  const actor = req.authUser;
  if (!can(actor, 'admin.integrations.manage')) return res.status(403).json({ error: 'Connected Apps is for admins with the Connected Apps permission.', code: 'MISSING_PERMISSION' });
  const toolkit = req.params.toolkit;
  const test = TEST_ACTIONS[toolkit];
  if (!TOOLKITS[toolkit]) return res.status(404).json({ error: 'Unknown app.', code: 'NOT_FOUND' });
  if (!test) return res.status(400).json({ error: `${TOOLKITS[toolkit]} has no safe test action: connecting it is the test.`, code: 'NO_TEST' });
  const [action, args] = test;
  try {
    const data = await runComposioAction(actor, { toolkit, action, arguments: args });
    await audit({ actor, action: 'test_connected_app', targetType: 'connected_app', targetId: toolkit, payload: { action }, resultStatus: 'success', via: 'ai_chat' });
    res.json({ ok: true, action, preview: JSON.stringify(data).slice(0, 600) });
  } catch (err) {
    await audit({ actor, action: 'test_connected_app', targetType: 'connected_app', targetId: toolkit, payload: { action }, resultStatus: 'failed', error: err.message });
    sendError(res, err);
  }
}

module.exports = {
  listTools, runTool, getProposal, confirmProposal, cancelProposal, listAudit,
  listAllSchedules, changeSchedule, composioCatalog, testConnectedApp, AGENT_HEADER,
};
