# Feham – Feature List

The single list of what Feham does and what is left to build.
Stack: **MERN** (MongoDB Atlas, Express, React, Node.js). The existing `ai-engine/` folder is left as it is.

## How to use this file

- `[x]` = built and working (API checked by `npm run verify`)
- `[~]` = partly done (the note says what is missing)
- `[ ]` = not built yet
- **Owner:** add new ideas under **"6. My New Requests"**, or straight under any role, as `- [ ] ...`.
- **Claude:**
  1. Read this file first. It is the only list of work.
  2. Move items from "My New Requests" into the right section as `[ ]`. Ask the owner if anything is unclear.
  3. Build the `[ ]` and `[~]` items one module at a time: Mongoose model → Express route with auth and permission checks → React page.
  4. Test (`npm run verify`, run the client), then mark the item `[x]` and add a line to "7. Change Log". Also update `IMPLEMENTATION_STATUS.md`.
  5. Don't build anything that isn't in this file. To suggest something, add it under "My New Requests" with "(suggested by Claude)" and ask first.

> Status taken from `IMPLEMENTATION_STATUS.md` and the code on 16 Dec 2026. Almost every University Management System (UMS) page is built and passes the API checks, but the owner hasn't clicked through it in a browser yet. Those checks are listed in section 5 → "Browser testing".

---

## 1. Super Admin Functions

### Dashboard
- [x] University-wide stats: students, teachers, staff, faculties, departments, programs, offerings, enrollments, active semester
- [x] Students by department, a widget for every office, academic calendar

### User & Admin Management
- [x] Create, edit, activate and deactivate any user (deactivated users can't log in)
- [x] Create Sub Admin accounts for an office (Admission, Examination, Student Affairs, Coordination, Accounts, HR, Academic, Library, IT)
- [x] Pick an office preset, then tick or untick individual permission checkboxes
- [x] Only the Super Admin can manage admin accounts and permissions
- [x] Reset passwords (one-time password, user must change it at next login)
- [x] Self sign-up closed. Accounts are created by admins or through admission

### Academic Structure
- [x] Faculties: create, edit, delete
- [x] Departments, assigned to faculties
- [x] Degree programs (BS, MS, PhD …)
- [x] Academic sessions and semesters
- [x] Catalog courses (code, credit hours)
- [x] Class sections
- [x] Course offerings per semester, including merged classes (several sections, across departments)
- [x] Course allocation (teacher → offering/section)
- [x] Student enrollment into offerings
- [~] Classroom allocation: rooms are free-text fields on timetable slots and exams. No room register or room-clash check for classes (exams do have a room-clash check)

### Teachers & Students
- [x] Add teachers (faculty member profiles) and assign departments and courses
- [x] Register students and manage their academic records
- [x] Timetable slots for classes

### Attendance
- [x] View attendance across all departments
- [x] Shortage list below the threshold (configurable, default 75%)

### Examination
- [x] Everything the Examination office can do (see 2.2)
- [x] Grading policy (letter grades, grade points, passing %)

### Finance
- [x] Everything the Accounts office can do (see 2.5)

### Reports
- [x] Department-, teacher- and student-wise reports (attendance, results, fees)
- [x] Export as CSV or PDF

### Announcements
- [x] University-wide announcements (audience: all / students / teachers / staff, pinned, expiry)

### System Settings
- [x] University info, grading scale, attendance threshold, password policy, library rules, admissions open/closed, academic calendar

### Audit Logs
- [x] Every create, update and delete is logged (who, what, when, IP), plus logins and failed logins
- [x] Audit Logs page with filters and CSV export

---

## 2. Sub Admin (Admin Staff) Functions

General rule: a Sub Admin sees and does **only** what its checkbox permissions allow (enforced on the server, and hidden in the menu).

- [x] Office permission presets for all 9 offices
- [x] Sub Admin dashboard shows widgets only for its own office
- [x] Office inbox: answer messages sent to the office
- [x] Publish office announcements

### 2.1 Admission
- [x] Public admission form (`/apply`) with status tracking by application number + email
- [x] Review applications: Submitted → Under review → Approved / Rejected (a rejection needs a reason)
- [x] On approval: create the student account and enroll them in their section's offerings

### 2.2 Examination
- [x] Exam schedule (midterm, final, sessional, quiz, lab, project, viva; date, room, marks, weightage), with room and section clash checks
- [x] Review teacher marks, return them with remarks, or publish
- [x] Publish final course results (weighted %, letter grade)
- [x] GPA / CGPA calculation
- [x] Transcript view and PDF for any student
- [x] Edit the grading policy

### 2.3 Student Affairs
- [x] Handle student applications (leave, certificates, complaints) with remarks and history
- [x] Forward an application to another office
- [ ] Disciplinary records (incident, student, action taken, status)
- [~] Complaints: handled as an application type. No separate complaint tracking or escalation

### 2.4 Coordination
- [x] Manage course offerings, allocations and merged classes (through permissions)
- [x] Timetable slots
- [ ] Teacher coordination tools (e.g. substitute teacher when a teacher is on leave)

### 2.5 Accounts
- [x] Fee structures per program and semester (fee heads, due days, late fine, fine cap)
- [x] Generate vouchers (bulk or one-off), discounts, fine waivers, cancellations
- [x] Record payments (cash, bank, cheque, online) with receipt numbers
- [x] Finance summary, defaulters list, CSV export
- [~] Online payment: demo mode works. A real Stripe test purchase hasn't been done

### 2.6 HR
- [x] Staff records (teaching, non-teaching, administrative), linked to logins
- [x] Staff leave: apply, approve, reject, annual allowance enforced

### 2.7 Academic
- [x] Academic structure (faculties → sections), allocations, enrollment (through permissions)
- [x] Academic calendar
- [x] Academic reports

### 2.8 Library
- [x] Book catalogue (accession numbers, copies)
- [x] Issue and return, due dates, overdue list
- [x] Fines (per day, paid or waived). An unpaid fine blocks borrowing

### 2.9 IT
- [x] Support tickets: assign, status, priority, replies, internal notes
- [x] Reset user passwords

---

## 3. Teacher Functions

Teachers only access their **own assigned** offerings and sections.

### Dashboard
- [x] Today's classes, student count, submissions waiting for grading, marks to enter, upcoming exams
- [x] My classes this semester (offerings, sections, student counts)

### Courses & Classes
- [x] View assigned courses and course details
- [x] View sections, student lists (roster with attendance % and quiz average) and timetable

### Attendance
- [x] Open an attendance session (4-digit code + expiry), with a live check-in count
- [x] Optional geofence (students must be in the classroom)
- [x] Attendance history and percentage per student, with shortage flags

### Course Materials
- [x] Upload lecture notes, PDFs, presentations and Word files (20 MB, file type checked)
- [x] Lectures (video, link, text, upload): add, edit, delete

### Assignments
- [x] Create assignments with a deadline, brief file and late-work option
- [x] View submissions (and who hasn't submitted), grade, give feedback

### Quizzes
- [x] Create quizzes with AI (topic, web page, YouTube, PDF) or write them manually
- [x] Go live with a 6-digit code, live monitor, end the quiz
- [x] Anti-cheat: 3 tab switches → auto-submit and flag
- [x] Quiz results (scores, average, flagged students)
- [ ] Auto-close a live quiz after a set time (currently ended by hand)

### Examinations & Results
- [x] View the exam schedule for their offerings
- [x] Enter marks (draft or submit), see remarks when marks are returned
- [x] Gradebook with manual override
- [x] View student performance in their courses

### Online Classes
- [x] Set an online class link (http/https) per offering
- [ ] Built-in video conferencing (right now it links to an external meeting, e.g. Meet or Zoom)
- [ ] Class recordings (upload or link a recording after the class)

### Communication
- [x] Course announcements (live notification to students)
- [x] Messages with their students and other teachers
- [x] Course discussion forum (pin, lock, delete posts)

### Other
- [x] Teacher leave requests (HR)
- [x] Reports: attendance, assignments, performance for their courses
- [x] AI chatbot

---

## 4. Student Functions

Students only see their **own** data and can't change attendance, marks or records.

### Dashboard & Profile
- [x] Academic overview: program, department, section, semester
- [x] Attendance % with shortage alerts, CGPA, fees due, unread messages, open applications
- [x] Upcoming exams, assignments to submit, recent announcements, academic calendar
- [ ] Edit own contact details (phone, address, photo). Academic fields stay read-only

### Courses & Timetable
- [x] Enrolled courses with their teachers
- [x] Weekly timetable (today highlighted)
- [x] Course catalogue (free courses + marketplace)

### Attendance
- [x] Check in with the code (and location when the geofence is on)
- [x] Attendance record and percentage per course

### Learning
- [x] Download lecture notes, PDFs and presentations
- [x] View and submit assignments before the deadline (file or text, resubmit until graded)
- [x] Attempt quizzes (join by code) and view permitted results
- [x] Practice quizzes with AI, share them with friends by link
- [x] Join online classes (link)
- [x] AI study chatbot (refuses to give answers during a quiz)
- [x] Leaderboard and streaks

### Exams & Results
- [x] Exam schedule and instructions
- [x] Published marks, grades, GPA and CGPA
- [x] Transcript and PDF download

### Fees
- [x] Fee vouchers, payments and outstanding dues
- [x] Download voucher PDF, pay online (demo mode)

### Communication & Services
- [x] Receive university, department, office and course announcements (notification bell)
- [x] Message their teachers or a university office
- [x] Course discussion forum
- [x] Applications: leave, complaint, certificate, general, with status tracking and withdraw
- [x] Library catalogue and own loans
- [x] IT support tickets

---

## 5. Shared / System Functions

### Login & Security
- [x] Login, logout, refresh token, change password, forced change on first login
- [x] Role-based dashboards (Admin / Teacher / Student)
- [x] Permission checks on every admin route (server), with matching menus (client)
- [x] Input validation, password policy, rate limits
- [ ] Forgot password by email (needs SMTP)
- [ ] Live socket reconnect after the access token expires (currently fails after about 15 min until the page is reloaded)

### Notifications & Messaging
- [x] Notification bell with live updates (Socket.io)
- [x] Direct and office messaging, course forums
- [ ] Email notifications (needs SMTP, untested)

### Data & Reports
- [x] Reports with CSV / PDF export
- [x] Demo seed data (`npm run seed`, `npm run seed:admin`, `npm run seed:ums`)

### Quality
- [x] End-to-end API checks (`npm run verify`, 87/87 passing on 16 Dec 2026)
- [ ] Server and client unit tests
- [ ] Change the leaked MongoDB Atlas password in Atlas (the old one is still in git history)

### Browser testing (owner)
Built and API-checked, but not yet clicked through in a browser:
- [ ] Sub Admin menus hide pages the user lacks; Audit Logs page
- [ ] Course workspace tabs: Materials, Assignments, Announcements, Attendance %
- [ ] Exam pages (admin, teacher, student)
- [ ] Fee pages (admin, student)
- [ ] Announcements, Messages, Applications, Discussion tab
- [ ] Admission, Library, HR, IT, Settings, Reports pages
- [ ] All four dashboards
- [ ] 3 tab switches → auto-submit → flagged on the live monitor (DEMO.md §3)

---

## 6. My New Requests

<!-- Owner: write new features here, one per line, like:
- [ ] Student can download their attendance report as PDF
Claude will move them into the right section and build them. -->

---

## 7. Change Log

- 16 Dec 2026 – File created from IMPLEMENTATION_STATUS.md and the code. UMS phases 1–7 are built and API-verified.
