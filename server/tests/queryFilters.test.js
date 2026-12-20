const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const ChatThread = require('../src/models/ChatThread');
const Schedule = require('../src/models/Schedule');
const { deleteSchedule } = require('../src/controllers/scheduleController');
const { scheduleAutomaticCompaction } = require('../src/services/chatCompaction');
const { executeSchedule } = require('../src/services/scheduleRunner');

// app.js enables sanitizeFilter, which rewrites any { $operator } value that is not
// mongoose.trusted() into a literal $eq match. Run a captured filter through the same
// sanitize + cast steps Mongoose applies before a query is sent.
function castLikeTheApp(model, filter) {
  return model.find().cast(model, mongoose.sanitizeFilter(filter));
}

function lockUntilOperators(castFilter) {
  return castFilter.$or.map((branch) => branch.lockUntil);
}

test('Run now claims a schedule with a lock filter that survives sanitizeFilter', async (t) => {
  const scheduleId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  let filter;
  t.mock.method(Schedule, 'findOneAndUpdate', (value) => {
    filter = value;
    return { select: async () => null };
  });
  t.mock.method(Schedule, 'exists', async () => ({ _id: scheduleId }));

  await assert.rejects(
    executeSchedule(scheduleId, { userId, manual: true }),
    /already running/,
  );

  const [missing, unset, expired] = lockUntilOperators(castLikeTheApp(Schedule, filter));
  assert.equal(missing.$exists, false);
  assert.equal(unset, null);
  assert.ok(expired.$lte instanceof Date);
});

test('deleting a schedule uses a lock filter that survives sanitizeFilter', async (t) => {
  let filter;
  t.mock.method(Schedule, 'findOneAndDelete', async (value) => {
    filter = value;
    return null;
  });
  t.mock.method(Schedule, 'exists', async () => null);
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await deleteSchedule(
    {
      params: { id: new mongoose.Types.ObjectId().toString() },
      user: { sub: new mongoose.Types.ObjectId().toString() },
    },
    res,
    (error) => assert.fail(error),
  );

  assert.equal(res.statusCode, 404);
  const [missing, unset, expired] = lockUntilOperators(castLikeTheApp(Schedule, filter));
  assert.equal(missing.$exists, false);
  assert.equal(unset, null);
  assert.ok(expired.$lte instanceof Date);
});

test('chat compaction locks a thread with a filter that survives sanitizeFilter', async (t) => {
  const threadId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const thread = {
    _id: threadId,
    userId,
    compacting: false,
    summarizedUpTo: -1,
    messages: Array.from({ length: 26 }, (_, index) => ({
      role: index % 2 ? 'assistant' : 'user',
      text: `Message ${index + 1}`,
    })),
  };
  let filter;
  t.mock.method(ChatThread, 'findOne', async () => thread);
  t.mock.method(ChatThread, 'findOneAndUpdate', async (value) => {
    filter = value;
    return null;
  });

  await scheduleAutomaticCompaction(threadId, userId, 'Bearer test-token');

  const cast = castLikeTheApp(ChatThread, filter);
  assert.equal(cast.compacting.$ne, true);
});
