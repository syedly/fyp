const test = require('node:test');
const assert = require('node:assert/strict');
const UserMemory = require('../src/models/UserMemory');
const { recordQuizOutcomeMemory, topicKey } = require('../src/services/userMemory');

test('normalizes quiz titles into stable topic keys', () => {
  assert.equal(topicKey('Algebra: Linear Equations!'), 'topic:algebra-linear-equations');
});

test('quiz results upsert the same topic as weak or strong', async () => {
  const originalUpdate = UserMemory.updateOne;
  const updates = [];
  UserMemory.updateOne = async (...args) => { updates.push(args); };

  try {
    await recordQuizOutcomeMemory('user-1', { title: 'Algebra' }, 45);
    await recordQuizOutcomeMemory('user-1', { title: 'Algebra' }, 90);
  } finally {
    UserMemory.updateOne = originalUpdate;
  }

  assert.equal(updates.length, 2);
  assert.equal(updates[0][0].key, updates[1][0].key);
  assert.equal(updates[0][1].$set.category, 'weak_topic');
  assert.equal(updates[1][1].$set.category, 'strong_topic');
});

test('intermediate quiz result clears a stale quiz-only topic assessment', async () => {
  const originalDelete = UserMemory.deleteOne;
  let filter;
  UserMemory.deleteOne = async (value) => { filter = value; };

  try {
    const recorded = await recordQuizOutcomeMemory('user-1', { title: 'Algebra' }, 65);
    assert.equal(recorded, false);
  } finally {
    UserMemory.deleteOne = originalDelete;
  }

  assert.equal(filter.key, 'topic:algebra');
  assert.equal(filter.source, 'quiz');
});
