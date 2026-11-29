# EduPulse — Implementation Status

**Audited:** 26 Nov 2026 · **Commit:** `6c99ae0` (branch `main`) · **Audited against:** `architecture/11-implementation-roadmap.md` and docs 01–10

## How to read this

| Mark | Meaning |
|---|---|
| ✅ | Code exists and matches the spec when read |
| 🟡 | Code exists but is incomplete or has a bug (described in the row) |
| ❌ | Not built |

**Important:** I checked every item by **reading the code**, not by running it. No part of the app has been run end to end yet, there are no automated tests, and every "Checkpoint" in the roadmap is still **unverified**. A ✅ means "the code is there and looks right", not "it was tested and it works".

---

## Summary

| Phase | Backend | Frontend | Overall |
|---|---|---|---|
| 0 — Scaffolding | ✅ | 🟡 no shadcn/ui | 🟡 |
| 1 — Auth & RBAC | ✅ | ✅ | ✅ (no tests) |
| 2 — Courses, Lectures, Attendance | ✅ | 🟡 student check-in broken, no enrol UI | 🟡 |
| 3 — AI quiz generation | 🟡 PDF broken, YouTube likely broken | ❌ no UI at all | 🟡 |
| 4 — Quiz engine | 🟡 no end-quiz, missing checks | 🟡 no create / go-live / share UI | 🟡 |
| 5 — Realtime & anti-cheat | ✅ | 🟡 live monitor unreachable | 🟡 |
| 6 — Marketplace & payments | 🟡 no products / seed | ✅ | 🟡 |
| 7 — Chatbot | ✅ | ✅ | ✅ (untested) |
| 8 — Leaderboard & gamification | 🟡 streak wrong, study minutes never set | 🟡 course filter does nothing | 🟡 |
| 9 — Polish & hardening | 🟡 rate limits only | 🟡 | ❌ mostly not started |

**In short:** most of the backend is written. The biggest gaps are (1) **no screen to create, generate, go live with, or share a quiz** (the project's main feature), (2) a few features that are broken (PDF generation, student attendance check-in, likely YouTube), and (3) security checks on who can access what.

---

## 🚨 Fix before anything else

- [ ] **Leaked database password.** `server/.env.example` contains a real MongoDB Atlas username and password, and the repo is public. Change the password in Atlas, then put a placeholder back in the file (`mongodb://localhost:27017/edupulse` as in doc 10). Removing it from the file alone does not help, because it stays in git history.
  - 28 Nov 2026: placeholder is back in `server/.env.example` (branch `step-0-setup`). **Still open:** the old password is in git history (commit `da10cde`); changing it in Atlas is not verified.

---

## Phase 0 — Scaffolding

| Item | Status | Evidence / notes |
|---|---|---|
| Monorepo layout (client / server / ai-engine) | ✅ | Matches doc 01 |
| Client: Vite + React + Tailwind | ✅ | `client/vite.config.js`, `client/src/index.css` |
| Client: shadcn/ui | ❌ | Not installed; pages use plain Tailwind. `lucide-react` is installed but not used anywhere |
| Client: routing shell with every route from doc 08 | ✅ | `client/src/App.jsx` has all 13 routes |
| Server: Express + Mongoose + `GET /api/health` | ✅ | `server/src/app.js`, `server/src/config/db.js`. **Verified 28 Nov 2026:** boots, connects to Atlas, `/api/health` → `{"status":"ok"}` |
| Server: standard error shape middleware | ✅ | `server/src/middleware/errorHandler.js` |
| AI engine: FastAPI + `GET /health` | ✅ | `ai-engine/app/main.py`. **Verified 28 Nov 2026:** Python 3.12 venv, `/health` → `{"status":"ok"}` |
| `requirements.txt` | ✅ | `ai-engine/requirements.txt`. **Verified 28 Nov 2026:** installs cleanly on Python 3.12 |
| `.env.example` for all three services | ✅ | All three hold placeholders only (28 Nov 2026). Default model changed to `gemini-3.8-flash` in `ai-engine/.env.example` and `core/config.py`. Docs 05 and 10 still say `gemini-2.5-flash` |
| Client dev server + production build | ✅ | **Verified 28 Nov 2026:** `npm run dev` serves on 5173, `npm run build` succeeds |
| Seed script (demo users, course, lectures, quiz, products) | ✅ | `server/src/scripts/seed.js`, `npm run seed`. **Verified 28 Nov 2026:** first run created 11 items, second run reported all 11 "already existed" |
| Root `concurrently` dev script | 🟡 | `package.json`: the AI engine command uses `.\venv\Scripts\...`, so it only works on Windows |
| README / setup guide | ✅ | `README.md` (28 Nov 2026): prerequisites, PowerShell setup, `.env` guide, seed, run, demo accounts, troubleshooting. Root `npm run dev` itself was not tested; the three services were started separately |

## Phase 1 — Auth & RBAC

| Item | Status | Evidence / notes |
|---|---|---|
| All Mongoose models from doc 02 | ✅ | `server/src/models/` (10 models, fields and indexes match) |
| register / login / refresh / logout / me | ✅ | `server/src/controllers/authController.js` (bcrypt cost 12, hashed refresh token, rotation, httpOnly cookie) |
| Password rule (8+ chars, letter + number) | ✅ | `authController.js` → `register` |
| `requireAuth` / `requireRole` middleware | ✅ | `server/src/middleware/auth.js`, `rbac.js` |
| …unit-tested | ❌ | No tests in the repo |
| FastAPI `verify_token` | ✅ | `ai-engine/app/core/auth.py` |
| …tested with a real server-issued token | ✅ | **Verified 28 Nov 2026:** teacher access token from `/api/auth/login` accepted by `POST :8000/generate/prompt` |
| Client `AuthContext`, login / register pages | ✅ | `client/src/context/AuthContext.jsx`, `pages/Login.jsx`, `pages/Register.jsx` |
| Silent refresh on page load | ✅ | `AuthContext.jsx` `useEffect` |
| 401 → refresh → retry once | ✅ | `client/src/lib/api.js` → `apiFetch` |
| Role-based dashboard | ✅ | `pages/Dashboard.jsx` |
| **Checkpoint** (register → dashboard → refresh page → logout) | ⬜ unverified | |

Notes: access and refresh tokens are signed with the same `JWT_SECRET` (the spec allows this). Refresh tokens carry no `type` claim, so a refresh token would also be accepted as an access token. Low priority.

## Phase 2 — Core LMS (Courses, Lectures, Attendance)

| Item | Status | Evidence / notes |
|---|---|---|
| Course CRUD | 🟡 | `courseController.js`. `updateCourse` copies the whole request body (`Object.assign(course, req.body)`), so a teacher could change `teacherId` or `enrolledStudents` |
| Roster endpoint | ✅ | `GET /courses/:id/roster` — **but no UI uses it** |
| Enrol endpoint | ✅ | `POST /courses/:id/enroll` — **but no UI uses it**, and students have no way to browse courses. Right now a student can only get into a course by buying a marketplace product |
| `GET /courses/:id` and lectures list restricted to owner / enrolled | ❌ | Any logged-in user can read any course and its lectures (doc 04 says "enrolled or owner") |
| Lecture CRUD, all 4 types | 🟡 | `lectureController.js`. `updateLecture` has the same whole-body copy problem. UI can **add** lectures (`CourseDetail.jsx`) but not edit or delete them |
| Attendance: open session (4-digit code + expiry) | ✅ | `attendanceController.js` → `openAttendance` |
| Attendance: check-in with expiry + geofence check | ✅ | `checkIn` (haversine distance). Does **not** check that the student is enrolled |
| Geofence UI | ❌ | Backend supports it; teacher page always sends no geofence, student page never sends location |
| Attendance history (`GET /courses/:id/attendance`) | 🟡 | Endpoint exists, no UI |
| `TeacherDashboard`, `StudentDashboard`, course detail | ✅ | `client/src/components/`, `pages/CourseDetail.jsx` |
| Teacher attendance screen (code + countdown + live count) | ✅ | `pages/AttendancePage.jsx` |
| **Student check-in screen** | 🟡 **broken** | `AttendancePage.jsx` posts to `/attendance/<courseId>/checkin`, but the server expects the **attendance session id**, so it always returns "Session not found". The student has no way to get the session id |
| **Checkpoint** | ⬜ unverified (will fail because of the check-in bug) | |

## Phase 3 — AI Engine (Gemini quiz generation)

| Item | Status | Evidence / notes |
|---|---|---|
| PDF text extraction | 🟡 | `services/pdf_parser.py` uses pdfplumber. The `pypdf` fallback from doc 05 is not implemented (minor) |
| URL extraction | ✅ | `services/url_scraper.py` |
| YouTube extraction | 🟡 **likely broken** | `services/youtube_transcript.py` calls `YouTubeTranscriptApi.get_transcript(...)`. As far as I know, that method was removed in `youtube-transcript-api` 1.2.0, and `requirements.txt` requires `>=1.2.4`. Run it once to confirm; the fix is `YouTubeTranscriptApi().fetch(video_id)` |
| Prompt input | 🟡 | **Verified 28 Nov 2026:** `POST :8000/generate/prompt` `{"prompt":"binary numbers","difficulty":"easy","num_questions":3}` → 200 with 3 questions (`gemini-3.8-flash`, ~80 s). The first attempt returned 503 and the retry passed. **Bug:** `build_prompt` tells Gemini to use "only the material below", so a short topic prompt produces questions about the text itself ("What subject is explicitly mentioned in the provided material?") instead of about the topic |
| AI engine error reporting | 🟡 | The routers in `routers/quiz_generation.py` catch every exception and return a generic 503 without logging it, so Gemini quota, key or model errors can't be seen in the logs |
| Chunking (map-reduce) only above the threshold | ✅ | `services/chunker.py` + `gemini_client.py` |
| Gemini structured output + Pydantic validation + one retry | ✅ | `services/gemini_client.py`, `schemas/quiz.py` |
| 503 on Gemini failure | ✅ | `routers/quiz_generation.py` |
| Server `POST /quizzes/generate` → AI engine → save `Quiz` | 🟡 | `quizController.js` → `generateQuizFromAI`. Works for url / youtube / prompt |
| …**PDF source** | ❌ **broken** | The server receives the file (`req.file`, multer) but `services/aiEngineClient.js` only sends JSON and never forwards the file. The AI engine's `/generate/pdf` expects multipart → request fails |
| Input validation on `/quizzes/generate` | ❌ | No check of `sourceType` or the matching field. AI-engine errors come back as a generic 500 |
| Client UI to generate a quiz | ❌ | **No page calls `/quizzes/generate`** |
| **Checkpoint** (all 4 sources + a huge PDF) | ⬜ unverified | Also needs a real `GEMINI_API_KEY` |

## Phase 4 — Quiz engine (teacher-led + peer-to-peer)

| Item | Status | Evidence / notes |
|---|---|---|
| Unique 6-digit access code for teacher-led quizzes | ✅ | `quizController.js` → `uniqueAccessCode` |
| Manual quiz creation endpoint | ✅ | `POST /quizzes` (no UI) |
| Join by code | 🟡 | `joinQuiz` works but does not check course enrolment (doc 06 step 4) |
| Share by email (peer-to-peer) | 🟡 | `shareQuiz` + `services/email.js`. Needs SMTP settings. **No UI** |
| `GET /quizzes/:id` hides answers from students who haven't submitted | 🟡 | Answers are hidden from students, but **any** teacher can read **any** quiz with answers, and anyone can read any quiz without being enrolled or invited |
| Server-side scoring (`services/scoring.js`) | 🟡 | Shared utility as specified. A quiz with 0 questions divides by zero |
| Submit endpoint | 🟡 | Doesn't check the quiz is live or that the student may take it. A second submission is blocked by the unique index, but the student sees a raw 500 database error instead of a clear message |
| Gradebook auto-sync respecting manual override | 🟡 | Skips correctly when an override exists, but **returns no flag** to the teacher ("manual override exists, auto-score not applied" — doc 06 step 8) |
| Peer-to-peer quizzes: no gradebook write | ✅ | Only writes when `mode === 'teacher-led' && courseId` |
| Go live | 🟡 | `POST /quizzes/:id/go-live` exists. **No UI button** |
| End live quiz / auto-close | ❌ | No endpoint, no auto-close. Once live, a quiz stays live forever |
| Quiz mode from request body | 🟡 | `mode: mode \|\| quizMode` lets a student create a "teacher-led" quiz with no access code |
| Teacher view of quiz results | 🟡 | `GET /quizzes/:id/results` exists, no UI |
| Client `QuizTaker` | ✅ | `pages/QuizTaker.jsx` (one question at a time) |
| Client join-by-code page | ✅ | `pages/QuizJoin.jsx` |
| Client share-by-email UI | ❌ | |
| **Checkpoint** (both flows end to end) | ⬜ unverified, **cannot pass yet**: there is no UI to create or go live with a quiz | |

## Phase 5 — Realtime & anti-cheat

| Item | Status | Evidence / notes |
|---|---|---|
| Socket.io with JWT handshake | ✅ | `server/src/sockets/index.js` |
| Rooms `quiz:<id>` / `attendance:<id>` | 🟡 | Exist, but **anyone logged in can join any room** (no ownership check), so a student could listen to another class's events |
| Events `submission-update`, `student-flagged`, `checkin-update` | ✅ | Emitted in `quizController.js` and `attendanceController.js` |
| `useBlurDetection` hook in `QuizTaker` | ✅ | `client/src/hooks/useBlurDetection.js` |
| Warning toast + auto-submit modal at 3 blurs | ✅ | `QuizTaker.jsx` |
| Server sets `flaggedForCheating` itself | ✅ | `submitQuiz`, threshold 3 |
| `LiveQuizMonitor` page | 🟡 | `pages/LiveQuizMonitor.jsx` works in code, but **nothing links to it** and events are only sent while `isLive` is true, which can't be set from the UI. Flagged students show as raw IDs, not names |
| Live attendance tracker | ✅ | `AttendancePage.jsx` (teacher side) |
| Socket after token expiry | 🟡 | The socket is created with the access token at login. If it disconnects after 15 min, the reconnect uses the expired token and fails |
| **Checkpoint** (3 tab switches → auto-submit → flag on monitor) | ⬜ unverified, cannot pass until go-live exists in the UI | |

## Phase 6 — Marketplace & payments

| Item | Status | Evidence / notes |
|---|---|---|
| Product list / detail endpoints | ✅ | `marketplaceController.js` |
| Product create / seed script | 🟡 | Seed script adds 3 demo products (textbook, digital guide, course access), 28 Nov 2026. Still no create endpoint |
| Checkout session + pending ledger row | ✅ | `services/stripe.js` |
| Webhook with signature check + idempotency | ✅ | `paymentController.js` → `handleWebhook`; raw body set up in `app.js` |
| Grants book / course access on webhook only | ✅ | |
| `Marketplace`, `ProductCard`, success (polling), cancelled pages | ✅ | `pages/Marketplace*.jsx` |
| Test with a signed fake event (`generateTestHeaderString`) | ❌ | |
| Delivery of purchased textbooks / digital guides | ❌ | No file or download exists; a purchase only records it in `purchasedBooks`. Needs a protected download for buyers (29 Nov 2026) |
| **Checkpoint** | ⬜ unverified, needs Stripe test keys + products | |

Minor: `/marketplace` is public, but "Buy Now" needs a login. A logged-out user just gets an error popup.

## Phase 7 — Chatbot companion

| Item | Status | Evidence / notes |
|---|---|---|
| `/chat` SSE streaming endpoint | ✅ | `ai-engine/app/routers/chatbot.py` |
| Fixed system prompt + `isActiveTest` rule | ✅ | |
| `FloatingChatbot` at app root, context from route | ✅ | `client/src/components/FloatingChatbot.jsx` |
| **Checkpoint** (helpful outside quiz, refuses answers inside) | ⬜ unverified, needs a real Gemini key | |

Notes: each message is sent without the earlier conversation, so the bot has no memory of the chat. Errors that happen mid-stream aren't caught. The Gemini call inside the stream is blocking. AI engine CORS allows any origin (`allow_origins=["*"]`).

## Phase 8 — Leaderboard & gamification

| Item | Status | Evidence / notes |
|---|---|---|
| `GET /leaderboard` aggregation | 🟡 | `leaderboardController.js`. Works, but runs one extra database query per user (N+1) |
| Course-scoped leaderboard | 🟡 | Backend supports `?scope=course&courseId=`, but `pages/Leaderboard.jsx` never sends `courseId`, so "Course" shows the same as "Global" |
| Streak logic | ❌ **wrong** | `submitQuiz` adds +1 on **every** submission. It should go up once per day and reset after a missed day |
| `totalStudyMinutes` updates | ❌ | Never updated anywhere; always 0 |
| `Leaderboard` page with global / course toggle | 🟡 | See course-scope note above |

## Phase 9 — Polish & hardening

| Item | Status | Evidence / notes |
|---|---|---|
| Rate limit on auth routes | ✅ | `middleware/rateLimiter.js` (20 per 15 min) |
| Rate limit on AI generation | ✅ | 10 per hour |
| Input validation on every route | ❌ | `express-validator` is installed but not used anywhere |
| Loading / error states on every page | 🟡 | Most pages have them. `LiveQuizMonitor` has no error handling |
| Final full-system pass | ❌ | |

---

## Missing screens (not in the roadmap list, but needed for a usable demo)

- [ ] Quiz creation page (AI generate + manual), with go-live, end and share
- [ ] Teacher: quiz list per course, and quiz results page
- [ ] Student: browse and enrol in courses
- [ ] Student: "My grades" page (`GET /courses/:id/gradebook/me` exists, no UI)
- [ ] Teacher: course roster and attendance history
- [ ] Lecture edit / delete

## Security issues to fix (grouped)

1. Leaked MongoDB credentials (top of file).
2. **Missing ownership / access checks:**
   - `PATCH /gradebook/:id`: any teacher can change any grade.
   - `GET /quizzes/:id`, `GET /courses/:id`, lectures list: no enrolment check.
   - Join quiz and attendance check-in: no enrolment check.
   - Socket rooms: anyone can join.
3. **Whole-body updates** on course and lecture `PATCH`.
4. **No input validation** on any route.
5. AI engine CORS `*`.

## What's needed to run the project locally

- `server/.env`: `MONGODB_URI` (after the password change), `JWT_SECRET`
- `ai-engine/.env`: the **same** `JWT_SECRET`, plus a real `GEMINI_API_KEY`
- `client/.env`: copy of `client/.env.example`
- Optional: Stripe test keys + Stripe CLI (marketplace), SMTP settings (quiz sharing)

## Suggested order of work

1. Fix the leaked credentials; get all three services running; add a seed script (users, a course, products) and a README.
2. Fix PDF generation, YouTube extraction and student check-in.
3. Build the quiz creation flow (generate → preview → go live → end → share) and link the live monitor.
4. Security pass (the list above) and the streak logic.
5. Missing screens (enrolment, my grades, results, roster).
6. Walk through every roadmap checkpoint end to end and tick them off in this file.
