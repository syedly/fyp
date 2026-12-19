const test = require('node:test');
const assert = require('node:assert/strict');
const { compareSubmissions } = require('../src/services/assignmentSimilarity');

test('finds exact five-word phrase overlap and returns the matching submission', () => {
  const result = compareSubmissions(
    { _id: 'first', content: 'The quick brown fox jumps over the blue fence today.' },
    [{ _id: 'second', content: 'THE QUICK BROWN FOX jumps over another tall fence tomorrow.' }],
  );

  assert.equal(result.submissionId, 'second');
  assert.ok(result.overlapPercent > 0);
  assert.ok(result.matchingExcerpts.some(phrase => phrase === 'the quick brown fox jumps'));
});

test('does not count phrases shorter than five words as matches', () => {
  const result = compareSubmissions(
    { _id: 'first', content: 'alpha beta gamma delta' },
    [{ _id: 'second', content: 'alpha beta gamma delta' }],
  );

  assert.equal(result.submissionId, null);
  assert.equal(result.overlapPercent, 0);
  assert.deepEqual(result.matchingExcerpts, []);
});

test('unrelated work produces no matching submission', () => {
  const result = compareSubmissions(
    { _id: 'first', content: 'apples grow well under warm summer sunlight.' },
    [{ _id: 'second', content: 'Mountains collect snow during cold winter evenings.' }],
  );

  assert.equal(result.submissionId, null);
  assert.equal(result.overlapPercent, 0);
});
