const ChatThread = require('../models/ChatThread');
const Schedule = require('../models/Schedule');
const ScheduleRun = require('../models/ScheduleRun');
const {
  calculateNextRunAt,
  executeSchedule,
  refreshSchedule,
} = require('../services/scheduleRunner');

const DEFAULT_TIMEZONE = 'Asia/Karachi';

async function listSchedules(req, res, next) {
  try {
    const schedules = await Schedule.find({ userId: req.user.sub })
      .sort({ createdAt: -1 })
      .lean();
    const scheduleIds = schedules.map((schedule) => schedule._id);
    const runs = scheduleIds.length
      ? await ScheduleRun.aggregate([
        { $match: { scheduleId: { $in: scheduleIds } } },
        { $sort: { startedAt: -1 } },
        { $group: { _id: '$scheduleId', recentRuns: { $push: '$$ROOT' } } },
        { $project: { recentRuns: { $slice: ['$recentRuns', 5] } } },
      ])
      : [];
    const runsBySchedule = new Map(runs.map((item) => [String(item._id), item.recentRuns]));
    res.json({
      schedules: schedules.map((schedule) => ({
        ...schedule,
        recentRuns: runsBySchedule.get(String(schedule._id)) || [],
      })),
    });
  } catch (error) { next(error); }
}

async function createSchedule(req, res, next) {
  let schedule;
  let thread;
  try {
    const timezone = req.body.timezone || DEFAULT_TIMEZONE;
    schedule = await Schedule.create({
      userId: req.user.sub,
      title: req.body.title,
      prompt: req.body.prompt,
      cronExpression: req.body.cronExpression,
      timezone,
      status: 'active',
      createdBy: req.body.createdBy || 'ui',
      nextRunAt: calculateNextRunAt(req.body.cronExpression, timezone),
    });
    thread = await ChatThread.create({
      userId: req.user.sub,
      title: `Schedule: ${schedule.title}`.slice(0, 80),
      messages: [],
    });
    schedule.threadId = thread._id;
    await schedule.save();
    await refreshSchedule(schedule._id);
    const created = await Schedule.findOne({ _id: schedule._id, userId: req.user.sub }).lean();
    res.status(201).json({ schedule: created });
  } catch (error) {
    if (schedule?._id) await Schedule.deleteOne({ _id: schedule._id, userId: req.user.sub });
    if (thread?._id) await ChatThread.deleteOne({ _id: thread._id, userId: req.user.sub });
    next(error);
  }
}

async function updateSchedule(req, res, next) {
  try {
    const schedule = await Schedule.findOne({ _id: req.params.id, userId: req.user.sub });
    if (!schedule) return res.status(404).json({ error: 'Schedule not found' });
    const previousTitle = schedule.title;
    for (const field of ['title', 'prompt', 'cronExpression', 'timezone', 'status']) {
      if (req.body[field] !== undefined) schedule[field] = req.body[field];
    }
    schedule.nextRunAt = schedule.status === 'active'
      ? calculateNextRunAt(schedule.cronExpression, schedule.timezone)
      : null;
    schedule.lastError = '';
    await schedule.save();

    if (req.body.title && req.body.title !== previousTitle && schedule.threadId) {
      await ChatThread.updateOne(
        {
          _id: schedule.threadId,
          userId: req.user.sub,
          title: `Schedule: ${previousTitle}`.slice(0, 80),
        },
        { $set: { title: `Schedule: ${schedule.title}`.slice(0, 80) } },
      );
    }
    await refreshSchedule(schedule._id);
    const updated = await Schedule.findOne({ _id: schedule._id, userId: req.user.sub }).lean();
    res.json({ schedule: updated });
  } catch (error) { next(error); }
}

async function deleteSchedule(req, res, next) {
  try {
    const now = new Date();
    const schedule = await Schedule.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.sub,
      $or: [
        { lockUntil: { $exists: false } },
        { lockUntil: null },
        { lockUntil: { $lte: now } },
      ],
    });
    if (!schedule) {
      const exists = await Schedule.exists({ _id: req.params.id, userId: req.user.sub });
      if (!exists) return res.status(404).json({ error: 'Schedule not found' });
      return res.status(409).json({ error: 'This schedule is currently running. Try deleting it after the run finishes.' });
    }
    await ScheduleRun.deleteMany({ scheduleId: schedule._id, userId: req.user.sub });
    await refreshSchedule(schedule._id);
    res.json({
      success: true,
      preservedThreadId: schedule.threadId,
    });
  } catch (error) { next(error); }
}

async function runScheduleNow(req, res, next) {
  try {
    const result = await executeSchedule(req.params.id, {
      userId: req.user.sub,
      manual: true,
    });
    const [schedule, run] = await Promise.all([
      Schedule.findOne({ _id: req.params.id, userId: req.user.sub }).lean(),
      ScheduleRun.findOne({ scheduleId: req.params.id, userId: req.user.sub })
        .sort({ startedAt: -1 })
        .lean(),
    ]);
    res.json({ result, schedule, run });
  } catch (error) { next(error); }
}

async function listScheduleRuns(req, res, next) {
  try {
    const schedule = await Schedule.exists({ _id: req.params.id, userId: req.user.sub });
    if (!schedule) return res.status(404).json({ error: 'Schedule not found' });
    const runs = await ScheduleRun.find({ scheduleId: req.params.id, userId: req.user.sub })
      .sort({ startedAt: -1 })
      .limit(50)
      .lean();
    res.json({ runs });
  } catch (error) { next(error); }
}

module.exports = {
  listSchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  runScheduleNow,
  listScheduleRuns,
};
