# 12 — As-built changes

Docs 00–11 are the original design and are left unchanged. This file lists every place where the built system **deliberately** differs from them, and why. Anything not listed here follows the design docs.

## AI engine (docs 05, 10)

| Area | Design said | Built | Why |
|---|---|---|---|
| Gemini model | One model, `gemini-2.5-flash` | A **fallback chain** in `GEMINI_MODELS` (default `gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-3.6-flash, gemini-3.5-flash`), tried in order, in `services/gemini.py` | `gemini-2.5-flash` and `-lite` now return 404 "no longer available to new users" for our key. We use the **free tier (no billing)**: each model has its own per-minute and daily quota, so a chain of lighter models first gives more capacity and keeps working when one model is overloaded (503) or rate-limited (429). |
| Failover rules | Single call, one retry on bad JSON | The next model is tried on 429, 5xx, 404 and timeouts; 400 → 422 `AI_BAD_INPUT`; 401/403 → 502 `AI_CONFIG_ERROR`. Cooldowns: 429 → Google's `retryDelay` or 60 s, 5xx/timeouts → 300 s, 404 → until restart. SDK retries are off (`HttpRetryOptions(attempts=1)`) so the chain controls timing. Per-call 60 s and per-request 240 s limits. | A busy model used to cost minutes; one model failing now costs a few seconds. |
| Thinking | Not specified | `GEMINI_THINKING_LEVEL=minimal` for quizzes, `low` for the chatbot; a model that rejects a level is retried one level up and remembered | Generation went from about 80 s (and once 1040 s) to about 3–8 s. |
| Chunking threshold | About 6000 tokens (doc 05 example) | `CHUNK_TOKEN_THRESHOLD=100000` (chunk 50 000, overlap 500) | Current Flash models accept long inputs. Chunking at 6000 turned one quiz into up to 6 requests (slow and quota-hungry); a 15-page paper is now 1 request. |
| Topic prompts | One prompt: "based only on the material below" | A separate topic prompt for `sourceType: prompt` | With the material prompt, a topic like "binary numbers" produced questions about "the material" instead of the topic. |
| Error shape | `{ "error": "..." }` with 503 | `{ "detail": { "error", "code" } }` with specific codes: `AI_BUSY` 503, `AI_CONFIG_ERROR` 502, `AI_BAD_INPUT` 422, `NO_TRANSCRIPT`, `INVALID_YOUTUBE_URL`, `INVALID_URL`, `URL_FETCH_FAILED`, `NO_TEXT`, `INVALID_PDF` (422), `YOUTUBE_BLOCKED`, `RATE_LIMITED` (429) | The client can show a precise, friendly message; the server passes `{ error, code }` through. |
| Response | `{ quizTitle, questions }` | Also `model` (which Gemini model answered) | Stored on the quiz as `aiModel` for transparency. |
| URL source | Fetch any URL | SSRF protection: http/https on ports 80/443 only, no credentials in the URL, every resolved IP must be public (private, loopback, link-local, reserved, multicast and IPv4-mapped forms blocked), each redirect hop re-checked (max 5), only HTML/text, at most 5 MB | The AI engine would otherwise fetch internal addresses (for example cloud metadata or localhost) for any user. Known limit: `requests` resolves the hostname again after the check (DNS-rebinding window). |
| CORS | `*` | `CORS_ORIGINS` allow-list (default `http://localhost:5173`), no credentials | Only the client app calls the AI engine from a browser. |
| Chatbot | Single message | Accepts `history` (at most 10 earlier turns, each up to 4000 characters, roles user/assistant), streams via the async client, sends an `error` event if the stream fails, per-user limit `CHAT_RATE_LIMIT_PER_MINUTE` (429 `RATE_LIMITED`) | Conversation memory, a server that isn't blocked while streaming, and protection of the free quota. |

## Auth and tokens (doc 03)

| Area | Design said | Built | Why |
|---|---|---|---|
| Token types | Access and refresh tokens share a secret, with no type | Tokens carry `type: access` / `refresh`. The API, Socket.io handshake and AI engine accept only access tokens (HS256); `/auth/refresh` accepts only refresh tokens. | Otherwise a 7-day refresh token worked as an access token everywhere. |
| `/auth/refresh` with no cookie | 401 | **204** (no session); a bad or expired cookie still returns 401 | Every page load checks for a session; being logged out is not an error and no longer fills the browser console. |
| Client refresh | Not specified | Concurrent refreshes share one request | Each refresh rotates the token; parallel refreshes raced and could log the user out. |

## Data model additions (doc 02)

| Field | Purpose |
|---|---|
| `Quiz.aiModel` | Which Gemini model generated the quiz (null for manual quizzes). |
| `Quiz.endedAt` | When the teacher ended a live quiz; submissions are accepted for 30 s after it so auto-submits triggered by `quiz-ended` get through. |
| `User.lastActivityDate` | Daily streak (last quiz submission). |
| `Product.downloadFile` | File name of a purchasable file in `server/storage/products/` (`select: false`, never sent to clients). |

## API behaviour (docs 04, 06)

| Area | Design said | Built | Why |
|---|---|---|---|
| Direct enrolment | `POST /courses/:id/enroll`: "direct enroll, or via marketplace purchase" for every course | Courses sold as a `course-access` product return 403 `PURCHASE_REQUIRED`; free courses can be joined directly | Otherwise anyone could join a paid course for free. (Project owner's decision, 4 Dec 2026.) |
| `GET /quizzes/:id` | "creator, enrolled student, or via accessCode" | Creator and the course-owner teacher (full view); enrolled students (teacher-led) or invited emails (peer-to-peer) without `correctOptionIndex` and `explanation` until they've submitted; everyone else 403 | Join-by-code also requires enrolment, so knowing a code is not enough; other teachers can't read answers. |
| Quiz mode | From the request | From the role only (Teacher → teacher-led with code, Student → peer-to-peer) on both generate and manual create | "Never trust the client for quiz mode." |
| Ending a quiz | "Teacher can end the live session" (no endpoint specified) | `POST /quizzes/:id/end` sets `isLive: false` and `endedAt` and emits `quiz-ended`; the client auto-submits; 30 s grace period | Needed for the live flow. Automatic closing after a set time is **not** built. |
| Go live | Any quiz | Only teacher-led quizzes that belong to a course | Peer-to-peer quizzes are shared by link, not by code. |
| Submissions | Score and save | Validated answers; teacher-led must be live and the student enrolled; peer-to-peer must be invited; a second submission → 409; 0 questions → 400; `gradebookOverrideExists` returned; `durationSeconds` (clamped 0–3 h) added to `totalStudyMinutes` | Correctness and the study-minutes feature. |
| Streak | "Define this however your streak logic works" | Calendar days in **Asia/Karachi** time: same day unchanged, next day +1, a gap resets to 1 | Project requirement: days follow the users' local time, not UTC midnight. |
| Geofence | Reject outside the radius | Outside → **403** `OUTSIDE_GEOFENCE` with the distance; no location → 400; radius 20–1000 m (UI default 100) | Clear, actionable errors. |
| Attendance code | Student enters code | New `GET /courses/:id/attendance/active` gives the session id and expiry but **never the code** | The student page needed the session id; the code must still come from the classroom. |
| Results | `GET /quizzes/:id/results` for the owner teacher | Creator or course owner (students see results of their own practice quizzes); adds names, emails, flags, tab switches and a summary | Results page and live monitor. |
| Leaderboard | Per-user lookups; any course | One aggregation with `$lookup`; user emails removed; course scope only for its owner or enrolled students | Performance and privacy. |
| Course details | Any logged-in user | Owner or enrolled students only; students don't get the enrolled-student list | Access control. |
| Updates | Whole body accepted | Field whitelists on course and lecture updates; deleting a lecture also removes it from the course | Mass-assignment protection. |
| New endpoints | — | `GET /courses/catalog`, `GET /courses/:id/quizzes`, `GET /lectures/:id`, `GET /quizzes/mine`, `GET /quizzes/shared-with-me`, `POST /quizzes/:id/end`, `GET /marketplace/products/:id/download`, demo payment routes | New screens (catalogue, quiz lists, downloads). |
| Errors | `{ error }` | `{ error, code? }`; validation errors are 400 `{ error, code: "VALIDATION_ERROR", details }` (express-validator on every route); 500s hide their message in production | Consistent, safe errors. |
| Hardening | Rate limits | Also `helmet`, 1 MB JSON limit, `mongoose.set('sanitizeFilter', true)` (our own operators use `mongoose.trusted`), escaped marketplace search, PDF-only uploads | NoSQL injection and common web risks. |

## Payments (docs 00, 07)

| Area | Design said | Built | Why |
|---|---|---|---|
| Checkout | Doc 00 (locked): "real Stripe test mode … not a fake checkout" | The real Stripe flow is **kept unchanged**. In addition, **when no real Stripe key is set and `NODE_ENV` is not `production`**, checkout goes to a local demo page (`/marketplace/demo-checkout/:id`, "Demo payment — no real money is charged"). Pay runs the **same fulfilment function as the Stripe webhook** (`services/fulfilment.js`, idempotent). Only the buyer can complete their session. In production without keys, checkout returns 503 `PAYMENTS_NOT_CONFIGURED` and the demo routes are 404. | No Stripe test keys were available, so the marketplace could not be demonstrated. The demo mode exercises the same ledger and fulfilment code. (Project owner's decision.) The real Stripe flow has not been tested end to end. |
| Delivery | Purchases recorded in `purchasedBooks` | Buyers download the product's file from `GET /marketplace/products/:id/download` (completed purchase required) | A bought book or guide needs to be deliverable. |

## Realtime (doc 09)

| Area | Design said | Built | Why |
|---|---|---|---|
| Live monitor events | `submission-update` / `student-flagged` on room `quiz:<id>` | Sent to a separate room `quiz-monitor:<id>` (event `join-quiz-monitor`), joinable only by the quiz creator or course owner; payloads include the student's name and score | Students taking the quiz are in `quiz:<id>`, so names and scores there would leak to them. |
| Room joins | Anyone can join | Every join is checked: `join-quiz-room` uses the same rule as viewing the quiz; `join-attendance-room` is for the course owner only. Joins answer `{ ok }`. | Access control. |
| New event | — | `quiz-ended` on `quiz:<id>` | Auto-submit when the teacher ends the quiz. |

## Client (doc 08)

| Area | Design said | Built | Why |
|---|---|---|---|
| UI kit | Tailwind + **shadcn/ui** + lucide | Plain Tailwind + lucide-react, with small shared components in `components/ui.jsx` | The existing pages were built with plain Tailwind; staying consistent was simpler than introducing shadcn late. |
| Routes | 13 routes | Adds `/quiz/create`, `/quiz/:id/manage`, `/quiz/:id/results`, `/quizzes`, `/courses/browse`, `/grades`, `/purchases`, `/marketplace/demo-checkout/:id` | Screens the design didn't list but a usable demo needs. |
| Page titles | — | "EduPulse — <page>" per route; favicon | Polish. |

## Tooling (doc 10)

| Area | Design said | Built | Why |
|---|---|---|---|
| Dev script | `concurrently` with `uvicorn` directly | `node scripts/run-ai-engine.js` picks the venv's Python on Windows, macOS or Linux | `npm run dev` works on every OS. |
| Python | Not pinned | Python 3.12 | Some dependencies don't install on 3.14. |
| Seeds and tests | — | `npm run seed`, `npm run seed:demo` (idempotent, refuse in production), `npm run verify` (30 end-to-end checks on a separate `edupulse_verify` database), `pytest` in the AI engine | Repeatable demo data and verification. |

## University Management System — Phase 1: RBAC, accounts, audit log (16 Dec 2026)

Feham grew from the LMS in docs 00–11 into a university management system with four roles sharing one MongoDB database. Phase 1 completes role-based access control. It extends doc 03; nothing in the LMS flows changed.

| Area | Design said (doc 03) | Built | Why |
|---|---|---|---|
| Roles | Student, Teacher, (Admin) | Still three dashboard roles, but `Admin` now has an `adminType`: **SuperAdmin** (bypasses every check), **SubAdmin** (one office, `subAdminOffice` ∈ Admission, Examination, Student Affairs, Coordination, Accounts, HR, Academic, Library, IT, with only its checkbox `permissions`) and **DepartmentCoordinator** (one academic department). The old `AdminStaff` type is migrated to SubAdmin + Academic by `npm run seed:admin`. | Project spec: Super Admin, Sub Admins per office, Teacher, Student. Offices are administrative units, not academic departments, so they are a separate field. (Project owner's decision, 16 Dec 2026.) |
| Permission catalog | `requireRole` only | `server/src/constants/permissions.js`: 121 permission keys in module groups (academic `admin.*`, `exam.*`, `finance.*`, `library.*`, `admission.*`, `student_affairs.*`, `hr.*`, `it.*`, `audit.*`, `announcements.*`, `messaging.*`, plus `dept.*`, `teacher.*`, `student.*`). Each office has a preset (`OFFICE_PRESETS`); the Super Admin picks the office, the preset fills the checkboxes, and they can be adjusted. Unknown keys and wildcards are dropped on save. | One catalog shared by the server checks, the user form and the client menus. Permissions for later phases (exams, finance, …) exist now so presets are complete; their endpoints arrive with those phases. |
| Enforcement | — | `requirePermission(...)` on **every** `/api/academic`, `/api/admin` and `/api/audit-logs` route (any one of the listed permissions passes; Super Admin always passes). An admin with no `adminType` or no permissions gets **nothing** (the old code treated a missing type as Super Admin). | Least privilege; the client only hides things. |
| Fresh account check | Token is enough for 15 min | `requireAuth` reads the account on every request: a deactivated account, or one whose role changed, is rejected at once (`401 ACCOUNT_INACTIVE` / `SESSION_INVALID`); permission changes apply to the next request. The socket handshake checks the same. | "Deactivated users can't log in" must hold immediately, not after the token expires. Cost: one indexed read per request. Known limit: the AI engine (left unchanged by request) still trusts an access token until it expires (≤ 15 min) for the chatbot. |
| Who manages admins | — | Only the Super Admin can create, edit, reset or deactivate **admin** accounts or grant/remove admin access. Other admins with user rights manage Teachers and Students only. Nobody can change their own role, permissions or status. | The previous code let any admin with `admin.users.edit` promote users to Admin with any permission. |
| Activate / deactivate | — | `PATCH /api/academic/users/:id/status` (`admin.users.status`): `Active` / `Inactive` / `Suspended` with an optional reason; non-active ends all sessions (refresh token cleared, sockets disconnected). Login → `403 ACCOUNT_INACTIVE`, refresh → 401. | Spec. |
| Self sign-up | `POST /auth/register` for Student or Teacher | **Closed**: `403 REGISTRATION_CLOSED`. Accounts come from the Super Admin / Sub Admins (Users page, faculty profiles, later Admission). `ALLOW_SELF_REGISTRATION=true` re-opens **student** sign-up for development; teachers never self-register. `GET /auth/config` tells the client. | Spec: teachers only see allocated offerings and Admission creates students. (Project owner's decision, 16 Dec 2026.) |
| Initial passwords | Faculty profile: password = Faculty ID | Admin-created accounts, faculty profiles and password resets get a random one-time password (`Fh-xxxx-xxxx`), returned once to the admin, with `mustChangePassword: true`. Until the user changes it (`POST /auth/change-password`), every other endpoint returns `403 PASSWORD_CHANGE_REQUIRED`. Policy: 8–128 characters, a letter and a number (Phase 6 moves it to System Settings). | A Faculty ID is printed on cards and lists, so it is guessable. |
| Audit log | — | `AuditLog` model + `middleware/audit.js`: every authenticated POST/PUT/PATCH/DELETE (all modules, all roles) records actor (id, name, email, role, admin type), action (create / update / delete / or the verb such as `archive`, `status`), resource, record id (from the URL or the created document), HTTP status, success, IP, user agent and a body summary with passwords/tokens redacted. Logins, failed logins and password changes are recorded by the auth controller. `GET /api/audit-logs` (filters: search, action, module, role, outcome, date range; paginated) and `/export` (CSV, formula-safe) need `audit.logs.view`. | Spec: who / what / when / IP for every create, update and delete. |
| Validation | express-validator on LMS routes | Now also on every admin, academic and teacher-tool route (ids, types, enums, lengths); repeated or nested query parameters → 400. | The new routes had none (an object instead of a string crashed some handlers). |
| Seed | `seed-admin.js` reset `admin@feham.com` to password `admin` on every run, also in production | Refuses in production like the other seeds; creates missing accounts only (`--reset-passwords` to reset); adds one Sub Admin per office (`admission@`, `exams@`, `studentaffairs@`, `coordination@`, `accounts@`, `hr@`, `academic@`, `library@`, `it@feham.com`, password `Password123`). | Consistent, safe demo data. |
| Client | Role check per route | `lib/permissions.js` page map shared by the admin sidebar and the route guards (pages without permission show "You don't have access"); `/change-password` (forced after a one-time password); Users page with office presets and grouped checkboxes, activate/deactivate, one-time password dialog; Roles & Permissions page shows each office preset; Audit Logs page. | Spec. |

## University Management System — Phase 2: teaching & learning (16 Dec 2026)

Extends docs 02 and 04 (courses, lectures, attendance). The LMS `Course` stays the teaching space; for an academic offering it is the course linked by `CourseOffering.lmsCourseId`, owned by the allocated teacher.

| Area | Design said | Built | Why |
|---|---|---|---|
| Which courses the new modules use | Plan (Phase 1 default 4): new modules only on allocated offerings | Materials, assignments, course announcements and attendance % work on **any LMS course the teacher owns**: for an offering that is the allocated teacher (`Course.teacherId`), for the teacher's own ad-hoc courses it is the teacher. Ownership and enrollment are checked on the server for every request. | Teachers' existing ad-hoc courses keep working without a second set of rules; access still follows allocation because allocation sets the owner. |
| Allocation changes | Old teacher kept the LMS course after an allocation was cancelled | Re-allocating moves the LMS course to the new teacher; cancelling moves it to the next active teacher or, if none, to the cancelling admin (admins can't use teacher routes) until someone is allocated. | "A teacher only touches their own offerings." |
| Course materials | `Lecture` types video / richtext / file (link) / youtube | New type **`upload`** with `category` (`lecture` / `material`) and `file` metadata. Files are stored in `server/storage/materials/` under random names (git-ignored), never served statically; downloads go through `GET /api/lectures/:id/file` after the access check. Limits: 20 MB; pdf, ppt(x), doc(x), xls(x), txt, md, csv, png, jpg, zip; the MIME type must match the extension. | Spec: "reuse Lecture/storage if it fits". Disk storage was the approved default (Phase 1 decision 6). |
| Assignments | — | `Assignment` (course, title, description, `dueAt`, `totalMarks`, `allowLate`, optional brief file) and `Submission` (one per student per assignment: text and/or file, `submittedAt`, `isLate`, `status` Submitted/Graded, marks, feedback). Students may resubmit until graded; past the deadline → `400 DEADLINE_PASSED` unless late work is allowed (then flagged). Routes in `routes/coursework.js` (mounted at `/api`). | Spec. |
| Announcements | — | One `Announcement` model with `scope` (`course` now; `university`, `department`, `office` in Phase 5). Course announcements: owner posts, owner + enrolled students read; a `notification` socket event goes to each enrolled student's `user:<id>` room. | One model for every level keeps the bell (Phase 5) simple. |
| Attendance % | Roster showed a percentage only | Percent = sessions checked in / sessions held. `SystemSetting` (single document) holds `attendanceThreshold` (default 75; `GET /api/settings/public`, `PATCH /api/settings` with `admin.settings.edit`). Teacher summary with `short` flags; student's own percentages + alerts; admin shortage report. Phase 6 adds the settings page. | Spec: "configurable threshold, e.g. 75%". |
| Merged classes | Offering had one `sectionId` (unique per course + semester + section) | Added `sectionIds` (all sections sharing the offering; `sectionId` = the first, so old code keeps working). A section can't be in two live offerings of the same course and semester (`409 SECTION_CONFLICT`); sections may come from different programs/departments. Enrollment records the student's own section, which must be one of the offering's. | Spec: one offering shared by sections from different departments. |
| Fixes found on the way | — | Cancelling an allocation always failed (`_id: { $ne }` without `mongoose.trusted`, rejected by `sanitizeFilter`); "new students in 30 days" stat had the same problem. A teacher id on an offering must now be a Teacher account. | Found by the new checks. Note: creating several records of one kind **at the same moment** can collide on the generated ids (`SEC-001` …), pre-existing in `services/idGen.js`; the verify setup creates sections one at a time. |

## Merged classes (combined course sections) (21 Dec 2026)

Several course offerings (same course, or an equivalent course of another program) are taught as one class. The
original offerings, enrollments and records stay as they are; the merge is a link on top of them.

| Area | Built | Why |
|---|---|---|
| Data | New `MergedClass` collection: code, title, term, member offerings (`courseOfferingIds`, past members in `formerOfferingIds`), teachers, host offering, shared schedule/room, combined LMS course, sections label, co-teaching and equivalence approvals, status Active/Dissolved, history. `CourseOffering.mergedClassId` is set only while the merge is Active. | A separate collection is needed: the merge has its own lifecycle, approvals and history. Members keep their own ids, so enrollments, marks and transcripts need no change. |
| Validation | `services/mergedClasses.evaluate`: at least two offerings, same year and term, all live, none already merged, a teacher on each, the same teacher (different teachers only with the `admin.merged.coteach` right and a reason), the same course or confirmed equivalent content, the same credit hours (theory + practical), compatible schedule and room. Warnings for shared students, room capacity and unscheduled offerings. The create form previews this live; the server checks again on save and claims offerings atomically. | The spec's validation list; two admins merging the same offering at the same moment can't both succeed. |
| Students and course work | A combined LMS course (`Course.mergedClassId`) holds every member's students; enroll/drop and section moves keep it in step (`syncStudent`). Assignments and quizzes have `targetOfferingIds` (empty = everyone); submissions store the student's own offering. Teachers filter submissions by program/section. | One place to teach, while each student's work stays tied to their own course. |
| Attendance | `/teacher/merged-classes/:id` has one register for the meeting day; saving writes each student to their own offering's `ClassAttendance` register (all registers dry-run first). Reports per student, per original course and on the student's own page. | Attendance stays individual and per course. |
| Marks | Exams are matched across members by type and title; one sheet saves each mark to the student's own offering's exam. | Marks stay linked to the original enrollment. |
| Timetable | One schedule on the host offering; members resolve to it. Duplicate member schedules are removed on merge (kept in the record) and conflict checks treat members as one booking. | No duplicate room bookings. |
| Credit hours | Each offering keeps its own credit hours. Workload policy `mergedWorkloadPolicy` (System Settings): `once` (default; the merged class counts once) or `each`. | Teaching a merged 3 CH class is not 6 CH of workload. |
| Locks | While merged, an offering's course, term, teacher and status can't be changed on the offering form (409 `MERGED_CLASS`). | Changing a member would break the merge's rules. |
| Unmerge | Admin-only, with confirmation. Offerings are unlinked, the combined course is archived (read-only, new work 409), all records stay, and the response lists sections that now need their own timetable slot. | Unmerging must not lose academic history. |
| Access | `admin.merged.view` / `admin.merged.manage` / `admin.merged.coteach`; teachers only reach merged classes they teach. | Merge, edit and unmerge are admin-only. |
| UI | Admin → Academic Management → **Merged Classes** (list, create with searchable picker and live preview, detail page with breakdown, history, students, add/remove, unmerge). Teacher → **Combined Classes**, plus one card on the dashboard. "Combined" labels on the student dashboard, timetable and course work. | — |

Known limits: only the host offering's teacher can author LMS content in the combined course; makeup sessions stay per offering; after an unmerge, the other sections need their own timetable slot.

## Teacher management and smart course assignment (21 Dec 2026)

| Area | Before | Built | Why |
|---|---|---|---|
| Teacher ↔ faculty / department | `FacultyMember.professional.faculty` / `department` as one text each; `User.departmentId` | `FacultyMember.facultyDepartmentAssignments` [{ facultyId, departmentIds }], validated against the structure on every save. The text fields are now derived from it (comma-joined) and `User.departmentId` follows the first department. Teachers without a profile association fall back to `User.departmentId` | Spec: one teacher in several faculties and departments without invalid combinations. The spec's separate `teachers` collection was not added: the existing `FacultyMember` profile is the teacher record |
| Specialties | Free-text "specialization" | `FacultyMember.specialties` (list) + `SystemSetting.specialtyCatalog`; matching to a course uses its title words and a topic table (e.g. programming → Python, C++, Java) | Spec: recommendation only, never a restriction |
| Assignments | `CourseAllocation` (one teacher per offering) | Same collection, plus `instructorRole` (Primary / Assistant), `creditHours` snapshot and `workloadOverride` {loadBefore, limit, newLoad, reason, by, at}. A primary replaces the previous primary (status Replaced) and owns `offering.teacherId` and the LMS course; assistants are recorded beside it. Old rows count as Primary | Spec's `teacherCourseAssignments` mapped onto the existing model to avoid a duplicate collection; offering = course + term + section, so "same teacher, course, term, section" is one active row |
| Workload | Not tracked | Credit hours of active assignments in Planned / Active offerings; limit = profile `maxCreditHours` or `SystemSetting.maxTeachingCreditHours` (default 12). Override needs `admin.workload.override` and `allowWorkloadOverride` | Spec: configurable, not one fixed university limit |
| Credit hours | `creditHours`, `theoryCreditHours`, `labCreditHours` set independently | Total computed in a `pre('validate')` hook | Spec: the total is never typed |
| Rules everywhere | Any teacher could be put on any offering | `checkAssignable` runs for the new page, `POST /academic/allocations` and the offering form (create / change teacher) | Server-side validation; no bypass through older screens |

Not done: assistant teachers are recorded, counted in workload and shown on their dashboard, but the course tools (lectures, attendance, marks) stay with the primary teacher, because the LMS course has a single owner.

## Additions: university calendar, automatic enrollment, timetable drafts, room capacity (20 Dec 2026)

| Area | Before | Built | Why |
|---|---|---|---|
| University calendar | Semester dates only, shown on the semester form; a static mini calendar on dashboards | `CalendarEvent` (title, type, dates, optional times, location, audience). `GET /api/calendar/events` merges stored events with read-only events derived from semesters and the settings academic calendar, filtered by the reader's role. Create / edit / delete need `admin.calendar.manage`. Changes (events, semesters, academic-calendar setting) emit the socket event `calendar:changed`; the `useUniversityCalendar` hook reloads on it | Spec: one calendar on all dashboards, edited only by authorised admins, changes reflected everywhere. Semester-derived events stay read-only so the semester stays the single source of exam dates |
| Course enrollment | Admin enrolled students per offering (or admission approval enrolled the section once) | `services/autoEnroll.js` keeps enrollments in step with section membership. `CourseEnrollment.source` = `Auto` / `Manual` (old rows count as Manual). Hooks: user create / update, admission approval, promotion, section create / update, offering create / update, teacher allocation, curriculum add / update, offer semester. Students without a chosen section are placed in the running section with the fewest students below capacity, or a new `CODE-<sem><letter>` section is created | Spec: Faculty → Department → Program → Semester → Courses drives enrollment automatically. Only Auto rows are ever dropped, so manual decisions survive; suspended students keep their rows but get no new ones |
| Timetable publication | Every class was visible as soon as it was added | `ClassSchedule.published` (default `true`, so existing classes stay visible) + `publishedAt`. New classes from the admin page are drafts unless `publish: true`; `POST /api/timetable/publish` publishes a term / section and notifies each teacher and student once. Teacher and student reads (timetable, dashboard, attendance) use `ClassSchedule.visible()` | Spec: build the timetable, then publish it to dashboards. Avoids a notification per class while the office is still arranging it |
| Class times | Fixed slots only | `startTime` + `duration` (30–240 min, inside 8:00–21:00) as an alternative to the slot, with `GET /api/timetable/check-time` running the same room / teacher / section / shared-student checks | Spec: day, time and duration chosen by the office |
| Curriculum rule | Any offering of the section could be timetabled | A course not in the section's program-semester curriculum is refused with 400 `NOT_IN_CURRICULUM` (only when that semester has a curriculum) | Spec: course selection limited to the curriculum |
| Room capacity | 15–25 seats | 25–50 seats (model, route validation, seed); the seed resizes rooms outside the range | Spec: 50 rooms with capacity configurable 25–50 |

## Admission: email verification and status emails (18 Dec 2026)

- **Email verification (public form).** `POST /api/admissions/public/email-code` sends a 6-digit code (stored only as an HMAC in `EmailVerification`, TTL-cleaned; 10-minute expiry, 60 s resend cooldown, 8 sends a day per address, `emailCodeLimiter` per network). `POST /api/admissions/public/email-code/verify` counts each try atomically (5 max) and returns a 2-hour `admission-email` JWT. `POST /api/admissions/public/apply` now requires that token for the same normalised email (`400 EMAIL_NOT_VERIFIED` otherwise); the application stores `emailVerified: true`. The token type is not accepted by `requireAuth`.
- **Removed:** `GET /api/admissions/public/status` and the "Track status" tab; applicants are told by email instead.
- **Status emails.** `services/admissionEmails.emailApplicant` sends `Submitted` (online and office-entered), `UnderReview`, `Rejected` (with the reason) and `Approved` (registration number, section, login email, temporary password, login link) using `services/emailTemplates.js` (table layout, inline styles, plain-text part, every user value escaped). Each attempt is appended to `AdmissionApplication.emails[]` (`kind, at, sent, error`, last 20). It never throws, so an email problem never blocks the office's action; responses carry `emailSent`.
- **Email service.** `services/email.js` is configured lazily: `SMTP_USER` + `SMTP_PASS` (Gmail App Password; `SMTP_HOST` empty = Gmail) or a full SMTP host. Short timeouts. Without credentials nothing is sent; outside production the message is printed to the console. In production the code endpoint answers `503 EMAIL_NOT_CONFIGURED`. The verify suite clears the SMTP settings so it never sends mail.
- **Client.** `/apply`: step 1 verifies the email (send / resend countdown / 6-digit code with auto-check / verified badge); the rest of the form unlocks after it. The Admission office dialog shows "Verified by code" and the list of emails sent, and each action's message says whether the applicant was emailed.

## Spec v2 — P14: Excel exports, student records, class reports (17 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Excel | `services/xlsx.js` (exceljs): one sheet with the university name, title, summary, a styled header row that stays in view, filters, column widths; numbers stay numbers, text stays text (a cell such as `=HYPERLINK(...)` is never a formula). `sendCsv` answers `?format=xlsx` with this, so every existing export (admissions, vouchers, staff, library loans, class and staff attendance, makeup classes, AI usage, audit log) also downloads as Excel; Super Admin reports offer Excel next to CSV and PDF. Client: shared `ExportButtons` (Excel and CSV, optional PDF). | Spec: reports in PDF and Excel; the user chose real .xlsx files. |
| Student records | New `StudentRecordEvent` (Admitted, Promoted, SemesterChanged, SectionChanged, ProgramChanged, StatusChanged, Graduated, with before / after semester, section, program and standing, remarks, source, who). Written automatically when a student is admitted (admission approval or office-created account) and whenever user management changes a student's semester, section, program or standing (`services/studentRecords.js`); course enrollments are read from `CourseEnrollment`. | Spec: records of admissions, enrollment, promotions, semester changes and graduation. Logged at the point of change, so no edit escapes it. |
| Promotion and graduation | `/api/records/promote` and `/graduate` (admin.students.manage, Super Admin unless granted): only Active students below the final semester can be promoted (optionally into a new section of the same program), only Active students in the final semester can graduate; each update is conditional, so a double click cannot promote twice; skipped students come back with the reason; students are notified. `/records/students/:id/standing`: Withdrawn / Suspended / reinstated, reason required; a graduated student cannot be changed there. | Keeps the semester numbers and graduations consistent. |
| Record views | Office (`/admin/records`): records register (filters, totals per event, Excel / CSV / PDF), promotion and graduation screen (select per class with eligibility shown), one student's timeline with courses, record PDF and change of standing. Department Coordinators with `dept.students.view` can open students of their own department. Student (`/student/records`): own timeline, courses and PDF. | |
| Teacher class reports | `/teacher/class-reports`: for each class the teacher teaches, every student's attendance (with classes held), teacher quiz and graded assignment averages, published exam percentage and result (`classPerformance` in `services/studentRecord.js`), with PDF, Excel and CSV downloads. Other teachers' classes 403. | Spec: teachers download student performance reports for their classes. |
| Fixes | The voucher and audit exports, which wrote their CSV by hand, now also answer `format=xlsx`; their CSV is unchanged. The user edit takes its before-snapshot ahead of every assignment, so a program change is recorded too (found by the verify suite). | |


| Area | Built | Why |
|---|---|---|
| AI settings | `SystemSetting.aiPolicy`: on/off and a feature list for Teachers (quiz, assistant, chat), Students (practice, reports, chat) and Sub Admins (chat; off by default), plus the publish rule `review` (default: a teacher must approve AI content) or `direct`. `services/aiPolicy.js` checks it on every AI route (`requireAi`, 403 `AI_DISABLED`). New permissions `admin.ai.manage` / `admin.ai.usage` (Super Admin; not in any office preset). | Spec: the Super Admin enables or disables AI per role and feature and decides whether AI quizzes and assignments need teacher approval. |
| AI tokens | The server signs a short-lived token of type `ai` naming one feature (5 min; chat 15 min). The AI engine (`require_ai` in `ai-engine/app/core/auth.py`) accepts only these, for the features each route allows; ordinary API routes refuse them (they need type `access`). The chat takes its role from the token, not from the request. | Without this, a user could call the AI engine directly with a normal login and skip the settings. |
| Usage log | `AiUsage` (user, role, feature, action, ok / error / blocked, model, time). `/admin/ai` Usage tab: 30-day totals per feature, most active users, filters, paging, CSV. | Spec: view AI usage and activity records. |
| Teacher assistant | AI engine `POST /assistant/generate` (MCQs, short and long questions, assignment, lecture outline, lesson plan, question paper, or the teacher's own instructions; difficulty advice; invalid MCQs dropped). Server `AiDraft`: generate (own offering for context only), list, edit (item checks; editing an approved draft returns it to Draft), approve, discard, PDF with or without answers, publish as a quiz (its MCQs, 6-digit code) or an assignment (future due date) in the teacher's own LMS course. With `review`, publishing needs approval (409 `AI_REVIEW_REQUIRED`). Page `/teacher/ai`. | Spec: the teacher reviews, edits and approves AI content before students see it. |
| AI quiz review | Quizzes from the AI quiz builder by a teacher get `aiReview.required` under `review`; they cannot go live until approved (`POST /quizzes/:id/approve`); `PATCH /quizzes/:id` edits questions while not live and unanswered. Quiz Manage shows a review panel. | Same rule for the older AI quiz builder. |
| My Reports | `services/studentRecord.js` gathers the student's real figures: attendance per subject, teacher quiz and graded assignment averages, published exam marks, results, GPA / CGPA per semester, plus a rule-based reading (strong at 75+, weak below 60 or short attendance). AI engine `POST /reports/student` writes a summary, strengths, improvements with actions, attendance, progress and suggestions from those figures only; the server drops any subject the AI names that is not on the record (`droppedUnknownSubjects`) and saves the report (`AiReport`). Page `/student/reports` (sidebar "My Reports"). | Spec: the analysis must use real MongoDB data and never invent results. |
| Client | Floating chat appears only when chat is allowed and uses chat tokens; AI Practice Quiz in the student menu and the AI tabs in the quiz builder hide when turned off; Admin sidebar "AI Settings & Usage". | |
| Fixes from the walkthrough | The report prompt now leaves out subjects with no marks yet (they were listed as needing attention). The ai-engine tests run from a folder without `[` `]` in its path (pytest refuses such paths); two `require_ai` tests added (51 pass). | |


| Area | Built | Why |
|---|---|---|
| Data | New `FeePlan` (name, installments 1–12, months apart 0–6, optional percent split, minimum fee, offered on/off, order) and `FeeConcession` (student, Scholarship/Concession, percent or fixed amount, one semester or every semester, Active/Revoked). `FeeVoucher` gains `plan` (who chose it, when, by the office or not), `installments[]` (no, amount, due date), `fineAccrued` (fine frozen from late installments), `concessions[]` and `remindedAt`. | Spec: installment plans, scholarships and fee concessions under Super Admin / Accounts control. |
| Plans | Three plans are created on first use: Full payment, Two installments (half each, 2 months apart), Four monthly installments. Accounts / Super Admin add or switch off plans (`finance.fees.manage`). A student may choose once, on an unpaid semester fee voucher with nothing paid and before its due date; the update is one conditional write, so two clicks cannot both win. The office may set, change or remove a plan until the first payment (409 `HAS_PAYMENTS` after). | Spec: the student selects a plan; Accounts or the Super Admin control the rules. |
| Money rules | The first installment is due on the voucher's due date; the voucher's due date then follows the next unpaid installment. A late fine runs on an overdue installment and is frozen into `fineAccrued` when it is paid, capped by the structure's maximum. A discount or scholarship comes off the last installments, never below what is already paid; a discount larger than that is refused. Due dates of a planned voucher change only through the plan (400 `PLAN_DUE_DATES`). Online payment can pay the next installment or everything. | Keeps paid installments fixed and the outstanding amount honest. |
| Scholarships | Granting one applies it at once to the student's open semester fee vouchers and to every voucher generated later (the generate result says how many got one). Revoking stops future vouchers only; issued vouchers keep their discount. The student is notified and sees the scholarship chips. | Spec: scholarships and fee concessions. |
| Reminders | `startFeeReminders` runs daily (off with `FEE_REMINDERS=off`, which the verify server uses): "Fee due soon" for installments due within 3 days, "Fee overdue" after, at most once every 3 days per voucher. Accounts can also send them now from the vouchers tab. | Spec: notifications include fee reminders. |
| Client | Student Fee records: Total fee / Paid / Remaining / Next payment cards, overdue alert, scholarships, upcoming payments, per-voucher schedule, plan chooser with a preview, "Pay installment N" and "Pay all", payment history. Admin Fees & Finance: new tabs Installment plans and Scholarships & concessions, the plan and schedule in the voucher detail, installment number in the due column, Send fee reminders button. Voucher PDF prints the schedule. | Spec: student sees total, paid, remaining, history, upcoming installments and due dates. |
| Fixes from the walkthrough | The plan chooser ignored a late second response (React StrictMode runs effects twice in development) that put the selection back to Full payment after the student clicked another plan; the scholarship list keeps only the newest response when the status filter changes quickly; dialogs (`.afac-modal-body`) keep one column no wider than the screen, which fixes the voucher detail overflowing on phones. | |

## Spec v2 — P11: leave application letter (16 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Templates | `constants/leaveTemplates.js`: five templates (medical, family event / marriage, bereavement, emergency, personal), each with a default leave type, subject, attachment hint and letter text with `{reason} {from} {to} {days}` placeholders. Limits: 3 files, 5 MB each, pdf/jpg/jpeg/png/doc/docx, at most 60 days, start at most 30 days ago. | Spec: "the student selects a leave application template". Kept in code like the other fixed lists; no admin editor was asked for. |
| Data | `Application` gains `template`, `leaveReason` (short reason, shown on registers), `letter` (name, registration no., program, department, semester, section, email, date, frozen at submit) and `attachments` (stored with `services/fileStorage`, area `applications`). Responses never include stored file names. | The letter must still read the same after the student changes section or semester. |
| API | `GET /applications/leave/form` (templates, leave types, the student's details from their account or latest enrolment, today's date, university name/address, limits); `POST /applications/leave` (multipart, `uploadMany` with type and size filters; files are removed again if the save fails); `GET /applications/:id/pdf`; `GET /applications/:id/attachments/:index`. PDF and files: the owner or an office that handles the application, else 403. The older JSON `POST /applications` with type Leave still works. | Ownership checked on the server for every download. |
| PDF | `services/leavePdf.js` (pdfkit, A4, one page): logo, university, Office of Student Affairs, application no. and status, date, To block, subject, letter, signature, details table, documents, FOR OFFICE USE box (status, decided by/on, remarks, attendance effect). Logo copied to `server/assets/feham-logo.png`. | Spec: A4 with name, logo and date; download as PDF. |
| Client | New `/student/leave` (sidebar "Leave Application"): status filter list with Download PDF and attachments; template cards; form with auto-filled details, letter text filled live from the template (editable, Reset to template), file checks before upload; live A4 preview (`components/leave/LeaveLetter.jsx`, scaled to fit, Full size view on desktop, Form/Preview toggle on phones). Student Applications links to it; Admin Applications shows the reason, student details, letter PDF and documents. | |
| Fixes from the walkthrough | The new application is added to the list at once instead of after the reload; phones hide the Full size button (narrower than the inline preview); file sizes under 1 MB show in KB. | |

## Spec v2 — P10: attendance, leave integration, staff attendance (16 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Registers | New `ClassAttendance` (one per offering + date, unique): records {student, status, source teacher / leave / override, leaveId, override reason}, Draft / Submitted, Super Admin change log. Only Submitted registers count. The LMS code check-in (`Attendance`) is kept unchanged and still counts on days without a submitted register. | Official per-class attendance with four categories, without removing the working check-in feature. |
| Leave integration | `Application` gains `leaveType` and `leaveImpact`. Approval calls `services/classAttendance.applyApprovedLeave` (all regular meetings and makeup sessions in the dates, max 120 days; Super Admin overrides are kept). Registers also merge approved leave whenever they are opened, so later enrolments are covered. A failure to apply never undoes the approval. | Spec: "after approval … all scheduled classes … automatically show Approved Leave". |
| Locks | Teachers can't set Approved Leave or change a leave / override row (400 `LEAVE_LOCKED`), on registers and makeup sessions alike. `PATCH /class-attendance/override` is Super Admin only and needs a reason. | Spec: only an authorised Super Admin overrides, recorded in the activity log (the audit middleware logs the call; the register keeps its own history). |
| Percentages | One service (`services/classAttendance`) for every view. New settings `attendanceLateWeight`, `attendanceLeavePolicy` (default Excused). `reportController`, the shortage report and the student dashboard now use it; the per-LMS-course summary (`/courses/:id/attendance/summary`) is unchanged. | "Calculate percentages according to university attendance policies"; one source of truth across dashboards. |
| Staff attendance | New `StaffAttendance` (staff + date, unique; Present / Absent / Late / Half Day / On Leave, check-in/out). Approved `StaffLeave` writes On Leave rows (Sundays skipped). Rights `hr.attendance.view/manage`. | Spec: teacher attendance, staff attendance, attendance reports. Teachers are staff records with category Teaching. |
| Client | `/teacher/attendance` is now the register (the old code check-in hub moved to `/teacher/attendance/checkin`); new `/student/attendance`; `/admin/attendance` tabs; HR attendance tabs; settings fields. Lists ignore out-of-date responses (`useLatest`), found in the browser walkthrough. | |
| Test fix | The verify audit check waits briefly before reading the failed-login entry, which is written after the response. | It failed once in seven runs. |

## Spec v2 — P9: calendar, classrooms, timetable, syllabus, makeup classes (16 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Calendar | `Semester` gains `totalWeeks` (14), `midtermEndWeek` (7), midterm/final exam dates, `holidays[]`, `prepDays[]`. `GET /timetable/calendar` gives the current week and period. | Spec: 14-week semester set by the Super Admin. |
| Classrooms | New `classrooms` collection (`roomNumber`, `building`, `floor`, `capacity` ≤ 25, `status`, `facilities`). Seeded deterministically (50 rooms, 1C1–5C10). A room can't shrink below a booked class; deactivating returns the affected classes for reassignment. | Spec's classroom module and numbering. |
| Shifts | `constants/timetable.js`; `ClassSection.shift` Regular / Weekend. Makeup classes may use a full slot or either half around the break. | Spec timings. |
| Official timetable | `ClassSchedule`, one per offering (unique index = max one regular class per subject per week). Teachers and sections are read from the offering, so reallocations follow automatically. Clashes are found by `services/timetable.js` (teacher, section, students enrolled in both, room) for weekly and date-specific bookings. Separate from the old personal `TeacherTimetable` page, which stays at `/teacher/timetable/personal`. | "Teachers cannot add to the official timetable"; the personal planner is kept, not rewritten. |
| Syllabus | `CatalogCourse.syllabus` (chapters → topics, weekly plan, practical work); per-offering `SyllabusProgress` rows (status, optional makeup session). | Topics are per course, progress per class taught. |
| Makeup | `MakeupRequest` (`MUR-NNNN`, status history, coordinator review, admin decision) and `MakeupSession` (date, time, room, attendance, topics covered). Permissions `admin.makeup.view/approve/schedule`, `dept.makeup.review`, plus timetable/classroom/syllabus rights added to the Coordination and Academic presets. | Spec's makeup workflow; approval and scheduling can be given to different offices. |
| Attendance | Makeup attendance is stored on the session and folded into the student's overall attendance. "Approved Leave" can't be set by hand yet; it will come from approved leave in P10. | No duplicate records; leave integration belongs to P10. |
| Fix | `services/settings.js` `cachedSettings()` fetched nothing on a cold start, so dashboards returned 500 after a restart; it now loads the settings. | Found in the browser walkthrough. |

## Spec v2 — P8: academic structure, curriculum, registration numbers (16 Dec 2026)

From the owner's second spec ("Feham LMS – functions and features" + the faculty/department/course list).

| Area | Built | Why |
|---|---|---|
| Data reset | `scripts/reset-db.js` (`npm run reset:db`, dry run unless `--yes`; refuses in production unless `ALLOW_DB_RESET=true`). Backs up all collections as Extended JSON and copies `server/storage` to `server/backups/<time>/`, empties the upload folders (the bundled sample e-books in `storage/products` stay), deletes all documents except Super Admin users and `systemsettings`. Refuses if no Super Admin exists. | Owner: "previous data all delete, only admin login saved"; a backup first so nothing is lost for good. |
| Structure seed | `scripts/seed-structure.js` + `scripts/data/fehamStructure.js`: faculties `FAC-<code>`, departments `DEP-<code>`, programs `PRG-<code>` (BS, 4 years, 8 semesters). A course title used by several programs is one catalog course (so merged classes work); used across faculties → General Education (`GEN-…`); Islamic / Pakistan Studies → University Required; Electives, FYPs, research project and internship are per program. Codes `<dept>-<semester><nn>`. Idempotent (`$setOnInsert`). | Owner's structure; no demo people, everything else is created from the dashboard. |
| Curriculum | `ProgramCourse` {programId, semesterNumber, catalogCourseId, courseType, sortOrder, status}, unique per program + course; keeps `CatalogCourse.programIds` in step. API `/academic/curriculum` (GET by program, POST, PATCH, DELETE; `admin.programs.edit`) and `POST /academic/curriculum/offer` (`admin.offerings.create`). | Hierarchy Program → Semester → Courses, managed in the Super Admin UI. |
| Sections | `ClassSection.semesterNumber` (program semester 1–20, default 1), separate from the term (`semesterId`). | "Offer semester" needs to know which curriculum semester a section is in. |
| Students | `User.registrationNo` (unique, partial index), `sectionId`, `currentSemester`, `academicStatus`, `graduatedAt`. A pre-save hook numbers new students `FU-<year>-<program code or GEN>-NNNN` from the atomic `Counter` model; admission approval sets section and semester. | Leave applications, reports and the student profile need a registration number; the count-based `nextSimpleId` can collide. |

## University Management System — Phase 7: dashboards (16 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Dashboard API | `/api/dashboard/{student,teacher,admin}` aggregates what each dashboard needs in one request, reusing the attendance, transcript and fee-record helpers. Nothing is stored. | Earlier dashboards made 4–6 calls and some figures (teacher "assignments to grade", performance bars) were estimated on the client. |
| Admin widgets | A fixed list of office widgets, each with the permissions that unlock it; the server builds only those the caller holds. University figures need Super Admin or `admin.reports.view`. | Spec: Super Admin sees university-wide stats; Sub Admin sees own-office widgets. |
| Online classes | New `CourseOffering.onlineClassUrl`, set by the offering's teacher from the dashboard and shown to its students. | Spec lists an "Online Classes link" in the student portal; there was no field for it. |
| Student timetable | Built from the teachers' `TimetableSlot`s of the student's courses. | No separate student timetable model was needed. |

## University Management System — Phase 6: admission, library, HR, IT, settings, reports (16 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Admission | A public, rate-limited form at `/apply` (no account needed; self sign-up stays closed) plus office entry. Approval creates the Student with a one-time password and enrolls them in all open offerings of one class section; the account email must be new. | Spec: "applications → approve → create the student User + enrollment". |
| Library | `Book` (copies / available) and `BookIssue`. Copies are taken with an atomic conditional update; fines are computed while a book is out and frozen on return. Members with an unpaid fine can't borrow. | Spec: books, issue / return, due dates, fines. |
| HR | New `StaffMember` (all employees) linked to a login by email, and `StaffLeave`. `FacultyMember` (teacher profiles) is unchanged; the teacher `LeaveRequest` (student leave noted by a teacher) is unchanged. | Spec: staff records. Staff leave added because `hr.leave.review` existed with no data behind it. |
| IT | `SupportTicket` with public replies and internal notes. Password resets reuse the existing reset route, which already accepted `it.accounts.reset`. | Spec: support tickets. |
| Settings | Password policy, academic calendar, library rules and the admissions switch live in the single `SystemSetting` document. The password policy is checked in the controllers for every new password; route validators were relaxed to length only, so the policy is the single rule. | Spec: university info, grading scale, attendance threshold, academic calendar, password policy. |
| Reports | Aggregated on request (no report tables), scoped by department for coordinators, exported as CSV (formula-safe) or landscape PDF (`pdfkit`). | Spec: department / teacher / student reports with CSV / PDF export. |

## University Management System — Phase 5: communication & student services (16 Dec 2026)

| Area | Built | Why |
|---|---|---|
| Announcements | The Phase 2 `Announcement` model now also carries university, department and office notices (audience, pinned, expiry). Office notices are always stamped with the publisher's own office. Department membership is derived (student: program of an active enrollment; teacher: department of a catalog course they teach; or `User.departmentId`) instead of a new field. | Spec: university-wide and department announcements. Deriving membership keeps one source of truth. |
| Notifications | New `Notification` collection (per user, read flag, 90-day TTL). `services/notify.js` writes rows and emits the existing `notification` socket event to `user:<id>`, so the bell works for users who were offline. Course announcements use it too. | Spec: "notification bell (Socket.io already exists)". |
| Messaging | `Conversation` (direct or office) + `Message`. Direct threads only between people who share a class (or staff); student ↔ "department" is implemented as the student ↔ **office** inbox, because Sub Admins are organised by office; the office answers as a team. | Spec: student↔teacher and student↔department messaging, with ownership checks. |
| Forum | One forum per LMS course (`ForumThread`, `ForumPost`), same access rule as the course (owner + enrolled). | Spec: per-course forum. |
| Applications | `Application` with routing rules, status workflow, remarks and history. The Student Affairs desk (`student_affairs.applications.*`) and the Super Admin see every office; other Sub Admins see their own office's applications. Student leave goes through here; the teacher `LeaveRequest` is unchanged. | Spec: applications routed to the right Sub Admin office; approved default "keep the teacher LeaveRequest". |

## University Management System — Phase 4: finance (16 Dec 2026)

New module for the Accounts office; the marketplace purchases (doc 07) are unchanged.

| Area | Built | Why |
|---|---|---|
| Fee structures | `FeeStructure` per program + semester number (optionally per intake session): fee heads, total, due days, late fine per day and cap. One Active structure per combination; archived ones stay for history. | Spec: "FeeStructure per program/semester". |
| Vouchers | `FeeVoucher` copies the heads and fine rules at issue time, so later structure edits never change issued vouchers. Bulk generation targets students with an Enrolled course in that program and semester (the enrollment carries the program); a unique index makes re-running safe. Status is stored (Unpaid / Partial / Paid / Cancelled); "Overdue" and the late fine are computed on read and frozen when the voucher is paid or the fine is waived. | Spec: generate, due date, status, fine. Computing the fine avoids a daily job. |
| Payments | `FeePayment` with receipt numbers. Recording uses an optimistic update on `paidAmount`, so two payments at the same moment can't overpay; a voucher with payments can't be cancelled. | Money records must be consistent. |
| Online payment | Reuses the existing payment setup: the same demo mode (no Stripe key, not production) and the same Stripe webhook, which now sends sessions with `metadata.feeVoucherId` to `financeController.handleFeeCheckout` and all others to the marketplace as before. Idempotent by `FeePayment.onlineSessionId`. | Spec: "reuse the payment flow if it fits". |
| Access | Accounts preset rights `finance.fees.view/manage`, `finance.vouchers.manage`, `finance.payments.record`, `finance.reports.view`; students reach only `/finance/my*` and only their own vouchers (others → 404). | Ownership rule from the spec. |

## University Management System — Phase 3: examination (16 Dec 2026)

New module; the LMS quiz gradebook (doc 02) is unchanged and separate from official exam results.

| Area | Built | Why |
|---|---|---|
| Exams | `Exam` per academic offering: type, title, `startsAt` + duration (`endsAt` stored), room, total marks, weightage (% of the course), instructions, `marksStatus` Draft → Submitted → Published, review remarks. Scheduled by the Examination office (`exam.schedule.manage`); room and section clashes (merged sections included) are refused with 409. | Spec: exam schedule and marks entry per offering. |
| Marks | `ExamMark` (exam, student, marks or absent). Only the teacher allocated to the offering (`CourseOffering.teacherId`) enters them, only after the exam has started, and only while Draft. Submitting needs a mark or "absent" for every enrolled student. The office returns (with remarks) or publishes; published marks are locked. | Spec: "Teacher enters marks; the Exam Sub Admin reviews and publishes." Teachers use the offering allocation, not the LMS course owner, because exams are official records. |
| Results | `CourseResult` per student and offering, computed when the office publishes the offering's result: weighted percentage → grade and grade points from the grading scale → pass/fail, with a per-exam breakdown. Publishing is refused (`RESULTS_NOT_READY`) unless the exam weightages total 100 % and all exams are published. Republishing recomputes (e.g. after a grading-scale change); students who left lose their result. | Stored results keep transcripts stable when settings change later; republishing is explicit. |
| Grading policy | `SystemSetting.gradingScale` (grade, minPercent, gradePoints) + `passingPercent`; default HEC-style 4.0 scale. Edited by `exam.grading.manage`; validated (unique grades, unique minimums, lowest at 0 %, points never rise as % falls). | Spec: grading policy in settings. Phase 6's settings page will link here. |
| GPA / CGPA / transcript | Semester GPA and CGPA are credit-hour weighted; a repeated catalog course counts once in the CGPA (latest attempt). Transcript JSON + PDF (`pdfkit`, A4, Feham navy/teal) for the student (own) and for `exam.transcripts.view`. | Spec: GPA/CGPA, transcript view and PDF (`pdfkit` was the approved choice). |
| Visibility | Students get the schedule (no marks) and only published marks/results. | Spec: "Students see only PUBLISHED results." |
| Housekeeping | Mongoose's deprecated `new: true` option replaced by `returnDocument: 'after'` across the server. | Removes a warning on every update. |



## Terms, admission batches, roll numbers, exam schedules and improvement exams (22 Dec 2026)

Reuses the existing models (`AcademicSession` + its `Semester` term, `ExamSchedule` is the only new period model); no module was duplicated.

| Area | Built | Why |
|---|---|---|
| Terms | A session is one Fall (F, Sep–Jan) or Spring (S, Feb–Jun) term, named by the calendar year it starts in: Fall 2027 = `F27`, Spring 2028 = `S28`, academic year 2027–2028 (`services/academicTerms.js`). Fields added: `year`, `description`, `admissionStatus`, `generated`, `activatedAt`; status adds `Cancelled`. The standard months are `SystemSetting.termCalendar` (editable in Academics → Terms → Term calendar). | Spec: configurable Fall/Spring definitions, history never overwritten. |
| Generating terms | `POST /academic/sessions/generate` creates the next terms as **Upcoming** (never published or activated by itself); `POST /academic/sessions/:id/status` activates, deactivates, cancels, postpones (shifts every date of an Upcoming term) or opens/closes admissions. Optional scheduler step `ensureTermsAhead` runs only when `termCalendar.autoGenerate` is on (default off). A term already used for admissions keeps its code. | Spec: generated terms are reviewed and approved by the Super Admin. |
| Admission batches | `AdmissionBatch` (program + admission term; faculty, department, duration, expected graduation year, roll counter). Read in Academics → Admission Batches (student count, roll range, student list). Permissions `admin.batches.view` / `.manage`. | Spec: a student belongs to a batch for life. |
| Roll numbers | `PROGRAM-F27-n` (`BSCS-F27-1`). Atomic counter on the batch + `RollNumberLedger` with a unique `roll`, so a number is never repeated or reused, even after a student is deleted. Issued by the `User` pre-save hook; the student's program is required. `registrationNo` mirrors `rollNumber` so the login (by roll number) and the old screens keep working; it replaces `FU-2026-BSCS-0001`. Never changes on promotion or section change. Super Admin correction `POST /academic/students/:id/roll-number` needs a reason, is checked against the ledger, is written to the student record (`RollNumberChanged`) and the audit log. | Spec §12: permanent unique university ID. |
| Exam schedules | `ExamSchedule`: term, type (Midterm/Final/Improvement/Makeup), dates, announcement date, instructions, shift (All/Regular/Weekend), scope (university/faculty/department/program/class), status Draft → Published → Cancelled; upcoming/ongoing/completed follows the dates. `/api/exam-schedules`: students and teachers get only the Published schedules that apply to their class (teachers: every class they teach); staff with `exam.schedule.*` see all. A published schedule is kept (cancel, never delete); a completed one cannot be edited. A published university-wide Midterm/Final also fills the Semester's exam-week dates that the timetable reads. | Spec: Regular and Weekend with separate dates, role-filtered visibility. |
| Calendar | `calendarController.listEvents` adds one read-only event per applicable published schedule; the Semester's own midterm/final event is hidden for a term that has a published schedule of that type, so nothing appears twice. | Spec: no duplicate events. |
| Improvement exams | `ImprovementRequest`: student asks (passed subject, grade points below `improvementPolicy.maxEligibleGradePoints`, attempts below `maxAttempts`, an Improvement schedule open for them) → Examination office approves/rejects (`exam.improvement.manage`) → records marks → grade from the grading scale. The original `CourseResult` is never changed. `transcriptFor` lists every attempt and counts the **best** (default) or the **latest** attempt (`improvementPolicy.resultPolicy`). | Spec: keep the original, show full history, configurable policy. |
| Roll-over | Session end now follows the new naming (Fall 2027 → Spring 2028 → Fall 2028) and keeps roll numbers. | Same automation, new names. |
| Migration | `npm run migrate:terms` renames old sessions in place (`FALL27-28` → `F27`, `SPR27-28` → `S28`), moves a term whose dates were in the wrong year to its standard dates, and gives every student without a roll number one. Safe to repeat. | Existing data. |
| Tests | `npm run verify` is now the focused suite for all of the above (22 checks, isolated `feham_verify` database). The older, wider suite is kept as `scripts/verify-legacy.js` (`npm run verify:legacy`); it still contains checks for modules removed in the audit and is retired. | The old suite could not pass any more. |

## Admin look: one design for every admin page

- **Hub tab bar** is a rounded pill bar; the open tab is a filled teal pill; workflow steps show as chips ("1 • TERMS").
- **Summary cards** (`components/admin/HubStats.jsx`) sit under the tab bar of each of the six hubs. They are fed by `GET /api/admin/hub-stats?hub=…` (`controllers/hubStatsController.js`, active admins only, counts only) and reload when the open tab changes.
- **A tab's heading and its table form one card** (`.acad-embedded > .afac-head` joined to `.afac-table-card`), tables use small uppercase column heads, and status pills carry a dot.
- **Row actions** (`RowActions` in `AcademicUI.jsx`): the first button stays in the row, further ones fold into a "…" menu (a fixed-position portal, so a table's horizontal scroll never clips it).
- Styles: `client/src/admin-skin.css` (loaded after `motion.css`). `npm run verify` has a check for the stats endpoint.

## Teacher assignment visibility fixes

- **Cause:** a teacher given a subject as *Assistant* on a course with no primary teacher never became the offering's teacher, so the student's course list ("Teacher not assigned yet"), the teacher's dashboard and the admin teacher list (which only read a static profile snapshot) all stayed empty.
- `assignTeacher`: the first teacher on a course is made its primary even if "Assistant" was chosen (`promoted` flag, shown in the confirmation). If saving the offering fails, the new allocation is undone.
- `reconcileAssignments()` (`services/teacherAcademics.js`) runs at server start: promotes an assistant-only course's first assistant and copies every active primary allocation onto its offering (LMS course, status Active, student enrollment sync). Idempotent.
- Admin teacher list/profile now merge the live courses (primary from offerings, assistants from allocations, with section and term) with the stored ones.
- `npm run verify` check "assignment: …" covers offering, student view, admin list, teacher dashboard and the repair (24 checks).

## After the UMS + AI merge: AI chat fixes

- **Why the chat failed:** (1) after the merge every chat needed the user's own provider key; with none saved the engine answered 400 `AI_KEY_REQUIRED`, and the server showed it only as "AI engine error (HTTP 400)" because the error body of a streamed request was never read. (2) The merged chat window no longer listened for `feham:open-assistant`, so the sidebar "Meet Feham AI → Chat" buttons did nothing.
- **Fix:** a Gemini user with no key of their own is answered with the university key from `ai-engine/.env` (`GEMINI_API_KEY`, read in `app/core/config.py`, used in `app/core/provider_credentials.py`; `server/src/services/userAIProfile.js` no longer refuses). A user's own saved key still takes priority, and other providers still need one.
- `readStreamedError` (`server/src/services/aiEngineClient.js`) reads a streamed error body, so users see the real reason.
- `FloatingChatbot.jsx`: listens for `feham:open-assistant` again, uses the Feham launcher ("Ask Feham AI" + robot), the teal Feham colours, and a full-screen sheet on phones.
- `npm run verify` now runs the UMS suite (`scripts/verify-ums.js`, 25 checks incl. a live AI chat check). The merged LMS suite is `npm run verify:lms`; it still imports the removed `Product` model, so it does not start yet.

## University Structure: linked filters and paging

- `StructureFilters` (`client/src/components/admin/AcademicUI.jsx`): faculty → department → program selects that narrow each other. A faculty limits the department list to its departments and the program list to their programs; changing a parent clears the child choices. Used on Courses (faculty/department/program), Degree Programs (faculty/department) and Curriculum (faculty/department narrow the program picker).
- `GET /api/academic/programs?facultyId=` returns the programs of that faculty's departments (when no `departmentId` is given).
- Courses paging: only the newest list request may fill the table (request counter), so a slower older answer can no longer replace a filtered page with the unfiltered list. The table stays on screen (dimmed) while the next page loads instead of collapsing; a page past the end steps back to the last page. New `Pager` shows "Showing 16–30 of 44" with numbered pages. The same stale-answer guard is in the Faculties/Departments/Programs list hook.
- `npm run verify` check "structure filters: …" (26 checks).

## Deep audit fixes (after the merge)

- **UMS AI features restored.** The merge replaced `server/src/routes/ai.js` and `controllers/aiController.js` with the AI-chat versions, so `/api/ai/me`, `/policy`, `/usage`, `/assistant`, `/drafts*`, `/chat-token` and `/my-report` were 404. Because `useAiFeatures()` reads `/api/ai/me`, every AI button (quiz generator, teacher assistant, My Reports) was hidden. They now live in `routes/aiFeatures.js` + `controllers/aiFeaturesController.js` (the pre-merge code), mounted on `/api/ai` after the chat routes; `services/aiEngineClient.js` exports `callEngine` again. In the engine, `main.py` registers `routers/academic.py` again (`/assistant/generate`, `/reports/student`), which now passes the university Gemini key.
- **sanitizeFilter fixes:** `teacherToolsController.officialSlots` (`courseOfferingIds: { $in }` inside a trusted `$or`) made `GET /api/teacher/dashboard-extras` 400 for every teacher; `adminController` had `teacherId: { $exists: false }` in the same shape. Inner operators are now wrapped with `mongoose.trusted`. A scan of all `$or`/`$and` and `trusted([...])` arrays found no others.
- **No blank pages:** a catch-all `NotFound` page (`pages/NotFound.jsx`) and `/forgot-password` (`pages/ForgotPassword.jsx`: passwords are reset by the university office); the login form links to it.
- **Large screens / TVs:** `client/src/screens.css` (loaded last) raises the root font size from 2400px (19px), 3000px (22px) and 3600px (26px), so rem-sized UI scales on 2K/4K screens; Tailwind breakpoints are unchanged. Pager and "…" buttons are at least 40px on phones.
- **AI memory never saved:** `ai-engine/app/routers/chatbot.py` passed `(user_id, message, key, answer)` to `_schedule_automatic_memory(user_id, user_message, answer, gemini_api_key)`, so the answer text was sent to Gemini as the API key ("API key not valid"). The parameter order now matches the callers; extraction saves memories again.
- **Demo data:** 200 teachers and 1000 students (Spring 2028, 12 programs × semesters 1–2 × sections A/B) were added through the app's own services; every added id is listed in `feham-demo-seed-manifest.json` (next to the repo, not in it) for removal.
