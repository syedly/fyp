function scoreSubmission(quiz, submittedAnswers) {
  let correct = 0;
  for (const answer of submittedAnswers) {
    const question = quiz.questions[answer.questionIndex];
    if (question && answer.selectedOptionIndex === question.correctOptionIndex) {
      correct += 1;
    }
  }
  return Math.round((correct / quiz.questions.length) * 100);
}

module.exports = { scoreSubmission };
