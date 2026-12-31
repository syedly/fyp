# 13 — Codebase audit and cleanup plan

Date: 2026-12-21 · Branch: `feature/ums-rbac`

This is Phases 1–3 of the cleanup brief: what exists, what overlaps, and what to do with each piece.
Each item is marked **KEEP**, **MERGE**, **REFACTOR**, **REMOVE** or **FIX**. "Safe" means it can be cleaned up without
touching stored data or removing anything a user can reach today. "Needs approval" means it removes a reachable feature or
moves data.

## 1. What exists

| Layer | Count | Notes |
| --- | --- | --- |
| Dashboards | 3 layouts: `AdminDashLayout`, `TeacherDashLayout`, `StudentDashLayout` | `/dashboard` picks one by role. Department staff (Exams, Student Affairs, Admissions, Coordinators) are Admin accounts with permission presets: the Admin sidebar and every admin API filter by permission. **No extra dashboards exist.** |
| Client pages | 78 files (`client/src/pages`) | All are imported. Some files hold several pages. |
| Client components | 29 files | — |
| Client stores (`lib/`) | 19 | One API helper (`lib/api.js`), one store per area |
| Server route mounts | 36 under `/api` | — |
| Mongoose models | 62 | — |
| Services | 34 | — |
| Dependencies | client 8, server 17 | 3 client packages are never imported (see §4) |

The academic chain **Faculty → Department → Degree Program → Semester → Catalog Course → Course Offering → Section →
Teacher Assignment → Student Enrollment** is in place, with references and validation (`academicController`,
`teacherAssignmentController`, `autoEnroll`). Merged classes sit on top of offerings without changing them.

## 2. Mapping to the three dashboards

### Admin (one dashboard, permission-based)
| Brief module | Where it is | Status |
| --- | --- | --- |
| Overview | `/dashboard` → `AdminDashboard` | KEEP |
| Teacher management (multi-faculty, departments, specialties) | `/admin/teachers`, `/admin/teachers/add` (`FacultyMember` + `TeacherAcademicFields`) | KEEP |
| Student management / records | `/admin/students`, `/admin/records` | KEEP |
| Faculties, departments, programs, curriculum | `/admin/faculties`, `/departments`, `/programs`, `/curriculum` | KEEP |
| Courses (theory + practical = total CH) | `/admin/courses`; total computed once in `CatalogCourse` pre-validate hook | KEEP (one source of truth already) |
| Sessions & semesters | `/admin/sessions` | KEEP |
| Course allocation & teacher assignment | `/admin/teacher-assignment` (smart assignment), `/admin/allocation` (history) | KEEP; allocation history is a read view of the same `CourseAllocation` data |
| Enrollment | `/admin/enrollment` | KEEP |
| Sections | `/admin/sections` | KEEP |
| Merged classes | `/admin/merged-classes` | KEEP (new) |
| Timetable, classrooms, makeup | `/admin/timetable`, `/admin/classrooms`, `/admin/makeup` | KEEP |
| Attendance monitoring | `/admin/attendance` | KEEP |
| Assignment / quiz monitoring | Covered by Reports and per-course views; no dedicated admin page | FIX (gap, see §6) |
| Exams, results, GPA/CGPA | `/admin/exams` | KEEP |
| Academic calendar | `/calendar` (CalendarEvent) **and** an event list inside System Settings | MERGE (§3.4) |
| Announcements & notifications | `/admin/announcements`, notification bell | KEEP |
| Reports | `/admin/reports` | KEEP |
| AI management | `/admin/ai` | KEEP |
| Roles & permissions, sub-admins | `/admin/system?tab=accounts` (was `/admin/roles`), `/admin/users` | KEEP |
| Settings | `/admin/settings` | KEEP |
| Audit logs | `/admin/audit-logs` | KEEP |
| Fees & Finance, Library, Human Resources, IT Office, Admissions, Student Applications | "Offices" group | Needs a decision: §5 |

### Teacher
| Brief module | Where it is | Status |
| --- | --- | --- |
| Overview | `/dashboard` | KEEP |
| My assigned courses | `/teacher/classes`, combined classes `/teacher/merged-classes` | KEEP |
| Materials, lectures, assignments | Course page `/courses/:id` (Coursework tabs) | KEEP |
| Attendance | `/teacher/attendance` (official registers) + `/courses/:id/attendance` (code check-in) | KEEP; check-ins already count in the official figures |
| Quizzes | `/quiz/create`, `/quizzes` | KEEP; **FIX** sidebar item "Assignments" points to `/quizzes` |
| Exams & grading | `/teacher/exams`, `/teacher/gradebook` | REFACTOR navigation (§3.6) |
| Live classes | Online class link per offering (dashboard) | KEEP |
| Student progress | `/teacher/students`, `/teacher/class-reports`, `/teacher/reports` | REFACTOR navigation (§3.6) |
| Makeup requests, calendar, announcements, AI tools, settings | `/teacher/makeup`, `/calendar`, `/announcements`, `/teacher/ai`, `/teacher/settings` | KEEP |
| "Leave Management" | `/teacher/leave` | REMOVE candidate (§3.1) |
| Personal timetable | `/teacher/timetable/personal` | MERGE candidate (§3.2) |
| Library, My HR & Leave, IT Support | Offices | §5 |

### Student
| Brief module | Where it is | Status |
| --- | --- | --- |
| Overview, courses & learning | `/dashboard`, `/courses/:id`, `/courses/browse` | KEEP |
| Assignments, quizzes | Course page, `/quizzes`, `/quiz/join`, AI practice | KEEP |
| Attendance | `/student/attendance` | KEEP |
| Exam schedule, results, transcript | `/student/exams`, `/student/records` | KEEP |
| "My Grades" (LMS gradebook), "My Reports" | `/grades`, `/student/reports` | REFACTOR navigation (§3.6) |
| Calendar, announcements, AI tools | `/calendar`, `/announcements`, AI practice / chatbot | KEEP |
| Leave application | `/student/leave` | KEEP (the real leave system) |
| Fee Records, Applications, Library, IT Support, Marketplace, My Purchases, Leaderboard | — | §5 |

## 3. Duplicated or overlapping features

### 3.1 Two student-leave systems — MERGE (needs approval)
* **Real one:** the student applies (`/student/leave` → `Application`), the office decides, and an approved leave marks
  the attendance register automatically (`classAttendance.applyApprovedLeave`).
* **Old one:** `/teacher/leave` → `LeaveRequest`. The teacher types a student's **name as free text** and a course
  title. It isn't linked to any student, course or register. Its pending count also appears on the teacher and admin
  dashboards.
* Plan: remove the old page, its `/api/teacher/leaves` endpoints, and the dashboard counters. Show the teacher the
  student leaves approved for their classes, read from `Application`. The `leaverequests` collection is left in the
  database untouched.

### 3.2 Two timetables — MERGE (needs approval)
* **Official:** `ClassSchedule` (admin timetable, conflict checks, rooms, merged classes, makeup classes).
* **Personal:** `TimetableSlot`, typed in by the teacher at `/teacher/timetable/personal`. The student dashboard still
  reads it next to the official one (`dashboardController` lines ~114 and ~263), so a student can see two different
  schedules.
* Plan: drop the personal editor. Make the dashboards use only `ClassSchedule`. Keep the collection.

### 3.3 Two attendance calculators — REFACTOR (safe)
`services/attendanceStats.js` (code check-ins only) and `services/classAttendance.js` (official registers plus
check-ins). The LMS-only course views still use the first one. Plan: have `attendanceStats` delegate to
`classAttendance` for courses linked to an offering, so a student never sees two different percentages.

### 3.4 Two calendar sources — MERGE (needs a small, safe migration)
`CalendarEvent` (the `/calendar` page, with audiences) and `SystemSetting.academicCalendar` (an event list edited in
System Settings). `calendarController` already shows both. Plan: a one-time copy of the settings events into
`CalendarEvent`, skipping any already copied. Then remove the event editor from System Settings, so events are edited
only on `/calendar`. The old field stays readable.

### 3.5 Two student-record services with confusing names — REFACTOR (safe)
`services/studentRecord.js` (academic report) and `services/studentRecords.js` (change history). They do different
jobs. Plan: rename the second one to `studentRecordHistory.js`.

### 3.6 Overlapping grade and report menus — REFACTOR (safe: navigation only)
* The teacher sidebar has 24 flat items, including "Gradebook & Results", "Exams & Marks", "Class Reports",
  "Reports & Analytics" and "Students & Roster".
* The student sidebar has "My Grades", "Exams & Results", "My Reports" and "My Academic Record".
* These pages do different things. The LMS gradebook covers quiz and assignment scores; exam marks and results are
  the official ones. But the menus make them look like duplicates.
* Plan: group the teacher sidebar the way the admin one is grouped (Teaching, Assessment & Grading, Schedule, Students
  & Reports, Communication, Account). Rename the student items so each one's purpose is clear. No page is removed.

### 3.7 Already consolidated (KEEP)
* Assignments: one `Assignment`/`Submission` system for teachers, students and combined classes.
* Quizzes: one `Quiz`/`QuizSubmission` system.
* Announcements: one system (`Announcement` + `Notification`, audience targeting).
* AI permissions: one policy service (`services/aiPolicy.js`) used by both the API and the UI.
* Teacher assignment: one `CourseAllocation` model behind both the smart-assignment page and the history page.
* Credit hours: computed once, in the `CatalogCourse` model.

## 4. Dead code (safe to remove; nothing reachable changes)
| Item | Evidence |
| --- | --- |
| `pages/AdminPortal.jsx`: 12 placeholder pages ("coming soon" `ComingModule`) | Only `AdminStudentsPage` is imported; the rest are unreachable. They are also exactly the "fake functionality" the brief forbids. |
| `pages/TeacherPortal.jsx`: `TeacherClassesPage`, `TeacherStudentsPage` | Replaced by `TeacherClassesDashboard` / `TeacherStudentsDashboard`; not routed |
| `lib/teacherStore.js`: `getTimetable`, `saveTimetable`, `getLeaves`, `saveLeaves` (empty stubs) | No callers |
| Other unused exports: `adminStore.fetchAdminStats`, `financeStore.studentFeeRecord`, `dashboardStore.clearStudentDashboard`, `youtube.getYouTubeId`, `calendarStore.fmtDay`/`TYPE_TONE`, `StudentLeave.fillTemplate`, `AnnouncementsPage.scopeLabel`, `LeaveLetter.longDate`, `SocketContext.useSocket`, `AdminTimetable.SlotPicker`, `AdminMakeup.SessionView` | No callers (each one checked before removal) |
| Unused imports | `AdminAuditLogs` (Download), `AdminMergedClasses` (StatusPill), `AdminStructurePages` (useMemo), `AdminAddFaculty` (academicsPayload), `applicationController` (fileInfo), `models/Application` (fileSchemaDef), `routes/academic`, `routes/makeup`, `routes/timetable` (strs) |
| `models/LeaderboardEntry.js` | Never required; the leaderboard is computed from `GradebookEntry` |
| Client packages `class-variance-authority`, `clsx`, `tailwind-merge` | Never imported |

## 5. Modules outside the brief's LMS scope — **your decision**
The brief says Feham is "a university LMS, not a complete ERP". It names payroll, HR, accounting and similar modules
as out of scope. These modules exist today and work, and an earlier spec asked for some of them:

| Module | Pages / API | Data |
| --- | --- | --- |
| Fees & Finance (fee plans, vouchers, payments, concessions, student fee records) | `/admin/fees`, `/student/fees`, `/api/finance` | `FeePlan`, `FeeStructure`, `FeeVoucher`, `FeePayment`, `FeeConcession` |
| Human Resources (staff records, staff attendance, staff leave) | `/admin/hr`, `/hr/me`, `/api/hr` | `StaffMember`, `StaffAttendance`, `StaffLeave` |
| Library | `/admin/library`, `/library`, `/api/library` | `Book`, `BookIssue` |
| IT Office / support tickets | `/admin/it`, `/support`, `/api/it` | `SupportTicket` |
| Course marketplace and Stripe payments | `/marketplace`, `/purchases`, `/api/marketplace`, `/api/payments` | `Product`, `PurchaseLedger` |
| Leaderboard / streaks | `/leaderboard`, `/api/leaderboard` | computed |

Options: keep them all, hide some from the menus (code and data kept), or remove the code (the data stays in the
database; nothing is deleted). Admissions and Student Applications are part of the student lifecycle and are kept.

## 6. Gaps found (FIX)
* The teacher sidebar item "Assignments" opens the quiz list (`/quizzes`).
* There's no admin view that monitors assignments and quizzes across courses (brief modules 17–18). A read-only
  "Assessments" view built from the existing `Assignment`/`Quiz` collections would close this, without a new
  collection.

## 7. Risks
* Removing the old leave and personal timetable pages changes what teachers see. Their old data stays in the database.
* The calendar migration writes new `CalendarEvent` documents. It's safe to run again (it skips events already copied)
  and doesn't change the settings field.
* There's no automatic dead-code tool configured (no ESLint config). Every removal above was checked by searching the
  whole codebase, and the full `npm run verify` suite and `vite build` run after each step.
