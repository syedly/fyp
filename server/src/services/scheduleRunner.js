const axios = require('axios');
const cron = require('node-cron');
const { CronExpressionParser } = require('cron-parser');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const { StringDecoder } = require('string_decoder');
const ChatThread = require('../models/ChatThread');
const Schedule = require('../models/Schedule');
const ScheduleRun = require('../models/ScheduleRun');
const User = require('../models/User');
const aiEngineClient = require('./aiEngineClient');
const userAIProfile = require('./userAIProfile');
const chatCompaction = require('./chatCompaction');
const { draftForChat } = require('./emailAttachments');
const { emailDraft } = require('./emailDrafts');
const { artifactRef, messageContextText } = require('./messageContext');

const TASK_REFRESH_CRON = '* * * * *';
const SCHEDULE_LOCK_MS = 10 * 60 * 1000;
const MAX_SCHEDULE_OUTPUT_CHARS = 30000;
const scheduledTasks = new Map();
let refreshTask = null;
let runnerStarted = false;

function isValidTimezone(timezone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

function isValidCron(expression) {
  return typeof expression === 'string' && cron.validate(expression);
}

function calculateNextRunAt(cronExpression, timezone, from = new Date()) {
  if (!isValidCron(cronExpression) || !isValidTimezone(timezone)) return null;
  return CronExpressionParser.parse(cronExpression, {
    currentDate: from,
    tz: timezone,
  }).next().toDate();
}

function scheduleAccessToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '15m' },
  );
}

async function ensureScheduleThread(schedule, lockToken) {
  if (schedule.threadId) {
    const existing = await ChatThread.findOne({
      _id: schedule.threadId,
      userId: schedule.userId,
    });
    if (existing) return existing;
  }

  const thread = await ChatThread.create({
    userId: schedule.userId,
    title: `Schedule: ${schedule.title}`.slice(0, 80),
    messages: [],
  });
  const saved = await Schedule.findOneAndUpdate(
    { _id: schedule._id, lockToken },
    { $set: { threadId: thread._id } },
    { new: true },
  );
  if (!saved) {
    const error = new Error('The schedule was deleted while its thread was being created.');
    error.status = 409;
    throw error;
  }
  schedule.threadId = thread._id;
  return thread;
}

function parseServerEvent(frame) {
  const data = frame.split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  if (!data || data === '[DONE]') return null;
  try {
    return JSON.parse(data);
  } catch (error) {
    throw new Error(`The AI engine returned an invalid chat event: ${error.message}`);
  }
}

async function readAIStream(stream) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  const result = {
    answer: '',
    thinking: '',
    warnings: [],
    sources: [],
    quizCreated: null,
    contextUsage: null,
    imageUrl: '',
    imageCaption: '',
    artifacts: [],
    emailDraft: null,
  };
  const consume = (frame) => {
    const event = parseServerEvent(frame);
    if (!event) return;
    if (event.error) {
      const error = new Error(event.error);
      error.code = event.code || 'AI_STREAM_FAILED';
      throw error;
    }
    if (event.text) result.answer += event.text;
    if (event.thinking) result.thinking += event.thinking;
    if (event.warning) result.warnings.push(event.warning);
    if (event.sources) result.sources = event.sources;
    if (event.quizCreated) result.quizCreated = event.quizCreated;
    if (event.contextUsage) result.contextUsage = event.contextUsage;
    if (event.imageUrl) result.imageUrl = event.imageUrl;
    if (event.imageCaption) result.imageCaption = event.imageCaption;
    // A scheduled run can only draft an email; the user reviews it in the schedule's chat and sends it.
    const draft = emailDraft(event.emailDraft);
    if (draft) result.emailDraft = draft;
    const ref = artifactRef(event.artifact);
    if (ref) {
      // One reference per Workspace item: a later update in the same run replaces the earlier entry.
      result.artifacts = [...result.artifacts.filter((artifact) => artifact.id !== ref.id), ref].slice(-5);
    }
  };
  for await (const chunk of stream) {
    buffer += decoder.write(chunk);
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() || '';
    for (const frame of frames) consume(frame);
  }
  buffer += decoder.end();
  if (buffer.trim()) consume(buffer);
  if (!result.answer.trim()) throw new Error('The AI engine returned an empty schedule response.');
  if (result.answer.length > MAX_SCHEDULE_OUTPUT_CHARS) {
    result.answer = `${result.answer.slice(0, MAX_SCHEDULE_OUTPUT_CHARS - 35)}\n\n[Output shortened for chat history.]`;
  }
  result.thinking = result.thinking.slice(0, MAX_SCHEDULE_OUTPUT_CHARS);
  return result;
}

async function requestScheduledAnswer(schedule, thread, user, accessToken, aiSettings, triggerText) {
  const history = (thread.messages || []).slice(0, -1).slice(-10)
    .filter((message) => message.text?.trim())
    .map((message) => ({ role: message.role, text: messageContextText(message) }));
  const payload = {
    message: triggerText,
    contextView: { type: 'schedule', id: schedule._id.toString() },
    threadId: thread._id.toString(),
    history,
    summary: thread.summary || '',
    summarizedUpTo: thread.summarizedUpTo ?? -1,
    provider: aiSettings.provider,
    model: aiSettings.model,
    effort: aiSettings.effort,
    useTools: false,
    webSearch: false,
    isActiveTest: false,
  };
  const headers = {
    ...aiEngineClient.aiHeaders(accessToken, aiSettings),
    ...(aiSettings.geminiApiKey ? { 'X-AI-Gemini-API-Key': aiSettings.geminiApiKey } : {}),
  };
  let response;
  try {
    response = await axios.post(`${aiEngineClient.AI_ENGINE_URL}/chat`, payload, {
      headers,
      responseType: 'stream',
      timeout: Number(process.env.AI_ENGINE_TIMEOUT_MS) || 300000,
    });
  } catch (error) {
    throw aiEngineClient.toAiError(error);
  }
  return readAIStream(response.data);
}

// app.js enables Mongoose's sanitizeFilter, which checks mongoose.trusted() on each value, so
// every operator object needs its own marker; marking only the outer filter does not stop
// the sanitizer from rewriting the $or branches into literal $eq matches.
function unlockedScheduleFilter(now) {
  return {
    $or: [
      { lockUntil: mongoose.trusted({ $exists: false }) },
      { lockUntil: null },
      { lockUntil: mongoose.trusted({ $lte: now }) },
    ],
  };
}

function lockFilter(scheduleId, userId, manual, now) {
  return {
    _id: scheduleId,
    ...(userId ? { userId } : {}),
    ...(!manual ? { status: 'active' } : {}),
    ...unlockedScheduleFilter(now),
  };
}

async function claimSchedule(scheduleId, userId, manual) {
  const now = new Date();
  const lockToken = randomUUID();
  const schedule = await Schedule.findOneAndUpdate(
    lockFilter(scheduleId, userId, manual, now),
    { $set: { lockToken, lockUntil: new Date(now.getTime() + SCHEDULE_LOCK_MS) } },
    { new: true, runValidators: true },
  ).select('+lockToken +lockUntil');
  return schedule ? { schedule, lockToken, startedAt: now } : null;
}

async function executeSchedule(scheduleId, { userId, manual = false } = {}) {
  const claim = await claimSchedule(scheduleId, userId, manual);
  if (!claim) {
    if (!manual) return null;
    const exists = await Schedule.exists({ _id: scheduleId, ...(userId ? { userId } : {}) });
    const error = new Error(exists ? 'This schedule is already running.' : 'Schedule not found.');
    error.status = exists ? 409 : 404;
    throw error;
  }

  const { schedule, lockToken, startedAt } = claim;
  let run;
  let thread;
  let status = 'failed';
  let summary = '';
  let errorText = '';
  try {
    thread = await ensureScheduleThread(schedule, lockToken);
    run = await ScheduleRun.create({
      scheduleId: schedule._id,
      userId: schedule.userId,
      threadId: thread._id,
      status: 'failed',
      startedAt,
    });
    const user = await User.findById(schedule.userId).select('_id role');
    if (!user) throw new Error('The schedule owner no longer exists.');
    const accessToken = scheduleAccessToken(user);
    const aiSettings = await userAIProfile.loadUserAISettings(schedule.userId);
    const triggerText = [
      `Scheduled run: ${schedule.title}`,
      `Scheduled for ${startedAt.toISOString()}.`,
      schedule.prompt,
    ].join('\n\n');

    thread.messages.push({
      role: 'user',
      text: triggerText.slice(0, 30000),
      provider: aiSettings.provider,
      createdAt: startedAt,
    });
    await thread.save();

    const answer = await requestScheduledAnswer(
      schedule,
      thread,
      user,
      accessToken,
      aiSettings,
      triggerText,
    );
    const draft = answer.emailDraft ? await draftForChat(schedule.userId, answer.emailDraft) : undefined;
    thread.messages.push({
      role: 'assistant',
      text: answer.answer,
      thinking: answer.thinking || undefined,
      thinkingStatus: answer.thinking ? 'available' : 'unavailable',
      provider: aiSettings.provider,
      warnings: answer.warnings.slice(0, 10),
      sources: answer.sources.slice(0, 10),
      quizCreated: answer.quizCreated || undefined,
      imageUrl: answer.imageUrl || undefined,
      imageCaption: answer.imageCaption || undefined,
      artifacts: answer.artifacts.length ? answer.artifacts : undefined,
      emailDraft: draft,
      createdAt: new Date(),
    });
    if (answer.contextUsage) thread.lastContextUsage = answer.contextUsage;
    await thread.save();
    summary = answer.answer.slice(0, 4000);
    status = 'success';
    try {
      await chatCompaction.scheduleAutomaticCompaction(
        thread._id,
        schedule.userId,
        `Bearer ${accessToken}`,
      );
    } catch (compactionError) {
      console.error(`Could not schedule compaction for run (${schedule._id}):`, compactionError.message);
    }
  } catch (error) {
    errorText = String(error.message || 'Scheduled run failed.').slice(0, 2000);
    console.error(`Schedule run failed (${schedule._id}):`, errorText);
    if (thread) {
      try {
        thread.messages.push({
          role: 'assistant',
          text: `This scheduled run failed: ${errorText}`.slice(0, 30000),
          provider: 'gemini',
          warnings: ['The run failed; see schedule run history for details.'],
          createdAt: new Date(),
        });
        await thread.save();
      } catch (saveError) {
        console.error(`Could not save schedule failure to chat (${schedule._id}):`, saveError.message);
      }
    }
  } finally {
    const finishedAt = new Date();
    if (run) {
      try {
        await ScheduleRun.updateOne(
          { _id: run._id, userId: schedule.userId },
          { $set: { status, finishedAt, summary, error: errorText } },
        );
      } catch (runLogError) {
        console.error(`Could not save schedule run log (${schedule._id}):`, runLogError.message);
      }
    }
    try {
      const latest = await Schedule.findOne({ _id: schedule._id, userId: schedule.userId });
      if (latest) {
        await Schedule.updateOne(
          { _id: schedule._id, userId: schedule.userId, lockToken },
          { $set: {
            lastRunAt: startedAt,
            lastStatus: status,
            lastError: errorText,
            nextRunAt: latest.status === 'active'
              ? calculateNextRunAt(latest.cronExpression, latest.timezone, finishedAt)
              : null,
            lockToken: '',
            lockUntil: null,
          } },
        );
        await refreshSchedule(schedule._id);
      }
    } catch (scheduleSaveError) {
      console.error(`Could not finalize schedule run (${schedule._id}):`, scheduleSaveError.message);
    }
  }

  if (status === 'failed' && manual) {
    const error = new Error(errorText || 'The scheduled run failed.');
    error.status = 502;
    throw error;
  }
  return {
    scheduleId: schedule._id,
    threadId: schedule.threadId,
    status,
    startedAt,
    finishedAt: new Date(),
    summary,
    error: errorText,
  };
}

function stopTask(scheduleId) {
  const key = String(scheduleId);
  const current = scheduledTasks.get(key);
  if (!current) return;
  current.task.stop();
  scheduledTasks.delete(key);
}

async function refreshSchedule(scheduleId) {
  const key = String(scheduleId);
  const schedule = await Schedule.findById(scheduleId);
  stopTask(key);
  if (!schedule) return;
  const nextRunAt = schedule.status === 'active'
    ? calculateNextRunAt(schedule.cronExpression, schedule.timezone)
    : null;
  if (!schedule.nextRunAt || (
    schedule.status === 'active'
    && Math.abs(schedule.nextRunAt.getTime() - nextRunAt?.getTime()) > 60_000
  )) {
    schedule.nextRunAt = nextRunAt;
    await schedule.save();
  }
  if (process.env.SCHEDULES_ENABLED !== 'true' || schedule.status !== 'active') return;

  const task = cron.schedule(
    schedule.cronExpression,
    () => {
      void executeSchedule(schedule._id, { manual: false }).catch((error) => {
        console.error(`Could not start schedule run (${schedule._id}):`, error.message);
      });
    },
    { timezone: schedule.timezone, name: `edupulse-schedule-${key}` },
  );
  scheduledTasks.set(key, {
    task,
    cronExpression: schedule.cronExpression,
    timezone: schedule.timezone,
  });
}

async function refreshAllSchedules() {
  const schedules = await Schedule.find({ status: 'active' }).select('_id cronExpression timezone');
  const activeIds = new Set(schedules.map((schedule) => String(schedule._id)));
  for (const key of scheduledTasks.keys()) {
    if (!activeIds.has(key)) stopTask(key);
  }
  for (const schedule of schedules) {
    const key = String(schedule._id);
    const current = scheduledTasks.get(key);
    if (current
      && current.cronExpression === schedule.cronExpression
      && current.timezone === schedule.timezone) continue;
    await refreshSchedule(schedule._id);
  }
}

function startScheduleRunner() {
  if (process.env.SCHEDULES_ENABLED !== 'true') {
    console.info('Schedule runner disabled (set SCHEDULES_ENABLED=true to enable cron runs).');
    return;
  }
  if (runnerStarted) return;
  runnerStarted = true;
  void refreshAllSchedules().catch((error) => {
    console.error('Could not load schedules at startup:', error.message);
  });
  refreshTask = cron.schedule(TASK_REFRESH_CRON, () => {
    void refreshAllSchedules().catch((error) => {
      console.error('Could not refresh scheduled jobs:', error.message);
    });
  }, { timezone: 'UTC', name: 'edupulse-schedule-refresh' });
  console.info('Schedule runner started.');
}

function stopScheduleRunner() {
  refreshTask?.stop();
  refreshTask = null;
  for (const key of scheduledTasks.keys()) stopTask(key);
  runnerStarted = false;
}

module.exports = {
  calculateNextRunAt,
  isValidCron,
  isValidTimezone,
  executeSchedule,
  refreshSchedule,
  refreshAllSchedules,
  startScheduleRunner,
  stopScheduleRunner,
  readAIStream,
  unlockedScheduleFilter,
};
