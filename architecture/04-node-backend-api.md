# 04 — Node Backend API (Express)

All routes are prefixed `/api`. `Auth` column: 🔓 public, 🔐 any logged-in user, 🔐T Teacher only, 🔐S Student only.

## Auth

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| POST | `/auth/register` | 🔓 | `{ name, email, password, role }` | `{ accessToken, user }` |
| POST | `/auth/login` | 🔓 | `{ email, password }` | `{ accessToken, user }` |
| POST | `/auth/refresh` | 🔓 (cookie) | — | `{ accessToken }` |
| POST | `/auth/logout` | 🔐 | — | `{ success: true }` |
| GET | `/auth/me` | 🔐 | — | `{ user }` |

## Courses

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| POST | `/courses` | 🔐T | `{ title, description }` | `{ course }` |
| GET | `/courses` | 🔐 | — (Teacher sees own, Student sees enrolled) | `{ courses: [] }` |
| GET | `/courses/:id` | 🔐 | — | `{ course }` |
| PATCH | `/courses/:id` | 🔐T (owner) | `{ title?, description? }` | `{ course }` |
| DELETE | `/courses/:id` | 🔐T (owner) | — | `{ success: true }` |
| POST | `/courses/:id/enroll` | 🔐S | `{ }` | `{ success: true }` — direct enroll, or via marketplace purchase |
| GET | `/courses/:id/roster` | 🔐T (owner) | — | `{ students: [] }` |

## Lectures

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| POST | `/courses/:courseId/lectures` | 🔐T (owner) | `{ title, type, contentUrl?, richTextBody?, order }` | `{ lecture }` |
| GET | `/courses/:courseId/lectures` | 🔐 (enrolled or owner) | — | `{ lectures: [] }` |
| PATCH | `/lectures/:id` | 🔐T (owner) | partial fields | `{ lecture }` |
| DELETE | `/lectures/:id` | 🔐T (owner) | — | `{ success: true }` |

## Attendance

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| POST | `/courses/:courseId/attendance/open` | 🔐T (owner) | `{ durationMinutes, geoFence? }` | `{ attendance }` — generates 4-digit `sessionCode`, sets `sessionExpiresAt` |
| POST | `/attendance/:id/checkin` | 🔐S | `{ sessionCode, lat?, lng? }` | `{ success: true }` — server validates code + expiry + geofence if enabled |
| GET | `/courses/:courseId/attendance` | 🔐T (owner) | — | `{ records: [] }` |
| GET | `/courses/:courseId/attendance/:id/live` | 🔐T (owner) | — | WebSocket upgrade — see doc 09 |

## Quizzes

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| POST | `/quizzes/generate` | 🔐 | `{ sourceType, courseId?, pdfFile? / url? / youtubeUrl? / prompt, difficulty, numQuestions }` | `{ quiz }` — server calls `ai-engine`, persists result |
| POST | `/quizzes/assistant` | 🔐 | `{ topic, numQuestions, difficulty? }` | `{ quiz }` — chat skill uses the normal AI generation and persistence flow |
| POST | `/quizzes` | 🔐T | full quiz body (manual creation, no AI) | `{ quiz }` |
| GET | `/quizzes/:id` | 🔐 (creator, enrolled student, or via accessCode) | — | `{ quiz }` (strip `correctOptionIndex` for students before quiz is submitted) |
| POST | `/quizzes/join` | 🔐S | `{ accessCode }` | `{ quizId }` |
| POST | `/quizzes/:id/share` | 🔐 (creator) | `{ emails: [] }` | `{ success: true }` — peer-to-peer, sends email with deep link |
| POST | `/quizzes/:id/submit` | 🔐S | `{ answers: [{ questionIndex, selectedOptionIndex }], blurEventCount }` | `{ score, submission }` — server computes score, never trusts a client-sent score |
| GET | `/quizzes/:id/results` | 🔐T (owner) | — | `{ submissions: [] }` |
| POST | `/quizzes/:id/go-live` | 🔐T (owner) | — | sets `isLive: true`, opens WebSocket room |

## Gradebook

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| GET | `/courses/:courseId/gradebook` | 🔐T (owner) | — | `{ entries: [] }` |
| GET | `/courses/:courseId/gradebook/me` | 🔐S | — | `{ entries: [] }` |
| PATCH | `/gradebook/:id` | 🔐T (owner) | `{ score }` | `{ entry }` — sets `source: 'manual-override'`, `overriddenBy: req.user.sub` |

## Marketplace & Payments

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| GET | `/marketplace/products` | 🔓 | query: `?type=&search=` | `{ products: [] }` |
| GET | `/marketplace/products/:id` | 🔓 | — | `{ product }` |
| POST | `/payments/checkout-session` | 🔐 | `{ productId }` | `{ checkoutUrl }` — creates Stripe Checkout Session, see doc 07 |
| POST | `/payments/webhook` | 🔓 (Stripe-signed) | raw Stripe event | `{ received: true }` — see doc 07 for signature verification |
| GET | `/payments/my-purchases` | 🔐 | — | `{ purchases: [] }` |

## Leaderboard

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| GET | `/leaderboard` | 🔐 | query: `?scope=global\|course&courseId=` | `{ entries: [{ user, totalScore, streak, studyMinutes, rank }] }` |

## Chat threads

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| GET | `/ai/threads` | 🔐 | — | `{ threads: [{ _id, title, createdAt, updatedAt }] }` |
| POST | `/ai/threads` | 🔐 | `{ message, attachmentNames? }` | `{ thread }` — creates a thread with its first user message |
| GET | `/ai/threads/:threadId` | 🔐 (owner) | — | `{ thread }` — saved messages, sources, and quiz cards |
| POST | `/ai/threads/:threadId/messages` | 🔐 (owner) | `{ role, text, attachmentNames?, sources?, warnings?, quizCreated? }` | `{ thread }` |

## Chatbot proxy and skills

The client sends chat requests through the authenticated Node API, which forwards the user's provider credentials to `ai-engine`. When a task skill needs to change EduPulse data, the AI engine calls a server action with the user's JWT. The server rechecks authorization and owns all persistence.

## Standard error shape

Every error response across every route uses the same shape, handled by a single Express error-handling middleware:

```json
{ "error": "Human-readable message", "code": "OPTIONAL_MACHINE_CODE" }
```

Use this consistently — it lets the client write one generic error handler instead of parsing different error shapes per route.
