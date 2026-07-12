# 11 — Implementation Roadmap (build in this order)

This is the actual task list. Work through phases in order — each phase produces something runnable and testable before the next begins. Don't jump ahead to AI generation or payments before auth and the core data model are solid; nearly everything downstream depends on them.

## Phase 0 — Scaffolding

- [ ] Initialize the monorepo folder structure exactly as laid out in `01-architecture.md`.
- [ ] `client`: Vite + React + Tailwind + shadcn/ui initialized, basic routing shell with react-router, empty pages for every route in `08-frontend-react.md`.
- [ ] `server`: Express app initialized, Mongoose connected to MongoDB, a single health-check route (`GET /api/health`), error-handling middleware in place using the standard error shape from `04-node-backend-api.md`.
- [ ] `ai-engine`: FastAPI app initialized, single health-check route, `requirements.txt` with `fastapi`, `uvicorn`, `google-genai`, `pyjwt`, `pdfplumber`, `beautifulsoup4`, `youtube-transcript-api`, `pydantic`.
- [ ] All three `.env.example` files created per `10-environment-config.md`, with real `.env` files gitignored.
- [ ] Root `package.json` with the `concurrently` dev script. Confirm all three services boot together and the client can hit both health-check endpoints.

## Phase 1 — Auth & RBAC

- [ ] All Mongoose models from `02-database-schemas.md` created (full schema set now, even though most fields won't be used until later phases — this avoids repeated migrations).
- [ ] Implement register/login/refresh/logout/me exactly per `03-auth-and-rbac.md`.
- [ ] `requireAuth` and `requireRole` middleware in place and unit-tested against at least one protected route.
- [ ] FastAPI's `verify_token` dependency implemented and tested with a token actually issued by `server` (not a hand-crafted test token) to confirm the shared-secret setup genuinely works end to end.
- [ ] Client: `AuthContext`, login/register pages, the silent-refresh-on-load flow, and the 401-retry interceptor in the API client.
- [ ] **Checkpoint:** a user can register, land on a role-correct dashboard shell, refresh the page without being logged out, and log out cleanly.

## Phase 2 — Core LMS (Courses, Lectures, Attendance)

- [ ] Course CRUD + roster endpoint.
- [ ] Lecture CRUD nested under courses, supporting all four `type` values.
- [ ] Attendance: open-session endpoint generating the 4-digit code and expiry window, check-in endpoint with server-side expiry + geofence validation.
- [ ] Client: `TeacherDashboard`, `StudentDashboard`, course detail page rendering lectures, `AttendanceTracker` (static version first, sockets come in Phase 6).
- [ ] **Checkpoint:** a Teacher can create a course with lectures, open an attendance window, and a Student can check in with the code before it expires (and is rejected after expiry).

## Phase 3 — AI Engine (Gemini Quiz Generation)

- [ ] Implement all four extraction paths (PDF, URL, YouTube, prompt) in `ai-engine/app/services/`.
- [ ] Implement the chunking/summarization map-reduce step per `05-ai-engine-fastapi.md`, but only trigger it above the token threshold — verify short prompts skip chunking entirely.
- [ ] Implement the Gemini structured-output call with the exact response schema in `05-ai-engine-fastapi.md`, plus the Pydantic validation layer and the one-retry-on-validation-failure behavior.
- [ ] `server`: `POST /quizzes/generate` calling `ai-engine`, persisting the result as a `Quiz` document.
- [ ] **Checkpoint:** generate a quiz from a real PDF, a real URL, a real YouTube link, and a plain prompt — confirm all four produce valid, schema-conformant questions, and confirm a deliberately huge input (long PDF) still completes without hitting a context-length error.

## Phase 4 — Quiz Engine (Teacher-led + Peer-to-peer)

- [ ] Access-code generation + uniqueness check for teacher-led quizzes.
- [ ] Join-by-code endpoint, share-by-email endpoint for peer-to-peer.
- [ ] Submission endpoint using the shared `scoreSubmission` utility from `06-quiz-engine-flows.md` — server-computed score only.
- [ ] Gradebook auto-sync on submission, respecting the `manual-override` guard.
- [ ] Client: `<QuizTaker />`, join-by-code page, share-by-email UI.
- [ ] **Checkpoint:** full teacher-led flow works end to end (create → go live → join by code → submit → gradebook updates), and full peer-to-peer flow works end to end (student creates → shares by email → recipient takes it → leaderboard-relevant data updates).

## Phase 5 — Realtime & Anti-Cheat

- [ ] Socket.io server with JWT-authenticated handshake, the room/event structure from `09-realtime-websockets-anticheat.md`.
- [ ] `useBlurDetection` hook wired into `<QuizTaker />`, with the warning-toast and auto-submit behavior.
- [ ] `<LiveQuizMonitor />` and the live version of `<AttendanceTracker />`, both subscribing to their respective socket rooms.
- [ ] Server-side independent flagging logic (`flaggedForCheating`) so a tampered client can't suppress detection.
- [ ] **Checkpoint:** open a live quiz in one browser tab as Teacher, take it as Student in another, switch tabs three times mid-quiz, and confirm: auto-submit fires, the teacher's live monitor shows the flag in real time, and the submission record reflects the correct blur count.

## Phase 6 — Marketplace & Payments

- [ ] Product CRUD (admin-level for now — a simple seed script populating sample products is fine, a full admin UI is out of scope unless requested).
- [ ] Checkout-session endpoint and webhook handler exactly per `07-payments-stripe.md`, including the idempotency guard on `stripeCheckoutSessionId`.
- [ ] Client: `<Marketplace />`, `<ProductCard />`, success/cancelled pages with the polling-based success flow (not redirect-based access granting).
- [ ] **Checkpoint:** with the Stripe CLI forwarding webhooks locally (once real test keys are in place), complete a full test purchase and confirm `purchasedBooks` updates only after the webhook fires, not on redirect alone. Until real keys exist, exercise the webhook handler with a manually constructed signed test event as described in `07-payments-stripe.md`.

## Phase 7 — Chatbot Companion

- [ ] FastAPI `/chat` streaming endpoint with the fixed system prompt and `isActiveTest` constraint from `05-ai-engine-fastapi.md`.
- [ ] Client `<FloatingChatbot />`, mounted at the App root, deriving `contextView` and `isActiveTest` from the current route.
- [ ] **Checkpoint:** ask the chatbot a direct question about course material outside a quiz (should answer helpfully), then ask it to reveal an answer while `isActiveTest` is true (should decline and redirect to a conceptual explanation, not just refuse flatly).

## Phase 8 — Leaderboard & Gamification

- [ ] `GET /leaderboard` with the aggregation pipeline (or materialized collection if you've already hit a measured performance issue — see the note in `02-database-schemas.md`).
- [ ] Streak and `totalStudyMinutes` update logic on relevant events (quiz submission, lecture view duration if you choose to track that).
- [ ] Client: `<Leaderboard />` with global/course scope toggle.

## Phase 9 — Polish & Hardening

- [ ] Rate limiting on auth routes (login attempts) and AI generation routes (cost control).
- [ ] Input validation on every route (consider `zod` or `express-validator` for `server`, Pydantic already covers `ai-engine`).
- [ ] Loading and error states on every client page that fetches data — no silent failures.
- [ ] A final pass confirming every checkpoint above still holds together as one system, not just in isolation.

## A note on order

Phases 1 and 2 are non-negotiable prerequisites for everything else — don't start Phase 3 with stub auth or a half-built `Quiz` schema, it will need rework. Phases 3 through 8, however, are reasonably independent of each other once 1 and 2 are solid; if you want to reorder them (e.g. build Marketplace before the AI engine), that's a safe deviation from this exact sequence as long as Phases 1–2 came first.
