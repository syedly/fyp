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
| Seed | `seed-admin.js` reset the Super Admin's password to a fixed one on every run, also in production | Refuses in production like the other seeds; creates missing accounts only (`--reset-passwords` to reset); adds one Sub Admin per office (`admission@`, `exams@`, `studentaffairs@`, `coordination@`, `accounts@`, `hr@`, `academic@`, `library@`, `it@feham.com`, password (not published)). | Consistent, safe demo data. |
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
| Class times (now 1 to 5 hours, see "Class times and the 14-class term") | Fixed slots only | `startTime` + `duration` (30–240 min, inside 8:00–21:00) as an alternative to the slot, with `GET /api/timetable/check-time` running the same room / teacher / section / shared-student checks | Spec: day, time and duration chosen by the office |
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
| Shifts | `constants/timetable.js`; `ClassSection.shift` Regular / Weekend. Makeup classes may use a full slot or either half around the break (since 30 Dec 2026 a slot or an own time, see "Class times and the 14-class term"). | Spec timings. |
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

## Data audit, early warning, course feedback, GPA planner (24 Dec 2026)

- **Audit:** 61 read-only integrity rules ran across all academic collections. The only gap was in demo data (an interrupted seed sync left 302 missing auto-enrollments). The app's `autoEnroll.syncSection` repaired it. No app bug was found.
- **Shared scope:** `server/src/services/offeringScope.js` holds `OFFERING_POP`, `offeringView`, `officeAccess(user, allPerms, deptPerms)` (all offerings, or the coordinator's own department), `scopedOfferings` and `canSeeOffering`. The early-warning and feedback controllers both use it.
- **Early warning:** `services/riskSignals.js` `riskFor(offerings, { studentIds })` computes everything from live data and stores nothing:
  - Attendance comes from `classAttendance.entriesFor` under the attendance policy.
  - Coursework counts past-due assignments of the offering's LMS course(s), via `lmsTargets`, so merged classes and `targetOfferingIds` are honoured.
  - Scores are graded assignment marks, gradebook quiz scores and published exam marks.
  - `classesToRecover` gives how many classes in a row bring attendance back to the threshold.
  - Routes, at `/api/watch`:
    - `GET /me` (Student)
    - `GET /teacher` (own offerings)
    - `GET /admin` (attendance or report permissions; coordinators see their own department)
    - `POST /warnings`: in-app `academic-warning` notifications, only to students who are still flagged, at most one per course per day.
- **Course feedback:** a new `CourseFeedback` model, unique per offering + student.
  - The five questions are in `FEEDBACK_QUESTIONS`.
  - New settings: `courseFeedbackOpen` and `feedbackMinResponses` (default 3). Results below the minimum are `locked`. Comments are shuffled and returned without dates or ids.
  - Routes, at `/api/feedback`:
    - `GET /me`
    - `POST /` (enrolled, live offering only; 409 if already given or if feedback is closed)
    - `GET /teacher`
    - `GET /admin` (teacher or report permissions)
    - `PATCH /settings` (`admin.settings.edit`)
- **GPA planner:** `services/gpaPlanner.js` `whatIf(transcript, planned, scale, target)` uses the transcript's rules: weighted by credit hours, and the latest result per course counts. A planned grade replaces an earlier result of the same course. Routes, at `/api/gpa` (Student only):
  - `GET /planner`: CGPA, current courses with the score so far and a suggested grade.
  - `POST /what-if`: grades must be on the grading scale, for the student's own live courses only.
- **Client:**
  - Pages: `pages/AcademicStanding.jsx`, `pages/CourseFeedback.jsx`, `pages/GpaPlanner.jsx`, `pages/admin/AdminAtRisk.jsx` and `pages/admin/AdminFeedback.jsx`.
  - Store: `lib/insightStore.js`. Styles: `insights.css`, loaded before `screens.css`.
  - Sidebar links and hub tabs: `/admin/at-risk` and `/admin/feedback` in Teaching & Exams.
  - Responsive check: 9 breakpoints with no overflow. The GPA list wraps on phones.
- `npm run verify` has 30 checks; 3 are new: early warning, course feedback and GPA planner.

## Student and teacher portals in the admin style (25 Dec 2026)

- **Hub definitions:** `client/src/lib/portalHubs.js` `PORTAL_HUBS` lists each role's hubs.
  - Hub fields: `path`, `label`, `icon`, `title`, `subtitle`, `also` (detail-page prefixes that keep the hub highlighted) and `tabs`.
  - Tab format: `[key, label, screenPath, group?, aiFeature?]`.
  - Helpers: `hubTabFor(role, path)`, `hubPrefixes(hub)` and `visibleTabs(hub, aiFeats)`.
- **Components** (`client/src/components/portal/`):
  - `PortalSidebar.jsx`: the shared sidebar, with the admin sidebar's markup and classes (`adash-*`), and `useSidebarCollapsed(prefix)`.
  - `PortalHub.jsx`: a hub page with tabs (`?tab=`), with the same markup as `AdminHub` (`hub-tabs-wrap`). The tab screen renders under `EmbedContext`, and the open tab scrolls into view on phones.
  - `PortalFrame.jsx`: puts any page inside the user's own portal (Student, Teacher or Admin layout) at full width. It sets `FrameContext` (`frame.js`), and `PageNav` then draws a slim `portal-pagebar` in place of its top nav.
  - `EmbeddedBody.jsx`: what a layout renders inside a hub tab or an already-framed page. The page's title becomes an h2, and a `rightPanel` goes in a two-column split.
- **Layouts:**
  - `StudentDashLayout` and `TeacherDashLayout` render `EmbeddedBody` when embedded or framed, so the chrome is never drawn twice. Their right column is shown on `/dashboard`, or when a page passes `rightPanel`. Otherwise the body gets `afac-body` (full width, the same rule as the admin pages).
  - `TeacherDashLayout` takes `coursesLoading`.
  - `AppShell` gives teachers the teacher portal (it used to give them the top nav).
  - `RoleLayout` renders `EmbeddedBody` inside student and teacher hubs.
- **Routes (`App.jsx`):**
  - Hub routes are generated from `PORTAL_HUBS`, guarded by role.
  - `PORTAL_SCREENS` maps each screen path to its component.
  - `<Hubbed>` wraps each screen route: for a role whose hub holds that screen, it redirects to `hub?tab=key` and keeps the other query values (`tab` becomes `view`). Admins still get the plain page.
  - These pages are wrapped in `<PortalFrame>`:
    - `/quizzes`, `/quiz/create`, `/quiz/join`, `/quiz/:id/manage`, `/quiz/:id/results`, `/quiz/:id/live-monitor`
    - `/grades`, `/gradebook/:courseId`
    - `/workspace`, `/skills`, `/integrations`, `/schedules`
    - `/assignments/:id`, `/courses/:id/attendance`
  - `CourseDetail` frames itself except for the course's own teacher, who gets the teacher course dashboard as before.
- **Page changes:**
  - `StudentExams` reads `?view=` (the hub owns `?tab=`); links to results now point to `/student/academics?tab=exams&view=results`.
  - `Workspace` keeps the other query values when it selects an item.
  - `QuizJoin` hides its own logo row inside the portal.
- **Styles:** `client/src/portal.css`, loaded last. It removes the old page shells' full-screen height and padding inside the portal, and styles the page bar, the embedded split and the smaller hero titles inside tabs.

## Admin AI assistant (25 Dec 2026)

- **Retrieval design:** the AI looks people up in the live database, not in a vector index. A person's record is structured data that changes every day, so exact database retrieval with the admin's permissions is more accurate than embeddings. The tool result is the only source for the answer (the SKILL.md tells the model not to guess).
- **`/api/admin-ai`** (requireAuth, plainQuery):
  - `GET /people?q&role&limit`: `personDossier.searchPeople`. Every word of the name must match. Ids match without dashes or spaces (each character may be followed by a separator). It also searches FacultyMember (facultyId, employeeId, CNIC, mobile, displayName) and AdmissionApplication (CNIC, phone, applicationNo). Results are scoped by `accessFor(user)`: `officeAccess` for students and teachers, a coordinator's own department.
  - `GET /people/:id[?view=sections]`: `dossierFor` gives the student or teacher record. `sections` (from `dossierPdf.dossierSections`) drives the report page.
  - `GET /people/:id/pdf`: `dossierPdf.sendDossierPdf` (pdfkit, portrait A4).
  - The record and PDF write an audit entry (`resource: 'person-record'`).
  - `GET /allocation/gaps?q&limit` (allocation view/manage): `aiAllocation.allocationGaps` lists live offerings with no primary teacher, plus `ta.eligibleTeachers` (top 3) per offering.
  - `POST /allocation/assign` (allocation manage): `ta.assignTeacher` plus a notification. Coordinators are limited to their own department.
- **Skill enablement:** `skillController.listActiveSkills` adds `adminSkills(req.authUser)` to `enabledBuiltIns`, based on permissions. ai-engine `chatbot.py` `ADMIN_SKILLS` adds a skill when the server listed it.
- **ai-engine skills:** `skills/admin_people_records`, `skills/admin_teacher_allocation` and `skills/admin_calendar_events` call the server with the admin's Authorization header. The calendar skill calls the existing `/api/calendar/events` and returns today's date in Pakistan time (UTC+5).
- **Client:**
  - `pages/admin/AdminPersonReport.jsx`: `AdminPeopleLookupPage` is the People hub tab `lookup` (TAB_PERMS `/admin/people-lookup`). `AdminPersonReportPage` is at `/admin/people/report/:id`.
  - `MarkdownPreview` renders `[text](/path)` as a router `Link`.
  - Styles: `pr-*` in `insights.css`.

## AI chat roles and person search (25 Dec 2026)

- **Role intro.** `chatbot.py` `SYSTEM_PROMPT` now begins with `{role_intro}` and `{today}`. `ROLE_INTROS[Admin|Teacher|Student]` is chosen by `_role_of(user)` from the verified JWT; an unknown role falls back to Student.
- **Admin tools.** The admin skills are added only when the role is Admin. Learner skills are removed for admins. `_admin_person_prefetch` adds `admin_people_records find` results to the system context for short person-like admin messages. Allocation, calendar and list requests are skipped, and a failed search adds nothing.
- **Search.** `searchPeople` removes the `FILLER` request words, then runs an exact all-words pass. If that finds nothing, it runs a close pass on three-letter word prefixes. Every result carries `match: 'exact' | 'close'`.
- **Skill notes.** The `admin_people_records` skill adds a `note` for close matches and for no matches.
- **Client.** `client/src/lib/chatRoles.js` holds the badge, greeting, scope and starter prompts for each role. It is display only; the server still decides which tools each user gets and checks permissions on every call.

## AI chat PDF actions, theme, history delete (25 Dec 2026)

- `client/src/components/ChatReportActions.jsx`: for Admin users, finds `/admin/people/report/<id>` links in an assistant reply (at most 5) and shows Download PDF (`apiDownload('/admin-ai/people/:id/pdf')`) and Open report. The server checks the permission again for each download.
- `MarkdownPreview` link pattern now accepts `[label](<url>)`.
- `chatThreadController.deleteThread` / `deleteAllThreads`, routed as `DELETE /api/ai/threads[/:threadId]`. Both are filtered by `userId: req.user.sub`.
- The chat theme is an override block at the end of `index.css`: logo navy #1E3150 with teal #14B8A6 / #2DD4BF.
- (later) `FloatingChatbot` no longer auto-loads `threads[0]`. Each time it is opened from closed it calls `startNewChat()`, except for a `?threadId=` link or while streaming.
- `chatThreadController.renameThread` is routed as `PATCH /api/ai/threads/:threadId`, filtered by the owner, with `timestamps: false`.

## Speed caches and fewer DB rounds (26 Dec 2026)

- `config/db.js`: `maxPoolSize 50, minPoolSize 10, maxConnecting 8, family 4`.
- `services/authCache.js`: TTL 5 s, at most 5000 entries, with a generation counter. `middleware/auth.js` uses `lookup(sub, loader)`. `AUTH_USER_FIELDS` adds `sectionId programId`. The User model's save, query-write and insertMany hooks call `clear()`.
- `services/settingsVersion.js` and the `SystemSetting` hooks bump the version. `services/settings.getSettings` is cached for 30 s against that version, and upserts only when the document is missing.
- `services/responseCache.js`:
  - `cacheGet(ttl = 60 s)` is keyed by `userId|originalUrl`, holds at most 3000 entries and has a generation guard.
  - `clearOnWrite` (in `app.js`) clears the cache when any non-GET request finishes, except login, refresh and logout.
  - A global Mongoose plugin clears it after save, query writes and insertMany. It skips subdocuments, `AuditLog`, and saves that change only `refreshTokenHash` / `lastLoginAt`.
  - `Model.bulkWrite` is wrapped so it also clears the cache.
  - It must be required before any model loads.
- Handlers changed to run independent queries together:
  - `dashboardController` (student, teacher);
  - `timetableController.my`;
  - `academicWatchController.myStanding` and `teacherWatch`;
  - `riskSignals`, `calendarController.listEvents`;
  - `examSchedules.visibleFor` and `audienceOfSections` (one aggregate with `$lookup`);
  - `applicationController.letterDetails`;
  - `results.transcriptFor`, which skips the Semester query when there are no results.
- `app.js`: CORS `maxAge: 7200`.
- `client/src/lib/api.js`: `apiJSON` shares identical concurrent GETs by `token+path`, handing each caller a `structuredClone`. Non-GET requests, and requests with a body or a signal, are not shared.

## Login page redesign (26 Dec 2026)

- `client/src/pages/Login.jsx` is standalone and does not use `AuthShell`. Its styles are in `client/src/login.css` (prefix `fl-`, Inter font).
- `client/src/components/LoginBackdrop.jsx` holds the SVG pieces, drawn in the design's 1344×756 coordinates. Each piece's `viewBox` crops its own region, and CSS anchors each piece to a corner.
- `client/public/feham-login-bg.webp` is the background colour field, fitted from the design with a 2D polynomial. The CSS gradient is its fallback.

## Program timetable sheet and auto-generate (26 Dec 2026)

- `server/src/services/timetableSheet.js`:
  - `programSheet({ semesterId, programId })` builds the rows of each semester, each section's offerings, the merged partners, the schedule (the host's slot for merged members), strength and status.
  - `autoMerge(...)` groups by shift, normalised title and credit hours, then by teacher. First-fit decreasing packs each group into bins no larger than the largest active room, and `mergedClasses.createMerge` merges each bin. Different-teacher groups become suggestions.
  - `mergeWithTeacher(...)` runs `evaluate` first, ignoring the teacher problems, then `teacherAcademics.assignTeacher` for each offering, then `createMerge`.
- `timetableController`:
  - The auto-schedule core was split into `placeClasses` / `placeOfferings`. They take a section or program scope, and also place merged hosts that lie outside the scope.
  - New handlers: `programSheet`, `autoGenerate`, `mergeSuggestion`.
  - `publishSchedule` accepts `programId`.
  - Department coordinators are limited to programs of their own department.
- Routes (`/api/timetable`):
  - `GET /sheet` (timetable view);
  - `POST /auto-generate` (timetable manage; merging needs `admin.merged.manage`);
  - `POST /merge-suggestion` (timetable, merged and allocation manage);
  - `programId` on `/publish` and `/auto-schedule`.
- Client:
  - `pages/admin/TimetableSheet.jsx`, styled by `timetable-sheet.css`;
  - `AdminTimetable.jsx` adds the `program` mode (the default) and reuses `SlotPicker` for edits;
  - new `timetableStore` functions `programSheet`, `autoGenerate`, `mergeSuggestion`, `unmerge`.

## One section per program semester; divide and join (28 Dec 2026)

- `server/src/services/sectionSplit.js`:
  - `splitPreview(sectionId, { order })` returns the section, suggested names for the two parts (see the next section; the office types its own), its students in split order and its live courses.
  - `splitSection({ sectionId, moveCount, order, keepTeachers, actor })` does four things:
    1. It creates the new section with the same program, term, program semester, shift and capacity.
    2. It copies every live offering of the section (status Planned, no slot).
    3. It moves the last `moveCount` students (by roll number or by name). Their `Enrolled` rows are re-pointed to the copies, and they leave the old LMS course unless they are still enrolled through another offering that shares it.
    4. With `keepTeachers`, `teacherAcademics.assignTeacher` gives each copy the old teacher. A refusal such as `WORKLOAD_LIMIT` leaves that copy unassigned and is reported.
    - It writes `SectionChanged` record events.
  - `joinSections({ sourceId, targetId, actor })` only joins sections with the same program, term, program semester and shift. It refuses with 409 when a course is in an active merged class.
    - It moves every student.
    - For a course both sections take: duplicate enrollments are dropped, the rest move to the target's offering, the source's slot is deleted, its allocations are `Cancelled`, and the offering becomes `Cancelled`. Its lectures, quizzes and marks are kept. Its LMS course is handed over unless another live offering uses it.
    - A course only the source takes moves to the target.
    - The source section is deleted, or archived as `"<name> (joined SEC-…)"` when cancelled offerings still point at it.
- `autoEnroll.placeStudent` no longer opens a second section when the first is full. It picks the emptiest section (one with free seats first) and returns `overCapacity`. Only a program semester with no section gets a new one.
- `autoEnroll.syncOffering` now skips students already enrolled: one `distinct` query instead of one lookup per student. LMS and merged-class membership is still refreshed in bulk. `freshId` is exported.
- Routes (`/api/academic`):
  - `GET /sections/:id/split` (sections view);
  - `POST /sections/:id/split` (sections create + edit; `moveCount` 1–1000, `order` roll|name, `keepTeachers`; copying teachers also needs `admin.allocation.manage`);
  - `POST /sections/:id/join` (sections edit + delete; `intoSectionId`);
  - `GET /sections` now also returns `students` per section.
- `timetableSheet.programSheet` lists only active sections and adds `maxCapacity`.
- Client:
  - `components/admin/SectionDivide.jsx` (`DivideSectionModal`, `JoinSectionModal`), used on the timetable sheet and on Class Sections.
  - `TimetableSheet.jsx` is redesigned: a Generate / Check & fix / Publish step bar with progress, semester pills, a legend, one block per semester with its section chips (students/capacity, Divide, Join), and empty semesters folded into one line.
  - `AdminTimetable.jsx` opens on the first program that has a section this term, and the program list shows section counts.
- `server/scripts/one-section.js` (dry run by default, `--apply`) joins every extra section into the first, using `joinSections`.

### Section names chosen by the office (28 Dec 2026)

- A program semester's single section is named after it: `autoEnroll.defaultSectionName(code, n)` gives `"BSCS Sem 1"`. `placeStudent` opens new sections under that name (`"… (2)"` if an old section holds it). Nothing is lettered automatically any more.
- `sectionSplit.checkName(raw, section, except)`: trims and collapses spaces, 1–60 characters, and refuses a name another section of the same program and term already uses, case ignored (400 `NAME_REQUIRED`, 409 `NAME_TAKEN`).
- `splitSection` takes `newName` (required) and `keepName` (optional, the staying part's new name); the two must differ (400 `SAME_NAME`). `splitPreview` returns `suggestedNames` (`"<name> A"` / `"<name> B"`, or `1/2`, `Morning/Evening` when those are taken) instead of `keepAs` / `newName`.
- `joinSections` takes an optional `name` for the section that stays (e.g. back to `"BSCS Sem 1"`).
- `createSection` and `updateSection` use `checkName` too; a clash is 409 instead of a 500.
- Routes: `POST /sections/:id/split` accepts `keepName`, `newName` (text ≤ 60); `POST /sections/:id/join` accepts `name`.
- `admissionController.sectionsFor` lists only active sections.
- Client:
  - Divide dialog: two name fields (the new one required, with a one-click suggestion), shown on the roster preview.
  - Join dialog: "Name of the joined section", offering `"BSCS Sem 1"` when one section will remain.
  - `RenameSectionModal`: a Rename button on every section chip of the timetable sheet.
  - Class Sections: closed (archived) sections are hidden behind "Show closed"; Add Section fills `"<code> Sem <n>"` as the program and semester change.
  - Course Offerings: the status filter defaults to "Running (not cancelled)".
- `server/scripts/section-names.js` (dry run by default, `--apply`) renames lettered single sections (`BSCS-1A` → `BSCS Sem 1`, Weekend ones get `" Weekend"`) and old joined ones (`BSCS-1B (joined SEC-015)` → `BSCS Sem 1 (closed SEC-015)`).

## Timetable: all 8 semesters, autopilot, 3D design (28 Dec 2026)

- `timetableSheet.programSheet`:
  - A semester without an active section this term now carries `curriculum: [{ code, title, creditHours, type }]`, taken from the active `ProgramCourse` rows.
  - The summary adds `emptySemesters` and `plannedCourses`.
  - Rows and sections are unchanged.
- New `server/src/services/timetableAutopilot.js`:
  - `openSemesters({ program, semester, numbers, by })`:
    - Opens one section `"<code> Sem <n>"` for each listed semester that has no active section, through `autoEnroll.syncSection`, so the curriculum courses come with it.
    - Skips a semester that already has a section, and one with no curriculum course.
  - `assignMissingTeachers({ programId, semesterId, actor })`:
    - For every live course of the program's active sections without a primary teacher, ranks teachers with `teacherAcademics.eligibleTeachers` (fresh for each course) and assigns the first available one.
    - Tries up to 3 candidates, through `assignTeacher`, so eligibility, duplicates and workload are enforced. Nothing is overridden.
- `POST /api/timetable/autopilot`:
  - Body: `{ semesterId, programId, openSemesters: [1–20], assignTeachers, generate }`. Requires `admin.timetable.manage`.
  - Each step also needs its own right: `admin.sections.create` and `admin.allocation.manage`. A missing right reports `denied` for that step.
  - Coordinators are limited to their department's programs.
  - Assigned teachers get one notification each.
  - `generate` runs the same `generateFor` (merge, then place as drafts) that Auto-generate now uses. Nothing is published.
- Client `TimetableSheet.jsx`:
  - An Autopilot panel: a rotating 3D cube, three toggle steps with hints and permission states, and a Run button. A result modal shows counts, assigned and unassigned teachers, and links to the timetable details.
  - Semesters that are not opened show their curriculum as course cards, with an "Open Semester N" button. They are hidden when printing.
  - Pills show planned course counts, and the legend has "Not opened".
  - Pointer-following 3D tilt (`.tts-3d`) on step cards, autopilot steps and course cards.
  - Semester blocks and cards enter one after another, the logo floats and the header shines, and the draft progress bar has moving stripes. All motion is switched off under `prefers-reduced-motion`.
  - Below 640px, each timetable row becomes a card (`data-label` per cell, and only the teaching day is shown).
- CSS fix: the `font: <w> <size>/<lh> inherit` shorthands were invalid and ignored. They are replaced with longhands.


## Timetable print and PDF (28 Dec 2026)

- New `server/src/services/timetablePdf.js`, `sendTimetablePdf(res, { sheet, term, numbers, onePage, university })` (pdfkit):
  - A4 landscape. Every page has the Feham header, the degree and term band, a legend, the date and "Page n of m".
  - One block per semester. A semester that fits on a page is never cut; a longer one continues with its column headings repeated.
  - `onePage` scales the chosen semesters to a single A4 page, portrait or landscape, whichever prints larger.
  - Published slots are green, drafts amber. Classes without a slot say "not scheduled".
- `GET /api/timetable/sheet/pdf` (timetable view permissions): `programId`, optional `semesterId`, `semesters` (`all` or `1,3`), `layout` (`pages` or `one`).
- Client:
  - The sheet's "Print / PDF" button opens a dialog: All or any of semesters I–VIII, the layout, then Print or Download PDF.
  - Print sends the same PDF to the browser's print dialog, so paper and download match.
  - `timetable-sheet.css` has a new `@media print` block, so Ctrl+P on the page prints only the sheet, without the blank first page.
- `server/src/app.js`: CORS now exposes `Content-Disposition`, so every download (PDF, xlsx, CSV) keeps the file name the server gives it. Before, the browser could not read it and fell back to a generic name.

## Every course gets a teacher (28 Dec 2026)

- `server/scripts/assign-all.js` (dry run by default, `--apply`, `--term "<name>"`) opens every program semester that has curriculum but no section in the main running term. It then assigns a teacher to every live course without one, in all running terms.
- It uses the Autopilot's own services, so eligibility and workload limits hold. It sends no notifications, and schedules and publishes nothing.

## Fixes from the full website test (28 Dec 2026)

The 24 bugs of `test-screenshots/run-2026-12-28-1845/report.md`. What changed in the design:

- **Sessions.** Access and refresh tokens carry a session id (`sid`), kept across refreshes. Logging out adds it to `User.endedSessions` (last 20, never selected by default). `requireAuth`, the refresh route and the socket login refuse a token of an ended session (`SESSION_ENDED`). Tokens without a `sid` are judged by their expiry only.
  - The rule "one session per account" is unchanged. A session replaced by a newer login now answers `SESSION_REPLACED` with a sentence, which the login page shows.
  - The ai-engine checks tokens on its own and does not know this list, so a logged-out access token still works there until it expires (at most 15 minutes).
  - Client `main.jsx`: a page restored by the browser's Back button is hidden and loaded again, so the login check runs first.
- **Validation messages.** `middleware/validate.js` turns a failed rule into a sentence ("Email must be …"). `details` keeps the exact field and rule.
- **Teacher roster** (`GET /courses/:id/roster`) adds `rollNumber`, `heldSessions`, `courseAverage`, `risk { level, reasons }` and `terms`. For official classes attendance and risk come from `services/riskSignals`, the same source as the At-Risk tab.
- **`GET /courses/:id/attendance/active`** answers `200 { session: null }` when nothing is open (was 404).
- **Admin top search** (`components/admin/AdminQuickSearch.jsx`): people, courses, programs, departments and faculties, limited by the admin's permissions. It uses the existing endpoints. The structure lists open with `?q=`.
- **`ErrorBoundary`** around the routes: a screen that fails shows a message and the rest keeps working.
- **`/assignments/:id`** now opens the Assignments tab of its course. The old page called submission and review endpoints that no longer exist.
- **Forms:** `useFlash` messages are also shown inside an open `Modal`, so a failed save is visible.
- **Lists:** `DataTable` has `filtered`, for "Nothing found" instead of "No records yet".

## Full testing, debugging and code audit (28 Dec 2026)

No feature, role, endpoint or field was renamed or removed. What works differently inside:

- **Readable record ids** (`services/idGen.js`: `FAC-2026-005`, `OFF-120`). The next number is one above the highest in use and is taken from an atomic counter (`counters` collection). Before, it was "number of records + 1", so after a delete the next create failed with "code already exists", and only one of several creates at the same moment succeeded.
- **Deletes.** The rule "in use → archived, unused → deleted" is unchanged, but "in use" now looks at everything that points to the record:
  - faculty: departments, courses, teacher profiles;
  - department: programs, courses, people;
  - program: courses, curriculum, sections, offerings, students, admission batches;
  - catalog course: offerings, curriculum, prerequisites, results;
  - session: sections, offerings, students, batches, exam schedules;
  - section: offerings, students, enrollments;
  - offering: enrollments of any status, teacher allocations, results, exams, attendance, makeup requests, timetable.
- **`DELETE /api/courses/:id`** (teacher) answers `409 OFFICIAL_COURSE` for a course that belongs to an offering or a merged class. Teachers can still delete a course they made themselves.
- **Catalog course** create/update: the department must belong to the chosen faculty (400).
- **`GET /api/academic/enrollments`** accepts `page` and `limit` (5–100) and then also returns `total`, `page` and `pages`. Without `page` it returns the whole list as before. The Enrollment page uses 25 rows a page and reads the student and course lists when the form is opened.
- **`errorHandler`**: a duplicate key that a controller did not handle is `409 DUPLICATE` (was 500 with database text).
- **`GET /api/admin-ai/allocation/gaps`** ranks the shown courses in parallel.
- **Quiz page:** the auto-submit after three tab switches sends the current answers and the right number of switches (before: no answers, so 0%, and no flag). When the connection fails, the answers stay and Submit can be pressed again.
- **`/courses/:id`** starts fresh for each course, so nothing of the previous course stays on screen.
- **Shared hooks** replace copies: `hooks/useCrudList.js` (admin lists; an older, slower answer never replaces a newer one) and `hooks/useLazyJSON.js`.
- **Removed, because nothing used it:** `components/AssignmentsSection.jsx`, four semester calls in `academicStore.js`, `chatToken` in `aiStore.js`, `notifyTeacherStore`, and a few unused constants and imports.
- **Packages:** `npm audit fix` inside the existing version ranges (mongoose, axios, multer, socket.io, vite and others). `package.json` is unchanged.

## Open points of the audit, solved (28 Dec 2026)

- **AI quiz (was broken since the merge).** The server sent the AI engine a token of type "ai", but `/generate/*` wanted an access token, so every AI quiz answered 401. The engine now uses `require_ai("quiz", "practice")`. `POST /api/quizzes/assistant` (used by the quiz skill of the AI chat) was lost in the merge and is back.
- **Submission check (was lost in the merge).** In the grading list of an assignment the teacher can press **Check**: `POST /api/submissions/:id/review` (course owner only, AI limit applies).
  - Text overlap with the other submissions of the assignment (`services/assignmentSimilarity`), from typed text and PDF, TXT or MD files. The text of a file is read once and kept in `Submission.extractedText`.
  - A writing review by the AI engine (`/assignments/review`), only when the AI settings allow the teacher the assistant. Without AI the overlap still works.
  - The result is stored on the `Submission` in fields that are never selected by default, so the student does not see it. New work clears it. `models/AssignmentSubmission.js` (unused, empty collection) was replaced by these fields.
- **Quiz results for the AI chat (was lost in the merge).** After a submission `services/userMemory` keeps a weak (up to 50%) or strong (from 80%) topic, which the AI chat reads.
- **Limits** (`middleware/rateLimiter.js`). Only failed logins count: 20 per account and network, and 200 per network, in 15 minutes (`AUTH_RATE_LIMIT_MAX`, `AUTH_NETWORK_RATE_LIMIT_MAX`). Changing a password has its own limit per account. The AI limit (10 per hour) counts per account, not per IP address.
- **Uploads** (`services/fileSignatures.js`). The content must match the extension; an HTML file named `.pdf` is refused with 400.
- **Lists by page** (`services/listPage.js`). Users, offerings, allocations and enrollments accept `page` and `limit` and then return `total`, `page` and `pages`; without `page` they return the whole list as before. The admin pages show 25 rows a page and filter on the server.
- **Audit export** reads only the exported values (about 4 seconds, before 8 to 15).
- **View-only staff.** Admin pages show add, edit and delete buttons only with the matching permission. The server check is unchanged.
- **AI engine and logout.** The engine asks the server (`EDUPULSE_API_URL` in `ai-engine/.env`) whether the login session is still open and remembers the answer for 15 seconds. When the server cannot be reached, the token's own expiry (15 minutes) decides. Texts say "Feham"; internal names such as `EDUPULSE_API_URL` are unchanged.
- **Course code index.** `catalogcourses.code_1` is now unique in the main database (313 courses, no duplicate).
- **Packages.** nodemailer 11; `overrides` give exceljs and nodemon patched versions of their own dependencies. `npm audit`: 0 in server and client.
- **Test suites.** `verify:lms` (own database `feham_verify_lms`) and `verify:legacy` (`feham_verify_legacy`) run again; checks of removed modules are gone.

## Student portal: rooms, own timetable, settings (29 Dec 2026)

- **Dashboard** (`GET /api/dashboard/student`). New fields: `courses[].slot` (day, time, room), `timetable[]` with offering, end time and building, `timetableStatus`, `nextClasses` and `terms`. `nextClasses` counts from the first day of the term and skips holidays.
- **Own timetable** (`services/studentTimetable.js`, role Student):
  - `GET /api/timetable/my/sheet`: the rows of the office sheet, only for the student's enrolled courses. Drafts are never included. A merged class shows the slot of its host class.
  - `GET /api/timetable/my/sheet/pdf`: the admin PDF design (`services/timetablePdf.js`) with the student's name and roll number.
  - `GET /api/timetable/my/calendar.ics`: weekly classes and makeup classes (`services/ics.js`). Times have no time zone, so a calendar shows the time printed on the timetable.
- **Preferences** (`models/StudentPreference.js`, `/api/preferences`, role Student): `GET /`, `PATCH /`, `PATCH /contact`, `PUT /courses/:offeringId` (only a course the student is enrolled in, else 404).
  - Allowed values are in `constants/studentPreferences.js`.
  - `services/notify.js` leaves out students who muted that kind of notification. Exam schedules, improvement results, academic warnings and decisions on applications cannot be muted.
- **Contact** (`User.contact`): phone, address and emergency contact, entered by the student. The person report of the office shows it.
- **Client:** `pages/StudentSettings.jsx`, `components/timetable/StudentSheet.jsx`, `lib/preferencesStore.js`, `student.css`. Display settings are attributes on `<html>` (`data-text-size`, `data-contrast`, `data-motion`).
- **PDF:** a class time breaks after the dash ("12:30pm-" / "3:30pm"), in the admin PDF too.

## Merge with the admin AI assistant and Site Studio (29 Dec 2026)

Both sides are kept. What was joined:

- **AI chat for admins.** The confirm-card tools (`services/adminAgent`, see `docs/admin-ai-assistant.md`) and the skills for person records, teacher allocation and calendar (`ai-engine/skills/admin_*`) are both offered. The "no admin tools" text is added only when an admin has neither.
- **Student portal.** "My Blog" is a tab of Learning. "AI Site Studio" is a link in the sidebar, because it is a full-screen page.
- **Chat window.** A reply goes on in the background when another chat is opened (marked "Working" in the list); rename, delete and "new chat on every open" stay.
- **Student report.** Overlap and AI review are read from `Submission`; the `AssignmentSubmission` model no longer exists.
- **Fixed:** the admin AI could delete an account whose only records were attendance, because the check looked at the wrong field.

## Production deployment (29 Dec 2026)

Hosts, variables and commands are in `docs/deployment.md`. Changes in the code:

- **`client/vercel.railway.json`** sends `/api/*` to the Railway server, returns `index.html` for every other address, and sets `nosniff`, `X-Frame-Options` and `Referrer-Policy`. The login cookie is `SameSite=Strict` and stays on one address this way.
- **`VITE_SERVER_URL`** (`SERVER_ORIGIN` in `client/src/lib/api.js`): the server's own address for uploaded files and student sites, needed when `VITE_API_URL` is only a path.
- **`GET /api/health/ready`**: 200 only when the database answers a ping, else 503. `/api/health` is unchanged.
- **`TRUST_PROXY` and `middleware/visitorIp.js`**: behind the two hosts every visitor had the address of a Vercel or Railway machine, so all users would have shared one login limit. The visitor address sent by Vercel is used only together with `PROXY_SECRET`.
- **`STORAGE_DIR`**: folder for course files, on the Railway volume in production.
- **`ai-engine/.python-version`**: Python 3.12 on the host.
- **Passwords of demo accounts** are no longer in the repository: `SEED_PASSWORD` in `server/.env` for the seed scripts (they stop without it), a random one per run in the verify suites (`VERIFY_PASSWORD` sets a known one).

## Phone layout (29 Dec 2026)

One shared layer instead of a fix in every screen. Desktop keeps its layout.

- **`client/src/lib/mobileLayout.js`** (started in `main.jsx`) marks up tables and tab bars. A table with four or more columns gets `data-cards` and each cell its column heading (`data-label`); smaller tables get `data-fit`. It also scrolls the open tab of a tab bar into view. It works at most once every 60 ms, only below 1024 px (tables: 640 px).
- **`client/src/mobile.css`** (loaded last) draws them: one card per row on phones, with its buttons at the bottom. A new table needs no extra code. `data-no-cards` on a table opts out (AI replies); timetable sheets and availability grids are always left alone.
- **Cause of the cut-off admin tables:** `.afac-table-card { overflow: hidden }` won over the `overflow-x-auto` class, so the last columns (Status, Actions) could not be reached on any screen narrower than the table. Wide tables now scroll on tablets.
- **Top bar** is one row on phones. Change password and Logout moved to the end of the menu (`components/portal/SideAccount.jsx`); the AI chat has its round button.
- **Animations** of the page column end with `backwards`, not `both`. With `both`, a `position: fixed` dialog inside a page covered only the page column, on desktop too.
- Fields use at least 16 px text on phones, so an iPhone does not zoom in when one is tapped.

## Class times and the 14-class term (30 Dec 2026)

### Times

A class takes one whole slot: Regular 9:00–12:00 or 12:30–3:30, Weekend 9:00–2:00 or 3:00–8:00. The timetable office may give a class (weekly or makeup) its own time instead.

- **Own time:** `slotKey: 'CUSTOM'` with `startTime` and `duration`, 1 to 5 hours inside 8:00 AM–9:00 PM (`ownTimeProblem` in `constants/timetable.js`). A slot key sent together with another time is refused (400 `INVALID_SLOT`), so a class never leaves its slot by accident. The same times as a slot are saved as that slot. `GET /api/timetable/check-time` runs the save's checks first.
- **Automatic placing** uses the slots only.
- **Checked in two places:** the controllers, and `ClassSchedule` / `MakeupSession` when they are saved.
- **Rooms:** the room, teacher and section are held for the class's exact time, and every class that touches it is refused. A new or moved weekly class is also checked against makeup classes already booked in the term (`slotBookings` in `services/timetable.js`). On Saturday both shifts share the rooms.
- **Two people saving at once:** the check and the save run inside `services/timetableLock.js`, a lock document in the database, so it also holds between two servers. After 15 seconds of waiting the answer is 409 `TIMETABLE_BUSY`.
- **Publish** checks the drafts again and publishes nothing if one clashes.
- **Section shift** cannot change while the section has classes on the timetable (409 `SHIFT_IN_USE`).

### 14 classes: 7, midterms, 7, finals

Every course has one class a week and 14 in the term. `services/termPlan.js` (pure functions over a `Semester`) is the only place that knows this.

- **Weeks:** weeks 1–7 from the first day of the term, the midterm exams, weeks 8–14, the final exams. Before this the 14 weeks were counted straight through, so the midterm week used up a class.
- **Exam dates:** the term's own dates when set, otherwise the week right after class 7 and class 14, shown as "planned". Nothing is written to the database for a planned week.
- **Refused (400 / 409 `EXAMS_TOO_EARLY`):** midterms before week 7 ends or finals before week 14 ends, for a session, a semester and a Midterm / Final exam schedule (Weekend-only schedules are not checked). Later exams are allowed; the days in between have no classes and the Sessions page says so. A term that ends too soon is reported there, not refused.
- **Used by:** both timetables, dashboards, registers and approved leave, the calendar file, the university calendar. Room checks are stricter: only holidays and set exam dates free a weekly class's room, because the teaching weeks move when exam dates are set later (`blockedDay`). No register opens in an exam week or after class 14.
- **Class plan:** `GET /api/timetable/class-plan/:offeringId` gives the 14 dates with their state (Held, Today, Upcoming, Not marked, No class) and how many holiday classes still need a makeup. Its teacher, its students and the timetable office may read it; anybody else gets 404.
- **Weekend sections** follow the same plan, because they share the term's dates.
- New catalog courses default to 14 weeks instead of 16; existing courses keep their value.

## Profile photos and AI memory (31 Dec 2026)

### Photos

- **Where:** Cloudinary, under the account's own id: `<CLOUDINARY_FOLDER>/profiles/students|teachers|staff/<user id>`. A new photo replaces the old one. It is cut to 600 × 600 around the face. `User.photo` keeps the address; for teachers `FacultyMember.photo` gets a copy.
- **Fallback:** when Cloudinary is not set up or refuses a file, the photo goes to `uploads/profiles` under a random name.
- **API** (`/api/photos`): `GET ?ids=a,b` (up to 100), `POST` / `DELETE /me`, `POST` / `DELETE /:id`. The field is `photo`: JPEG, PNG or WebP by content, up to 5 MB.
- **Who may change:** everybody their own; user and teacher managers a teacher's; user, student and department managers a student's (a coordinator in the own department only); an admin's only the Super Admin.
- **Who may see:** signed-in people. A student does not get the photo of another student.
- **Client:** `UserAvatar` (photo or initials), `PhotoEditor`, `lib/photoStore.js`, which asks for all photos of a page in one request.
- **Keys:** `server/src/config/env.js` reads `server/.env`, then takes only the `CLOUDINARY_*` names that are still empty from `fyp/.env`.

### AI engine

- **Memory search** no longer starts the embedding model for a person without memories.
- **One database connection** (`app/core/mongo.py`) for memory and the knowledge base.
- **mem0 telemetry is off** (`app/__init__.py`). It opened a lock file, and a second chat at the same moment failed with "Storage folder is already accessed".
- **`/health`** says `"memory": "on"` or `"off"`; the log says at start when `MONGODB_URI` is missing.

## Student timetable: print and calendar link (31 Dec 2026)

- **Print** opens the browser's print window for the sheet itself (`.print-area`, `client/src/timetable-sheet.css`). Before, it put the PDF in a hidden frame, and browsers that do not show PDFs inside a page downloaded it. "Download PDF" is unchanged.
- **Add to calendar** opens Google Calendar, the Apple calendar app or Outlook.com with the student's calendar link. The app reads the link again by itself, so timetable changes arrive without another click.
- **Link:** `POST /api/timetable/my/calendar-link` gives `/api/timetable-feed/<user id>/<key>.ics`. The key is random, made on first use and kept in `User.calendarKey`. `{ "renew": true }` makes a new one and the old link stops. The feed needs no login, because calendar apps cannot log in: only an active student's correct key gets an answer, everything else is 404.
- **Time zone:** calendar events name `Asia/Karachi`. Google reads a link without a time zone as UTC.
- **On a computer (`npm run dev`)** the link names the live server (`client/.env.development`), because Google cannot reach localhost. It works when both use the same database.

## Admission form with and without email (31 Dec 2026)

The live server had no email service, so the code step of `/apply` could not finish and nobody could apply online.

- **`GET /api/admissions/public`** now says `emailCheck`. `true`: the server can send email, the form asks for the 6-digit code and every step is emailed, as before. `false`: no code step, no promise of an email, and the phone number is required because the office can only call.
- **The server decides**, not the page: with email on, `POST /public/apply` still needs the token of a verified address; with email off, `emailVerified` is saved as false and the office sees "Not checked by code".
- **Approve without email:** the dialog shows the login email, the one-time password and the applicant's email and phone number, with "Copy login details". `emailSent` is left out of the answers when email is off, so "off" and "failed" are different.
- **Two ways to send** (`services/email.js`): Brevo over HTTPS (`BREVO_API_KEY`, `BREVO_SENDER`), or SMTP / Gmail as before. Railway blocks SMTP below its Pro plan, so on Railway only Brevo works. `EMAIL_ENABLED=false` switches all email off. In `fyp/.env` the key may have Brevo's own name `MCP_API_key` (`config/env.js` takes the key out of it). Without `BREVO_SENDER` the server uses the first verified sender of the Brevo account.
- **Live since 31 Dec 2026** on Brevo's free plan (300 emails a day). A Gmail sender has no own domain, so Brevo shows a `brevosend.com` address as the sender; answers go to the Gmail address.
- **The office can write to the applicant** (Admissions → Open → "Write an email to the applicant"), in every status, with three ready texts. `POST /api/admissions/:id/email` (`subject`, `message`; permission `admission.applications.review`; 60 an hour per person) sends to the address on the application and keeps the text and the writer in `emails[]`. Answers go to `BREVO_SENDER`.
- **Without an email service** the same form opens the message in the office's own Gmail, already addressed; the server does not know whether it was sent, so nothing is logged. The approval dialog has such a link too. It never holds the password, because the text becomes part of a web address.
- Quiz invites use the same service, one email per person, so nobody sees the other addresses.
- **Checks:** `verify` runs with email off, `verify:legacy` with a stand-in for Brevo on the same computer and reads the code from the message.

## Admission: notification, decision, visit (31 Dec 2026)

- **A new online application notifies** the Super Admin and the Admission office at once (bell, live and stored; type `admission`). The link `/admin/admissions?open=<id>` opens the application. While applications wait for a decision the bell also pins "n admission applications waiting for a decision" (`GET /api/admissions/pending`), so older ones are not missed.
- **Two steps instead of one.** Status `Accepted` is the decision: the applicant gets an email to visit the Admission department with the documents, and the office's message (e.g. the day). No account exists yet. `Approved` now means admitted: the office took the remaining details (`fatherName`, `guardianPhone`, `documents`, and corrections), chose the section, and `POST /:id/approve` made the student account and emailed the login. On the screens the two are called "Approved · visit due" and "Admitted".
- Rejecting still needs a reason and is emailed; it is possible until the account is made.
- **The student's contact details** (phone, address, father or guardian as emergency contact) are copied to the new account. The person report shows the guardian and the documents received.
- The API still admits an application that was not accepted first, for walk-in applicants whose documents are already there; the page offers it only for applications entered by the office.
- **Email header:** the Feham logo (`client/public/feham-email-logo.png`, read from the website) instead of the Urdu line. The round picture beside the sender in Gmail is not part of the email: it needs an own domain with BIMI.
- **The visit:** with the approval the office chooses the day, the time and the required documents (tick list plus one free line). They are kept on the application (`visitDate`, `visitTime`, `requiredDocuments`, `otherDocuments`) and written in the email: "Please come to the Admission office on Monday, 4 January 2027 at 10:00 AM with the required documents below". The day is optional; a past day or a time without a day is refused. For an approved applicant `PATCH` with `status: Accepted` and a day sends "New time for your visit".

## Academic calendar, automatic classes, makeup and admin permissions (31 Dec 2026)

There are still three dashboards (Admin, Teacher, Student) and one calendar.

### Term dates and the 14 classes

- **`Semester.classesStart` and `finalClassesStart`** (both optional) are set in the session form: the day classes begin, and the day classes 8–14 begin after the midterm exams. Empty means the first day of the term and the day after the midterms. A second half that begins inside the midterms, or classes before the term, are refused (400).
- **The 14 dates are computed, not stored** (`services/termPlan.js`): one class a week from the course's weekly slot, 7 + 7, none in an exam period. Changing a date of a term moves its own classes only; other sessions keep theirs.
- **Midterm and final dates** come from the exam schedule of the examination office. Publishing or moving it moves the exam period and tells the students and teachers.
- **No makeup class in an exam period**, also while its week is only planned.

### Classes that are not held

- **`MissedClass`** stores only the exceptions: offering, class number, date, `Holiday` or `Cancelled`, the reason, and the makeup status (`Makeup Required`, `Makeup Scheduled`, `Makeup Completed`, `Restored`).
- **`services/missedClasses.js` → `syncTerm()`** compares the 14 dates with the holidays after every change of a term, a holiday or the timetable, and hourly. A new holiday cancels its classes, tells the teachers and students and asks for makeups; taking the holiday back restores them. A Holiday event on the University Calendar is written into the terms it touches (`holidays[].eventId`).
- **One class** can be cancelled with a reason: Academics → Makeup Classes → Class tracking → All classes.
- **Makeup:** `POST /api/makeup/missed/:id/check` and `/schedule` check the teacher, the section, the students, the room and its seats. The booking is a `MakeupSession` with `missedClassId`, so it uses the same clash rules, timetable, calendar and register as the makeups teachers apply for.
- **Counting** (`services/classPlan.js`): a class is completed when its register was submitted. "8 of 14 regular classes completed (57.14%)" is the same number for admin, teacher and student. A completed makeup fulfils the missed class and is counted on its own; the 14 never changes.

### Calendar

- `CalendarEvent.scope`: the whole university, or one faculty, department, program, class or course. `services/calendarFeed.js` gives each person the terms and exams, the events meant for them, their own classes, cancelled and makeup classes, papers, deadlines and announcements. The "Academic calendar" box of the dashboards reads the same feed.

### Admin accounts

- **New type `FacultyDean`** (`User.facultyId`), beside Super Admin, office staff (Sub Admin) and Department Coordinator. Accounts also have `username`, `employeeId`, `designation` and `phone`. Only the Super Admin makes admin accounts and ticks permissions; the table of View / Create / Edit / Delete / Manage boxes is built from `constants/permissions.js`.
- **The server limits a Dean or Coordinator in two layers** (`services/adminScope.js`): `requirePermission` refuses a request that names a faculty, department, program, section, course, offering or student outside the area (403 `OUT_OF_SCOPE`), and every list is filtered by the area. Permissions whose endpoints cannot be filtered may not be ticked for these accounts.
- **Office staff** work for the whole university, inside their modules. In a room's schedule a Dean sees other departments' classes only as "Booked".
- **Signing in with the username does not work yet**: it is saved and unique, but login still takes the email.

### Course outlines

- University Structure → Course Outlines: description, objectives, weekly plan, chapters, textbooks, assessment criteria (`CatalogCourse.assessmentCriteria`), and the curriculum per semester. A Dean reads those of the faculty and edits them with the "Course Outlines — Edit" box.

### Checks

`npm run verify:calendar` (15 checks, own test database) covers the whole chain.

## Accounts & Permissions page, admission page look (31 Dec 2026)

- **System → Accounts & Permissions** (`/admin/system?tab=accounts`, Super Admin only; `pages/admin/AdminAccounts.jsx`) lists every admin account and, next to it, its permission boxes, with create, edit details, reset password and activate/deactivate. It replaces the *Roles & Permissions* tab of People; `/admin/roles` redirects to it. Teachers and students are not listed: their permissions are fixed. No new API: it uses the user management routes, which refuse anyone but the Super Admin.
- The account fields and the one-time-password window are shared with People → All Users (`components/admin/AdminAccountFields.jsx`).
- Below 1024 px the list and the open account take turns (`?account=<id>`). Unsaved boxes show a bar with Undo and Save permissions, placed above the AI button.
- **Admission page** (`/apply`): the same card and campus backdrop as the login page (`LoginBackdrop`, `login.css`); the backdrop stays still while the form scrolls. The email code step, the phone mode and the closed state are unchanged.

## Fixes of the full test (31 Dec 2026)

- **Session refresh** (`client/src/lib/api.js`): no answer or a server fault (5xx) is tried again after 0.8 s and 2.5 s and no longer logs the user out. Only a clear refusal ends the session.
- **Web fonts** (`client/src/lib/fonts.js`): added by script instead of `@import` in the CSS, which held back the whole page until Google Fonts answered. With a font answer after 6 s the login page now shows at 0.65 s instead of 9.6 s.
- **Timetable, choosing a teacher** (`components/timetable/TeacherSelect.jsx`): lists only active teachers of the course's department, and shows "Assign…" again after each choice, so a refused teacher no longer looks assigned. `/academic/lookups` gives each teacher's `departmentIds`; the timetable sheet and offerings give the course's `departmentId`.
- **Messages after an action** (`.afac-toast`) stay below the header when the page is scrolled down. Something that did not work is now red and stays 6 s (`flash(text, 'error')` of `useFlash`); before, a refusal looked like a success. Add Teacher and the teachers list use the same shared message.
- **Events and exam schedules for one faculty, department, program, class or course** (`services/calendarFeed.js`, `controllers/examScheduleController.js`): a scope that names a record without its `level` is refused with 400. It used to be saved for the whole university. The website always sent the level.
- **Test suites:** `verify:legacy` signs in again before a 15-minute access token runs out, so a long run on a slow line no longer ends in 401. `VERIFY_ONLY=phase1Checks,phase2Checks,…` repeats some of its groups.
- **Login session** (`controllers/authController.js`, `models/User.js`): a refresh token that was just replaced still works for 60 s and gets the current cookie again, not another new one. Before, reloading while the refresh was on its way, or two tabs at once, sent the user to the login page with "used on another device". The replacement is atomic, and a token younger than 60 s is not replaced again. Another login, a new password, a logout and a deactivated account still end the session at once.
