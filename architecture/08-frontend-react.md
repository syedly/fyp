# 08 — Frontend (React + Tailwind + shadcn/ui)

## Routing structure

```
/                          → landing / redirect based on auth state
/login, /register          → public auth pages
/dashboard                 → role-aware: renders TeacherDashboard or StudentDashboard
/courses/:id               → course detail (lectures, roster if Teacher)
/courses/:id/attendance    → attendance control (Teacher) or check-in (Student)
/quiz/:id/take             → quiz-taking page (used by both flow types)
/quiz/:id/live-monitor      → Teacher-only, real-time submission dashboard
/quiz/join                 → access-code entry page (Student)
/marketplace                → browse products
/marketplace/success        → post-checkout polling page
/marketplace/cancelled      → checkout cancelled page
/leaderboard                → global/course leaderboard
/gradebook/:courseId        → Teacher view of full gradebook
```

## State management

Use React Context for two concerns only: `AuthContext` (current user, access token, login/logout/refresh functions) and `SocketContext` (a single shared Socket.io client instance, connected once on login). Everything else — course lists, quiz data, gradebook entries — should be fetched per-page with a simple data-fetching hook (or React Query if you want caching/revalidation for free; recommended given how often gradebook and live-monitor data needs to stay fresh). Avoid a single global Redux store for this app — the data is naturally page-scoped and a heavier state library adds complexity without a corresponding benefit here.

## API client

A single `lib/api.js` wrapping `fetch`, with:
- Automatic `Authorization: Bearer <accessToken>` header injection from `AuthContext`.
- A response interceptor: on a `401`, attempt one silent `POST /api/auth/refresh`, retry the original request once, and only then redirect to `/login` if that also fails.
- `credentials: 'include'` set globally so the httpOnly refresh cookie is sent on the refresh call.

## Key components

**`<QuizTaker />`** — renders one question at a time or all at once (either works; one-at-a-time is friendlier for the anti-cheat UX since it limits how much state is lost on auto-submit). Mounts the `useBlurDetection` hook (doc 09) for its entire lifecycle. Strips no client-side logic around correctness — it has no access to `correctOptionIndex` at all, since the server already stripped it from the payload.

**`<TeacherDashboard />`** — course list, quick-create course button, link into each course's roster/gradebook/attendance.

**`<StudentDashboard />`** — enrolled courses, pending assessments (quizzes not yet submitted), quick "join by code" input, scorecard summary.

**`<AttendanceTracker />`** — Teacher view: a big 4-digit code display plus a countdown to `sessionExpiresAt`, with a live-updating list of checked-in students via the same Socket.io pattern as the quiz live monitor.

**`<LiveQuizMonitor />`** — Teacher view: subscribes to the `quiz:<quizId>` socket room, renders a running submission count and a list of flagged (anti-cheat) students as `submission-update` and `student-flagged` events arrive.

**`<FloatingChatbot />`** — sticky, persistent, rendered once at the App root (not per-page) so its conversation state survives navigation. Tracks `useLocation()` from react-router to derive `contextView`, and reads an `isActiveTest` flag from `SocketContext` or a simple route-based check (`location.pathname.startsWith('/quiz/') && location.pathname.endsWith('/take')`). Calls `ai-engine`'s `/chat` directly (not through `server`), streaming tokens via SSE into the chat bubble as they arrive.

**`<Marketplace />`** / **`<ProductCard />`** — product grid, "Buy" button calls `POST /payments/checkout-session` and redirects to the returned Stripe URL.

**`<Leaderboard />`** — table/list of ranked users, toggle between global and course-scoped via the `scope` query param.

## Styling

Tailwind CSS for layout and spacing, shadcn/ui primitives for interactive components (dialogs, dropdowns, toasts, tabs) so you're not hand-rolling accessible component behavior, lucide-react for all icons. Keep a single design-tokens approach (consistent spacing scale, one accent color used sparingly) rather than ad hoc color choices per page — refer to the frontend-design conventions used elsewhere in this environment if you want a stronger visual point of view rather than generic defaults.

## Anti-cheat UX detail

When `useBlurDetection` fires a warning-threshold event (e.g. 1st and 2nd blur), show a non-blocking toast: "Stay on this tab — leaving during a quiz is tracked." On the 3rd, auto-submit immediately and show a blocking modal explaining the quiz was submitted due to repeated tab-switching, with the score shown once the server responds.
