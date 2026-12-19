const SHINGLE_WORDS = 5;
const MAX_EXCERPTS = 5;

function words(text) {
  return String(text || '').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

function shingles(text) {
  const tokens = words(text);
  if (tokens.length < SHINGLE_WORDS) return new Set();
  const width = SHINGLE_WORDS;
  const result = new Set();
  for (let i = 0; i <= tokens.length - width; i += 1) {
    result.add(tokens.slice(i, i + width).join(' '));
  }
  return result;
}

function compareSubmissions(submission, others) {
  const source = shingles(submission.content);
  let best = { submissionId: null, overlapPercent: 0, matchingExcerpts: [] };

  if (source.size === 0) return best;

  for (const other of others) {
    if (String(other._id) === String(submission._id)) continue;
    const candidate = shingles(other.content);
    if (candidate.size === 0) continue;

    const smaller = source.size <= candidate.size ? source : candidate;
    const larger = source.size <= candidate.size ? candidate : source;
    const shared = [...smaller].filter((phrase) => larger.has(phrase));
    const overlapPercent = Math.round((shared.length / smaller.size) * 100);
    if (overlapPercent <= best.overlapPercent) continue;

    best = {
      submissionId: other._id,
      overlapPercent,
      matchingExcerpts: shared.slice(0, MAX_EXCERPTS),
    };
  }

  return best;
}

module.exports = { compareSubmissions };
