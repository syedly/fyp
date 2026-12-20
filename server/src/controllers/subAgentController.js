// Sub-agent runs: the AI engine creates one when the chat assistant spawns a sub-agent and reports its
// progress here; the chat shows each as a pill and an inspector, reading the run while it is active.
const mongoose = require('mongoose');
const ChatThread = require('../models/ChatThread');
const SubAgentRun = require('../models/SubAgentRun');

const { FINISHED_STATUSES, MAX_RUN_ARTIFACTS, MAX_STEPS } = SubAgentRun;
// Runs a user may have queued or running at once.
const MAX_ACTIVE_RUNS = 6;
// A run stops after 5 minutes in the AI engine, so one still active with no progress for this long
// stopped without reporting (for example, the AI service restarted).
const STALE_RUN_MS = 10 * 60 * 1000;
const STALE_RUN_ERROR = 'The sub-agent stopped unexpectedly (for example, the AI service restarted). Ask again to retry.';
const NEXT_STATUSES = {
  queued: ['queued', 'running', 'completed', 'failed'],
  running: ['running', 'completed', 'failed'],
};

// POST /api/subagents — called by the AI engine, with the user's token, as it starts a sub-agent.
async function createRun(req, res, next) {
  try {
    const userId = req.user.sub;
    const {
      title, role, instruction, threadId = null, messageId = '', pinnedArtifactIds = [],
    } = req.body;
    if (threadId && !(await ChatThread.exists({ _id: threadId, userId }))) {
      return res.status(404).json({ error: 'Chat thread not found' });
    }
    const active = await SubAgentRun.countDocuments({ userId, status: mongoose.trusted({ $in: ['queued', 'running'] }) });
    if (active >= MAX_ACTIVE_RUNS) {
      return res.status(429).json({
        error: 'Several sub-agents are still working. Wait for them to finish, then try again.',
        code: 'SUBAGENT_LIMIT',
      });
    }
    const run = await SubAgentRun.create({
      userId, threadId, messageId, title, role, instruction, pinnedArtifactIds,
    });
    res.status(201).json({ run: run.toObject() });
  } catch (error) { next(error); }
}

// PATCH /api/subagents/:id — appends steps and records status, result, and Workspace items. A finished
// run cannot change again.
async function updateRun(req, res, next) {
  try {
    const userId = req.user.sub;
    const run = await SubAgentRun.findOne({ _id: req.params.id, userId }).lean();
    if (!run) return res.status(404).json({ error: 'Sub-agent run not found' });
    if (FINISHED_STATUSES.includes(run.status)) {
      return res.status(409).json({ error: 'This sub-agent has already finished.', code: 'SUBAGENT_FINISHED' });
    }
    const {
      status, steps = [], resultSummary, artifactIds = [], error,
    } = req.body;
    if (status && !NEXT_STATUSES[run.status].includes(status)) {
      return res.status(409).json({ error: `A ${run.status} sub-agent cannot become ${status}.`, code: 'SUBAGENT_STATUS' });
    }
    const set = {};
    if (status) set.status = status;
    if (resultSummary !== undefined) set.resultSummary = resultSummary;
    if (error !== undefined) set.error = error;
    const update = {};
    if (Object.keys(set).length) update.$set = set;
    if (steps.length) {
      update.$push = {
        steps: { $each: steps.map(({ kind, text }) => ({ kind, text, ts: new Date() })), $slice: -MAX_STEPS },
      };
    }
    const newArtifacts = [...new Set(artifactIds.map(String))].filter((id) => !run.artifactIds.includes(id));
    if (newArtifacts.length) {
      update.$set = { ...update.$set, artifactIds: [...run.artifactIds, ...newArtifacts].slice(-MAX_RUN_ARTIFACTS) };
    }
    if (!Object.keys(update).length) return res.json({ run });

    // Only while the run is still active, so a late report cannot reopen a finished run.
    const updated = await SubAgentRun.findOneAndUpdate(
      { _id: run._id, userId, status: mongoose.trusted({ $nin: FINISHED_STATUSES }) },
      update,
      { new: true, runValidators: true },
    ).lean();
    if (!updated) {
      return res.status(409).json({ error: 'This sub-agent has already finished.', code: 'SUBAGENT_FINISHED' });
    }
    if (status && status !== run.status) await showStatusInChat(updated, userId);
    res.json({ run: updated });
  } catch (error) { next(error); }
}

// The chat message that started a run shows (and compacts to) its current status.
async function showStatusInChat(run, userId) {
  if (!run.threadId) return;
  const id = String(run._id);
  await ChatThread.updateOne(
    { _id: run.threadId, userId, 'messages.subagents.id': id },
    { $set: { 'messages.$[message].subagents.$[run].status': run.status } },
    { arrayFilters: [{ 'message.subagents.id': id }, { 'run.id': id }] },
  );
}

// A run left active by an AI engine that stopped is marked failed when it is next read, so its pill
// does not show "Running" forever.
async function withoutStaleRun(run, userId) {
  if (FINISHED_STATUSES.includes(run.status) || Date.now() - new Date(run.updatedAt).getTime() < STALE_RUN_MS) return run;
  const failed = await SubAgentRun.findOneAndUpdate(
    { _id: run._id, userId, status: mongoose.trusted({ $nin: FINISHED_STATUSES }) },
    { $set: { status: 'failed', error: STALE_RUN_ERROR } },
    { new: true },
  ).lean();
  if (!failed) return run;
  await showStatusInChat(failed, userId);
  return failed;
}

// GET /api/subagents/:id
async function getRun(req, res, next) {
  try {
    const run = await SubAgentRun.findOne({ _id: req.params.id, userId: req.user.sub }).lean();
    if (!run) return res.status(404).json({ error: 'Sub-agent run not found' });
    res.json({ run: await withoutStaleRun(run, req.user.sub) });
  } catch (error) { next(error); }
}

// GET /api/chat-threads/:threadId/subagents — the chat's sub-agents, oldest first.
async function listThreadRuns(req, res, next) {
  try {
    const runs = await SubAgentRun.find({ userId: req.user.sub, threadId: req.params.threadId })
      .select('-steps')
      .sort({ createdAt: 1 })
      .limit(100)
      .lean();
    res.json({ runs: await Promise.all(runs.map((run) => withoutStaleRun(run, req.user.sub))) });
  } catch (error) { next(error); }
}

// The runs among a reply's sub-agent references that belong to the user, with their current status.
async function subagentRefs(userId, refs) {
  const ids = [...new Set((Array.isArray(refs) ? refs : [])
    .map((ref) => String(ref?.id || '').toLowerCase())
    .filter((id) => /^[a-f0-9]{24}$/.test(id)))].slice(0, 6);
  if (!ids.length) return [];
  const runs = await SubAgentRun.find({ userId, _id: mongoose.trusted({ $in: ids }) }).select('title role status').lean();
  const byId = new Map(runs.map((run) => [String(run._id), run]));
  return ids.filter((id) => byId.has(id)).map((id) => {
    const { title, role, status } = byId.get(id);
    return { id, title, role, status };
  });
}

module.exports = {
  MAX_ACTIVE_RUNS, STALE_RUN_MS, createRun, getRun, listThreadRuns, subagentRefs, updateRun,
};
