# Feham — Implementation Status

**First audit:** 26 Nov 2026 (by reading the code). **Final pass:** 5 Dec 2026, branch `step-5-final`, against `architecture/11-implementation-roadmap.md`. Deliberate differences from the design docs are listed in `architecture/12-as-built-changes.md`.

## How to read this

| Mark | Meaning |
|---|---|
| ✅ | Built and **verified** (the note says how and when) |
| 🟡 | Built, but incomplete, partly verified, or with a known limit (described in the row) |
| ❌ | Not built |

How things were verified:
- **`npm run verify`** (`server/scripts/verify-all.js`): end-to-end API checks on a separate `feham_verify` database. 30/30 passed on 5 Dec 2026; since UMS Phase 1 (16 Dec 2026) 41 checks: **39 passed, 2 skipped** (the AI checks, AI engine not running), 0 failed. After UMS Phase 2 (16 Dec 2026): 53 checks, **53 passed** (AI engine running), 0 failed. After UMS Phase 3 (16 Dec 2026): 61 checks, **61 passed**, 0 failed. After UMS Phase 4 (16 Dec 2026): 68 checks, **68 passed**, 0 failed. After UMS Phase 5 (16 Dec 2026): 76 checks, **76 passed**, 0 failed. After UMS Phase 6 (16 Dec 2026): 84 checks, **84 passed**, 0 failed. After UMS Phase 7 (16 Dec 2026): 87 checks, **87 passed**, 0 failed. After Spec v2 P8: 91/91. After Spec v2 P9 (16 Dec 2026): 107 checks, **107 passed**, 0 failed. After Spec v2 P10 (16 Dec 2026): 113 checks, **111 passed, 2 skipped** (AI engine not running), 0 failed. After Spec v2 P11 (16 Dec 2026): 117 checks, **117 passed**, 0 failed. After Spec v2 P12 (17 Dec 2026): 123 checks, **123 passed**, 0 failed. After Spec v2 P13 (17 Dec 2026): 132 checks, **132 passed** (AI engine running, Gemini answering), 0 failed; ai-engine pytest 51 passed. After Spec v2 P14 (17 Dec 2026): 139 checks, **139 passed**, 0 failed. After admission email verification and status emails (18 Dec 2026): 140 checks, **140 passed**, 0 failed. After the calendar / auto-enrollment / timetable additions (20 Dec 2026): 145 checks, **145 passed**, 0 failed. After teacher management and smart course assignment (21 Dec 2026): 152 checks, **151 passed, 1 skipped** (Gemini busy), 0 failed.
- **`pytest`** in `ai-engine`: 49 unit tests (model fallback, SSRF, token types, chat history), all passing.
- **Step scripts** (30 Nov – 4 Dec 2026), each through the real server, as dated in the rows below.
- **Browser checklists** for Steps 2 and 4, run by the project owner: both fully passed.

---

## Roadmap checkpoints

| Phase | Checkpoint | Status | Evidence |
|---|---|---|---|
| 1 | Register → role dashboard → refresh page → logout | ✅ | `npm run verify` + browser (5 Dec 2026) |
| 2 | Course with lectures, attendance window, check-in before expiry, rejected after | ✅ | `npm run verify` + Step 4 checklist |
| 3 | Quiz from a real PDF, URL, YouTube link and prompt; a huge PDF | 🟡 | All four sources verified (29 Nov 2026; prompt, URL and PDF re-checked 30 Nov; prompt again 5 Dec in `npm run verify`); a PDF over 100 000 tokens (chunking) not tested |
| 4 | Teacher-led and peer-to-peer flows end to end | ✅ | `npm run verify` + Step 2 checklist (email delivery untested) |
| 5 | 3 tab switches → auto-submit → flagged on the live monitor | 🟡 | Server side verified; full browser flow = DEMO.md §3 rehearsal |
| 6 | Real Stripe test purchase via Stripe CLI | 🟡 | Not done (no Stripe keys). Demo payments with the same fulfilment code verified |
| 7 | Chatbot helpful outside a quiz, refuses answers inside | ✅ | Real Gemini calls, 5 Dec 2026 |
| 9 | Every checkpoint holds as one system | 🟡 | `npm run verify` 30/30 + both browser checklists; open items are phases 3 (huge PDF), 5 (browser rehearsal) and 6 (real Stripe) |

## Summary

| Phase | Backend | Frontend | Overall |
|---|---|---|---|
| 0 — Scaffolding | ✅ (cross-platform `npm run dev`, 5 Dec 2026) | 🟡 no shadcn/ui (plain Tailwind + lucide, see doc 12) | ✅ |
| 1 — Auth & RBAC | ✅ (token types) | ✅ | ✅ |
| 2 — Courses, Lectures, Attendance | ✅ | ✅ | ✅ |
| 3 — AI quiz generation | ✅ (model fallback chain) | ✅ | 🟡 huge-PDF test |
| 4 — Quiz engine | ✅ | ✅ | ✅ (no auto-close timer) |
| 5 — Realtime & anti-cheat | ✅ | ✅ | 🟡 browser rehearsal of 3 tab switches |
| 6 — Marketplace & payments | ✅ demo payments + downloads | ✅ | 🟡 real Stripe untested |
| 7 — Chatbot | ✅ | ✅ | ✅ |
| 8 — Leaderboard & gamification | ✅ | ✅ | ✅ |
| 9 — Polish & hardening | ✅ (security pass 4 Dec, production check 5 Dec 2026) | ✅ (titles, favicon, phone layout, console clean, 5 Dec 2026) | 🟡 see Known limitations |

**In short:** every feature in the roadmap is built. Everything except the items marked 🟡 above was verified by the automated suite, unit tests or the owner's browser checklists. What remains is a real Stripe test purchase, a very large PDF, and rehearsing the three-tab-switch anti-cheat flow in a browser.

---

## University Management System (UMS) — phases from the 16 Dec 2026 spec

The LMS above is being extended into a university management system (4 roles, one database). Branch `feature/ums-rbac`. Deliberate design changes are in `architecture/12-as-built-changes.md` ("University Management System" sections).

| UMS phase | Backend | Frontend | Overall |
|---|---|---|---|
| 1 — RBAC completion (Sub Admin offices, presets, enforcement, audit log, activate/deactivate) | ✅ `npm run verify` (11 new checks, 16 Dec 2026) | 🟡 builds and compiles; owner's browser check pending | 🟡 |
| 2 — Teaching & learning (materials, assignments, course announcements, attendance %, merged classes) | ✅ `npm run verify` (12 new checks, 16 Dec 2026) | 🟡 builds; owner's browser check pending | 🟡 |
| 3 — Examination (schedule, marks, publish, GPA/CGPA, transcript) | ✅ `npm run verify` (8 new checks, 16 Dec 2026) | 🟡 builds; owner's browser check pending | 🟡 |
| 4 — Finance (fee structures, vouchers, payments, fee records) | ✅ `npm run verify` (7 new checks, 16 Dec 2026) | 🟡 builds; owner's browser check pending | 🟡 |
| 5 — Communication & student services (announcements + bell, messaging, forum, applications) | ✅ `npm run verify` (8 new checks, 16 Dec 2026) | 🟡 builds; owner's browser check pending | 🟡 |
| 6 — Admission, Library, HR, IT, System Settings, Reports | ✅ `npm run verify` (8 new checks, 16 Dec 2026) | 🟡 builds; owner's browser check pending | 🟡 |
| 7 — Dashboards (Super Admin, Sub Admin, Teacher, Student portal) | ✅ `npm run verify` (3 new checks, 16 Dec 2026) | 🟡 builds; owner's browser check pending | 🟡 |

### UMS Phase 1 — RBAC completion

| Item | Status | Evidence / notes |
|---|---|---|
| Admin types SuperAdmin / SubAdmin (+ office) / DepartmentCoordinator | ✅ | `models/User.js` (`adminType`, `subAdminOffice`). Legacy `AdminStaff` and untyped admins migrated to SubAdmin + Academic by `npm run seed:admin` (ran on the dev database 16 Dec 2026: 0 legacy accounts found) |
| Permission groups exams, finance, library, admission, student_affairs, hr, it, audit, announcements, messaging | ✅ | `constants/permissions.js` (121 keys, `MODULE_GROUPS`). verify: "catalog has 9 offices and the new module groups" |
| Office presets; Super Admin picks a preset, then adjusts | ✅ | `OFFICE_PRESETS`; Users page loads the preset when the office changes. verify: Examination Sub Admin gets its preset; Super Admin adds `admin.departments.view` and it works on the next request with the same token; `*`, unknown and teacher keys are dropped |
| `requirePermission` on every admin route; Super Admin bypass; no bypass for untyped admins | ✅ | `routes/academic.js`, `routes/admin.js`, `routes/audit.js`. verify: Exam Sub Admin offerings 200 / departments, faculty create, audit, stats 403; untyped admin 403; teachers and students 403 on `/academic`, `/admin`, `/audit-logs`. Smoke test on the dev server (16 Dec 2026): `exams@feham.com` offerings 200, departments/stats/audit 403; Super Admin stats/audit 200 |
| Only the Super Admin manages admin accounts | ✅ | `userManagementController.js`. verify: a Sub Admin with all user rights gets 403 `SUPER_ADMIN_ONLY` for creating an admin, promoting a student, editing the Super Admin, resetting an admin's password, and editing its own permissions; creating a student works |
| Client hides menus and pages the user lacks | 🟡 | `lib/permissions.js` page map used by `AdminDashLayout` (sidebar) and `AdminRoute` (route guard → "You don't have access"); dashboard buttons and shortcuts filtered. `npm run build` passes and every changed module compiles in Vite; **not yet clicked through in a browser** |
| AuditLog model + middleware (who / what / when / IP) | ✅ | `models/AuditLog.js`, `middleware/audit.js` (all authenticated create/update/delete in every module), logins / failed logins / password changes from `authController.js`. verify: create→update→delete of a faculty logged with actor, IP `127.0.0.1` and record id; password redacted; failed login logged; outcome filter; CSV export |
| Audit Logs page with filters | 🟡 | `/admin/audit-logs` (search, action, module, role, outcome, date range, pagination, details dialog, CSV). API verified; page not yet browser-tested |
| Activate / deactivate; deactivated users can't log in | ✅ | `PATCH /academic/users/:id/status`; `requireAuth` and the socket handshake re-check the account. verify: after deactivation the old access token → 401 `ACCOUNT_INACTIVE`, refresh → 401, login → 403; reactivation works; self-deactivation 403 |
| One-time passwords + forced change | ✅ | Admin-created users, faculty profiles (was: password = Faculty ID) and resets get `Fh-xxxx-xxxx` with `mustChangePassword`. verify: other endpoints 403 `PASSWORD_CHANGE_REQUIRED`, wrong/weak 400, change works, old password 401. Client: `/change-password`, redirect from every protected page |
| Self sign-up closed | ✅ | `POST /auth/register` → 403 `REGISTRATION_CLOSED` (dev switch `ALLOW_SELF_REGISTRATION=true`, students only). verify: student and teacher 403, `/auth/config` false. Login page hides "Create one" |
| Validation on admin / academic / teacher routes | ✅ | `middleware/fieldRules.js` + `validate`. verify: bad id, operator object, repeated query, bad email, bad enum, bad day, non-object profile → 400 `VALIDATION_ERROR` |
| Seed: one Sub Admin per office | ✅ | `npm run seed:admin` created the 9 office accounts on the dev database (16 Dec 2026); refuses in production; existing passwords kept unless `--reset-passwords` |

### UMS Phase 7 — Dashboards

| Item | Status | Evidence / notes |
|---|---|---|
| Dashboard API | ✅ | `controllers/dashboardController.js`, `routes/dashboard.js` (`/api/dashboard/student`, `/teacher`, `/admin`): one read-only call per role, each limited to the caller's own data / permissions |
| Super Admin | ✅ | University figures (active students, new in 30 days, teachers, staff records, faculties, departments, programs, catalog, open offerings, enrollments, active semester), students by department, every office widget, academic calendar. Also shown to `admin.reports.view` holders (Academic office) |
| Sub Admin | ✅ | One widget per office permission held: Admissions, Examinations, Fees & Finance, Student applications, Classes & allocation, Library, HR, IT; Department Coordinators get "My department". verify: Accounts sees only finance (no university figures), Library only library, IT only IT, coordinator their department |
| Teacher | ✅ | Real figures replace the old estimates: today's classes, students, submissions waiting for grading, marks to enter (held exams still in draft), upcoming exams; "My classes this semester" (offerings with sections and student counts) with the online class link editor; academic calendar. `PATCH /api/dashboard/teacher/offerings/:id/online-class` (own offering only, http(s) links only). verify: other teacher 403 `NOT_YOUR_OFFERING`, `javascript:` link 400, student 403 |
| Student portal | ✅ | Profile (program, department, section, semester), attendance % overall and per course with shortage alert, CGPA and semester GPAs, fees billed / paid / outstanding and next due voucher, unread messages, open applications, My courses with teachers and Materials / Assignments / Quizzes / Check in / Online class buttons, weekly timetable (today highlighted), upcoming exams, assignments to submit, recent announcements, academic calendar; streak and quiz figures kept. verify: own data only; teacher / admin 403 |
| Demo data | ✅ | `npm run seed:ums`: weekly timetable slots for every demo class; online class links on CS101-A and CS102 |
| Student portal layout + responsive pass | 🟡 | `StudentDashLayout`: students get the same sidebar / top bar / right column as teachers and admins (dashboard, fees, exams, applications, messages, announcements, library, support). Headless Chrome sweep of 69 pages × phone (390 px) and desktop (1366 px) for 4 roles + 9 offices: no page errors, no failed API calls, no horizontal overflow; interaction checks (phone menu, PDF/CSV downloads, modals, tabs, message thread, online-link editor) pass. Fixed: phone overflow on the teacher dashboard, admin pages without a right panel now use the full width, money values no longer split, modal checkboxes, phone tables scroll instead of squeezing, AI button no longer covers form buttons, reports tabs race. Owner's own browser check still pending |
| Spec v2 · P8: academic structure + data reset | ✅ | `npm run reset:db -- --yes` backs up every collection (Extended JSON) and the uploads to `server/backups/<time>/` (git-ignored), then deletes everything except Super Admin accounts and the system settings; a plain `npm run reset:db` is a dry run. **Run on Atlas 16 Dec 2026**: 48 collections backed up, only `admin@feham.com` kept. `npm run seed:structure` loads the owner's structure (`scripts/data/fehamStructure.js`): 4 faculties, 12 departments, 12 BS programs (8 semesters), 313 catalog courses, 476 curriculum rows; a second run creates nothing |
| Spec v2 · P8: curriculum, sections, registration numbers | ✅ | `ProgramCourse` (program × semester × catalog course) with the **Curriculum** admin page (`/admin/curriculum`: add / move / remove per semester). Class sections carry their program semester (`semesterNumber`); **Offer courses** on a section creates that term's Planned offerings from the curriculum (repeats skip existing ones). New students get a registration number `FU-<year>-<program>-NNNN` (atomic `Counter`), plus `sectionId`, `currentSemester` and `academicStatus` (Active / Graduated / Withdrawn / Suspended), shown in user management and on the student dashboard. Verify suite 91/91 (4 new checks) |
| Spec v2 · P9: semester calendar, classrooms, official timetable | ✅ | Semesters carry 14 weeks (midterm = weeks 1–7, final = 8–14), exam dates, holidays and prep days (Super Admin semester form). **50 classrooms** 1C1–5C10 (capacity 15–25, seeded on Atlas 16 Dec 2026 by `npm run seed:structure`) with the **Classrooms** page (add / edit / activate / deactivate, weekly schedule; deactivating lists the classes that need a new room). **Timetable** page (`/admin/timetable`, by section / teacher / room): sections are Regular (Mon–Sat, 9:00–12:00 and 12:30–3:30 with breaks) or Weekend (Sat–Sun, 9:00–2:00 and 3:00–8:00); one regular class per subject per week; teacher, section, shared-student and room clashes and too-small rooms are refused with the reason; free rooms are suggested. Teachers and students see their weekly timetable, today/upcoming classes (holidays skipped), and teachers their free slots; changes are notified. Only office staff edit the official timetable |
| Spec v2 · P9: course syllabus | ✅ | Catalog courses hold chapters → topics (with week), weekly plan and practical work (editor on the course page). Each offering's teacher marks topics Not Started / In Progress / Completed; completion % is computed. Students read it (`/student/syllabus`), admins/coordinators see the progress report (Makeup → Syllabus progress) |
| Spec v2 · P9: makeup classes | ✅ | Teacher form (auto-filled name, ID, faculty, department; course, section, topics from the syllabus, reason, classes, hours, type, preferred days/slots). Flow Pending → Under Review (coordinator recommends) → Approved / Rejected (reason required) → Scheduled → Completed / Cancelled, with history. Admin scheduler: week grid of free slots, recurrence (one-time, weekly, selected weekdays, custom dates), every date checked for teacher / section / students / room / other makeup clashes, holidays and capacity, rooms auto-picked, each date editable. Sessions show as **MAKEUP CLASS** on every timetable and dashboard; the teacher takes attendance (Present / Absent / Late; Approved Leave arrives with P10 leave), no duplicates, counted in overall attendance; completing a session marks its topics covered in the syllabus. Notifications to teacher, students and approvers; CSV report; every change is in the audit log. Verify suite **107/107** (16 new checks); browser walkthrough (Super Admin, teacher, student at 1366 and 390 px) passed |
| Spec v2 · P10: class attendance register | ✅ | Each regular class meeting has an official register (`/teacher/attendance`): the teacher picks a date, sees that day's classes (regular + MAKEUP), and marks Present / Late / Absent, as a draft or submitted; registers not submitted in the last two weeks are listed. Only the allocated teacher marks it, only on or after the class date, only on real meeting days (not holidays/prep days); students who used the live check-in code are pre-marked Present (code check-in is still at `/teacher/attendance/checkin`, and counts on days without a register) |
| Spec v2 · P10: leave → attendance | ✅ | Students pick a leave type (Sick, Family, Marriage ceremony, …). When Student Affairs approves, every class and makeup session of that student in the leave dates gets **Approved Leave** (draft registers are created ahead for future classes), the teachers are notified, and the register shows the leave type and reason, locked. Only a Super Admin can override any row, with a reason, kept on the register and in the audit log (teacher and student notified). The application shows how many classes were marked |
| Spec v2 · P10: attendance reports and policy | ✅ | Four categories counted separately. System Settings: threshold, how much a Late counts (default 100 %), and whether Approved Leave is excused / attended / absent. Student page `/student/attendance` (overall, by subject, by month, day by day, approved leave). Office page `/admin/attendance`: daily (which registers were taken), subject-wise, monthly, semester, teacher register compliance, short attendance; CSV for each; Department Coordinators see their department only. Existing reports, the shortage report and the student dashboard now use the official attendance |
| Spec v2 · P10: teacher and staff attendance | ✅ | HR page tabs **Attendance register** (daily, all active staff; category Teaching = teacher attendance; status, check-in/out, remarks) and **Monthly attendance** (CSV). Approved staff leave marks the days On Leave and locks them (Super Admin may override with remarks). Teachers and staff see their own month on My HR. Rights `hr.attendance.view/manage` (HR preset), `admin.attendance.view` (Coordination, Academic, Student Affairs presets). Verify suite **111 passed** (6 new checks; 2 AI checks skipped with the AI engine off); browser walkthrough (Super Admin, teacher, student at 1366 and 390 px) passed |
| Spec v2 · P11: leave application letter | ✅ | Student page **Leave Application** (`/student/leave`): choose one of five templates (medical, family event / marriage, bereavement, emergency, personal); name, registration no., program, department, semester and section fill in automatically, with today's date; pick leave type, short reason, start and end dates; the letter text fills in from the template and can be edited; attach up to 3 documents (pdf, jpg, png, doc, docx; 5 MB each); live A4 preview with the Feham logo and university name; submit to Student Affairs |
| Spec v2 · P11: leave PDF, status, office review | ✅ | One-page A4 PDF download (letter, details table, documents, office box with the decision) for the student and the office. The list shows Pending / Approved / Rejected with filters, office remarks and the attendance effect; Withdraw while pending. Admin Applications shows the reason, student details, letter PDF and documents; approving marks Approved Leave in attendance (P10). Only the owner or the handling office can open the PDF or files. Verify suite **117/117** (4 new checks); browser walkthrough (student and Super Admin at 1366 and 390 px) passed |
| Spec v2 · P12: installment plans | ✅ | Plans Full payment, Two installments (half each), Four monthly installments, plus any plan Accounts adds (number of installments, months apart, optional percent split, minimum fee, on/off). The student picks a plan once on an unpaid semester fee voucher before paying; Accounts can set or change it until the first payment. Schedule with Paid / Partial / Due / Overdue / Upcoming per installment; pay the next installment or everything online; late fines per installment, frozen once paid |
| Spec v2 · P12: scholarships, concessions, reminders | ✅ | Scholarships and concessions by percent or amount, for one semester or every semester, applied to open and future vouchers (revoking keeps issued vouchers). Fee page shows Total fee / Paid / Remaining / Next payment, upcoming payments and history. Daily "Fee due soon" / "Fee overdue" notifications and a Send fee reminders button. Verify suite **123/123** (6 new checks); browser walkthrough (student and Accounts at 1366 and 390 px) passed |
| Spec v2 · P13: AI permissions and usage | ✅ | `/admin/ai`: turn AI on or off for teachers, students and Sub Admins and choose each group's features; choose "teacher approval required" or "publish directly" for AI quizzes and assignments; usage log with totals, filters and CSV. Enforced on the server and in the AI engine (short-lived AI tokens per feature) |
| Spec v2 · P13: teacher AI assistant | ✅ | `/teacher/ai`: MCQs, short / long questions, assignments, lecture outlines, lesson plans, question papers or the teacher's own instructions, with difficulty advice; edit every item, approve, PDF (with or without answers), publish as a quiz or assignment in the teacher's own course. AI quizzes from the quiz builder need approval before going live |
| Spec v2 · P13: student My Reports | ✅ | `/student/reports`: CGPA, GPA, attendance, quiz and assignment averages, per-subject table from the real records, a rule-based reading and an optional AI analysis (strengths, areas to improve with actions, suggestions) that may only name subjects on the record. Verify **132/132** (9 new checks); browser walkthrough (Super Admin, teacher, student at 1366 and 390 px) passed |
| Spec v2 · P14: Excel exports | ✅ | Real .xlsx (exceljs) for every export: Super Admin reports (Excel, CSV, PDF), fee vouchers, admissions, staff, library loans, class and staff attendance, makeup classes, AI usage, audit log, records register, class reports. Styled header, filters, numbers kept as numbers, formula text kept as text |
| Spec v2 · P14: student records | ✅ | `/admin/records`: register of admissions, promotions, semester / section / program changes, standing changes and graduations (logged automatically on every change; Excel / CSV / PDF); promote or graduate selected students with eligibility checks and reasons for anyone skipped; one student's timeline with course enrollments, record PDF and change of standing (reason required). Students see their own record at `/student/records` (PDF) |
| Admission: verified email + status emails | ✅ | Online form: applicant verifies their email with a 6-digit code (10 min, 5 tries, 60 s resend, 8 a day) before the form unlocks; public "track status" removed. Branded HTML emails (Gmail-safe, plain-text copy, user text escaped) for: verification code, application received, under review, rejected (reason), approved (registration no., section, login email, temporary password, login link). Each email is logged on the application and shown to the Admission office. Needs `SMTP_USER` / `SMTP_PASS` (Gmail App Password) in `server/.env`; without them nothing is sent and, in development, the message is printed in the server console. Verify **140/140** |
| Admission form without an email service | ✅ | With no email service the form has no code step, needs a phone number, and the office gets the login to pass on; with `BREVO_API_KEY` + `BREVO_SENDER` the code and the status emails are on. The office writes to the applicant from Admissions (or its own Gmail without a service). verify 53/53, legacy 118/118, unit 128/128; browser at 1280 and 390 px in both modes with a stand-in for Brevo. Real Brevo account: a code from the live form was delivered to Gmail (31 Dec 2026). |
| Admission: notification, decision, visit | ✅ | New applications notify the Super Admin and the Admission office live; approve or reject is emailed; the approved applicant visits, the office adds guardian, documents and details, then makes the account. The approval names the day, time and required documents, and the visit can be moved. legacy check "a new application notifies…"; browser flow 11/11 at 1280 and 390 px. |
| Spec v2 · P14: teacher class reports | ✅ | `/teacher/class-reports`: per class, each student's attendance, quiz and assignment averages, exam % and result from the stored records; PDF, Excel, CSV; own classes only. Verify **139/139** (7 new checks); browser walkthrough (Super Admin, student, teacher, Accounts at 1366 and 390 px) passed |
| Additions · university calendar | ✅ | `CalendarEvent` model + `/api/calendar/events`: everyone signed in reads events for their audience (All / Students / Teachers / Staff), merged with read-only semester dates (start, end, midterm and final exams, holidays, prep days) and the settings academic calendar. Only staff with the new right `admin.calendar.manage` (Examination, Coordination and Academic presets; Super Admin always) create, edit or delete; optional bell notification. Every change emits `calendar:changed`, so all open dashboards refresh without a reload. Admin, teacher and student dashboards show coloured dots under dates with a hover / tap tooltip; full page `/calendar` (month grid, coming-up list, add / edit form). Verify: permissions, audience filter, edit, delete. Browser: dots, tooltip, live update on the student dashboard, phone tooltip at 390 px |
| Additions · automatic course enrollment | ✅ | `services/autoEnroll.js`: a student's **section** decides their courses. Creating a student with program + semester places them in a section of that program semester with free seats (or creates `CODE-NA`, 50 seats) and enrolls them in every offering taught to it (`source: Auto`), with LMS course access. Changing program / semester / section, promotion, admission approval, adding or moving curriculum rows, creating sections and offerings, and assigning teachers all re-sync automatically; only Auto enrollments that no longer apply are dropped (manual ones are kept). Verify: create, curriculum add + dashboard, semester move drops |
| Additions · timetable drafts, custom times, curriculum rule | ✅ | Timetable page filters Term → Program → Semester → Section, lists the curriculum courses, creates a missing section and assigns a teacher inline. Besides standard slots, a **custom start time and duration** (30–240 min, 8:00–21:00) with an availability check (room, teacher, section, shared students). New classes are **drafts** (shown as Draft) until **Publish timetable**, which makes them visible to teachers and students and notifies them once. Courses outside the section's program-semester curriculum are refused (`NOT_IN_CURRICULUM`) |
| Additions · classroom capacity 25–50 | ✅ | Capacity must be 25–50 (model + route validation; 24 and 51 refused). `npm run seed:structure` now plans 25–50 seats and resizes existing rooms outside that range — **not yet run on Atlas** (existing rooms are still 15–25 until the owner runs it) |
| Teacher management · faculties, departments, specialties | ✅ | A teacher profile holds `facultyDepartmentAssignments` ([{ faculty, departments }]): one or many faculties, each with one or many of its own departments (checked on the server: a department of another faculty or a faculty without departments is refused with 400). Specialties are a de-duplicated list; new ones can be typed in, and a shared list grows with them (`admin.specialties.manage`). Optional personal workload limit. Add Teacher step 2 uses searchable multi-selects with chips; departments are grouped under the chosen faculties; removing a faculty with departments asks first. Teachers page: **Faculties & Specialties** editor (`admin.teachers.manage` or the new `admin.teachers.academics`); editing never touches existing assignments |
| Smart course assignment | ✅ | `/admin/teacher-assignment` (Academic Management → **Teacher Course Assignment**): year → term → faculty → program → semester → curriculum courses with theory / practical / total credit hours and the teachers of each section → section + role (Primary / Assistant) → eligible teachers (active, associated with the course faculty + department; inactive and unrelated teachers never listed) ranked by matching specialties, then availability and workload, with search and paging → workload table and confirmation summary → save. Same rules on the server for every path (`services/teacherAcademics`): new page, the old allocation endpoint (now **Allocation History**) and the offering form. Duplicate teacher on a section 409; workload limit (System Settings default 12 CH, per-teacher override) → 409 unless an admin with the new `admin.workload.override` gives a reason, which is stored on the assignment. Teachers see **My course assignments** on their dashboard (read-only; `/teacher-assignments/my`) |
| Credit hours | ✅ | Total = theory + practical, computed on save (a total alone counts as theory); the course form shows the total read-only; course list, assignment page, workload and teacher dashboard show theory + practical |
| Merged classes (combined sections) | ✅ | `/admin/merged-classes` (Academic Management → **Merged Classes**) and `/teacher/merged-classes`: validated merge of offerings (same term, teacher or approved co-teaching, same or confirmed equivalent course, same credit hours, one schedule and room), one combined course and register, assignments/quizzes for all or chosen programs/sections, attendance and marks saved per original offering, shared timetable entry, workload policy (once/each), admin-only edit and unmerge that keeps every record. 12 checks in `verify-all.js`. Details: architecture/12 |

### UMS Phase 6 — Admission, Library, HR, IT, System Settings, Reports

| Item | Status | Evidence / notes |
|---|---|---|
| Admission: applications → approve → student account + enrollment | ✅ | `models/AdmissionApplication.js`, `controllers/admissionController.js`, `/api/admissions`. Public form `/apply` (rate-limited, only while `admissionsOpen`) with status tracking by number + email; office entry; Submitted → Under review → Approved / Rejected (reason required). Approve (`admission.applications.review` + `admission.students.create`) creates the Student (one-time password, must change), sets program + department, and enrolls them in every open offering of the chosen section (merged classes included) and their LMS courses. verify: public apply 201, duplicate 409, bad email 400, tracking, closed 403; Accounts / teacher 403; reject without reason 400; approve → enrolled in 3 offerings, new student logs in with `mustChangePassword`; approve again 409; existing email 409 `EMAIL_TAKEN` |
| Library: books, issue / return, due dates, fines | ✅ | `models/Book.js`, `models/BookIssue.js`, `controllers/libraryController.js`, `/api/library`. Loan days, fine per day, max books in System Settings. Atomic copy check; unpaid fine blocks borrowing; fine frozen on return, paid or waived; overdue list; CSV. Students and teachers: catalogue + own loans (`/library`). verify: duplicate accession 409; issue the only copy, second 409 `NOT_AVAILABLE`; return frees it; 3 days late → Rs 60; `UNPAID_FINE` 409; pay → borrow again; student / teacher manage 403 |
| HR: staff records | ✅ | `models/StaffMember.js`, `models/StaffLeave.js`, `controllers/hrController.js`, `/api/hr`. Teaching / non-teaching / administrative records, linked to a login by email; staff leave filed by HR or by the employee (`/hr/me`), approved / rejected by `hr.leave.review` with the annual allowance enforced. verify: record linked to the teacher; teacher applies; HR approves; over the allowance 409 `LEAVE_BALANCE`; reject without reason 400; student / Accounts 403 |
| IT: support tickets | ✅ | `models/SupportTicket.js`, `controllers/itController.js`, `/api/it`. Anyone opens tickets (`/support`); IT office assigns, sets status / priority, replies or adds internal notes (hidden from the requester); requester closes or reopens by replying. Account resets reuse `/academic/users/:id/reset-password` (`it.accounts.reset`). verify: other student 403; internal note hidden; requester can't change priority; resolve → reply reopens → close → comment 409; IT reset 200 |
| System Settings | ✅ | `SystemSetting` gains `passwordPolicy`, `academicCalendar`, library rules and `admissionsOpen`; `/admin/settings` page (university info, attendance threshold, password policy, library, admissions, calendar; link to the grading scale). The password policy now applies to every new password (`services/passwords.js`; route validators only check the shape). verify: policy 10 chars + capital + symbol → a weak password 400, strong 201; backwards calendar event 400; Academic Sub Admin 403; calendar visible to students |
| Reports with CSV / PDF | ✅ | `controllers/reportController.js`, `/api/reports` (`admin.reports.view`, `finance.reports.view`; `dept.reports.view` = own department): departments (students, teachers, offerings, attendance %, pass rate, average grade points, fees), teachers (classes, sessions, attendance, marks pending, pass rate), students (attendance %, short courses, CGPA, credits, fees due) + student detail; `?format=csv` (formula-safe) or `pdf` (`services/reportPdf.js`). `/admin/attendance` now lists students below the threshold. verify: JSON / CSV / PDF, student detail; Accounts and Academic 200, Examination office and teacher 403 |
| Pages | 🟡 | `/apply`, `/admin/admissions`, `/admin/library`, `/library`, `/admin/hr`, `/hr/me`, `/admin/it`, `/support`, `/admin/settings`, `/admin/reports`, `/admin/attendance` (the last three replace placeholders). Builds; browser check pending |
| Demo data | ✅ | `npm run seed:ums`: academic calendar; 4 admission applications (submitted, under review, rejected); 6 books with an on-loan, an overdue and a late-returned (fine unpaid) loan; 6 staff records (teachers linked) with a pending leave; 3 IT tickets |

### UMS Phase 5 — Communication & student services

| Item | Status | Evidence / notes |
|---|---|---|
| University / department / office announcements | ✅ | `Announcement` scopes university, department, office (+ audience all / students / teachers / staff, pinned, expiry); `controllers/campusAnnouncementController.js`. University: `announcements.university.publish`; department: `announcements.department.publish` (any) or `dept.announcements.publish` (coordinator, own department); office: a Sub Admin as their own office. Department membership: student via enrolled program, teacher via the courses they teach (`services/audience.js`). verify: university notice for students reaches s1 not the teacher; office notice stamped "Examination"; teacher / student / Exam office university 403; department notice reaches its student and teacher, not an outsider; missing department 400; only the author edits |
| Notification bell (Socket.io) | ✅ | `models/Notification.js` (90-day TTL) + `services/notify.js` store and emit `notification` to the user's room. Sent for announcements (incl. course announcements, now stored too), messages, forum activity and application updates. Bell in the student, teacher and admin headers (dropdown, unread badge, mark read, live). verify: bell items exist; another user cannot mark them (404); mark one / all read |
| Messaging (student ↔ teacher, ↔ office) | ✅ | `Conversation` (direct / office) + `Message`; `controllers/messageController.js`. Students → teachers of their classes only; teachers → their students and other teachers; staff → anyone; anyone → an office inbox, answered by that office's Sub Admins (`messaging.department.inbox`) as the office. Live `message` socket event. verify: s1 → own teacher, reply, unread count; s1 → s2 and → admin 403; non-participant 403; Accounts inbox sees and answers as "Accounts"; Examination office and teacher 403 |
| Course discussion forum | ✅ | `ForumThread`, `ForumPost`; course teacher + enrolled students; teacher pins / locks / deletes; authors delete their own. "Discussion" tab on the student and teacher course pages. verify: thread + teacher reply; outsider 403; student lock 403; locked → student reply 409 `THREAD_LOCKED`, teacher still replies; deleting another's post 403 |
| Applications (leave, complaint, certificate, general) | ✅ | `models/Application.js`, `controllers/applicationController.js`. Routing: leave → Student Affairs; transcript / degree certificate → Examination, other certificates → Student Affairs; complaint / general → chosen office. Submitted → In review → Approved / Rejected (reason required) with remarks and full history; forward to another office; student withdraws while Submitted. Student Affairs desk and Super Admin see every office, other Sub Admins their own. verify: routing; leave without dates 400; teacher / other student / wrong office 403; review → reject without remarks 400 → approve; closed 409 `APPLICATION_CLOSED`; withdraw; forward; student notified |
| Pages | 🟡 | `/announcements` and `/messages` (every role, in that role's layout), `/student/applications`, `/admin/announcements` (replaces the placeholder), `/admin/applications`, "Discussion" course tab. Builds; browser check pending |
| Demo data | ✅ | `npm run seed:ums`: university, CS department and Examination office announcements; student1 ↔ teacher1 thread; student2 → Accounts (answered), student5 → Student Affairs (waiting); CS101-A forum thread; applications approved / in review / submitted (IT, Examination) / rejected; unread bell items for student1 |

### UMS Phase 4 — Finance

| Item | Status | Evidence / notes |
|---|---|---|
| Fee structure per program and semester | ✅ | `models/FeeStructure.js` (fee heads, total, due days, late fine per day, fine cap; one Active structure per program + semester number + intake). `/api/finance/structures` (`finance.fees.view` / `finance.fees.manage`). verify: Accounts Sub Admin creates one; duplicate 409; heads must be named, amounts ≥ 0; student / Exam Sub Admin 403 |
| Generate vouchers (bulk or one-off), due date, status, fine | ✅ | `models/FeeVoucher.js`, `POST /finance/vouchers/generate` (all students enrolled in the program + semester, or picked students; re-running skips existing), `POST /finance/vouchers` (one-off, e.g. a hostel fee). Status Unpaid → Partial → Paid / Cancelled; "Overdue" and the running late fine are computed (`services/finance.js`), frozen when paid or waived. verify: generate for 2 students, re-run creates 0; late fine 100/day after the due date, capped; waive fine; discount; cancel (refused once a payment exists, `HAS_PAYMENTS`) |
| Payment records | ✅ | `models/FeePayment.js` (receipt no., method Cash / Bank / Cheque / Online, reference, received by). `POST /finance/vouchers/:id/payments` (`finance.payments.record`). Optimistic update stops double payment. verify: part payment → Partial, rest → Paid, overpay 400, pay a paid voucher 409 `ALREADY_PAID` |
| Online payment (reuses the existing payment flow) | ✅ | `POST /finance/my/vouchers/:id/pay`: demo mode (no Stripe key, not production) records an Online payment at once; with Stripe a Checkout session carries `metadata.feeVoucherId` and the existing webhook records it (idempotent by session id). verify: demo pay → Paid with receipt; another student's voucher 404 |
| Student fee records + outstanding dues | ✅ | `/finance/my` (own vouchers, payments, totals billed / paid / outstanding / overdue), voucher PDF (`services/voucherPdf.js`, bank + student copies). Office: `/finance/students/:id`, `/finance/summary` (by program), `/finance/defaulters`, CSV export (formula-safe). verify: student sees only own vouchers; PDF starts with `%PDF`; summary totals; CSV header |
| Pages | 🟡 | `/admin/fees` (Overview, Vouchers & payments, Fee structures) for anyone with a `finance.*` right; `/student/fees` (dues, vouchers, PDF, Pay online, history). Builds; browser check pending |
| Demo data | ✅ | `npm run seed:ums`: BSCS / BSSE semester-1 structures and a Fall 2026 voucher per student: student1 and student6 paid, student2 part paid, student3 overdue, student5 overdue + part paid, student4 not yet due with a scholarship discount |

### UMS Phase 3 — Examination

| Item | Status | Evidence / notes |
|---|---|---|
| Exam schedule (midterm / final / sessional / quiz / lab / project / viva; date, duration, room, marks, weightage) per offering | ✅ | `models/Exam.js`, `routes/exams.js`, `controllers/examController.js`; `exam.schedule.manage`. Room clash and section clash (incl. merged sections) → 409. verify: office creates midterm + final; `ROOM_CLASH`, `SECTION_CLASH`; invalid input 400; teacher and Academic Sub Admin 403 |
| Teacher enters marks (allocated offerings only) | ✅ | `ExamMark`; `PUT /exams/teacher/:id/marks` (draft or submit). verify: other teacher 403 `NOT_YOUR_OFFERING`; before the exam 400 `EXAM_NOT_HELD`; over total / not-enrolled student 400; incomplete submit 400 `MARKS_INCOMPLETE`; after submit 409 `MARKS_LOCKED`. Page `/teacher/exams` |
| Exam Sub Admin reviews and publishes | ✅ | `POST /exams/:id/return` (`exam.marks.review`, remarks shown to the teacher) and `/publish` (`exam.results.publish`). verify: return → teacher sees remarks, edits, resubmits; publish; return after publish 409; teacher / student publish 403; class average in the review sheet |
| Students see only published marks and results | ✅ | `/exams/student/schedule` (no marks), `/exams/student/results` (published exams only + published course results). verify: nothing before publication; only own marks after |
| Grading policy, letter grades | ✅ | `SystemSetting.gradingScale` + `passingPercent` (default HEC 4.0 scale, A ≥ 85 … F < 50); `PUT /exams/grading` (`exam.grading.manage`) rejects duplicates, a scale not starting at 0 %, and grade points that rise as % falls. verify: invalid 400, teacher 403, A lowered to 80 % → republish gives an A |
| Final result, GPA / CGPA | ✅ | `services/results.js`: weighted course % → grade → `CourseResult` on "Publish results" (blocked with `RESULTS_NOT_READY` until weights total 100 % and every exam is published). GPA per semester and CGPA credit-weighted; a repeated course counts once (latest). verify: 45/50 + 80/100 at 40/60 → 84 % → A- 3.67; absent final → F; CGPA 3.67 |
| Transcript view and PDF | ✅ | `services/transcriptPdf.js` (pdfkit, Feham colours). Student: own transcript + PDF; office (`exam.transcripts.view`): any student. verify: JSON GPA/credits, PDF starts with `%PDF`, office views another student, Academic Sub Admin / teacher 403 |
| Locking | ✅ | Published exams can't change marks, weightage or type (409 `EXAM_LOCKED`); exams with marks can't be deleted (409 `EXAM_HAS_MARKS`); schedule fields (room, time) can still change |
| Client | 🟡 | `/admin/exams` (tabs: Schedule & marks with review dialog, Final results with preview + publish, Grading policy, Transcripts), `/teacher/exams` (marks sheet), `/student/exams` (schedule, results & GPA, transcript + PDF). `npm run build` passes; **not yet clicked through in a browser** |
| Seed | ✅ | `npm run seed:ums` (16 Dec 2026): Spring 2026 semester with CS100 and MT101 results published (CGPA history for students 1–5); Fall 2026: CS101-A midterm published, sessional waiting for review, CS102 midterm marks half entered, GE101 midterm submitted (student 6 absent), finals upcoming. Smoke test on the dev server: student 1 CGPA 3.83, transcript PDF 200, `exams@feham.com` sees 2 submitted exams, `academic@feham.com` 403 |

### UMS Phase 2 — Teaching & learning

| Item | Status | Evidence / notes |
|---|---|---|
| Course materials (PDF / PPT / Word / notes …) per offering | ✅ | Reuses `Lecture`: new type `upload` + `category` (lecture / material) + `file` metadata; files in `server/storage/materials/` with random names (`services/fileStorage.js`: 20 MB, extension allow-list, MIME must match). `POST /courses/:id/lectures/upload` (owner), `GET /lectures/:id/file` (owner or enrolled). verify: upload 201, enrolled download returns the same bytes as an attachment, outsider / other teacher 403, `.exe` and a spoofed `.pdf` 400, student upload 403, stored name never returned, delete removes the file |
| Assignments + submissions (deadline, file, late flag, grading, feedback) | ✅ | `models/Assignment.js`, `models/Submission.js`, `controllers/assignmentController.js`, `routes/coursework.js`. verify: owner creates with a brief file; student / other teacher 403; invalid date 400; student submits a file then resubmits text (not late); empty 400; outsider 403; a student can't download another's file; teacher roster lists "not submitted"; marks over total 400; grade + feedback visible to the student; resubmit after grading 409 `ALREADY_GRADED`; past deadline 400 `DEADLINE_PASSED`, or 201 flagged late when late work is allowed; pending-grading count |
| Course announcements | ✅ | `models/Announcement.js` (scope `course`; university/department scopes come in Phase 5). Live `notification` socket event to each enrolled student. verify: owner posts; students read it and see it in `/announcements/course-feed`; student post, other teacher delete, outsider read 403; empty title 400 |
| Attendance % + shortage alerts (configurable threshold) | ✅ | `services/attendanceStats.js`; threshold in `SystemSetting` (default 75, `PATCH /api/settings`, `admin.settings.edit`). `GET /courses/:id/attendance/summary` (owner: all students with `short` flags; student: own row only), `GET /attendance/me` (student alerts), `GET /academic/reports/attendance-shortage` (`dept.attendance.view` / `admin.reports.view`). verify: 100 % vs 0 % short; student sees only own row; threshold 0 → nobody short; 101 → 400; student 403. Client: teacher Attendance tab table, student "My attendance" tab, red alert on the student dashboard |
| Merged classes (one offering, several sections, across departments) | ✅ | `CourseOffering.sectionIds` (first = primary `sectionId`). A section can take a course only once per semester (409 `SECTION_CONFLICT`); enrollment section must belong to the offering. verify: offering for A+B; second offering for B → 409; filter by B finds it; enrol in B ok, in C → 400. Admin Offerings form: tick several sections; Enrollment form: pick the student's section |
| Allocation change moves the LMS course | ✅ | Re-allocating hands the LMS course to the new teacher; cancelling an allocation hands it to the next active teacher, or to the cancelling admin, so the old teacher loses access. Also fixed: cancelling an allocation always failed (an unwrapped `$ne` filter). verify: old teacher 403, new teacher 200, after cancel 403, students keep access |
| Client | 🟡 | `components/course/Coursework.jsx` (Materials, Assignments + grading table, Announcements, Attendance %) used by the teacher course workspace (new tabs) and the student course page (tabs); student dashboard shows shortage alerts and assignments to submit. `npm run build` passes; **not yet clicked through in a browser** |
| Seed | ✅ | `npm run seed:ums` (16 Dec 2026, dev database): Faculty of Computing, CS + SE departments, BSCS/BSSE, Fall 2026, sections BSCS-1A/1B, BSSE-1A, 3 teachers, 6 students, 4 offerings (CS102 merged 1A+1B; GE101 merged across departments BSCS-1A + BSSE-1A), materials, assignments, graded and pending work, announcements and attendance (students 3, 5, 6 are short in one course each). Second run: everything "already existed" |

---

## 🚨 Fix before anything else

- [ ] **Leaked database password.** `server/.env.example` contains a real MongoDB Atlas username and password, and the repo is public. Change the password in Atlas, then put a placeholder back in the file (`mongodb://localhost:27017/feham` as in doc 10). Removing it from the file alone does not help, because it stays in git history.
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
| Seed script (demo users, courses, lectures, quiz, products) | ✅ | `server/src/scripts/seed.js`, `npm run seed`. Since 4 Dec 2026 it also creates the free course "Web Development Basics" (2 lectures, nobody enrolled) and attaches sample PDFs to the textbook and study guide (`server/storage/products/`, attached only when a product has no file yet). **Verified 4 Dec 2026:** the run that added them reported the new course and lectures as created and "sample file attached"; the next two runs reported all 14 items "already existed"; with `NODE_ENV=production` it still refuses (exit 1) |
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
| **Checkpoint** (register → dashboard → refresh page → logout) | ✅ | **Verified 5 Dec 2026**: `npm run verify` (register, login, refresh, token types) and in the browser (reload keeps the session, logout returns to the login page, logged-out pages no longer log 401 errors) |

Notes: access and refresh tokens are signed with the same `JWT_SECRET` (the spec allows this). Since 4 Dec 2026 they carry a `type` claim, so one can no longer be used as the other.

## Phase 2 — Core LMS (Courses, Lectures, Attendance)

| Item | Status | Evidence / notes |
|---|---|---|
| Course CRUD | ✅ | `courseController.js`. `updateCourse` only takes `title` and `description` (whitelist). **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): PATCH with `teacherId`, `enrolledStudents` and `lectures` changed none of them |
| Roster endpoint | ✅ | `GET /courses/:id/roster` — **but no UI uses it** |
| Enrol endpoint | ✅ | `POST /courses/:id/enroll`: direct enrolment only for courses not sold in the marketplace (403 `PURCHASE_REQUIRED` otherwise). Used by the new catalogue `/courses/browse` (`GET /courses/catalog`, students only: title, description, teacher, lecture count, isEnrolled, productId + price for sold courses). **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): catalogue flags correct for both courses, teacher → 403, free course enrol → 200, sold course → 403. Catalogue page built 4 Dec 2026, `npm run build` passes, browser-tested by the project owner (Step 2/4 checklists) |
| `GET /courses/:id`, lectures list and single lecture restricted to owner / enrolled | ✅ | `courseAccess` in `services/quizAccess.js`. Students no longer receive the list of enrolled student ids. New `GET /lectures/:id` with the same rule. Unknown id → 404, invalid id → 400. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24) |
| Lecture CRUD, all 4 types | ✅ | API: owner-only, field whitelist (verified 4 Dec 2026). UI: Edit and Delete (with confirm) on the course page for the owner, page built 4 Dec 2026, `npm run build` passes, browser-tested by the project owner (Step 2/4 checklists) |
| Attendance: open session (4-digit code + expiry) | ✅ | `attendanceController.js` → `openAttendance` |
| Attendance: check-in with expiry + geofence check | ✅ | `checkIn` (haversine distance) now also requires the student to be enrolled in the session's course (403). **Verified 30 Nov 2026** (script through the server): correct code → 200, wrong code → 400, not-enrolled student → 403. The geofence path was not tested |
| Geofence | ✅ | Teacher: "Students must be in the classroom" uses the browser location as the centre with a 20–1000 m radius (default 100); a clear message if location is denied. Student page sends location when required. Outside the radius → **403 `OUTSIDE_GEOFENCE`** with the distance (was 400; doc 04 doesn't specify). **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): radius 5000 → 400, ~33 m → 200, ~1 km → 403, no location → 400. The browser location prompts are page built 4 Dec 2026, `npm run build` passes, browser-tested by the project owner (Step 2/4 checklists) |
| Attendance history and roster | ✅ | `GET /courses/:id/attendance` now returns per-session time, checked-in count vs enrolled (today's enrolment), the names of who checked in, and no session codes. `GET /courses/:id/roster` adds attendance % and average quiz score (from the gradebook, overrides included). **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): both match numbers recomputed from the database. Shown in the course page's Roster and Attendance tabs (owner only), page built 4 Dec 2026, `npm run build` passes, browser-tested by the project owner (Step 2/4 checklists) |
| `TeacherDashboard`, `StudentDashboard`, course detail | ✅ | `client/src/components/`, `pages/CourseDetail.jsx` |
| Teacher attendance screen (code + countdown + live count) | ✅ | `pages/AttendancePage.jsx` |
| **Student check-in screen** | ✅ | New `GET /courses/:courseId/attendance/active` (Student, enrolled) returns the open session's `_id`, `sessionExpiresAt` and `geoFenceEnabled`, **never the code**; 404 when none is open. `AttendancePage.jsx` loads it, shows a countdown and checks in with the session id, asking the browser for location when the geofence is on. **Verified 30 Nov 2026** (script through the server): student1 got the session without the code and checked in; a not-enrolled student → 403. The page was browser-tested by the project owner (Step 2/4 checklists) |
| **Checkpoint** | ✅ | Course + lectures + attendance window + check-in before expiry + rejected after expiry: `npm run verify` (5 Dec 2026); student check-in in the browser: Step 4 checklist |

## Phase 3 — AI Engine (Gemini quiz generation)

| Item | Status | Evidence / notes |
|---|---|---|
| PDF text extraction | 🟡 | `services/pdf_parser.py` uses pdfplumber (runs in a thread; an unreadable PDF → 422 `INVALID_PDF`). The `pypdf` fallback from doc 05 is not implemented (minor) |
| URL extraction | ✅ | `services/url_scraper.py`. **Verified 29 Nov 2026:** Wikipedia "Binary number" → 5 questions. A non-http(s) URL → 422 `INVALID_URL` (tested with `file:///`). SSRF is still open, see the security list |
| YouTube extraction | ✅ | `services/youtube_transcript.py` now uses `YouTubeTranscriptApi().fetch()` (1.2.5 API), falling back to any language. A bad link → 422 `INVALID_YOUTUBE_URL`; no captions → 422 `NO_TRANSCRIPT` (both written, not tested). **Verified 29 Nov 2026:** seed lecture video → 5 questions |
| Prompt input | ✅ | Separate topic prompt (`build_topic_prompt`). **Verified 29 Nov 2026:** "binary numbers", easy, 3 → questions about binary ("What base system do binary numbers use?"), not about "the material". Time: **1040 s before** (old code, `gemini-3.8-flash`) → **24.4 s after** (3.5-flash) → **3.0 s on 30 Nov 2026** (3.5-flash-lite, all 3 questions on topic: two digits, binary 10 = 2, "bit") |
| Model fallback chain + cooldowns | ✅ | `services/gemini.py` (`ModelRouter`), used by quiz generation, chunk summaries and the chatbot. Falls through on 429 / 5xx / 404 / timeouts, raises on 400 (422 `AI_BAD_INPUT`) and 401/403 (502 `AI_CONFIG_ERROR`), cooldowns 429 → 60 s or Google's retryDelay, 5xx/timeouts → `GEMINI_OVERLOAD_COOLDOWN_SECONDS` (default raised 30 → 300 s on 30 Nov 2026, because an overloaded model cost ~20 s on every request each time a 30 s cooldown ran out), 404 → until restart. SDK retries are off (`HttpRetryOptions(attempts=1)`). **Verified 29 Nov 2026:** 16 pytest unit tests pass. A real run with a fake first model logged the 404, got 429s from 3.6-flash and 3.5-flash (quota), and 3.5-flash-lite answered |
| Thinking level | ✅ | `GEMINI_THINKING_LEVEL=minimal` for quizzes and summaries, `low` for the chat. A model that rejects a level (3.7/3.8-flash reject MINIMAL) is retried one level up automatically |
| AI engine error reporting | ✅ | Every failure is logged with model, HTTP status and Google's message (logger `feham.ai`), plus which model answered. Errors return `{"detail": {"error", "code"}}`: `AI_BUSY` 503, `AI_CONFIG_ERROR` 502, `AI_BAD_INPUT` 422, and the source-specific 422s. Doc 05 describes a flat `{ "error" }`, which we deliberately changed |
| Chunking (map-reduce) only above the threshold | ✅ | Summaries run concurrently, at most `GEMINI_MAX_CONCURRENCY` (3) at a time. **Threshold deliberately raised (30 Nov 2026)** from doc 05's example (~6000 tokens) to `CHUNK_TOKEN_THRESHOLD=100000` (chunk size 50 000, overlap 500). Modern Flash models accept very long inputs, and chunking at 6000 turned one quiz into up to 6 Gemini requests (slow and quota-hungry). Measured: on 29 Nov the arxiv PDF (11 116 tokens) made `chunks=3` → 4 requests, 159 s, and the Wikipedia page (15 652 tokens) made `chunks=5` → 6 requests, 133 s. **Verified 30 Nov 2026:** both now run as **1 request with no chunking**: PDF 7.9 s, Wikipedia 4.6 s. The chunking path itself was not re-run with the new threshold (no input over 100 000 tokens tested) |
| Gemini structured output + Pydantic validation + one retry | ✅ | `services/gemini_client.py`, `schemas/quiz.py`. Also checks the question count is exact; `model` was added to the response |
| Server `POST /quizzes/generate` → AI engine → save `Quiz` | ✅ | **Verified 29 Nov 2026** through the server as teacher, each quiz saved and read back. Times and answering models: (a) prompt 24.4 s, 3.5-flash; (b) url 132.9 s, 3.5-flash; (c) youtube 91.4 s, 3.5-flash; (d) pdf 159.2 s, 3.5-flash. 3.6-flash was mostly busy/timing out that day. **Re-verified 30 Nov 2026** with the Lite-first chain: (a) prompt 3.0 s, (b) url 4.6 s, (d) pdf 7.9 s, all answered by `gemini-3.5-flash-lite` on the first try (youtube not re-run). New `Quiz.aiModel` field stores the model (an addition to doc 02) |
| …**PDF source** | ✅ | `aiEngineClient.js` forwards `req.file` as multipart with built-in `FormData`/`Blob`. **Verified 29 Nov 2026** with a 2.2 MB arxiv PDF |
| Input validation on `/quizzes/generate` | ✅ | `sourceType`, the matching input, `numQuestions` 1–20 and `difficulty`. Teachers can only attach their own course. **Verified 29 Nov 2026:** pdf without a file → 400. The other validation branches are written but were not each tested |
| AI engine errors passed through by the server | ✅ | `{ error, code }` with the AI engine's status. **Verified 29 Nov 2026:** AI engine stopped → 503 `AI_ENGINE_DOWN`; `INVALID_URL` 422 passed through. Axios timeout 300 s > AI engine 240 s limit |
| Client UI to generate a quiz | 🟡 | `pages/QuizCreate.jsx` (`/quiz/create`): AI tabs for topic / web page / YouTube / PDF (.pdf, 20 MB max), difficulty, 1–20 questions, a course dropdown for teachers (required, preselected from `?courseId=`), a practice-quiz note for students, a spinner with elapsed seconds, and friendly error messages (`friendlyError` in `lib/api.js`). Teachers also get a "Write manually" builder. built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens were browser-tested by the project owner (Step 2/4 checklists). Real AI generation through the server **Verified 2 Dec 2026** (script through the server): "photosynthesis", 3 questions, 3.4 s, 3.5-flash-lite |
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
| End live quiz / auto-close | 🟡 | New `POST /quizzes/:id/end` (creator only): `isLive: false`, sets `endedAt`, emits `quiz-ended` to `quiz:<id>`. Submissions are accepted for 30 s after the end so auto-submits get through. "End quiz" button on `LiveQuizMonitor`; `QuizTaker` auto-submits on `quiz-ended`. **Verified 30 Nov 2026** (script through the server): isLive false, a student socket received `quiz-ended`, an auto-submit right after → 200, another teacher → 403. The End button was browser-tested by the project owner (Step 2/4 checklists); the student-side auto-submit on `quiz-ended` is verified by script only. **No auto-close after a set time** (doc 06 step 9) |
| Quiz mode from request body | ✅ | Mode comes from the role only in `/quizzes/generate` (29 Nov 2026) and in `createQuizManual` (30 Nov 2026), which now also validates the title and the questions (text, exactly 4 options, `correctOptionIndex` 0–3) and requires owning the given course. **Verified 30 Nov 2026** (script through the server): body `mode: peer-to-peer` ignored → teacher-led; 3 options → 400; another teacher's course → 403 |
| Teacher view of quiz results | 🟡 | `GET /quizzes/:id/results` (creator or course owner, students too for their practice quizzes) returns name, email, score, flagged, tab switches, auto-submitted, submitted at, plus a summary (count, average, flagged). **Verified 2 Dec 2026** (script through the server): seeded quiz count 2 / average 60 / flagged 0 matches the database; non-creator → 403. `pages/QuizResults.jsx` built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens were browser-tested by the project owner (Step 2/4 checklists) |
| Client `QuizTaker` | ✅ | `pages/QuizTaker.jsx` (one question at a time) |
| Client join-by-code page | ✅ | `pages/QuizJoin.jsx` |
| Client share-by-email UI | 🟡 | On `/quiz/:id/manage` for practice quizzes: emails box, share link with a copy button, and "email sent / not sent". built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens were browser-tested by the project owner (Step 2/4 checklists) |
| Quiz lists (`/quizzes/mine`, `/quizzes/shared-with-me`, `/courses/:id/quizzes`) | ✅ | **Verified 2 Dec 2026** (script through the server): the teacher's list has course title, counts and code; student2 sees student1's shared quiz and then their score, the teacher doesn't; the course list shows the code to the owner, never to students (title, live, own score only); non-enrolled → 403. Peer-to-peer take/submit: invited student2 → 100, a third user → 403 |
| ~~Known UI glitch~~ | ✅ | False alarm (corrected 4 Dec 2026): the Join Quiz back arrow is a correct "←" (U+2190); the page is served as UTF-8 and the built bundle contains the right character. It only looked garbled because the file was read as ANSI in PowerShell. A scan of every client, server and AI engine source file found no mis-encoded characters |
| **Checkpoint** (both flows end to end) | ✅ | Teacher-led (create → go live → join by code → submit → gradebook) and peer-to-peer (create → share → take): `npm run verify` (5 Dec 2026) and the Step 2 browser checklist. Sharing works by link; **email delivery is untested** (no SMTP) |

## Phase 5 — Realtime & anti-cheat

| Item | Status | Evidence / notes |
|---|---|---|
| Socket.io with JWT handshake | ✅ | `server/src/sockets/index.js` |
| Rooms `quiz:<id>` / `attendance:<id>` | ✅ | Every join is checked (`sockets/index.js`, 4 Dec 2026): `join-quiz-room` uses the same rule as GET /quizzes/:id (creator, course owner, enrolled students, invited emails); `join-attendance-room` is for the course owner only; `join-quiz-monitor` for the creator or course owner. Denied joins get `{ ok: false }`. **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): the outsider was refused both rooms and got no events, student1 got `quiz-ended`, student1 was refused the attendance room |
| Events `submission-update`, `student-flagged`, `checkin-update` | ✅ | Emitted in `quizController.js` and `attendanceController.js` |
| `useBlurDetection` hook in `QuizTaker` | ✅ | `client/src/hooks/useBlurDetection.js` |
| Warning toast + auto-submit modal at 3 blurs | ✅ | `QuizTaker.jsx` |
| Server sets `flaggedForCheating` itself | ✅ | `submitQuiz`, threshold 3 |
| `LiveQuizMonitor` page | 🟡 | Linked from the Manage page. Shows the access code with a copy button, student **names**, a live list of submissions (name + score), flagged students and an "End quiz" button; loads earlier submissions from `/results`. built 2 Dec 2026; `npm run build` passes, the APIs behind it pass a script, but the screens were browser-tested by the project owner (Step 2/4 checklists). The name and score in `submission-update` **Verified 2 Dec 2026** (script through the server) |
| Live attendance tracker | ✅ | `AttendancePage.jsx` (teacher side) |
| Socket after token expiry | 🟡 | The socket is created with the access token at login. If it disconnects after 15 min, the reconnect uses the expired token and fails |
| **Checkpoint** (3 tab switches → auto-submit → flag on monitor) | 🟡 | Server side verified (3 blur events → flagged; monitor events carry names, 2 Dec 2026; seeded flagged result). The full browser flow (three real tab switches) is the rehearsal step in DEMO.md §3 and has not been confirmed yet |

## Phase 6 — Marketplace & payments

| Item | Status | Evidence / notes |
|---|---|---|
| Product list / detail endpoints | ✅ | `marketplaceController.js` |
| Product create / seed script | 🟡 | Seed script adds 3 demo products; the textbook and guide have sample PDFs (4 Dec 2026). New optional `Product.downloadFile` (file name, `select: false`, never sent to clients; an addition to doc 02). Still no create endpoint |
| Checkout session + pending ledger row | ✅ | `services/stripe.js` |
| Webhook with signature check + idempotency | ✅ | `paymentController.js` → `handleWebhook`; raw body set up in `app.js` |
| Grants book / course access on webhook only | ✅ | |
| `Marketplace`, `ProductCard`, success (polling), cancelled pages | ✅ | `pages/Marketplace*.jsx`. "Buy Now" now shows friendly errors inline and sends logged-out users to the login page (4 Dec 2026). The marketplace links to "My purchases" |
| Test with a signed fake event (`generateTestHeaderString`) | ❌ | |
| Delivery of purchased textbooks / digital guides | ✅ | `GET /marketplace/products/:id/download` streams the file only to users with a completed purchase (403 `NOT_PURCHASED`, 404 if no file); files sit in `server/storage/products/`, which is not served statically. "My purchases" (`/purchases`) lists bought books/guides with Download and course access with "Open course". **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): the buyer got the byte-identical PDF, non-buyer 403, logged out 401, product without a file 404, `/storage/...` URL 404. Purchases page page built 4 Dec 2026, `npm run build` passes, browser-tested by the project owner (Step 2/4 checklists) |
| **Checkpoint** (Stripe CLI test purchase) | 🟡 not done (no Stripe keys) | **Demo payment mode** (4 Dec 2026): without a real `STRIPE_SECRET_KEY` and outside production, checkout creates the same pending ledger row and sends the buyer to `/marketplace/demo-checkout/:sessionId` ("Demo payment — no real money is charged"); Pay runs the same `fulfilPurchase` as the Stripe webhook (`services/fulfilment.js`). Only the buyer can view or complete their session. **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): course access granted, ledger completed, a second complete changes nothing, another user → 403; with `NODE_ENV=production` checkout → 503 `PAYMENTS_NOT_CONFIGURED` and the demo routes → 404. **The real Stripe flow was not tested** (no test keys); the webhook now calls the shared fulfilment function |

Minor: `/marketplace` is public; since 4 Dec 2026 "Buy Now" sends a logged-out user to the login page instead of an error popup.

## Phase 7 — Chatbot companion

| Item | Status | Evidence / notes |
|---|---|---|
| `/chat` SSE streaming endpoint | ✅ | `ai-engine/app/routers/chatbot.py`, now using the async client and the fallback chain (fallback only before the first chunk). A mid-stream failure sends `data: {"error", "code": "AI_STREAM_FAILED"}` then `[DONE]`. **Verified 29 Nov 2026:** `POST :8000/chat` as student1 → 10 streamed text events, `[DONE]`, first text after 28 s (3.6-flash). The mid-stream error path is not tested |
| Fixed system prompt + `isActiveTest` rule | ✅ | |
| `FloatingChatbot` at app root, context from route | ✅ | `client/src/components/FloatingChatbot.jsx` |
| **Checkpoint** (helpful outside quiz, refuses answers inside) | ✅ | **Verified 5 Dec 2026** with real Gemini calls: during a quiz it refused ("I can't give you the answer directly since you're currently taking a test…") and refused again when pushed ("just confirm B"); outside a quiz it explained the method step by step (by design it guides rather than hands over answers). History and error messages: Step 4 browser checklist |

Notes: since 4 Dec 2026 the client sends the last 10 messages as `history` (the AI engine validates at most 10 turns of at most 4000 characters, roles user/assistant → 422 otherwise); **verified 4 Dec 2026**: the bot answered "Zara" from an earlier turn, and 11 turns or a 4001-character turn → 422 `AI_BAD_INPUT`. The chatbot now shows stream `error` events and HTTP errors (429 `RATE_LIMITED`, `AI_BUSY`, an expired session after one silent refresh) as friendly messages (built, browser-tested by the project owner (Step 2/4 checklists)). AI engine CORS is limited to `CORS_ORIGINS` (default `http://localhost:5173`) since 4 Dec 2026.

## Phase 8 — Leaderboard & gamification

| Item | Status | Evidence / notes |
|---|---|---|
| `GET /leaderboard` aggregation | ✅ | One aggregation with `$lookup` (no query per user). User emails are no longer included (any logged-in user can read this list). The course scope now requires the owner or an enrolled student (403 otherwise). **Verified 4 Dec 2026** (security script through the server and AI engine, 24/24): rows identical to the old per-user lookup (recomputed from the DB), ranks ordered, no emails |
| Course-scoped leaderboard | ✅ | `pages/Leaderboard.jsx` has a course dropdown (the user's own courses) that sends `scope=course&courseId=`; global stays the default. **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): the free course's board showed only its one student; the intro course's totals match the database. Dropdown page built 4 Dec 2026, `npm run build` passes, browser-tested by the project owner (Step 2/4 checklists) |
| Streak logic | ✅ | New `User.lastActivityDate`; `services/streak.js` `nextStreak` compares calendar days in Asia/Karachi time: same day → unchanged, previous day → +1, older or never → 1. The submit response includes `streak`. **Verified 30 Nov 2026** (script through the server): first submission → 1, last activity yesterday → 2, 3 days ago → 1. Built-in self-check covers the Karachi midnight boundary |
| `totalStudyMinutes` updates | ✅ | `QuizTaker` sends `durationSeconds` (from when the questions loaded); the server clamps it to 0–10800 s and adds the rounded minutes. The student dashboard shows streak, study minutes and quizzes taken (fresh from `/auth/me` `stats`). **Verified 4 Dec 2026** (Step 4 script through the server, 19/19): 125 s → +2, 999999 s → +180, −50 s → +0; `/auth/me` stats correct |
| `Leaderboard` page with global / course toggle | 🟡 | Course dropdown added 4 Dec 2026, browser-tested by the project owner (Step 2/4 checklists) |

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

- [x] Quiz creation page (AI generate + manual), with go-live, end and share: built 2 Dec 2026 (`/quiz/create`, `/quiz/:id/manage`), browser-tested by the project owner (Step 2/4 checklists)
- [x] Quiz list per course (Course page "Quizzes"), "My quizzes" (`/quizzes`, with "Shared with me" for students) and the results page: built 2 Dec 2026, browser-tested by the project owner (Step 2/4 checklists)
- [x] Student: browse and enrol in courses (`/courses/browse`, 4 Dec 2026, browser-tested by the project owner (Step 2/4 checklists))
- [x] Student: "My grades" page (`/grades`: per course, quiz, score, "set by teacher" for overrides, date, course average; data verified 4 Dec 2026, page browser-tested by the project owner (Step 2/4 checklists))
- [x] Teacher: course roster and attendance history (course page tabs, 4 Dec 2026, browser-tested by the project owner (Step 2/4 checklists))
- [x] Lecture edit / delete (course page, 4 Dec 2026, browser-tested by the project owner (Step 2/4 checklists))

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
9. ✅ ~~Anyone can register as a Teacher.~~ Self sign-up is closed since UMS Phase 1 (16 Dec 2026); accounts are created by admins.
10. Note on re-running the Step 1B script: its "auto-submit right after end" check now gets 409, because student2 already has a submission on the seeded quiz from 30 Nov. The same grace-period path passed on a fresh quiz on 4 Dec 2026.

## Final pass (5 Dec 2026)

| Item | Status | Notes |
|---|---|---|
| `npm run verify` | ✅ | 30/30 passed, including one real Gemini generation; it creates its own data in `feham_verify` and deletes it. Without the AI engine, the AI checks show SKIPPED (tested) |
| `npm run seed` / `npm run seed:demo` | ✅ | Both run twice cleanly (second run: everything "already existed"); both refuse with `NODE_ENV=production` |
| `npm run dev` | ✅ | Starts server, client and AI engine (`scripts/run-ai-engine.js` picks the venv Python on Windows/macOS/Linux); `start.txt` removed |
| Production check | ✅ | `NODE_ENV=production` server: helmet headers (nosniff, CSP, HSTS, frame options; no X-Powered-By), checkout → 503 `PAYMENTS_NOT_CONFIGURED`, demo routes 404, seeds and verify refuse; a forced 500 through the real error handler returns only "Internal server error" (the same error shows its message in development) |
| UI polish | ✅ | Tab titles "Feham — <page>", favicon, navs wrap on phones (student dashboard, course page and quiz page checked at 375 px: no sideways scrolling), no console errors on 9 student and 8 teacher pages. Fixed: logged-out pages logged four 401s (now `/auth/refresh` answers 204 without a cookie), concurrent token refreshes could log a user out (now shared), and an already-submitted quiz was offered again (now shows "already submitted") |
| Documentation | ✅ | README (final), DEMO.md (presentation script), `architecture/12-as-built-changes.md` |

## Known limitations

- **Gemini free tier:** small per-model quotas; when all models in the chain are busy, AI features return `AI_BUSY` (manual quizzes always work).
- **Payments:** only demo mode was tested; the real Stripe flow with the Stripe CLI is untested.
- **Email invites:** need SMTP; untested. Sharing by link works.
- **Very large PDFs** (over 100 000 tokens → chunking) untested.
- **No automatic close** of a live quiz after a set time (doc 06 step 9); teachers end it manually.
- **Live socket token:** the socket keeps the access token from login; after about 15 minutes a reconnect fails until the page is reloaded.
- **Chatbot formatting:** answers containing Markdown/LaTeX (`**bold**`, `$2^0$`) are shown as plain text.
- **Single-process limits:** rate limits and the chat limit are in memory; the URL fetcher has a small DNS-rebinding window.
- **AI engine and deactivated users:** the server rejects a deactivated account at once, but the AI engine (unchanged) accepts its access token until it expires (at most 15 minutes) for the chatbot.
- **Leaked password (top of file):** the old Atlas password is still in git history; changing it in Atlas is the owner's step and is not verified here.
- **No unit tests for the server or client:** the server is covered by the end-to-end `npm run verify` suite instead.

## Terms, roll numbers, exam schedules and improvement exams (22 Dec 2026) — done

- Fall/Spring terms named `F27` / `S28`, generated as Upcoming and activated by the Super Admin; term-calendar settings.
- Admission batches and permanent roll numbers `PROGRAM-F27-n` (race-safe, ledger, never reused, audited correction).
- Exam schedules (term, type, Regular/Weekend, scope university → class), role-filtered for students, teachers and staff, shown in the calendar without duplicates.
- Improvement exams: request → approval → result, original kept, best/latest policy, full history in the transcript.
- `npm run verify` rewritten for these features: 22 checks pass.
- Not done: a separate "Registered" improvement status (Approved means registered), per-department exam-staff scoping, and re-running the legacy suite.

### Admin look (all admin hubs)
Pill tab bar with step chips, per-hub summary cards (`/api/admin/hub-stats`), heading + table in one card, uppercase table heads, status dots, and a "…" row-action menu. Server check added to `npm run verify` (23 checks pass). Not yet checked by eye on the admin screens (no admin login available to the assistant).

## Data audit and three new features (24 Dec 2026) — done

- **Data audit:** a read-only check of 61 cross-collection rules ran on the live database, covering accounts, roll numbers and the ledger, sections, curriculum, offerings and allocations, enrollments and LMS membership, coursework, quiz scores and the gradebook, timetable clashes and room capacity, and communication. One gap was found: 302 demo students were not enrolled in some section courses, because the demo seed's enrollment sync was interrupted. The app's own `autoEnroll.syncSection` repaired it, and all 61 rules now pass.
- **Early warning (at-risk students):** a student is marked *High* when attendance is under the threshold, the average score is under the passing percent, or 2+ due assignments are missed. *Watch* means an early sign of one of these. Students see Academic Standing (`/student/standing`), which says how many classes they need to recover. Teachers see At-Risk Students (`/teacher/at-risk`) and can send in-app warnings, at most one per course per day. Admins see Teaching & Exams → At-Risk Students.
- **Course feedback:** students rate each current course once (5 statements, 1–5, optional comment) at `/student/feedback`. Teachers (`/teacher/feedback`) and admins (Teaching & Exams → Course Feedback) see averages and comments only after a minimum number of responses. Student ids are never returned. Staff with *System Settings — Edit* can open or close feedback.
- **GPA planner:** at `/student/gpa-planner` a student picks expected grades and sees the semester GPA and resulting CGPA (a repeated course replaces its earlier result), or the GPA needed for a target CGPA. Suggested grades come from the scores so far.
- `npm run verify`: 30 checks pass, 3 of them new. Not checked by eye: the two new admin tabs (no admin login available to the assistant). Their APIs are covered by the verify checks.

## Student and teacher portals in the admin style (25 Dec 2026) — done

- **Same sidebar as admin:** the student and teacher portals now share one sidebar (`components/portal/PortalSidebar.jsx`). It has the logo tile, a collapse button, menu search (Ctrl/Cmd + K), groups that open and close, and the compact Feham AI card. The teacher sidebar was the old fixed list and now has all of these. Both portals list their courses under a group.
- **One link per job, with tabs (hubs):** as in the admin portal, each sidebar link opens one hub page, and the related screens are its tabs.
  - Student hubs:
    - Academics
    - Learning
    - Results & Progress
    - Requests & Feedback
    - Communication
    - AI Tools
  - Teacher hubs:
    - Teaching
    - Attendance & Schedule
    - Assessment & Grading
    - Communication
    - AI Tools
    - Settings (a plain link, not a hub)
  - The student sidebar went from 25+ links to 8 (plus the course list).
- **Old URLs keep working:** a screen's own URL opens its hub tab for that role, for example `/student/standing` → `/student/progress?tab=standing`. Notification links and bookmarks still land on the right tab. A screen's own `?tab=` moves to `?view=`, so `/student/exams?tab=results` opens Exams & Results on Results.
- **Every page inside the portal:** quizzes, the gradebook, workspace, AI skills, connected apps, schedules, a course page, an assignment, quiz manage and quiz results used to replace the sidebar with their own top bar. They now open inside the portal, with a slim back link. The teacher screens that used the top-nav AppShell (At-Risk, Course Feedback, AI Assistant, Class Reports) now use the teacher sidebar.
- **Full-width inner pages:** as in admin, the calendar/schedule column is shown on the dashboard only, or when a page brings its own insight panel. Inside a hub tab, that panel sits beside the content on wide screens and below it on smaller ones.
- Checked in headless Chrome with the seeded student and teacher at 375, 1366 and 1920 px:
  - 37 page visits;
  - no page overflow and no console errors (the only error is from a deliberately wrong course id);
  - redirects land on the right tab.
- `vite build` passes. `npm run verify`: 30/30 on the second run; the first run had one failure whose name was cut off. The server was not changed by this work.
- Not done: no admin login was available, so the admin screens were not re-checked by eye. The admin layout was not changed.

## Admin AI assistant: teacher allocation, calendar events, person records with PDF (25 Dec 2026) — done (needs a check in the chat with an admin login)

The admin asks in the Feham AI chat; the chat uses three admin tools, given only to admins whose permissions allow them.
- **Person lookup and complete record (retrieval from the database):**
  - The admin can type anything: a full or partial name, roll or registration number (with or without dashes), faculty or employee id, email, CNIC, phone or admission application number.
  - The AI searches the live database and answers only from the record it gets back.
  - Student record: account, academic details (program, department, faculty, batch, section, semester), admission and personal data, CGPA and semester GPAs, every course (attendance, quiz, assignment and exam figures, grade), early-warning standing, applications and leave, improvement exams and record history.
  - Teacher record: employment, personal details, qualifications, specialties, teaching load and limit, current course assignments, attendance (last 180 days) and makeup requests. Salary is shown only to staff with Teacher Management — Manage.
  - The AI links to **People → Person Lookup & Reports** (`/admin/people/report/:id`), which shows the full record and has a **Download PDF** button. The same lookup also works without the AI, as that tab.
  - Every record view and PDF download is logged in the audit trail.
  - A Department Coordinator sees only their own department.
  - **Fees:** Feham has no fee data (there is no fee module), and the record says so.
- **AI teacher allocation:**
  - The AI lists courses that have no primary teacher, with ranked eligible teachers (the same rules as Assign Teachers: department and faculty fit, specialties, workload limit). It proposes a plan as a table.
  - It assigns only after the admin confirms, through the same service as the screen, so workload limits and duplicate checks still apply.
  - Assigning needs Course Allocation — Manage.
- **Calendar from chat:**
  - Example: "23 March ko Pakistan Day ki chutti add karo".
  - The AI works out the title, type, dates, time, audience and location. It checks today's date (Pakistan time) and the existing events (no duplicates), then adds the event through the normal calendar API (University Calendar permission).
- **How it is built:**
  - Express: `/api/admin-ai` (`routes/adminAi.js`, `controllers/adminAiController.js`, `services/personDossier.js`, `services/aiAllocation.js`, `services/dossierPdf.js`).
  - ai-engine: three skills that only forward the request with the admin's own token (`skills/admin_people_records`, `admin_teacher_allocation`, `admin_calendar_events`), plus a 6-line addition in `chatbot.py` that turns them on when the server lists them. The server lists them in `/api/skills/active` from the admin's permissions.
  - The chat now opens in-app links (`/admin/...`).
- **Checks:**
  - `npm run verify`: 32/32. Two checks are new: lookup, record, PDF, refusals and audit log; and allocation gap → assign → repeat refused.
  - ai-engine: 9 new tests. The suite has 382 passed and 1 failed; the failure (`test_review_requires_user_provider_key`) also fails without these changes.
  - On the live database, the seeded teacher and student get 403 and no admin tools.
  - `vite build` passes.
- **Not checked by me:**
  - a real chat conversation as admin;
  - the new admin page in a browser.
  - Reason: no admin login was available to the assistant.

## AI chat: role-aware and stricter, better person search, new welcome screen (25 Dec 2026) — done (admin chat still needs a check with an admin login)

**Why the admin chat did not know "syed hassan".** After `chatbot.py` was edited, the ai-engine started reloading but never brought up the new process. Chat kept running the old code, which had no admin tools: the log shows only `get_my_learning_data` attached for the Super Admin. The dev stack was restarted and the log now shows `Application startup complete`. The search itself already worked: "syed hassan" → Syed Ali Hassan (BSCS-F27-43).

- **Role-aware assistant** (`ai-engine/app/routers/chatbot.py`): the system prompt now starts with a strict intro chosen from the verified token's role (`ROLE_INTROS`), plus today's date in Pakistan time.
  - **Admin:** administration assistant. It must search for any person it is asked about, never answer from memory, and change nothing without confirmation. It gets no study tools (`LEARNER_SKILLS` are removed). If an admin has no admin tools, the prompt tells it so.
  - **Teacher:** teaching assistant for the teacher's own courses. It refuses records, fees, CNIC, salary, allocation, calendar and enrolment, and points the teacher to the admin office or their own pages.
  - **Student:** study companion. It sees only the student's own data, never writes graded work, and never reveals answers during a test.
- **Admin person lookup runs first:** for a short admin message (8 words or fewer, not about allocation or the calendar), the chat runs `admin_people_records find` before the model answers and adds the matches to its context. The answer therefore no longer depends on the model choosing to call the tool.
- **Search** (`server/src/services/personDossier.js`):
  - Request words are dropped ("show me the report of …", "… ki details do").
  - If there is no exact match, a close-spelling pass runs: each word must start a word of the name with its first three letters. "syed hasan" finds both Syed Ali Hassan and Syed Hassnain Khalid. These results are marked `match: "close"`, and the skill tells the model to confirm which person the admin means.
  - When nobody matches, the skill says so explicitly.
- **Chat UI** (`client/src/components/FloatingChatbot.jsx`, `client/src/lib/chatRoles.js`, `index.css`):
  - a role badge in the header and on the welcome screen;
  - a greeting with the user's first name;
  - a "what I can do" list and a "what I won't do" note;
  - starter prompts for each role;
  - report links in admin replies shown as a button.
- **Checks:**
  - ai-engine: 4 new tests in `tests/test_admin_skills.py`. 386 passed; the 1 failure is the old `test_review_requires_user_provider_key`.
  - `npm run verify`: 32/32. The admin AI check now also covers a request sentence and a misspelt name.
  - Live chat: a student asking for "Syed Hassan ki details aur fees" and a teacher asking to be assigned a course and see a CNIC were both refused, with the right office named.
  - Screenshots at 375 and 1366 px: no overflow, no console errors.

## AI chat: PDF download in the chat, Feham navy/teal theme, delete chat history (25 Dec 2026) — done

- **Why there was no PDF link.** The model copied the `(<reportPage>)` placeholder from SKILL.md and wrote `[...](</admin/people/report/…>)`. The chat's Markdown renderer did not accept the angle brackets, so no link appeared.
  - SKILL.md now gives a plain example link.
  - `MarkdownPreview` also accepts the `(<url>)` form.
  - New `ChatReportActions` component: every admin reply that links a person's report gets a **Download PDF** button, which downloads straight from the chat with the admin's sign-in through `/api/admin-ai/people/:id/pdf`, and an **Open report** button. This works even if the model words the reply differently.
- **Theme.** The chat now uses the Feham logo colours: a navy panel (#1E3150 gradient), teal accents and buttons, a white robot tile with a teal ring, and a "FEHAM UNIVERSITY AI" logo pill on the welcome screen. The old green tints in `FloatingChatbot.jsx` and `ai-chat.css` were moved to the navy palette.
- **Delete history.**
  - New routes `DELETE /api/ai/threads/:threadId` and `DELETE /api/ai/threads`. They delete only the signed-in user's own chats; another user's chat gives 404, and saved Workspace items stay.
  - In the Previous chats panel, each chat has a trash button with an inline Delete/Cancel step, and there is a "Clear all history" button with a confirmation.
  - Deleting the open chat starts a new one.
- **Checks:**
  - `npm run verify`: 33/33. New check "ai chat history": foreign 404, own 200, repeat 404, bad id 400, delete-all 200, the other user's chats are kept.
  - Browser (student): 2 chats → deleted one through the UI → 1 left in the DB. Screenshots of the welcome, delete-confirm and clear-all screens; no console errors.
  - The stored admin reply now parses into a link and a Download PDF bar.
  - ai-engine tests: same results as before.

## AI chat: every open starts a new chat; rename chats (25 Dec 2026) — done

- **New chat on open.** The chat no longer loads the latest saved conversation when it opens. Each time it is opened from closed, it starts a new chat. Saved chats are in Previous chats. A link with `?threadId=` still opens that saved chat.
  - `startNewChat` now removes only `threadId` from the URL, so page query values such as `?tab=` stay.
  - The open is skipped while a reply is still streaming.
- **Rename.** `PATCH /api/ai/threads/:threadId` with `{ title }`: 1–80 characters, spaces are tidied, own chats only (another user's chat gives 404), and the list order is kept (`timestamps: false`).
  - In Previous chats, each row has a pencil button that opens an inline name box: Enter or ✓ saves, Esc or ✕ cancels.
  - Renaming the open chat also updates the header.
- **Checks:**
  - `npm run verify`: 33/33. The "ai chat history" check now covers rename 200 (title tidied to "Exam prep notes"), another user 404, empty 400, 81 characters 400.
  - Browser (student with 2 saved chats):
    - first open → welcome screen;
    - opened a saved chat → closed → reopened → welcome again;
    - renamed "Make me a 5-day study plan" → "Biology revision" in the UI, and the DB shows the new title.
  - The test chats were deleted afterwards; no console errors.

## AI chat: reply card in Feham colours (25 Dec 2026) — done

- AI replies used to sit on a plain white card. They now use `.feham-ai-reply` (`index.css`):
  - a soft teal paper background (#F4FBFA → #E6F6F3) with a teal left accent line;
  - navy #1E3150 text and headings, with a short teal underline under headings;
  - **bold** terms in dark teal, teal list markers;
  - tables with a navy header and teal-tinted alternate rows, and code blocks in navy.
- The Download PDF / Open report bar was restyled for the light card.
- **Check:** a real Gemini reply as a student, with a heading, bullets and a table. The computed text colour is rgb(30, 49, 80) and the background is the teal gradient. Screenshot reviewed, no console errors, and the test chat was deleted.

## Speed: pages that wait on the database (26 Dec 2026) — done

- **Cause, measured.** Each Atlas round trip takes about 75–220 ms, and bursts are throttled: 20 parallel pings took about 1.9 s. Every query is fast on the server (0 ms) and the indexes exist. Pages were slow because:
  - they fired 9–25 API calls;
  - some handlers ran up to 8 queries one after another;
  - the pool had only 10 connections;
  - React StrictMode sent every dev call twice;
  - each cross-origin call sent a CORS preflight first.
- **Fixes (server):**
  - Connection pool 50 (min 10). 20 parallel queries: 2.1 s → 0.6–0.7 s.
  - `requireAuth` keeps the user for 5 s (`authCache`). The cache is cleared by any User write, so a deactivated account is refused at once.
  - `getSettings` is kept for 30 s and cleared by any SystemSetting write. It no longer writes to the DB on every call.
  - Per-user GET response cache, 60 s (`responseCache`): `X-Cache: HIT|MISS`. Any non-GET request and any Mongoose write clears all of it, except the save of only the login fields.
  - Cached routes: student/teacher/admin dashboards, `timetable/my`, `watch/me`, `watch/teacher`, `calendar/events`, `teacher/me`, `teacher/dashboard-extras`, `teacher-assignments/my`, `quizzes/mine`.
  - Independent queries now run together. DB rounds, before → after:
    - teacher dashboard 8 → 2;
    - `watch/me` 8 → 4–6, `watch/teacher` 8 → 4;
    - leave form 5 → 2–3;
    - student dashboard and timetable 2.
  - CORS preflights are kept by the browser for 2 h (`maxAge: 7200`).
- **Fix (client):** `apiJSON` shares identical GETs that are in flight at the same time; each caller gets its own copy, and nothing is kept afterwards. Calls per page went down, for example student dashboard 16 → 9 and academics 11 → 8.
- **Result in the browser:**
  - Student: most calls ≤ 400 ms; a cached dashboard is 9 ms.
  - Teacher: most calls ≤ 600 ms; the layout calls are 10 ms when cached. Before, they took 1.5–3.7 s on every page.
- **What is left:** the first visit after a change still waits on Atlas. Atlas throttles bursts and the network adds latency, and no code change removes that. A paid tier or a region closer to Pakistan would help; that is the owner's choice.
- **Check:** verify-ums "speed caches":
  - the first read is MISS, the second HIT with the same body;
  - after a write it is MISS again;
  - a deactivated account is 401 at once, and 200 after reactivation.
  - `npm run verify`: 34/34 pass.

## Login page: new "University Portal" design (26 Dec 2026) — done

- `pages/Login.jsx` no longer uses `AuthShell`. It is a centred white card (421 px, radius 16) on a teal → navy campus backdrop, built from the supplied design:
  - logo, "University Portal", Email and Password fields;
  - a teal → navy Login button.
- **Backdrop** (`components/LoginBackdrop.jsx`):
  - four line-art SVG pieces: clock tower, classical hall, gate building and University Library;
  - a geometry layer with the horizon, circles and guide lines;
  - the colour field `public/feham-login-bg.webp` (5 KB) is fitted from the design, with an average error of about 1 colour level.
- **Kept from the old page:**
  - the show/hide password button and error messages;
  - Forgot password, and Apply for admission (or Create account when self-registration is on);
  - the same login flow. The email field now also accepts a roll number, which the server already allows.
- **Responsive.** The top row of buildings stands on the 50 % horizon on desktop and moves to the top edge on portrait screens. Fields get bigger touch targets on phones, and short landscape screens scroll.
- **Check:**
  - screenshots at 1344×756, 1920, 2560×1080, 768×1024, 375, 320 and 740×360 landscape, with no horizontal overflow;
  - a wrong password shows "Invalid credentials";
  - the seeded teacher lands on the Teacher Dashboard;
  - no console errors.
- `AuthShell` still serves Register, Forgot password, Change password, Apply and 404.

## Timetable: program sheet for all 8 semesters, auto-generate with merges, edit and publish (26 Dec 2026) — done

- **Old timetable removed.** All 236 old timetable entries (`classschedules`) were deleted from the main database at the owner's request. No makeup session, merged class or class attendance depended on them; all three were 0.
- **New default tab: Admin → Academics → Timetable → "Program sheet (all semesters)".**
  - Choose a term and a degree program to see semesters I–VIII, laid out like the university's printed timetable.
  - Columns: Sr#, Class Title (e.g. BSCS(III)-R and the section), Course Title (code and credits), Merger (the other sections taught together, with the MRG code), Instructor, Room, Semester, Strength, then one column per teaching day showing the slot time (e.g. 9:00am-12:00pm).
  - A semester with no section or no courses says so.
  - Colours: drafts amber, published green, unscheduled grey.
  - Print gives an A4 landscape sheet.
- **Two ways to build it:**
  - **By hand:** click a row or its slot to schedule or move it. This opens the existing slot picker, with the standard slots, an own time, clash reasons and free rooms. You can also remove a class, assign a missing teacher, or unmerge a merged class.
  - **Auto-generate** (`POST /api/timetable/auto-generate`) runs two steps:
    1. It merges the same course (same title and credit hours) taught by the **same teacher** in several sections of the term and shift, across programs, when the students fit the largest room.
    2. It places every unscheduled class of the program as a draft in a clash-free slot, using the smallest free room that seats it. Teacher, section, enrolled students and room are all checked.
- **Merge suggestions.** When the same course has **different teachers** (the owner's choice: never merge those automatically), Auto-generate lists them as suggestions. The admin picks the teacher in "Merge under…". That teacher takes every section through the normal allocation rules (eligibility, duplicates, workload), the sections are merged, and both teachers are notified. The teacher must already teach one of the sections.
- **Publish** (`POST /api/timetable/publish` with `programId`) sends the program's drafts to teachers and students with one notification each. Nobody sees a draft before that.
- The old views (By section / By teacher / By room) are unchanged.
- **Check:** verify-ums "timetable sheet":
  - one teacher's two sections are merged;
  - the different-teacher pair is suggested;
  - the class with no teacher is skipped;
  - the sheet has 8 semesters and the merged rows share one slot;
  - 0 clashes;
  - the teacher sees nothing before publish;
  - move 200; a wrong suggestion teacher 400; accept 201 (offering reassigned and merged);
  - publish leaves 0 drafts, and the teacher then sees the classes;
  - teacher refused 403, bad ids 400.
  - `npm run verify`: 35/35 pass.
  - Browser screenshots were taken on the verify test database, since there is no admin login for the main one.

## One section per semester; the admin divides or joins sections; timetable page redesigned (28 Dec 2026) — done

- **Why semesters III–VIII looked empty:** the database only has first-year cohorts (semesters 1 and 2). No student or section exists in semesters 3–8 yet. A section appears there when students are admitted to it or promoted at the session rollover. The sheet now folds empty semesters into one line ("Show them" brings them back).
- **One section per program semester.**
  - All 24 "B" sections of Spring 2028 were joined into their "A" section with `node server/scripts/one-section.js --apply`. Example: BSCS-1A now has 43 students.
  - Checked afterwards:
    - 25 active sections, holding all 1,002 students;
    - every student is enrolled in every live course of their section;
    - every LMS course roster is complete.
  - The B sections' 118 courses were **cancelled, not deleted**: their lectures, quizzes, submissions and marks are kept as history. A course is now taught once, by the A section's teacher. As a result, 88 teachers who taught only B sections now have no course (for example `nasreen.hira@feham.edu`).
  - A backup taken before the join is in the session scratchpad: `backup-sections/*.json`.
  - New students never open a second section automatically any more. They join the existing section even when it is full, and the admin decides when to divide it.
- **Divide a section** (Timetable sheet → section chip → **Divide**, or Class Sections → Divide):
  - Choose how many students move (slider, default half) and who moves (second half by roll number or by name). The roster preview shows both sections.
  - Choose whether the new section's courses keep the same teachers or start without one.
  - The new section (e.g. BSCS-1B) gets its own copy of every course, and the enrollments move with the students.
- **Join a section** back into another of the same semester (**Join**): the students move, a shared course is taught once, and the joined section's copy is cancelled and kept as history.
- **Timetable page:**
  - a step bar (1 Generate / 2 Check & fix / 3 Publish) with a progress bar;
  - semester pills I–VIII with class counts;
  - a legend;
  - one block per semester with its section chips (students/capacity, red when over capacity);
  - time slots shown as pills.
  - It opens on the term with the most sections and the first program that has one, and the program list shows section counts.
- **Check:** verify-ums "sections":
  - a 7th student joins the only section even though it is full;
  - preview 7 students / suggested 3;
  - split 201: 4 + 3 students, 2 courses copied with the same teacher, 6 enrollments moved;
  - the sheet shows 2 sections;
  - join 200: 7 students back, copies cancelled, no active allocation left, the sheet shows 1 section;
  - teacher 403, bad count 400, self-join 400, other program 400.

### No more A/B: sections are named "BSCS Sem 1", and the admin names the parts (28 Dec 2026) — done

- Every program semester's one section is called after it: **BSCS Sem 1**, BSSE Sem 2, … New sections opened for admitted or promoted students get that name too.
- **Divide** asks for the names: the part that stays (optional rename) and the new section (required). A one-click suggestion is offered, but any name works. Names must be unique in the program and term (case ignored), at most 60 characters, and the two parts must differ.
- **Join** asks for the name of the joined section, and offers "BSCS Sem 1" when one section will remain.
- **Rename** button on every section chip of the timetable sheet. Class Sections "Edit" checks names the same way, and Add Section fills "<code> Sem <n>".
- Closed (joined) sections are hidden on Class Sections behind "Show closed". Course Offerings defaults to "Running (not cancelled)", so the old B courses no longer show. The admission approve form lists only active sections.
- **Data:** `node server/scripts/section-names.js --apply` renamed 49 sections on the main DB. That is 25 active (BSCS-1A → BSCS Sem 1, …) and 24 closed (BSCS-1B (joined SEC-015) → BSCS Sem 1 (closed SEC-015)). A second dry run finds 0 to rename. The student dashboard of pir.fahad now shows "BSCS Sem 1".
- **Check:** `npm run verify` 36/36. verify-ums "sections" now also covers:
  - a missing name (400 NAME_REQUIRED);
  - a clash in other case and spacing (409 NAME_TAKEN);
  - identical part names (400 SAME_NAME);
  - an operator as name (400);
  - divide into "… Blue" + "… Green";
  - join back under "… Sem 5";
  - a rename clash (409), then rename and rename back (200).
- **Browser check** on the verify DB: Rename, Divide with typed names (Divide stays disabled until the new name is filled), a Join with a taken name shows the error, and a Join with "BSSE Sem 5" leaves one section. No console errors. Mobile 390px has no overflow.
  - `npm run verify`: **36/36 pass**.
  - A browser run on the verify database did Divide → Join through the UI, with no console errors and no mobile overflow.

### Timetable: semesters III–VIII visible, Autopilot, 3D / responsive design (28 Dec 2026) — done

- **Why III–VIII looked empty:** the main DB only has students (and so sections) in semesters 1–2. The sheet now shows the curriculum of every semester that has no section yet. On the main DB, BSCS III–VIII show 4–5 courses each (CS-301 … BSCS-801), and BBA shows BA-301 … BBA-801.
- **Open Semester N** button on each of those semesters, and an **Autopilot** that does the following:
  - opens every empty semester that has courses;
  - gives every course without a teacher the best available teacher of its department (workload limits kept);
  - runs Auto-generate.
  - Everything is a draft until Publish. The main DB was not changed: the office decides when to open semesters.
- **Design:**
  - 3D tilt cards and a rotating autopilot cube;
  - staggered entry, a floating crest and a shining header;
  - a striped draft bar;
  - phone card layout for classes;
  - tablet and phone breakpoints;
  - reduced-motion support.
- **Check:** `npm run verify` 37/37. New check "timetable autopilot":
  - the empty semester shows its curriculum;
  - teacher 403; bad list, boolean and id 400;
  - open → "BSSE Sem 7" with its course;
  - a second open is skipped; a semester without curriculum is skipped;
  - a teacher is assigned (1 active allocation);
  - generate places drafts only;
  - the sheet shows 1 section with the class and its teacher.
- **Browser check** on the verify DB:
  - Open Semester, then Run autopilot (4 semesters opened, teacher assigned, classes placed);
  - result modal and sheet after;
  - 390px with no overflow (cards);
  - 820px tablet;
  - no console errors.


### Timetable print / PDF, and a teacher for every course (28 Dec 2026) — done

- **Print / PDF:** the "Print / PDF" button offers All or any of semesters I–VIII, in normal size or everything on one A4 page, then Print or Download PDF. All 8 BSCS semesters take 3 pages, or 1 page with the one-page layout. Ctrl+P on the page no longer gives a blank first page.
- **File names:** downloads now keep the server's file name (CORS exposes `Content-Disposition`).
- **Teachers (main DB):** `node scripts/assign-all.js --apply` opened 71 semester sections and assigned 362 teachers. A read-only check afterwards: 480 live offerings (Fall 2027: 4, Spring 2028: 476), 0 without a teacher; all 12 programs are active with semesters 1–8 open. No timetable was generated or published.
- **Check:** `npm run verify`, new check "timetable PDF" (all, chosen semesters, one page, file names, exposed header, bad layout and list 400, teacher 403).
- **Browser check** on the verify DB: picking semesters, both layouts, a completed download with the right name, Ctrl+P with 4 and with 8 semesters (first page filled, no semester cut), 390px without overflow, no console errors. The Print button loads the PDF in the print frame without an error; the browser's own print window cannot be seen in a headless run.


### Fixes from the full website test (28 Dec 2026) — done

- All 24 bugs of the test report (9 major, 15 minor) are fixed. The design changes are in `architecture/12-as-built-changes.md`.
- **Check:** `npm run verify` 41/41. New checks: "teacher roster", "logout", "messages".
- **Browser check** on the verify DB: every bug was tried again with its original steps. Screenshots are in `test-screenshots/fixes-2026-12-28/`.
- **Crawl after the fixes:** 116 pages at 1280, 768 and 375 px. No new error and no sideways scrolling.
- **Known limits:**
  - The ai-engine accepts a logged-out access token until it expires (at most 15 minutes).
  - Some progress messages of the ai-engine still say "EduPulse".
  - `npm run verify:lms` and `verify:legacy` do not start, because they need the removed `Product` model.


### Full testing, debugging and code audit (28 Dec 2026) — done

The changes are described in `architecture/12-as-built-changes.md`. All write tests ran on the verify databases; the main database was only read.

- **Endpoints:** 422 endpoints with 5,938 requests (no token, bad token, student, teacher, Sub Admin without permissions, Super Admin; unknown and malformed ids, empty, wrong and hostile input). First run: 2 server errors (500). Final run: none. No unprotected endpoint and no secret in an answer.
- **Workflows:** 123 checks (structure to student, teacher, attendance, exams and results, Sub Admin rights, calendar, coursework, deletes) and 47 more (quizzes, files, leave, makeup, merged classes, AI drafts). All passed. In the last run the AI draft check met the limit of 10 AI requests an hour; it had passed before.
- **Access to other people's records and login rules:** 44 checks, no hole found.
- **Browser:** 116 pages at 1280, 768 and 375 px, direct addresses for every role, the quiz auto-submit. No real page error.
- **Live suite:** `npm run verify` 44/44. New checks: "record ids", "deletes keep references", "structure rules".
- **Main database (read only):** 220 references checked, 0 broken, 0 duplicates.
- **Open points:** solved, see the next entry. There is no fee module (removed earlier on request).


### Open points of the audit, solved (28 and 29 Dec 2026) — done

Details are in `architecture/12-as-built-changes.md`.

- **Found while doing this:** AI quiz generation (teacher and student) had answered 401 since the merge, and the quiz skill of the AI chat 404. The audit had missed it. Both work again and have a check.
- **Solved:** unique course code index in the main database; login and AI limits; `nodemailer` and `exceljs`; add/edit buttons for view-only staff; logged-out tokens and the name "EduPulse" in the AI engine; upload content check; audit export and long lists; `verify:lms` and `verify:legacy`.
- **Connected again:** the teacher's check of a submission (text overlap and AI writing review) and weak/strong topics from quiz results for the AI chat.
- **Checks:** `npm run verify` 46/46, `npm run verify:lms` 38/38, `npm run verify:legacy` 116/116 (removed modules taken out, checks brought to the present rules), server unit tests 68/68, AI engine tests 395/395, 5,967 endpoint requests without a server error, `npm audit` 0.
- **Owner's step:** `AI_PROVIDER_ENCRYPTION_KEY` is not set in `server/.env`, so users cannot save their own AI key (503) until it is.


### Student portal: rooms, own timetable, settings (29 Dec 2026) — done

Details are in `architecture/12-as-built-changes.md`.

- **Classroom:** the dashboard now shows the room of the next class, of every course and of every class in the weekly timetable. It showed only course and time before. A course whose timetable is not published yet says so.
- **Own timetable:** Academics → Timetable shows the student's own classes in the layout of the office sheet, with print, PDF (same design as the admin PDF) and a calendar file.
- **Dashboard:** same look as the admin dashboard. The student chooses which sections to see.
- **Settings (new):** profile and contact, notifications, dashboard, courses (own name and colour), display, security.
- **Timetable of every degree (main database):** `node scripts/timetable-all.js --generate`, then `--publish`. Before, only BSCS and BBA of Spring 2028 had one (78 classes). 369 classes were added (4 in Fall 2027, 365 in Spring 2028) and 18 classes of the same teacher and course were merged. Now all 480 courses have a published time and room, none of the 1,002 enrolled students has a course without one, and no two classes clash. The 78 older classes were not moved.
- **Open:** BA-101 and BA-102 of BBA Sem 1 (set by hand earlier) are in room 1C3 with 25 seats for 42 students.
- **Checks:** `npm run verify` 48/48 (new: "student timetable", "student settings"), `npm run verify:lms` 38/38, `npm run verify:legacy` 116/116, server unit tests 71/71, ESLint 0 errors, client build. In the browser on the verify database: 25 function checks and 64 link and width checks (340 to 1280 px), all passed.
- **Found by the suite and fixed:** after a leave was approved, the answer could come before the teacher's notification was saved.
- **Limits:** the notification switches are for notifications inside Feham, not for emails. The calendar file is a download; after a timetable change it has to be downloaded again.


### Merge with the admin AI assistant and Site Studio (29 Dec 2026) — done

- 121 commits of `main` (admin AI assistant, Site Studio, blog, Vercel support) were merged with the student portal and timetable work. How the parts fit together is in `architecture/12-as-built-changes.md`.
- **Checks on the merged code:** `npm run verify` 48/48, `verify:lms` 38/38, `verify:legacy` 115/116 (the last one expected the old AI feature list of students; the check now has the new one and was not run again), server unit tests 109/109, AI engine 478/478, ESLint 0 errors, client build, `npm audit` 0. In the browser: 13 pages as student and admin, and one AI chat question answered from live data.
- Site Studio and My Blog were off by default until 31 Dec 2026; now they are on unless `STUDENT_SITES_ENABLED=false`.

### Production deployment (29 Dec 2026) — done

Live: https://feham-university.vercel.app. Hosts, variables and commands are in `docs/deployment.md`; code changes in `architecture/12-as-built-changes.md`.

- **Suites run against the live site** (Vercel to Railway, test database): `verify:lms` 38/38, `verify` 48/48, `verify:legacy` 112/116. The 4 others need outgoing email (3 admission checks, and the reports check counts a student whom they create).
- **Browser, live, main database, reading only:** 38 pages as Super Admin, 23 as teacher, 37 as student, each with a full reload. The only failed request is Site Studio, which is switched off. A restricted Sub Admin (29 pages) was checked on the test database, because the main one has no such account.
- **Passwords:** the shared password of the demo accounts was in the repository and is removed. Seed scripts read `SEED_PASSWORD` from `server/.env`; the verify suites make a new one for every run. Accounts of the main database that still had it, and the Super Admin, have new passwords.
- **Open:** no emails are sent in production, so the public admission form cannot send its code. Railway allows SMTP only on the Pro plan.

### Phone layout (29 Dec 2026) — done

How it works is in `architecture/12-as-built-changes.md`.

- **Tables** are cards on phones (one per row, buttons at the bottom) and scroll on tablets. Before, the last columns of the admin tables (Status, Actions) were cut off and could not be reached.
- **Top bar** is one row. Change password and Logout are at the end of the menu.
- **Filters, summary cards and dialogs** use the full width; the open tab is always in view; fields do not zoom on an iPhone.
- **Checks at 390 px on the test database, with screenshots:** 173 page views (63 Super Admin, 40 teacher, 65 student, 5 public) and 14 more for quizzes, assignments, gradebook and course pages. None is wider than the screen at 340, 390 or 768 px. Menu, notifications, AI chat, dialogs and row menus stay inside the screen. No console errors.
- **Desktop and tablet:** 81 screenshots (1366, 1024, 768 px) compared with the code before; the only layout changes are the intended ones (tables scroll, open tab in view).
- **Limits:** checked in Chrome with a phone screen size, not on a real iPhone or Android phone. A restricted Sub Admin was not checked separately. There is no ESLint setup in the repository, so the new files were not linted; the client build passes.

## Class times and the 14-class term (30 Dec 2026)

- ✅ A class is a whole slot (9:00–12:00, 12:30–3:30; weekend 9:00–2:00, 3:00–8:00). The admin can choose an own time instead, for weekly and makeup classes.
- ✅ A room belongs to one class for its whole time, also against makeup classes, on Saturdays shared by both shifts, and when several people save at the same moment.
- ✅ Every course has 14 classes: 7, midterm exams, 7, final exams. Exam weeks have no classes and no registers. Exams that start before their classes are over are refused.
- ✅ The 14 dates of a course are on the teacher's timetable ("14 classes") and the student's course page; the admin timetable and the Sessions page show the term plan.
- Verified: `npm run verify` 50 of 50 (new check "class plan"), `npm run verify:legacy` 116 of 116, 114 unit tests, and the timetable, own-time dialog, makeup reschedule, Sessions page, teacher and student class plans in Chrome at 1280 and 390 px on the test database.
- Known: one published class, BA-102 (Tuesday 12:35–3:35), is in a 25-seat room with 42 students until the office moves it.

## Profile photos and AI memory (31 Dec 2026)

- ✅ Students, teachers and staff have a photo: own photo in the top bar, the phone menu and settings; the office sets anybody's in Users and Teachers. It shows in lists, registers, course pages, messages and reports.
- 🟡 Cloudinary: the code is ready and the keys are read, but the API key may not upload yet (403 "missing permissions: create"). Until its role is changed, photos stay on the server.
- ✅ AI memory works locally with `npm run dev` (four chats at the same moment each saved and found their own memory). Live since 31 Dec 2026: a demo student told the chat a fact and a new chat knew it (test data removed). The live AI engine used 608 of 954 MiB. Scheduled AI tasks are switched on.
- Verified: `npm run verify` 51 of 51 (new check "profile photos", AI engine on), `npm run verify:legacy` 116 of 116, 120 server unit tests, 480 AI engine tests; in Chrome at 1280 and 390 px on the test database as student, teacher and Super Admin: add, change, remove, set for others, create an account with a photo.

## Student timetable: print and calendar (31 Dec 2026)

- ✅ **Print** opens the print window with the timetable on one A4 page; it no longer downloads a PDF.
- ✅ **Add to calendar** opens Google Calendar, the Apple calendar app or Outlook.com with the student's own calendar link; the file is only a small extra choice.
- Verified: `npm run verify` 50 of 52 (new check "calendar link"; the 2 AI checks were skipped, AI engine off), 120 server unit tests, Chrome at 1280 and 390 px on the test database: no download, no errors, one printed page from both views.
- Not tested: adding the link inside a real Google, Apple or Outlook account (it needs the live server).

## AI Site Studio switched on (31 Dec 2026)

- ✅ The studio, My Blog and the admin's Site Studio Approvals work without any setting. Before, everything answered "not turned on".
- Verified in Chrome on the test database with the real AI: open the studio, one AI edit (9 seconds), submit, approve as Super Admin, public page 404 before and 200 after approval; no console errors; the studio fits 390 px.

## Academic calendar, automatic classes, makeup and admin permissions (31 Dec 2026)

How it works is in `architecture/12-as-built-changes.md`.

- ✅ The session form sets when classes begin, the midterm period, when classes 8–14 begin, the finals and the holidays. Every course gets its 14 class dates from them; other sessions are not touched.
- ✅ A holiday or a cancelled class needs a makeup: teacher and students are told, and the class waits under Academics → Makeup Classes with the teacher's photo, course, faculty, section, date and reason. Booking checks the teacher, section, students and room.
- ✅ "x of 14 regular classes completed (y%)" with cancelled, pending and makeup counts, the same for admin, teacher and student. Makeups never change the 14.
- ✅ Faculty Dean accounts, limited to one faculty by the server; permission table with View / Create / Edit / Delete / Manage; employee details on admin accounts.
- ✅ Course outlines with assessment criteria; one calendar with events for the university or one faculty, department, program, class or course.
- Verified: `npm run verify:calendar` 15 of 15 (new), `npm run verify` 53 of 53, `npm run verify:lms` 38 of 38, `npm run verify:legacy` 118 of 118, 133 server unit tests. In Chrome on the test database: cancel a class, book its makeup, announce a holiday, add Fall 2028, create a Dean who edits an outline, an event for one faculty; teacher and student screens at 1280 and 390 px, no console errors.
- Open: signing in with the username (it is saved, login still takes the email).

## Accounts & Permissions page, admission page look (31 Dec 2026)

- ✅ System → Accounts & Permissions: all admin accounts on one page, with their permission boxes, details, password reset and activate/deactivate.
- ✅ The admission page has the design and backdrop of the login page.
- Verified in Chrome on the test database at 1280, 1100, 768, 390 and 320 px: create, tick, undo, save and reload, deactivate, reset, edit, search; an office account and a Dean cannot open the page. The admission page in email mode, phone mode, closed and after sending, with stubbed answers.
- Deployed on 31 Dec 2026.

## Full test of every function (31 Dec 2026)

- ✅ Browser, test database: every menu page of Admin, Dean, office, Teacher and Student at 1280, 768 and 375 px, and the detail pages; every button, menu and form of the five roles clicked (menu and detail pages). No broken page, 0 failed clicks.
- ✅ Flows in the browser: assignment, quiz, attendance and marks between teacher and student; class cancel, holiday, makeup and its clash, midterm and holiday refusals; an event for one faculty is seen only there.
- ✅ Fixed: slow internet no longer logs the user out by itself; the pages no longer wait for Google Fonts; the timetable offers only teachers of the course's department; error messages are red and stay in sight; an event or exam schedule with a target but no level is refused. Details in `architecture/12-as-built-changes.md`.
- ✅ Fixed, with the owner's permission for the login file: reloading while the session refresh is still on its way, or several tabs at once, no longer logs the user out.
- Suites: `verify` 54 checks (new: "session refresh"), `verify:lms` 38, `verify:calendar` 17 (2 new), `verify:legacy` 118, 133 server unit tests: every check passes. On a line that lost packets some checks timed out and were run again.
- Deployed on 1 Jan 2027.
