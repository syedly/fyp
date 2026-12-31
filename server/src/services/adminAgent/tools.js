/**
 * The admin AI assistant's tools: description and JSON-schema parameters for the model, a strict zod schema
 * for the input, who may use the tool, and what it does.
 *
 * access:
 *  - 'scoped'  read tools anyone signed in may call; non-admins only ever get their own data (see read.js);
 *  - 'admin'   admin-only tools; the permission list decides which admins (a Super Admin passes every check).
 * The AI engine is given only the tools the caller may use (GET /api/admin-agent/tools), and every call is
 * checked again here, so a tool a user should not have can neither be seen nor run.
 */
const { z } = require('zod');
const read = require('./read');
const studentReport = require('./studentReport');
const actions = require('./actions');
const { TOOLKITS, ACTIONS: COMPOSIO_ACTIONS } = require('./composioCatalog');
const { SUB_ADMIN_OFFICES, isScoped } = require('../../constants/permissions');
const CalendarEvent = require('../../models/CalendarEvent');
const { isAdmin, can } = require('./common');

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be a 24-character id');
const text = (max, min = 1) => z.string().trim().min(min).max(max);
const role = z.enum(['Student', 'Teacher', 'Admin']);
const status = z.enum(['Active', 'Inactive', 'Suspended']);
const limit = (max) => z.number().int().min(1).max(max).optional();

const USERS_VIEW = ['admin.users.view', 'admin.students.view', 'admin.teachers.view'];

const TOOLS = [
  /* ---------- read ---------- */
  {
    name: 'search_users',
    kind: 'read',
    access: 'admin',
    permissions: USERS_VIEW,
    description: 'Find student, teacher or admin accounts by name, email, personal email or roll number. Returns ids for the other tools.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Part of a name, email or roll number. Empty lists everyone (paged).' },
        role: { type: 'string', enum: ['Student', 'Teacher', 'Admin'] },
        status: { type: 'string', enum: ['Active', 'Inactive', 'Suspended'] },
        limit: { type: 'integer', description: '1-25, default 10.' },
      },
    },
    schema: z.object({ query: z.string().trim().max(120).optional(), role: role.optional(), status: status.optional(), limit: limit(25) }).strict(),
    run: (ctx, args) => read.searchUsers(ctx.actor, args),
  },
  {
    name: 'get_user_overview',
    kind: 'read',
    access: 'scoped',
    permissions: USERS_VIEW,
    description: 'Live overview of one account: profile, program and section, enrolled courses, quiz attempts with scores, quizzes created, course results and grades, attendance, assignments, blog, AI Site Studio site status, schedules and activity.',
    parameters: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'Account id from search_users.' },
        email: { type: 'string', description: 'Or the account email, personal email or roll number.' },
      },
    },
    schema: z.object({ userId: objectId.optional(), email: z.string().trim().max(200).optional() }).strict(),
    run: (ctx, args) => read.getUserOverview(ctx.actor, args),
  },
  {
    name: 'get_schedules',
    kind: 'read',
    access: 'scoped',
    permissions: USERS_VIEW,
    description: 'AI scheduled tasks of everyone (or of one person, with their weekly class timetable). Filter by status.',
    parameters: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'Only this person (id from search_users).' },
        email: { type: 'string', description: 'Or their email or roll number.' },
        status: { type: 'string', enum: ['active', 'paused'] },
        limit: { type: 'integer', description: '1-50, default 25.' },
      },
    },
    schema: z.object({ userId: objectId.optional(), email: z.string().trim().max(200).optional(), status: z.enum(['active', 'paused']).optional(), limit: limit(50) }).strict(),
    run: (ctx, args) => read.getSchedules(ctx.actor, args),
  },
  {
    name: 'get_platform_stats',
    kind: 'read',
    access: 'admin',
    permissions: ['admin.reports.view', ...USERS_VIEW],
    description: 'Platform-wide numbers right now: users by role and status, active students, new accounts, students enrolled in each course, student sites by status and pending approvals, quiz attempts, average score and pass rate (30 days), AI usage, recent sign-ins.',
    parameters: { type: 'object', properties: {} },
    schema: z.object({}).strict(),
    run: (ctx) => read.getPlatformStats(ctx.actor),
  },
  {
    name: 'search_knowledge_base',
    kind: 'read',
    access: 'scoped',
    permissions: USERS_VIEW,
    description: 'Search live platform text: announcements, blog posts, Workspace notes and files, course catalog and course materials, student site review notes. Optionally only one person\'s content.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, in a few words.' },
        types: { type: 'array', items: { type: 'string', enum: read.KNOWLEDGE_TYPES } },
        userId: { type: 'string', description: 'Only this person\'s content.' },
        email: { type: 'string' },
        limit: { type: 'integer', description: '1-40, default 12.' },
      },
      required: ['query'],
    },
    schema: z.object({
      query: text(300), types: z.array(z.enum(read.KNOWLEDGE_TYPES)).max(6).optional(),
      userId: objectId.optional(), email: z.string().trim().max(200).optional(), limit: limit(40),
    }).strict(),
    run: (ctx, args) => read.searchKnowledgeBase(ctx.actor, args),
  },

  {
    name: 'get_academic_structure',
    kind: 'read',
    access: 'admin',
    permissions: ['admin.programs.view', 'admin.departments.view', 'admin.users.view', 'admin.students.view', 'admin.users.create'],
    description: 'The university structure right now: faculties, departments, degree programs (code, name, sections, students), terms, and whether student accounts can be created yet (and what is missing). Use it before creating a student and whenever the admin asks which programs, departments or terms exist.',
    parameters: { type: 'object', properties: {} },
    schema: z.object({}).strict(),
    run: (ctx) => read.getAcademicStructure(ctx.actor),
  },
  {
    // Declared to the model by the "Student Report" skill (ai-engine/skills/student_report), not by the tool list.
    name: 'generate_student_report',
    kind: 'read',
    access: 'admin',
    declare: false,
    audit: true, // reading a whole student record is logged
    permissions: ['admin.users.view', 'admin.students.view'],
    description: 'Make a full, downloadable PDF progress report of one student from live data and save it to the admin\'s Workspace.',
    parameters: {
      type: 'object',
      properties: { userId: { type: 'string' }, email: { type: 'string' }, threadId: { type: 'string' } },
    },
    schema: z.object({ userId: objectId.optional(), email: z.string().trim().max(200).optional(), threadId: objectId.optional() }).strict(),
    run: (ctx, args) => studentReport.generateStudentReport(ctx, args),
  },

  /* ---------- write (admin only) ---------- */
  {
    name: 'create_user_account',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.users.create'],
    description: 'Create a student, teacher or admin account. Students need an existing degree program (check get_academic_structure first; if there is none, offer create_degree_program and create_academic_term). Students and teachers sign in with an official email made from their name: an address the admin gives becomes their personalEmail. You cannot choose the password: a one-time password is generated, shown only on the confirmation card, and must be changed at first sign-in. Always shown to the admin for confirmation.',
    parameters: {
      type: 'object',
      properties: {
        role: { type: 'string', enum: ['Student', 'Teacher', 'Admin'] },
        firstName: { type: 'string' }, middleName: { type: 'string' }, lastName: { type: 'string' },
        email: { type: 'string', description: 'Admin accounts only.' },
        personalEmail: { type: 'string', description: 'Students and teachers: their own address for contact.' },
        program: { type: 'string', description: 'Students: degree program code, name or id.' },
        section: { type: 'string', description: 'Students: class section name or id (optional; a free one is chosen).' },
        currentSemester: { type: 'integer' },
        department: { type: 'string', description: 'Department code, name or id.' },
        adminType: { type: 'string', enum: ['SubAdmin', 'SuperAdmin', 'DepartmentCoordinator'] },
        subAdminOffice: { type: 'string', enum: SUB_ADMIN_OFFICES },
      },
      required: ['role', 'firstName'],
    },
    schema: z.object({
      role, firstName: text(60), middleName: z.string().trim().max(60).optional(), lastName: z.string().trim().max(60).optional(),
      email: z.string().trim().email().max(200).optional(), personalEmail: z.string().trim().email().max(200).optional(),
      program: z.string().trim().max(120).optional(), section: z.string().trim().max(120).optional(),
      currentSemester: z.number().int().min(1).max(12).optional(), department: z.string().trim().max(120).optional(),
      adminType: z.enum(['SubAdmin', 'SuperAdmin', 'DepartmentCoordinator']).optional(), subAdminOffice: z.enum(SUB_ADMIN_OFFICES).optional(),
    }).strict(),
    action: actions.create_user_account,
  },
  {
    name: 'update_user_account',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.users.edit', 'admin.users.status'],
    description: 'Change an account: name, email, personal email, role, status (Active / Inactive / Suspended, with a reason), program, section, semester, academic status, department, admin type or office. Granting or removing admin access and deactivating or suspending an account need the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        name: { type: 'string' }, email: { type: 'string' }, personalEmail: { type: 'string' },
        role: { type: 'string', enum: ['Student', 'Teacher', 'Admin'] },
        status: { type: 'string', enum: ['Active', 'Inactive', 'Suspended'] },
        statusReason: { type: 'string' },
        program: { type: 'string' }, section: { type: 'string' }, currentSemester: { type: 'integer' },
        academicStatus: { type: 'string', enum: ['Active', 'Graduated', 'Withdrawn', 'Suspended'] },
        department: { type: 'string' },
        adminType: { type: 'string', enum: ['SubAdmin', 'SuperAdmin', 'DepartmentCoordinator'] },
        subAdminOffice: { type: 'string', enum: SUB_ADMIN_OFFICES },
      },
      required: ['userId'],
    },
    schema: z.object({
      userId: objectId, name: text(100).optional(), email: z.string().trim().email().max(200).optional(),
      personalEmail: z.string().trim().email().max(200).optional(), role: role.optional(), status: status.optional(),
      statusReason: z.string().trim().max(300).optional(), program: z.string().trim().max(120).optional(),
      section: z.string().trim().max(120).optional(), currentSemester: z.number().int().min(1).max(12).optional(),
      academicStatus: z.enum(['Active', 'Graduated', 'Withdrawn', 'Suspended']).optional(), department: z.string().trim().max(120).optional(),
      adminType: z.enum(['SubAdmin', 'SuperAdmin', 'DepartmentCoordinator']).optional(), subAdminOffice: z.enum(SUB_ADMIN_OFFICES).optional(),
    }).strict(),
    // Changing the status alone also works with the status checkbox.
    allowed: (actor, args) => can(actor, 'admin.users.edit')
      || (can(actor, 'admin.users.status') && Object.keys(args).every((k) => ['userId', 'status', 'statusReason'].includes(k))),
    action: actions.update_user_account,
  },
  {
    name: 'delete_user_account',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.users.delete'],
    description: 'Permanently delete an account and its own data (chats, memories, schedules, Workspace, blog, site). Refused when the account has university records (attempts, grades, attendance, teaching): deactivate those instead. Always needs the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: { userId: { type: 'string' }, reason: { type: 'string', description: 'Why, for the audit log.' } },
      required: ['userId', 'reason'],
    },
    schema: z.object({ userId: objectId, reason: text(300, 5) }).strict(),
    action: actions.delete_user_account,
  },
  {
    name: 'update_quiz_or_grade',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.students.manage'],
    description: 'Rename a quiz, or change one student\'s score on a quiz (0-100 percent; the gradebook follows and the student is notified). A reason is required.',
    parameters: {
      type: 'object',
      properties: {
        quizId: { type: 'string' }, title: { type: 'string', description: 'New quiz title.' },
        studentId: { type: 'string' }, score: { type: 'number', description: 'New score, 0-100.' },
        reason: { type: 'string' },
      },
      required: ['quizId', 'reason'],
    },
    schema: z.object({
      quizId: objectId, title: text(200, 3).optional(), studentId: objectId.optional(),
      score: z.number().min(0).max(100).optional(), reason: text(300, 5),
    }).strict().refine((a) => a.title || (a.studentId && a.score !== undefined), 'Give a new title, or a studentId and score.'),
    action: actions.update_quiz_or_grade,
  },
  {
    name: 'manage_schedule',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.users.edit'],
    description: 'Create an AI scheduled task for someone, or change, pause, resume or delete any schedule (ids from get_schedules). cronExpression has 5 fields, e.g. "0 8 * * 1" = Mondays 08:00. Deleting needs the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['create', 'update', 'pause', 'resume', 'delete'] },
        scheduleId: { type: 'string' }, userId: { type: 'string', description: 'create: whose schedule.' },
        title: { type: 'string' }, prompt: { type: 'string' }, cronExpression: { type: 'string' }, timezone: { type: 'string' },
      },
      required: ['operation'],
    },
    schema: z.object({
      operation: z.enum(['create', 'update', 'pause', 'resume', 'delete']), scheduleId: objectId.optional(), userId: objectId.optional(),
      title: text(160).optional(), prompt: text(4000).optional(), cronExpression: text(100).optional(), timezone: text(100).optional(),
    }).strict(),
    action: actions.manage_schedule,
  },
  {
    name: 'send_email',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.announcements.manage', 'admin.users.edit'],
    description: 'Email up to 50 people (account ids or addresses), through the server\'s email service or the admin\'s connected Gmail. Every email is shown to the admin to confirm before it is sent.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'array', items: { type: 'string' }, description: 'Account ids or email addresses.' },
        subject: { type: 'string' }, body: { type: 'string', description: 'Plain text.' },
      },
      required: ['to', 'subject', 'body'],
    },
    schema: z.object({ to: z.array(text(200)).min(1).max(50), subject: text(200), body: text(10000) }).strict(),
    action: actions.send_email,
  },
  {
    name: 'decide_student_site',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.sites.moderate'],
    description: 'Approve, reject, request changes on, or suspend a student\'s AI Site Studio site (/org/<slug>/). Approve publishes the exact submitted version (or reinstates a suspended site). Reject, request changes and suspend need a note for the student; suspending needs the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: {
        site: { type: 'string', description: 'Site address slug (e.g. "hassan"), site id, or the student\'s email.' },
        action: { type: 'string', enum: ['approve', 'reject', 'request_changes', 'suspend'] },
        note: { type: 'string' }, versionId: { type: 'string', description: 'Optional: the version to approve.' },
      },
      required: ['site', 'action'],
    },
    schema: z.object({
      site: text(200), action: z.enum(['approve', 'reject', 'request_changes', 'suspend']),
      note: z.string().trim().max(1000).optional(), versionId: objectId.optional(),
    }).strict(),
    action: actions.decide_student_site,
  },
  {
    name: 'create_degree_program',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.programs.create'],
    description: 'Create a degree program (for example code BSCS, name "BS Computer Science"). Give an existing department by code or name, or departmentCode + departmentName to create it; a new department also needs an existing faculty, or facultyCode + facultyName to create one. Needs the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Short program code, e.g. BSCS (used in roll numbers).' },
        name: { type: 'string', description: 'e.g. BS Computer Science' },
        degreeLevel: { type: 'string', enum: ['BS', 'MS', 'PhD', 'Associate', 'Diploma', 'Other'] },
        durationYears: { type: 'integer' }, totalSemesters: { type: 'integer' },
        departmentCode: { type: 'string' }, departmentName: { type: 'string' },
        facultyCode: { type: 'string' }, facultyName: { type: 'string' },
      },
      required: ['code', 'name'],
    },
    schema: z.object({
      code: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9]{1,9}$/, 'must be 2-10 letters or digits, e.g. BSCS'), name: text(160, 3),
      degreeLevel: z.enum(['BS', 'MS', 'PhD', 'Associate', 'Diploma', 'Other']).optional(),
      durationYears: z.number().int().min(1).max(10).optional(), totalSemesters: z.number().int().min(1).max(20).optional(),
      departmentCode: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9-]{0,19}$/, 'must be a short code, e.g. CS').optional(), departmentName: text(120, 2).optional(),
      facultyCode: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9-]{0,19}$/, 'must be a short code, e.g. FOC').optional(), facultyName: text(120, 2).optional(),
    }).strict(),
    action: actions.create_degree_program,
  },
  {
    name: 'create_academic_term',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.sessions.create'],
    description: 'Create a Fall or Spring term (with its semester), so students can be admitted. New students join the active term, or else the next upcoming one. Needs the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: {
        season: { type: 'string', enum: ['Fall', 'Spring'] }, year: { type: 'integer' },
        status: { type: 'string', enum: ['Upcoming', 'Active'], description: 'Default Upcoming.' },
        startDate: { type: 'string', description: 'YYYY-MM-DD, optional' }, endDate: { type: 'string', description: 'YYYY-MM-DD, optional' },
      },
      required: ['season', 'year'],
    },
    schema: z.object({
      season: z.enum(['Fall', 'Spring']), year: z.number().int().min(2000).max(2100), status: z.enum(['Upcoming', 'Active']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').optional(), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').optional(),
    }).strict(),
    action: actions.create_academic_term,
  },
  {
    name: 'manage_calendar_event',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.calendar.manage'],
    description: 'Add, change or delete an event on the University Calendar that everyone sees (exams, holidays, deadlines, events). Dates are YYYY-MM-DD, times HH:MM (24h). Deleting, or notifying the audience, needs the admin\'s confirmation.',
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['create', 'update', 'delete'] },
        eventId: { type: 'string', description: 'update / delete: the event id, if known.' },
        currentTitle: { type: 'string', description: 'update / delete without an id: the event\'s title now (delete may also just use title).' },
        currentDate: { type: 'string', description: 'With currentTitle: the event\'s date now, YYYY-MM-DD, if several share the title.' },
        title: { type: 'string' }, description: { type: 'string' },
        type: { type: 'string', enum: CalendarEvent.EVENT_TYPES },
        startDate: { type: 'string', description: 'YYYY-MM-DD' }, endDate: { type: 'string', description: 'YYYY-MM-DD (same day if omitted)' },
        startTime: { type: 'string', description: 'HH:MM, optional' }, endTime: { type: 'string', description: 'HH:MM, optional' },
        location: { type: 'string' },
        audience: { type: 'string', enum: CalendarEvent.AUDIENCES },
        notify: { type: 'boolean', description: 'Also send everyone in the audience a notification.' },
      },
      required: ['operation'],
    },
    schema: z.object({
      operation: z.enum(['create', 'update', 'delete']), eventId: objectId.optional(),
      currentTitle: z.string().trim().max(150).optional(), currentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').optional(),
      title: text(150).optional(), description: z.string().trim().max(1000).optional(),
      type: z.enum(CalendarEvent.EVENT_TYPES).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').optional(),
      startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM').optional(),
      endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM').optional(),
      location: z.string().trim().max(120).optional(), audience: z.enum(CalendarEvent.AUDIENCES).optional(),
      notify: z.boolean().optional(),
    }).strict(),
    action: actions.manage_calendar_event,
  },
  {
    name: 'run_composio_action',
    kind: 'write',
    access: 'admin',
    permissions: ['admin.integrations.manage'],
    description: `Run an allowed action on one of the admin's connected apps (Admin → Connected Apps). Allowed actions: ${Object.entries(COMPOSIO_ACTIONS).map(([slug, a]) => `${slug} (${a.kind}: ${a.label})`).join('; ')}. Read actions run at once; write actions need the admin's confirmation.`,
    parameters: {
      type: 'object',
      properties: {
        toolkit: { type: 'string', enum: Object.keys(TOOLKITS) },
        action: { type: 'string', enum: Object.keys(COMPOSIO_ACTIONS) },
        arguments: { type: 'object', description: 'The action\'s input, as Composio expects it.' },
      },
      required: ['toolkit', 'action'],
    },
    schema: z.object({
      toolkit: z.enum(Object.keys(TOOLKITS)), action: z.enum(Object.keys(COMPOSIO_ACTIONS)),
      arguments: z.record(z.string(), z.unknown()).optional(),
    }).strict(),
    // Read actions run straight away, so they count as "read" for the audit; the kind is decided per call.
    action: actions.run_composio_action,
  },
];

const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** May this user call this tool at all (before looking at the input)? */
function mayUse(actor, tool) {
  // These tools read and change the whole university. A Coordinator's or Dean's assistant works through /api/admin-ai
  // (people, allocation), which stays inside their departments.
  if (isScoped(actor)) return false;
  if (tool.access === 'scoped') return true;
  return isAdmin(actor) && can(actor, ...tool.permissions);
}

/** Tool definitions for the AI model: admins get the tools their permissions allow; everyone else gets none. */
function declarationsFor(actor) {
  if (!isAdmin(actor)) return [];
  return TOOLS.filter((tool) => tool.declare !== false && mayUse(actor, tool) && (tool.access === 'admin' || can(actor, ...tool.permissions)))
    .map(({ name, description, parameters, kind }) => ({ name, description, parameters, kind }));
}

module.exports = { TOOLS, BY_NAME, mayUse, declarationsFor };
