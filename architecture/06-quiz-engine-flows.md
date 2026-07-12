# 06 — Quiz Engine Flows

## Teacher-led quiz: full step-by-step flow

1. **Creation.** Teacher either generates a quiz via AI (`POST /quizzes/generate` → `server` calls `ai-engine`) or builds one manually (`POST /quizzes`). Either way, the result is a `Quiz` document with `mode: 'teacher-led'`, `creatorRole: 'Teacher'`, `courseId` set.
2. **Access code.** On creation, `server` generates a unique 6-digit numeric code, checks it doesn't already exist on another active `Quiz`, and stores it as `accessCode`.
3. **Going live.** Teacher hits `POST /quizzes/:id/go-live`, which sets `isLive: true` and opens a Socket.io room named `quiz:<quizId>` (see doc 09 for the WebSocket layer).
4. **Joining.** Student enters the 6-digit code in the UI → `POST /quizzes/join` → server validates the code belongs to a live quiz the student's course-enrollment permits → returns `quizId` → client navigates to the quiz-taking page and opens a socket connection to `quiz:<quizId>`.
5. **Taking the quiz.** Client renders questions and options, **never the `correctOptionIndex`** — that field must be stripped server-side before the quiz payload is sent to a student (see doc 04, `GET /quizzes/:id`). The blur-detection anti-cheat hook is active for the full duration (see doc 09).
6. **Submission.** `POST /quizzes/:id/submit` with the student's answers and the blur-event count collected client-side. Server computes the score by comparing submitted answers against the real `correctOptionIndex` values — **never trust a client-submitted score**. Server creates a `QuizSubmission` document.
7. **Live monitor update.** On each submission, `server` emits a `submission-update` event into the `quiz:<quizId>` room so the teacher's live dashboard increments its count in real time.
8. **Gradebook sync.** Immediately after scoring, `server` upserts a `GradebookEntry` for that student/quiz pair with `source: 'auto'` — unless an existing entry for that pair already has `source: 'manual-override'`, in which case the auto-write is skipped and a flag is returned to the teacher's UI ("a manual override exists, auto-score not applied") rather than silently doing nothing.
9. **Ending.** Teacher can end the live session manually, or it auto-closes after a configurable duration; `isLive` is set back to `false` and the socket room is torn down.

## Peer-to-peer quiz: full step-by-step flow

1. **Creation.** A student supplies a PDF/URL/YouTube link/prompt and calls `POST /quizzes/generate` same as a teacher would, but the resulting `Quiz` document gets `mode: 'peer-to-peer'`, `creatorRole: 'Student'`, `courseId: null`, and **no** `accessCode` (peer-to-peer quizzes are shared by link, not code).
2. **Sharing.** `POST /quizzes/:id/share` with a list of recipient emails. Server appends these to `sharedWithEmails` and triggers an email (via the email service in `server/src/services/email.js`) containing a deep link of the form `https://<app-domain>/quiz/<quizId>/take`.
3. **Taking.** Recipient clicks the link, is prompted to log in/register if not already authenticated, then lands on the quiz-taking page. Same submission and scoring mechanics as teacher-led (step 6 above), except there is **no gradebook write** — peer-to-peer scores feed the leaderboard and the student's personal scorecard, not a course gradebook, since there's no `courseId`.
4. **Leaderboard update.** On submission, update the student's `streak` (increment if they've taken at least one quiz today and didn't yesterday's streak break — define this however your streak logic works, but keep it server-computed) and recompute their leaderboard standing.

## Score computation (shared logic, used by both flows)

```js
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
```

Extract this into a shared utility (`server/src/services/scoring.js`) so both the teacher-led and peer-to-peer submit handlers call the exact same logic — don't duplicate it.

## Anti-cheat integration point

The blur-detection hook (full spec in doc 09) runs client-side for the entire duration a student is on the quiz-taking page, for both flow types. Each blur event increments a local counter; that counter is sent along with the final submission as `blurEventCount`. If the counter crosses a threshold (e.g. 3) **during** the quiz, the client auto-submits immediately with whatever answers exist so far and sets `autoSubmitted: true` — this is a client-side trigger, but the server still independently records `blurEventCount` and sets `flaggedForCheating: true` if it's above the threshold, so a tampered client can't quietly suppress the flag.
