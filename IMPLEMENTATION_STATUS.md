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
| 0 — Scaffolding | ✅ | 🟡 no shadcn/ui (lucide-react icons now used) | 🟡 |
| 1 — Auth & RBAC | ✅ | ✅ | ✅ (no tests) |
| 2 — Courses, Lectures, Attendance | ✅ | 🟡 catalogue, roster, attendance history, lecture edit/delete and geofence built 7 Dec 2026, not browser-tested | 🟡 |
| 3 — AI quiz generation | ✅ all 4 sources verified 29 Nov 2026 (model fallback chain) | 🟡 create page built 2 Dec 2026, not browser-tested | 🟡 |
| 4 — Quiz engine | ✅ end-quiz and access checks added 30 Nov 2026; lists, results, share 2 Dec 2026 | 🟡 create / manage / results / lists built 2 Dec 2026, not browser-tested | 🟡 |
| 5 — Realtime & anti-cheat | ✅ | 🟡 live monitor linked from Manage, shows names (2 Dec 2026), not browser-tested | 🟡 |
| 6 — Marketplace & payments | ✅ demo payments + downloads verified 7 Dec 2026 (real Stripe still untested) | 🟡 demo checkout / purchases pages not browser-tested | 🟡 |
| 7 — Chatbot | ✅ history verified 7 Dec 2026 | 🟡 history + error messages built, not browser-tested | 🟡 |
| 8 — Leaderboard & gamification | ✅ streak (30 Nov), study minutes and course scope (7 Dec 2026) | 🟡 course dropdown built, not browser-tested | 🟡 |
| 9 — Polish & hardening | 🟡 security pass done 4 Dec 2026 (access checks, validation, sockets, SSRF, JWT types, helmet) | 🟡 | 🟡 |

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
| Client: shadcn/ui | ❌ | Not installed; pages use plain Tailwind. `lucide-react` icons are used on the new quiz pages (2 Dec 2026). Shared bits (nav, loading/empty/error states, copy button) live in `components/ui.jsx` |
| Client: routing shell with every route from doc 08 | ✅ | `client/src/App.jsx` has all 13 routes |
| Server: Express + Mongoose + `GET /api/health` | ✅ | `server/src/app.js`, `server/src/config/db.js`. **Verified 28 Nov 2026:** boots, connects to Atlas, `/api/health` → `{"status":"ok"}` |
| Server: standard error shape middleware | ✅ | `server/src/middleware/errorHandler.js` |
| AI engine: FastAPI + `GET /health` | ✅ | `ai-engine/app/main.py`. **Verified 28 Nov 2026:** Python 3.12 venv, `/health` → `{"status":"ok"}` |
| `requirements.txt` | ✅ | `ai-engine/requirements.txt`. **Verified 28 Nov 2026:** installs cleanly on Python 3.12 |
| `.env.example` for all three services | ✅ | All three hold placeholders only (28 Nov 2026). `ai-engine/.env.example` has the model fallback chain (30 Nov 2026: `GEMINI_MODELS=gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3.5-flash`) plus the thinking, timeout, cooldown, concurrency and chunk settings; `server/.env.example` has `AI_ENGINE_TIMEOUT_MS`. Docs 05 and 10 still describe a single `gemini-2.5-flash`. That model now returns 404 "no longer available to new users" for our key |
| Client dev server + production build | ✅ | **Verified 28 Nov 2026:** `npm run dev` serves on 5173, `npm run build` succeeds |
| Seed script (demo users, courses, lectures, quiz, products) | ✅ | `server/src/scripts/seed.js`, `npm run seed`. Since 7 Dec 2026 it also creates the free course "Web Development Basics" (2 lectures, nobody enrolled) and attaches sample PDFs to the textbook and study guide (`server/storage/products/`, attached only when a product has no file yet). **Verified 7 Dec 2026:** the run that added them reported the new course and lectures as created and "sample file attached"; the next two runs reported all 14 items "already existed"; with `NODE_ENV=production` it still refuses (exit 1) |
| Root `concurrently` dev script | 🟡 | `package.json`: the AI engine command uses `.\venv\Scripts\...`, so it only works on Windows |
| README / setup guide | ✅ | `README.md` (28 Nov 2026): prerequisites, PowerShell setup, `.env` guide, seed, run, demo accounts, troubleshooting. Root `npm run dev` itself was not tested; the three services were started separately |

## Phase 1 — Auth & RBAC

| Item | Status | Evidence / notes |
|---|---|---|
| All Mongoose models from doc 02 | ✅ | `server/src/models/` (10 models, fields and indexes match) |
| register / login / refresh / logout / me | ✅ | `server/src/controllers/authController.js` (bcrypt cost 12, hashed refresh token, rotation, httpOnly cookie) |
| Password rule (8+ chars, letter + number) | ✅ | `authController.js` → `register` |
| `requireAuth` / `requireRole` middleware | ✅ | `server/src/middleware/auth.js`, `rbac.js`. Since 4 Dec 2026 tokens carry `type: access/refresh`; `requireAuth` and the socket handshake accept only access tokens (HS256), and `/auth/refresh` only refresh tokens. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): a refresh token as Bearer → 401 (server, AI engine, socket); an access token at /auth/refresh → 401; a normal refresh still works. Old refresh cookies without a type are rejected once, so users log in again after this update |
| …unit-tested | ❌ | No tests in the repo |
| FastAPI `verify_token` | ✅ | `ai-engine/app/core/auth.py`: requires `Bearer` and `type == "access"` (4 Dec 2026). Unit-tested (`tests/test_security.py`) and verified live |
| …tested with a real server-issued token | ✅ | **Verified 28 Nov 2026:** teacher access token from `/api/auth/login` accepted by `POST :8000/generate/prompt` |
| Client `AuthContext`, login / register pages | ✅ | `client/src/context/AuthContext.jsx`, `pages/Login.jsx`, `pages/Register.jsx` |
| Silent refresh on page load | ✅ | `AuthContext.jsx` `useEffect` |
| 401 → refresh → retry once | ✅ | `client/src/lib/api.js` → `apiFetch` |
| Role-based dashboard | ✅ | `pages/Dashboard.jsx` |
| **Checkpoint** (register → dashboard → refresh page → logout) | ⬜ unverified | |

Notes: access and refresh tokens are signed with the same `JWT_SECRET` (the spec allows this). Since 4 Dec 2026 they carry a `type` claim, so one can no longer be used as the other.

## Phase 2 — Core LMS (Courses, Lectures, Attendance)

| Item | Status | Evidence / notes |
|---|---|---|
| Course CRUD | ✅ | `courseController.js`. `updateCourse` only takes `title` and `description` (whitelist). **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): PATCH with `teacherId`, `enrolledStudents` and `lectures` changed none of them |
| Roster endpoint | ✅ | `GET /courses/:id/roster` — **but no UI uses it** |
| Enrol endpoint | ✅ | `POST /courses/:id/enroll`: direct enrolment only for courses not sold in the marketplace (403 `PURCHASE_REQUIRED` otherwise). Used by the new catalogue `/courses/browse` (`GET /courses/catalog`, students only: title, description, teacher, lecture count, isEnrolled, productId + price for sold courses). **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): catalogue flags correct for both courses, teacher → 403, free course enrol → 200, sold course → 403. Catalogue page built 7 Dec 2026, `npm run build` passes, **not clicked through in a browser yet** |
| `GET /courses/:id`, lectures list and single lecture restricted to owner / enrolled | ✅ | `courseAccess` in `services/quizAccess.js`. Students no longer receive the list of enrolled student ids. New `GET /lectures/:id` with the same rule. Unknown id → 404, invalid id → 400. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24) |
| Lecture CRUD, all 4 types | ✅ | API: owner-only, field whitelist (verified 4 Dec 2026). UI: Edit and Delete (with confirm) on the course page for the owner, page built 7 Dec 2026, `npm run build` passes, **not clicked through in a browser yet** |
| Attendance: open session (4-digit code + expiry) | ✅ | `attendanceController.js` → `openAttendance` |
| Attendance: check-in with expiry + geofence check | ✅ | `checkIn` (haversine distance) now also requires the student to be enrolled in the session's course (403). **Verified 30 Nov 2026** (script through the server): correct code → 200, wrong code → 400, not-enrolled student → 403. The geofence path was not tested |
| Geofence | ✅ | Teacher: "Students must be in the classroom" uses the browser location as the centre with a 20–1000 m radius (default 100); a clear message if location is denied. Student page sends location when required. Outside the radius → **403 `OUTSIDE_GEOFENCE`** with the distance (was 400; doc 04 doesn't specify). **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): radius 5000 → 400, ~33 m → 200, ~1 km → 403, no location → 400. The browser location prompts are page built 7 Dec 2026, `npm run build` passes, **not clicked through in a browser yet** |
| Attendance history and roster | ✅ | `GET /courses/:id/attendance` now returns per-session time, checked-in count vs enrolled (today's enrolment), the names of who checked in, and no session codes. `GET /courses/:id/roster` adds attendance % and average quiz score (from the gradebook, overrides included). **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): both match numbers recomputed from the database. Shown in the course page's Roster and Attendance tabs (owner only), page built 7 Dec 2026, `npm run build` passes, **not clicked through in a browser yet** |
| `TeacherDashboard`, `StudentDashboard`, course detail | ✅ | `client/src/components/`, `pages/CourseDetail.jsx` |
| Teacher attendance screen (code + countdown + live count) | ✅ | `pages/AttendancePage.jsx` |
| **Student check-in screen** | ✅ | New `GET /courses/:courseId/attendance/active` (Student, enrolled) returns the open session's `_id`, `sessionExpiresAt` and `geoFenceEnabled`, **never the code**; 404 when none is open. `AttendancePage.jsx` loads it, shows a countdown and checks in with the session id, asking the browser for location when the geofence is on. **Verified 30 Nov 2026** (script through the server): student1 got the session without the code and checked in; a not-enrolled student → 403. The page itself was only checked with `npm run build`, not clicked through in a browser |
| **Checkpoint** | ⬜ unverified in the UI | The check-in bug is fixed and the API flow passed on 30 Nov 2026, but nobody has clicked through it in a browser yet |

## Phase 3 — AI Engine (Gemini quiz generation)

| Item | Status | Evidence / notes |
|---|---|---|
| PDF text extraction | 🟡 | `services/pdf_parser.py` uses pdfplumber (runs in a thread; an unreadable PDF → 422 `INVALID_PDF`). The `pypdf` fallback from doc 05 is not implemented (minor) |
| URL extraction | ✅ | `services/url_scraper.py`. **Verified 29 Nov 2026:** Wikipedia "Binary number" → 5 questions. A non-http(s) URL → 422 `INVALID_URL` (tested with `file:///`). SSRF is still open, see the security list |
| YouTube extraction | ✅ | `services/youtube_transcript.py` now uses `YouTubeTranscriptApi().fetch()` (1.2.5 API), falling back to any language. A bad link → 422 `INVALID_YOUTUBE_URL`; no captions → 422 `NO_TRANSCRIPT` (both written, not tested). **Verified 29 Nov 2026:** seed lecture video → 5 questions |
| Prompt input | ✅ | Separate topic prompt (`build_topic_prompt`). **Verified 29 Nov 2026:** "binary numbers", easy, 3 → questions about binary ("What base system do binary numbers use?"), not about "the material". Time: **1040 s before** (old code, `gemini-3.8-flash`) → **24.4 s after** (3.5-flash) → **3.0 s on 30 Nov 2026** (3.5-flash-lite, all 3 questions on topic: two digits, binary 10 = 2, "bit") |
| Model fallback chain + cooldowns | ✅ | `services/gemini.py` (`ModelRouter`), used by quiz generation, chunk summaries and the chatbot. Falls through on 429 / 5xx / 404 / timeouts, raises on 400 (422 `AI_BAD_INPUT`) and 401/403 (502 `AI_CONFIG_ERROR`), cooldowns 429 → 60 s or Google's retryDelay, 5xx/timeouts → `GEMINI_OVERLOAD_COOLDOWN_SECONDS` (default raised 30 → 300 s on 30 Nov 2026, because an overloaded model cost ~20 s on every request each time a 30 s cooldown ran out), 404 → until restart. SDK retries are off (`HttpRetryOptions(attempts=1)`). **Verified 29 Nov 2026:** 16 pytest unit tests pass. A real run with a fake first model logged the 404, got 429s from 3.6-flash and 3.5-flash (quota), and 3.5-flash-lite answered |
| Thinking level | ✅ | `GEMINI_THINKING_LEVEL=minimal` for quizzes and summaries, `low` for the chat. A model that rejects a level (3.7/3.8-flash reject MINIMAL) is retried one level up automatically |
| AI engine error reporting | ✅ | Every failure is logged with model, HTTP status and Google's message (logger `edupulse.ai`), plus which model answered. Errors return `{"detail": {"error", "code"}}`: `AI_BUSY` 503, `AI_CONFIG_ERROR` 502, `AI_BAD_INPUT` 422, and the source-specific 422s. Doc 05 describes a flat `{ "error" }`, which we deliberately changed |
| Chunking (map-reduce) only above the threshold | ✅ | Summaries run concurrently, at most `GEMINI_MAX_CONCURRENCY` (3) at a time. **Threshold deliberately raised (30 Nov 2026)** from doc 05's example (~6000 tokens) to `CHUNK_TOKEN_THRESHOLD=100000` (chunk size 50 000, overlap 500). Modern Flash models accept very long inputs, and chunking at 6000 turned one quiz into up to 6 Gemini requests (slow and quota-hungry). Measured: on 29 Nov the arxiv PDF (11 116 tokens) made `chunks=3` → 4 requests, 159 s, and the Wikipedia page (15 652 tokens) made `chunks=5` → 6 requests, 133 s. **Verified 30 Nov 2026:** both now run as **1 request with no chunking**: PDF 7.9 s, Wikipedia 4.6 s. The chunking path itself was not re-run with the new threshold (no input over 100 000 tokens tested) |
| Gemini structured output + Pydantic validation + one retry | ✅ | `services/gemini_client.py`, `schemas/quiz.py`. Also checks the question count is exact; `model` was added to the response |
| Server `POST /quizzes/generate` → AI engine → save `Quiz` | ✅ | **Verified 29 Nov 2026** through the server as teacher, each quiz saved and read back. Times and answering models: (a) prompt 24.4 s, 3.5-flash; (b) url 132.9 s, 3.5-flash; (c) youtube 91.4 s, 3.5-flash; (d) pdf 159.2 s, 3.5-flash. 3.6-flash was mostly busy/timing out that day. **Re-verified 30 Nov 2026** with the Lite-first chain: (a) prompt 3.0 s, (b) url 4.6 s, (d) pdf 7.9 s, all answered by `gemini-3.5-flash-lite` on the first try (youtube not re-run). New `Quiz.aiModel` field stores the model (an addition to doc 02) |
| …**PDF source** | ✅ | `aiEngineClient.js` forwards `req.file` as multipart with built-in `FormData`/`Blob`. **Verified 29 Nov 2026** with a 2.2 MB arxiv PDF |
| Input validation on `/quizzes/generate` | ✅ | `sourceType`, the matching input, `numQuestions` 1–20 and `difficulty`. Teachers can only attach their own course. **Verified 29 Nov 2026:** pdf without a file → 400. The other validation branches are written but were not each tested |
| AI engine errors passed through by the server | ✅ | `{ error, code }` with the AI engine's status. **Verified 29 Nov 2026:** AI engine stopped → 503 `AI_ENGINE_DOWN`; `INVALID_URL` 422 passed through. Axios timeout 300 s > AI engine 240 s limit |
| Client UI to generate a quiz | 🟡 | `pages/QuizCreate.jsx` (`/quiz/create`): AI tabs for topic / web page / YouTube / PDF (.pdf, 20 MB max), difficulty, 1–20 questions, a course dropdown for teachers (required, preselected from `?courseId=`), a practice-quiz note for students, a spinner with elapsed seconds, and friendly error messages (`friendlyError` in `lib/api.js`). Teachers also get a "Write manually" builder. built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens have **not been clicked through in a browser yet**. Real AI generation through the server **Verified 2 Dec 2026** (script through the server): "photosynthesis", 3 questions, 3.4 s, 3.5-flash-lite |
| **Checkpoint** (all 4 sources + a huge PDF) | 🟡 | All 4 sources verified through the server on 29 Nov 2026. "Huge PDF" was only tested with a 15-page paper (11 116 tokens: 3 chunks under the old threshold, no chunking now); no PDF over 100 000 tokens yet |
| Gemini free tier, model chain | 🟡 | **Decision (30 Nov 2026): free tier only, no billing.** Each model has its own rate limit, so the chain adds them up, and lighter models go first because they allow more requests per minute (3.5-flash-lite 15/min vs 3.6-flash 5/min, per Google's published free-tier limits; not measured by us): `gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3.5-flash`. **Probed 30 Nov 2026:** 3.1-flash-lite answers with MINIMAL (22.3 s on a cold call), LOW (1.0 s) and budget 0. On 29 Nov, after about 12 generations, 3.6-flash and 3.5-flash returned 429 for several minutes. Quality of the Lite answers looked correct in the 30 Nov checks, but heavy class use could still hit the daily limits |

## Phase 4 — Quiz engine (teacher-led + peer-to-peer)

| Item | Status | Evidence / notes |
|---|---|---|
| Unique 6-digit access code for teacher-led quizzes | ✅ | `quizController.js` → `uniqueAccessCode` |
| Manual quiz creation endpoint | ✅ | `POST /quizzes` (no UI) |
| Join by code | ✅ | `joinQuiz` validates the 6-digit code and requires enrolment in the quiz's course. **Verified 30 Nov 2026** (script through the server): enrolled student1 → 200, not-enrolled student → 403 |
| Share by email (peer-to-peer) | ✅ | `shareQuiz` validates, lowercases and de-duplicates emails (400 on invalid), only for peer-to-peer quizzes, and always returns `shareLink`. Email is only sent when `SMTP_HOST` is set, reported as `emailSent`. **Verified 2 Dec 2026** (script through the server): invalid → 400, duplicates merged, teacher-led → 400, `emailSent: false` (SMTP not configured); the email path itself was not tested |
| `GET /quizzes/:id` access rules | ✅ | `quizAccess` in `quizController.js`: the creator and the course-owner teacher see everything; enrolled students (teacher-led) or invited emails (peer-to-peer) see the quiz without `correctOptionIndex`/`explanation` until they've submitted; everyone else → 403. **Verified 30 Nov 2026** (script through the server): student1 before submitting → no answers, after → answers; another teacher → 403. The peer-to-peer branch was not tested |
| Server-side scoring (`services/scoring.js`) | ✅ | Shared utility as specified. A quiz with 0 questions is rejected with 400 before scoring (submit and go-live) |
| Submit endpoint | ✅ | Validates `answers` (array of in-range integer `{ questionIndex, selectedOptionIndex }`, no duplicates → 400). Teacher-led: must be live (403 "This quiz is not live") and the student enrolled (403). Peer-to-peer: creator or invited email (403). A second submission → 409 "You have already submitted this quiz" (Mongo 11000). **Verified 30 Nov 2026** (script through the server): not live → 403, bad answers → 400, 4/5 correct → score 80, again → 409. The peer-to-peer branch was not tested |
| Gradebook auto-sync respecting manual override | ✅ | The submission is still recorded, the override is kept, and the response has `gradebookOverrideExists: true` (doc 06 step 8). **Verified 30 Nov 2026** (script through the server) |
| Peer-to-peer quizzes: no gradebook write | ✅ | Only writes when `mode === 'teacher-led' && courseId` |
| Go live | 🟡 | Only teacher-led quizzes with a course (400 otherwise; also 400 for 0 questions). **Verified 30 Nov 2026** (script through the server): seeded quiz → live; quiz without a course → 400. **No UI button yet** |
| End live quiz / auto-close | 🟡 | New `POST /quizzes/:id/end` (creator only): `isLive: false`, sets `endedAt`, emits `quiz-ended` to `quiz:<id>`. Submissions are accepted for 30 s after the end so auto-submits get through. "End quiz" button on `LiveQuizMonitor`; `QuizTaker` auto-submits on `quiz-ended`. **Verified 30 Nov 2026** (script through the server): isLive false, a student socket received `quiz-ended`, an auto-submit right after → 200, another teacher → 403. The two pages were only checked with `npm run build`. **No auto-close after a set time** (doc 06 step 9) |
| Quiz mode from request body | ✅ | Mode comes from the role only in `/quizzes/generate` (29 Nov 2026) and in `createQuizManual` (30 Nov 2026), which now also validates the title and the questions (text, exactly 4 options, `correctOptionIndex` 0–3) and requires owning the given course. **Verified 30 Nov 2026** (script through the server): body `mode: peer-to-peer` ignored → teacher-led; 3 options → 400; another teacher's course → 403 |
| Teacher view of quiz results | 🟡 | `GET /quizzes/:id/results` (creator or course owner, students too for their practice quizzes) returns name, email, score, flagged, tab switches, auto-submitted, submitted at, plus a summary (count, average, flagged). **Verified 2 Dec 2026** (script through the server): seeded quiz count 2 / average 60 / flagged 0 matches the database; non-creator → 403. `pages/QuizResults.jsx` built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens have **not been clicked through in a browser yet** |
| Client `QuizTaker` | ✅ | `pages/QuizTaker.jsx` (one question at a time) |
| Client join-by-code page | ✅ | `pages/QuizJoin.jsx` |
| Client share-by-email UI | 🟡 | On `/quiz/:id/manage` for practice quizzes: emails box, share link with a copy button, and "email sent / not sent". built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens have **not been clicked through in a browser yet** |
| Quiz lists (`/quizzes/mine`, `/quizzes/shared-with-me`, `/courses/:id/quizzes`) | ✅ | **Verified 2 Dec 2026** (script through the server): the teacher's list has course title, counts and code; student2 sees student1's shared quiz and then their score, the teacher doesn't; the course list shows the code to the owner, never to students (title, live, own score only); non-enrolled → 403. Peer-to-peer take/submit: invited student2 → 100, a third user → 403 |
| ~~Known UI glitch~~ | ✅ | False alarm (corrected 7 Dec 2026): the Join Quiz back arrow is a correct "←" (U+2190); the page is served as UTF-8 and the built bundle contains the right character. It only looked garbled because the file was read as ANSI in PowerShell. A scan of every client, server and AI engine source file found no mis-encoded characters |
| **Checkpoint** (both flows end to end) | ⬜ unverified in the UI | All screens now exist (2 Dec 2026). Both flows pass through the API; the manual browser checklist from Step 2 is still to do |

## Phase 5 — Realtime & anti-cheat

| Item | Status | Evidence / notes |
|---|---|---|
| Socket.io with JWT handshake | ✅ | `server/src/sockets/index.js` |
| Rooms `quiz:<id>` / `attendance:<id>` | ✅ | Every join is checked (`sockets/index.js`, 4 Dec 2026): `join-quiz-room` uses the same rule as GET /quizzes/:id (creator, course owner, enrolled students, invited emails); `join-attendance-room` is for the course owner only; `join-quiz-monitor` for the creator or course owner. Denied joins get `{ ok: false }`. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): the outsider was refused both rooms and got no events, student1 got `quiz-ended`, student1 was refused the attendance room |
| Events `submission-update`, `student-flagged`, `checkin-update` | ✅ | Emitted in `quizController.js` and `attendanceController.js` |
| `useBlurDetection` hook in `QuizTaker` | ✅ | `client/src/hooks/useBlurDetection.js` |
| Warning toast + auto-submit modal at 3 blurs | ✅ | `QuizTaker.jsx` |
| Server sets `flaggedForCheating` itself | ✅ | `submitQuiz`, threshold 3 |
| `LiveQuizMonitor` page | 🟡 | Linked from the Manage page. Shows the access code with a copy button, student **names**, a live list of submissions (name + score), flagged students and an "End quiz" button; loads earlier submissions from `/results`. built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens have **not been clicked through in a browser yet**. The name and score in `submission-update` **Verified 2 Dec 2026** (script through the server) |
| Live attendance tracker | ✅ | `AttendancePage.jsx` (teacher side) |
| Socket after token expiry | 🟡 | The socket is created with the access token at login. If it disconnects after 15 min, the reconnect uses the expired token and fails |
| **Checkpoint** (3 tab switches → auto-submit → flag on monitor) | ⬜ unverified | Go-live now exists in the UI (2 Dec 2026), so this can be tested in a browser |

## Phase 6 — Marketplace & payments

| Item | Status | Evidence / notes |
|---|---|---|
| Product list / detail endpoints | ✅ | `marketplaceController.js` |
| Product create / seed script | 🟡 | Seed script adds 3 demo products; the textbook and guide have sample PDFs (7 Dec 2026). New optional `Product.downloadFile` (file name, `select: false`, never sent to clients; an addition to doc 02). Still no create endpoint |
| Checkout session + pending ledger row | ✅ | `services/stripe.js` |
| Webhook with signature check + idempotency | ✅ | `paymentController.js` → `handleWebhook`; raw body set up in `app.js` |
| Grants book / course access on webhook only | ✅ | |
| `Marketplace`, `ProductCard`, success (polling), cancelled pages | ✅ | `pages/Marketplace*.jsx`. "Buy Now" now shows friendly errors inline and sends logged-out users to the login page (7 Dec 2026). The marketplace links to "My purchases" |
| Test with a signed fake event (`generateTestHeaderString`) | ❌ | |
| Delivery of purchased textbooks / digital guides | ✅ | `GET /marketplace/products/:id/download` streams the file only to users with a completed purchase (403 `NOT_PURCHASED`, 404 if no file); files sit in `server/storage/products/`, which is not served statically. "My purchases" (`/purchases`) lists bought books/guides with Download and course access with "Open course". **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): the buyer got the byte-identical PDF, non-buyer 403, logged out 401, product without a file 404, `/storage/...` URL 404. Purchases page page built 7 Dec 2026, `npm run build` passes, **not clicked through in a browser yet** |
| **Checkpoint** | 🟡 | **Demo payment mode** (7 Dec 2026): without a real `STRIPE_SECRET_KEY` and outside production, checkout creates the same pending ledger row and sends the buyer to `/marketplace/demo-checkout/:sessionId` ("Demo payment — no real money is charged"); Pay runs the same `fulfilPurchase` as the Stripe webhook (`services/fulfilment.js`). Only the buyer can view or complete their session. **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): course access granted, ledger completed, a second complete changes nothing, another user → 403; with `NODE_ENV=production` checkout → 503 `PAYMENTS_NOT_CONFIGURED` and the demo routes → 404. **The real Stripe flow was not tested** (no test keys); the webhook now calls the shared fulfilment function |

Minor: `/marketplace` is public; since 7 Dec 2026 "Buy Now" sends a logged-out user to the login page instead of an error popup.

## Phase 7 — Chatbot companion

| Item | Status | Evidence / notes |
|---|---|---|
| `/chat` SSE streaming endpoint | ✅ | `ai-engine/app/routers/chatbot.py`, now using the async client and the fallback chain (fallback only before the first chunk). A mid-stream failure sends `data: {"error", "code": "AI_STREAM_FAILED"}` then `[DONE]`. **Verified 29 Nov 2026:** `POST :8000/chat` as student1 → 10 streamed text events, `[DONE]`, first text after 28 s (3.6-flash). The mid-stream error path is not tested |
| Fixed system prompt + `isActiveTest` rule | ✅ | |
| `FloatingChatbot` at app root, context from route | ✅ | `client/src/components/FloatingChatbot.jsx` |
| **Checkpoint** (helpful outside quiz, refuses answers inside) | ⬜ unverified, needs a real Gemini key | |

Notes: since 7 Dec 2026 the client sends the last 10 messages as `history` (the AI engine validates at most 10 turns of at most 4000 characters, roles user/assistant → 422 otherwise); **verified 7 Dec 2026**: the bot answered "Zara" from an earlier turn, and 11 turns or a 4001-character turn → 422 `AI_BAD_INPUT`. The chatbot now shows stream `error` events and HTTP errors (429 `RATE_LIMITED`, `AI_BUSY`, an expired session after one silent refresh) as friendly messages (built, not browser-tested). AI engine CORS is limited to `CORS_ORIGINS` (default `http://localhost:5173`) since 4 Dec 2026.

## Phase 8 — Leaderboard & gamification

| Item | Status | Evidence / notes |
|---|---|---|
| `GET /leaderboard` aggregation | ✅ | One aggregation with `$lookup` (no query per user). User emails are no longer included (any logged-in user can read this list). The course scope now requires the owner or an enrolled student (403 otherwise). **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): rows identical to the old per-user lookup (recomputed from the DB), ranks ordered, no emails |
| Course-scoped leaderboard | ✅ | `pages/Leaderboard.jsx` has a course dropdown (the user's own courses) that sends `scope=course&courseId=`; global stays the default. **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): the free course's board showed only its one student; the intro course's totals match the database. Dropdown page built 7 Dec 2026, `npm run build` passes, **not clicked through in a browser yet** |
| Streak logic | ✅ | New `User.lastActivityDate`; `services/streak.js` `nextStreak` compares calendar days in Asia/Karachi time: same day → unchanged, previous day → +1, older or never → 1. The submit response includes `streak`. **Verified 30 Nov 2026** (script through the server): first submission → 1, last activity yesterday → 2, 3 days ago → 1. Built-in self-check covers the Karachi midnight boundary |
| `totalStudyMinutes` updates | ✅ | `QuizTaker` sends `durationSeconds` (from when the questions loaded); the server clamps it to 0–10800 s and adds the rounded minutes. The student dashboard shows streak, study minutes and quizzes taken (fresh from `/auth/me` `stats`). **Verified 7 Dec 2026** (Step 4 script through the server, 19/19): 125 s → +2, 999999 s → +180, −50 s → +0; `/auth/me` stats correct |
| `Leaderboard` page with global / course toggle | 🟡 | Course dropdown added 7 Dec 2026, not browser-tested |

## Phase 9 — Polish & hardening

| Item | Status | Evidence / notes |
|---|---|---|
| Rate limit on auth routes | ✅ | `middleware/rateLimiter.js` (20 per 15 min). The AI engine `/chat` also has a per-user limit since 4 Dec 2026 (`CHAT_RATE_LIMIT_PER_MINUTE`, default 20 → 429 `RATE_LIMITED`; verified with a limit of 2) |
| Rate limit on AI generation | ✅ | 10 per hour |
| Input validation on every route | ✅ | `middleware/validate.js` (express-validator) on every route with a body, params or query: ObjectIds, types, lengths, enums, emails, number ranges. Failures → 400 `{ error, code: "VALIDATION_ERROR", details }`. Also: `mongoose.set('sanitizeFilter', true)` (our own operators use `mongoose.trusted`), marketplace search escapes regex characters, PDF uploads must be PDFs. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): 12 different routes → 400 VALIDATION_ERROR; login with `{"email":{"$gt":""}}` → 400; the Step 1B (26/27, see note) and Step 2 (21/21) scripts still pass with sanitizeFilter on |
| Loading / error states on every page | 🟡 | Most pages have them. `LiveQuizMonitor` now shows load errors (30 Nov 2026) |
| Final full-system pass | ❌ | |

---

## Missing screens (not in the roadmap list, but needed for a usable demo)

- [x] Quiz creation page (AI generate + manual), with go-live, end and share: built 2 Dec 2026 (`/quiz/create`, `/quiz/:id/manage`), not browser-tested yet
- [x] Quiz list per course (Course page "Quizzes"), "My quizzes" (`/quizzes`, with "Shared with me" for students) and the results page: built 2 Dec 2026, not browser-tested yet
- [x] Student: browse and enrol in courses (`/courses/browse`, 7 Dec 2026, not browser-tested)
- [x] Student: "My grades" page (`/grades`: per course, quiz, score, "set by teacher" for overrides, date, course average; data verified 7 Dec 2026, page not browser-tested)
- [x] Teacher: course roster and attendance history (course page tabs, 7 Dec 2026, not browser-tested)
- [x] Lecture edit / delete (course page, 7 Dec 2026, not browser-tested)

## Security issues to fix (grouped)

1. Leaked MongoDB credentials (top of file).
2. ~~**Missing ownership / access checks**~~: fixed 4 Dec 2026 (courses, lectures, roster, attendance history, gradebook and override, results, course quizzes, course leaderboard, socket rooms).
   - ~~`PATCH /gradebook/:id`: any teacher can change any grade.~~ Owner of the entry's course only.
   - ~~`GET /courses/:id`, lectures list: no enrolment check.~~ Owner or enrolled only.
   - ~~Join quiz and attendance check-in: no enrolment check.~~ Fixed 30 Nov 2026.
   - ~~Socket rooms: anyone can join.~~ Every join is checked.
3. ~~**Whole-body updates** on course and lecture `PATCH`.~~ Field whitelists (4 Dec 2026).
4. ~~**No input validation** on any route.~~ express-validator on every route + sanitizeFilter (4 Dec 2026).
5. ~~AI engine CORS `*`.~~ `CORS_ORIGINS` allow-list (4 Dec 2026).
6. ✅ SSRF on the URL source (4 Dec 2026): only http/https on ports 80/443, no credentials in the URL, every resolved IP must be public (private, loopback, link-local, reserved, multicast, unspecified and IPv4-mapped forms blocked), redirects are followed manually with the same check on each hop (max 5), non-HTML and pages over 5 MB are refused. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): localhost:5000, 127.0.0.1, 169.254.169.254, 10.0.0.1 and file:// → 422 INVALID_URL; Wikipedia still generates (9.6 s). Known limit: `requests` resolves the hostname again after the check (DNS-rebinding window); pin the checked IP if the AI engine is ever exposed publicly.
7. ✅ Express hardening (4 Dec 2026): `helmet` (verified: nosniff and CSP headers, no X-Powered-By), JSON bodies limited to 1 MB (verified: 1.2 MB → 413), and the error handler logs 500s and hides their message in production (`NODE_ENV=production`, **not tested at runtime**). Multer, CastError and bad-JSON errors now return 4xx instead of 500.
8. ✅ **Self-enrolment in paid courses blocked (4 Dec 2026, your decision).** `POST /courses/:id/enroll` now returns 403 `PURCHASE_REQUIRED` when a marketplace `course-access` product grants that course; those courses are only joined by buying them (the Stripe webhook enrols the buyer). Free courses can still be joined directly, and an already-enrolled student gets 200 with no change. This narrows doc 04, which allows "direct enroll" for every course. **Verified 4 Dec 2026** through the server: seeded (paid) course → 403 with nothing changed; a temporary free course → 200; already enrolled → 200.
9. 🟡 Anyone can register as a Teacher (the role is chosen on the sign-up form, as doc 03 describes). Fine for a demo; a real deployment would need approval for teacher accounts.
10. Note on re-running the Step 1B script: its "auto-submit right after end" check now gets 409, because student2 already has a submission on the seeded quiz from 30 Nov. The same grace-period path passed on a fresh quiz on 4 Dec 2026.

## What's needed to run the project locally

- `server/.env`: `MONGODB_URI` (after the password change), `JWT_SECRET`
- `ai-engine/.env`: the **same** `JWT_SECRET`, plus a real `GEMINI_API_KEY`
- `client/.env`: copy of `client/.env.example`
- Optional: Stripe test keys + Stripe CLI (marketplace), SMTP settings (quiz sharing)

## Suggested order of work

1. Fix the leaked credentials; get all three services running; add a seed script (users, a course, products) and a README.
2. ~~Fix PDF generation, YouTube extraction and student check-in.~~ Done (29 and 30 Nov 2026).
3. ~~Build the quiz creation flow (generate → preview → go live → end → share) and link the live monitor.~~ Built 2 Dec 2026; browser test pending.
4. ~~Security pass (the list above) and the streak logic.~~ Done (streak 30 Nov, security 4 Dec 2026).
5. ~~Missing screens (enrolment, my grades, results, roster).~~ Built 7 Dec 2026; browser test pending.
6. Walk through every roadmap checkpoint end to end and tick them off in this file.
