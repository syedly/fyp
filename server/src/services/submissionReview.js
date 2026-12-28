/**
 * The teacher's "Check" of one submission:
 *  - text overlap with the other submissions of the same assignment (services/assignmentSimilarity, no AI);
 *  - a cautious writing review by the AI engine, when the AI settings allow it for the teacher.
 * Both are leads for a fair conversation, never proof. The result is stored on the submission for the teacher only.
 */
const mongoose = require('mongoose');
const Submission = require('../models/Submission');
const { compareSubmissions } = require('./assignmentSimilarity');
const { extractAssignmentPdf, reviewAssignment } = require('./aiEngineClient');
const { readStored } = require('./fileStorage');
const { aiToken } = require('./aiPolicy');

const MAX_COMPARED = 500;
const MAX_TEXT = 30000; // the AI engine's limit
const MIN_TEXT = 100;
const PARALLEL_READS = 4;

const extensionOf = (file) => String(file?.originalName || '').toLowerCase().split('.').pop();

/** The words of a submission: the typed text plus the text of an attached PDF, TXT or MD file. */
async function textOf(submission, user) {
  const typed = submission.text || '';
  if (!submission.file?.storedName) return typed;
  let fromFile = submission.extractedText;
  if (fromFile == null) {
    fromFile = '';
    const extension = extensionOf(submission.file);
    if (['pdf', 'txt', 'md'].includes(extension)) {
      const buffer = await readStored('submissions', submission.file);
      if (buffer && extension === 'pdf') {
        try {
          fromFile = await extractAssignmentPdf({ accessToken: aiToken(user, 'assistant'), file: { buffer, mimetype: 'application/pdf', originalname: 'submission.pdf' } });
        } catch (err) {
          if (!err.status || err.status >= 500 || err.status === 401) throw err; // engine trouble: try again next time
        }
      } else if (buffer) fromFile = buffer.toString('utf8').slice(0, MAX_TEXT);
    }
    await Submission.updateOne({ _id: submission._id }, { $set: { extractedText: fromFile } });
  }
  return [typed, fromFile].filter(Boolean).join('\n');
}

async function checkSubmission({ submission, assignment, user, aiAllowed }) {
  const fields = '+file.storedName +extractedText';
  const [own, others] = await Promise.all([
    Submission.findById(submission._id).select(fields).lean(),
    Submission.find({ assignmentId: submission.assignmentId, _id: mongoose.trusted({ $ne: submission._id }) })
      .sort({ submittedAt: -1 }).limit(MAX_COMPARED).select(fields).lean(),
  ]);
  const content = (await textOf(own, user)).trim();

  const compared = [];
  const queue = content ? [...others] : [];
  await Promise.all(Array.from({ length: PARALLEL_READS }, async () => {
    while (queue.length) {
      const other = queue.shift();
      const text = await textOf(other, user);
      if (text.trim()) compared.push({ _id: other._id, studentId: other.studentId, content: text });
    }
  }));
  const best = compareSubmissions({ _id: own._id, content }, compared);
  const now = new Date();
  const similarityReview = {
    comparedCount: compared.length,
    matchingStudentId: compared.find((c) => String(c._id) === String(best.submissionId))?.studentId || null,
    overlapPercent: best.overlapPercent,
    matchingExcerpts: best.matchingExcerpts,
    checkedAt: now,
  };

  let aiReview = { status: 'unavailable', reviewNeeded: false, checkedAt: now };
  if (!aiAllowed) aiReview.errorMessage = 'The AI assistant is turned off for your account by the university.';
  else if (content.length < MIN_TEXT) aiReview.errorMessage = `There are fewer than ${MIN_TEXT} characters of readable text in this work.`;
  else {
    try {
      const result = await reviewAssignment({
        accessToken: aiToken(user, 'assistant'), userId: user._id, title: assignment.title,
        instructions: (assignment.description || '').slice(0, 5000), content: content.slice(0, MAX_TEXT),
      });
      aiReview = { ...result, status: 'complete', checkedAt: now };
    } catch (err) {
      aiReview.errorMessage = err.status ? err.message : 'The AI review could not be completed.';
    }
  }
  // submittedAt in the filter: work that was resubmitted during the check keeps no outdated result.
  await Submission.updateOne({ _id: own._id, submittedAt: own.submittedAt }, { $set: { similarityReview, aiReview } });
  return { similarityReview, aiReview };
}

module.exports = { checkSubmission };
