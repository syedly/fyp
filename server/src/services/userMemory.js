const UserMemory = require('../models/UserMemory');

function topicKey(title) {
  const slug = String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
  return slug ? `topic:${slug}` : '';
}

async function recordQuizOutcomeMemory(userId, quiz, score) {
  const category = score <= 50 ? 'weak_topic' : score >= 80 ? 'strong_topic' : null;
  const key = topicKey(quiz?.title);
  if (!key) return false;
  if (!category) {
    await UserMemory.deleteOne({ userId, key, source: 'quiz' });
    return false;
  }

  const content = category === 'weak_topic'
    ? `Recent quiz results suggest more practice with ${quiz.title} would help (${score}%).`
    : `Recent quiz results show strong understanding of ${quiz.title} (${score}%).`;
  const filter = { userId, key };
  const update = {
    $set: { category, content, source: 'quiz', updatedAt: new Date() },
  };

  try {
    await UserMemory.updateOne(filter, update, { upsert: true, runValidators: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    await UserMemory.updateOne(filter, update, { runValidators: true });
  }
  return true;
}

module.exports = { recordQuizOutcomeMemory, topicKey };
