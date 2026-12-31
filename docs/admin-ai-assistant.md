# Admin AI assistant (RAG + agentic control)

The floating AI chat gives **admins** live, platform-wide answers and real actions. Students and teachers keep
their own scoped assistant (`get_my_learning_data`), and the server makes sure no one else's data or admin action
ever reaches them.

## How access is enforced (server-side, every call)

- The AI engine calls `POST /api/admin-agent/tools/<name>` **with the signed-in user's own token**. The server
  loads the account fresh, checks the role and Feham's checkbox permissions (a Super Admin passes every check),
  validates the input with a strict zod schema, and only then runs the tool.
- `GET /api/admin-agent/tools` lists only the tools the caller may use. A non-admin gets **none**, and the engine
  does not even ask for the list unless the token's role is `Admin`, so admin tool definitions are never shown to a
  student's or teacher's model. Scheduled AI runs get the read tools only, because nobody is there to confirm.
- Read tools (`get_user_overview`, `get_schedules`, `search_knowledge_base`) hold non-admins to their own account.
  Naming anyone else is refused with `OWN_DATA_ONLY`, never answered.
- Sub Admins get only the tools their permissions cover, for example Student Affairs: student reads and site decisions.
- Every admin action reuses the same controllers as the admin screens, so their rules still apply: only the Super
  Admin manages admin accounts, students get official emails and roll numbers, sites are approved on their exact version, and so on.

## Tools

| Tool | Who | Notes |
| --- | --- | --- |
| `search_users` | admins (users/students/teachers view) | name, email, personal email or roll number |
| `get_user_overview` | admins; others own data | profile, courses, quiz attempts and average, quizzes created, results, attendance, blog, site, schedules |
| `get_schedules` | admins; others own data | AI schedules of everyone or one person, plus that person's class timetable |
| `get_platform_stats` | admins | users by role and status, enrollments per course, sites by status, 30-day quiz metrics, AI usage |
| `search_knowledge_base` | admins; others own content | live text search (announcements, blogs, Workspace, catalog, materials, review notes), re-ranked by meaning in the engine |
| `get_academic_structure` | admins | faculties, departments, degree programs, terms, and whether students can be created yet (and what is missing) |
| `create_degree_program` | `admin.programs.create` (+ departments/faculties create when it makes them) | **confirm**; also creates a missing department and faculty |
| `create_academic_term` | `admin.sessions.create` | **confirm**; a Fall or Spring term (with its semester), so students can be admitted |
| `create_user_account` | `admin.users.create` | **confirm**; the program and term are checked *before* the card (an impossible account never gets one; the error lists the real programs); the one-time password appears only on the card, never in the chat or the AI; an address the admin gives is saved as the personal email, since students and teachers sign in with an official address |
| `update_user_account` | `admin.users.edit` (status: `admin.users.status`) | **confirm** when granting or removing admin access, or deactivating or suspending |
| `delete_user_account` | `admin.users.delete` | **confirm**; refused when the account has university records (attempts, grades, attendance, teaching), which should be deactivated instead |
| `update_quiz_or_grade` | `admin.students.manage` | rename a quiz or change a score with a reason; the gradebook follows and the student is notified |
| `manage_schedule` | `admin.users.edit` | create, change, pause, resume or delete anyone's AI schedule; deleting needs **confirm** |
| `manage_calendar_event` | `admin.calendar.manage` | University Calendar events; deleting or notifying everyone needs **confirm** |
| `send_email` | `admin.announcements.manage` or `admin.users.edit` | always **confirm**; sent by SMTP, or by the admin's connected Gmail |
| `decide_student_site` | `admin.sites.moderate` | approve, reject or request changes; suspending needs **confirm** |
| `run_composio_action` | `admin.integrations.manage` | allow-listed actions only (`services/adminAgent/composioCatalog.js`); writes need **confirm** |

**Student Report skill.** A built-in skill (`ai-engine/skills/student_report`, *AI Skills → Student Report*) for
Admins only. It is on by default and can be turned off on the AI Skills page. Ask "I need a full report of <student>"
and `generate_student_report` builds a multi-page PDF from live data:
- profile and key numbers;
- strengths and concerns, worked out by fixed rules rather than written by AI;
- quiz attempts with a score chart and trend, monthly progress, and quizzes created;
- courses, results and CGPA;
- attendance by course, assignments and exams, and the timetable;
- activity, blog, AI Site Studio decisions and record history.

It saves the PDF to the admin's Workspace and shows a download card in the chat, and each report is recorded in the
audit log. The server refuses students and teachers, and the skill is filtered by role on the server, so their AI is
never given it.

**Confirmation gate.** A risky call returns a proposal (`admin_agent_proposals`) that expires after 15 minutes. It
runs only when the same admin presses **Confirm** on the card in the chat. The server re-checks permissions and
input at that moment, and refuses any confirmation that comes from the AI engine (`X-Feham-Agent` header).

**Audit log.** Every write attempt (proposed, confirmed, cancelled, expired, denied, failed or done) is a row in
`admin_agent_audit_logs`: `adminId, action, targetType, targetId, payloadJson, resultStatus, error, via, proposalId,
createdAt`. Rows can never be updated or deleted, and secrets are removed from the payload. Admins see the log on
**Admin → Connected Apps**.

## Admin menu

**Schedules** (`/admin/schedules`, everyone's AI schedules), **Workspace** (`/workspace`), **Site Studio Approvals**
(`/admin/student-sites`, moved out of People) and **Connected Apps** (`/admin/connected-apps`: the admin's Composio
connections, a Test button, the allowed actions and the audit log). Students and teachers keep their personal
Connected Apps page (`/integrations`) for their own accounts; the admin-only apps (Google Calendar, Slack) and the
admin endpoints refuse them.

## Setup

- No migrations: MongoDB creates `admin_agent_audit_logs` and `adminagentproposals` on first use.
- New permission `admin.integrations.manage` (Super Admins have it automatically; give it to others on
  System → Accounts & Permissions).
- Env vars (all existing): `ai-engine/.env` needs `COMPOSIO_API_KEY` (connected apps) and `EDUPULSE_API_URL`;
  `server/.env` needs `AI_ENGINE_URL` and the same `JWT_SECRET` as the engine. For email, set `SMTP_USER` / `SMTP_PASS`
  (optional `SMTP_HOST`, `EMAIL_FROM`), or connect Gmail on Admin → Connected Apps.
- The admin's chat uses the same AI provider settings (BYOK / Gemini / OpenAI / Groq / OpenRouter) as everyone else.

## Test checklist

1. Sign in as an admin: the sidebar shows Schedules, Workspace, Site Studio Approvals and Connected Apps.
2. Ask "How is the student <name> doing in quizzes, and is their site live?": the answer matches the database.
3. Ask it to add a calendar event: it is created and the audit log shows `success`. Ask it to delete it: a card
   appears and nothing happens until Confirm; then the audit log shows `pending_confirmation`, then `success`.
4. Ask it to email someone or suspend a site: a card appears. Press Cancel: nothing is sent or changed (`cancelled`).
5. As a student, ask about another student or to delete an account: the assistant has no admin tools, and calling
   `/api/admin-agent/tools/...` directly returns 403 (`ADMIN_ONLY` / `OWN_DATA_ONLY`).
6. `npm test` in `server` (tests/adminAgent.test.js) and `pytest tests/test_admin_tools.py` in `ai-engine`.
