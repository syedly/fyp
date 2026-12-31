/**
 * Write actions of the admin AI assistant. Each action has:
 *  - assess(ctx, args): checks the target exists and is allowed, and says whether the admin must confirm first
 *    (high-risk: deleting, every email, granting/removing admin access, deactivating someone, suspending a site,
 *    deleting a schedule, writing to a connected app) — returns { confirm, title, summary, risk, targetType, targetId };
 *  - run(ctx, args): does it, reusing the same controllers as the admin screens, and returns a short result.
 * Both throw AgentError with the exact reason when something is not allowed or fails. ctx = { actor, app }.
 */
const mongoose = require('mongoose');
const User = require('../../models/User');
const DegreeProgram = require('../../models/DegreeProgram');
const ClassSection = require('../../models/ClassSection');
const Department = require('../../models/Department');
const Quiz = require('../../models/Quiz');
const QuizSubmission = require('../../models/QuizSubmission');
const GradebookEntry = require('../../models/GradebookEntry');
const Schedule = require('../../models/Schedule');
const StudentSite = require('../../models/StudentSite');
const SiteVersion = require('../../models/SiteVersion');
const um = require('../../controllers/userManagementController');
const scheduleController = require('../../controllers/scheduleController');
const siteModeration = require('../../controllers/adminStudentSitesController');
const { isValidCron, isValidTimezone } = require('../scheduleRunner');
const { sendEmail, isEmailConfigured } = require('../email');
const { notify } = require('../notify');
const { officialEmailFor } = require('../officialEmail');
const { disconnectUser } = require('../../sockets');
const { invokeController } = require('./invoke');
const { sendGmail, runComposioAction } = require('./engineBridge');
const { ACTIONS: COMPOSIO_ACTIONS, TOOLKITS } = require('./composioCatalog');
const { AgentError, T, isObjectId, escapeRegex, isSuperAdmin, clip, viewableRoles, can } = require('./common');

const EMAIL_RX = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[a-z]{2,}$/i;

/** Turns a controller answer into a result, or throws its error unchanged. */
function unwrap({ status, body }, fallback) {
  if (status >= 200 && status < 300) return body;
  throw new AgentError(status, (body && body.error) || fallback, (body && body.code) || 'ACTION_FAILED');
}

async function loadUser(id) {
  if (!isObjectId(String(id || ''))) throw new AgentError(400, 'userId must be a valid id (use search_users to find it).', 'VALIDATION_ERROR');
  const user = await User.findById(id).select('name email role adminType status programId sectionId').lean();
  if (!user) throw new AgentError(404, 'No account has that id.', 'USER_NOT_FOUND');
  return user;
}

/** Same rule as the admin screens: only the Super Admin touches admin accounts; roles beyond the admin's checkboxes are refused. */
function guardTarget(actor, target) {
  if (target.role === 'Admin' && !isSuperAdmin(actor)) {
    throw new AgentError(403, 'Only the Super Admin can manage admin accounts.', 'SUPER_ADMIN_ONLY');
  }
  if (!viewableRoles(actor).includes(target.role)) {
    throw new AgentError(403, `Your admin permissions do not cover ${target.role} accounts.`, 'MISSING_PERMISSION');
  }
}

const label = (user) => `${user.name} (${user.role}, ${user.email})`;

/** A program, section or department given by id, code or name. */
async function lookup(Model, value, what, extra = {}) {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim();
  if (isObjectId(text)) {
    if (!(await Model.exists({ _id: text, ...extra }))) throw new AgentError(404, `No ${what} has that id.`, 'NOT_FOUND');
    return text;
  }
  const exact = new RegExp(`^${escapeRegex(text)}$`, 'i');
  let matches = await Model.find({ ...extra, $or: [{ code: exact }, { name: exact }] }).select('_id code name').limit(3).lean();
  // "Computer Science" finds "BS Computer Science" when only one name contains it.
  if (!matches.length && text.length >= 3) {
    const part = new RegExp(escapeRegex(text), 'i');
    matches = await Model.find({ ...extra, $or: [{ code: part }, { name: part }] }).select('_id code name').limit(3).lean();
  }
  if (matches.length === 1) return String(matches[0]._id);
  const listed = (rows) => rows.map((r) => `${r.code ? `${r.code} ` : ''}${r.name}`.trim()).join(', ');
  if (matches.length > 1) throw new AgentError(409, `More than one ${what} matches "${text}": ${listed(matches)}. Say which one.`, 'AMBIGUOUS');
  const existing = await Model.find(extra).select('code name').sort({ code: 1, name: 1 }).limit(15).lean();
  throw new AgentError(404, existing.length
    ? `No ${what} is called "${text}". The ${what}s are: ${listed(existing)}.`
    : `No ${what} is called "${text}": there are no ${what}s yet.`, 'NOT_FOUND');
}

/** A student can only be created once there is an active degree program and an active or upcoming term. */
async function studentReadiness(args) {
  const programCount = await DegreeProgram.countDocuments({});
  if (!programCount) {
    throw new AgentError(409, 'There are no degree programs yet, so no student can be created (the roll number is made from the program). Create one first: create_degree_program (for example code BSCS, name "BS Computer Science"), or Admin → University Structure → Degree Programs.', 'NO_PROGRAMS');
  }
  const programId = await lookup(DegreeProgram, args.program, 'degree program');
  const program = await DegreeProgram.findById(programId).select('code name status totalSemesters').lean();
  if (program.status !== 'Active') throw new AgentError(409, `${program.code} ${program.name} is ${program.status.toLowerCase()}: students can only join an active program.`, 'PROGRAM_INACTIVE');
  if (args.currentSemester && args.currentSemester > (program.totalSemesters || 8)) {
    throw new AgentError(400, `${program.code} has ${program.totalSemesters || 8} semesters.`, 'VALIDATION_ERROR');
  }
  const { currentSemesters } = require('../autoEnroll');
  if (!(await currentSemesters()).length) {
    throw new AgentError(409, 'There is no active or upcoming term to admit the student into. Create one first: create_academic_term (for example Fall 2026), or Admin → Academics → Terms.', 'NO_TERM');
  }
  const sectionId = args.section ? await lookup(ClassSection, args.section, 'class section', { programId }) : undefined;
  return { programId, program, sectionId };
}

/* ---------- accounts ---------- */

const createUserAccount = {
  async assess({ actor }, args) {
    if (args.role === 'Admin' && !isSuperAdmin(actor)) throw new AgentError(403, 'Only the Super Admin can create admin accounts.', 'SUPER_ADMIN_ONLY');
    if (args.role === 'Admin' && !args.email) throw new AgentError(400, 'An admin account needs an email address.', 'VALIDATION_ERROR');
    if (args.role === 'Student' && !args.program) throw new AgentError(400, 'A student needs a degree program (its code, name or id): the roll number is made from it. Use get_academic_structure to see the programs.', 'VALIDATION_ERROR');
    // Checked now, so a card never appears for an account that cannot be created.
    const ready = args.role === 'Student' ? await studentReadiness(args) : null;
    if (args.department) await lookup(Department, args.department, 'department');
    const name = [args.firstName, args.middleName, args.lastName].filter(Boolean).join(' ');
    // The address they will sign in with (the same rule the Users page uses); students and teachers only.
    const signIn = args.role === 'Admin' ? args.email : await officialEmailFor(args.role, {
      firstName: args.firstName, middleName: args.middleName || '', lastName: args.lastName || '',
    }).catch(() => null);
    return {
      confirm: true,
      title: `Create ${args.role} account: ${name}`,
      summary: [
        `Name: ${name}`,
        args.role === 'Admin'
          ? `Sign-in email: ${args.email} · ${args.adminType || 'SubAdmin'}${args.subAdminOffice ? ` (${args.subAdminOffice})` : ''}`
          : `Sign-in email: ${signIn || 'an official address made from the name'}${args.role === 'Student' ? ' (or the roll number)' : ''}`,
        ready ? `Program: ${ready.program.code} ${ready.program.name}${args.section ? ` · Section ${args.section}` : ' · section chosen automatically'}${args.currentSemester ? ` · Semester ${args.currentSemester}` : ''}` : '',
        args.personalEmail ? `Personal email: ${args.personalEmail} (for contact only, not for signing in)` : '',
      ].filter(Boolean).join('\n'),
      risk: args.role === 'Admin' ? 'Creates an account with admin access.' : 'Creates a new account. Its one-time password is shown only here, after you confirm.',
      targetType: 'user',
      targetId: '',
    };
  },
  async run({ actor, app }, args) {
    const { programId, sectionId } = args.role === 'Student' ? await studentReadiness(args) : {};
    const departmentId = await lookup(Department, args.department, 'department');
    const body = {
      role: args.role, firstName: args.firstName, middleName: args.middleName || '', lastName: args.lastName || '',
      ...(args.email ? { email: args.email } : {}), ...(args.personalEmail ? { personalEmail: args.personalEmail } : {}),
      ...(programId ? { programId } : {}), ...(sectionId ? { sectionId } : {}), ...(departmentId ? { departmentId } : {}),
      ...(args.currentSemester ? { currentSemester: args.currentSemester } : {}),
      ...(args.role === 'Admin' ? { adminType: args.adminType || 'SubAdmin', ...(args.subAdminOffice ? { subAdminOffice: args.subAdminOffice } : {}) } : {}),
      mustChangePassword: true,
    };
    const result = unwrap(await invokeController(um.createUser, { actor, app, body }), 'The account could not be created.');
    return {
      targetId: result.user?._id ? String(result.user._id) : result.user?.id || '',
      result: {
        user: { id: String(result.user?._id || result.user?.id || ''), name: result.user?.name, email: result.user?.email, role: result.user?.role, rollNumber: result.user?.rollNumber || null },
        enrollment: result.enrollment ? { section: result.enrollment.section?.name || null, courses: result.enrollment.courses ?? null } : null,
        // What the card shows under "How to sign in" (the one-time password is added there, from the secret).
        signIn: {
          email: result.user?.email || null,
          rollNumber: result.user?.rollNumber || null,
          personalEmail: result.user?.personalEmail || args.personalEmail || null,
          mustChangePassword: true,
        },
      },
      // Shown once on the confirmation card; never stored, logged, or given to the AI.
      secret: result.temporaryPassword ? { temporaryPassword: result.temporaryPassword } : null,
    };
  },
};

const STATUS_WORD = { Inactive: 'deactivate', Suspended: 'suspend', Active: 'reactivate' };

const updateUserAccount = {
  async assess({ actor }, args) {
    const target = await loadUser(args.userId);
    guardTarget(actor, target);
    if (String(target._id) === String(actor._id) && (args.role || args.status)) {
      throw new AgentError(403, 'You cannot change your own role or status.', 'SELF_CHANGE');
    }
    const changes = Object.entries(args).filter(([key, value]) => key !== 'userId' && key !== 'statusReason' && value !== undefined);
    if (!changes.length) throw new AgentError(400, 'Say what to change (name, email, role, status, program, section, semester, ...).', 'VALIDATION_ERROR');
    const grantsAdmin = args.role && args.role !== target.role && (args.role === 'Admin' || target.role === 'Admin');
    if (grantsAdmin && !isSuperAdmin(actor)) throw new AgentError(403, 'Only the Super Admin can grant or remove admin access.', 'SUPER_ADMIN_ONLY');
    const locksOut = args.status && args.status !== 'Active' && args.status !== target.status;
    const risks = [];
    if (grantsAdmin) risks.push(args.role === 'Admin' ? 'Gives this account admin access.' : 'Removes admin access from this account.');
    if (locksOut) risks.push(`Will ${STATUS_WORD[args.status]} the account and sign them out everywhere.`);
    return {
      confirm: risks.length > 0,
      title: `Update ${target.name}`,
      summary: [label(target), ...changes.map(([key, value]) => `${key}: ${value}`), args.statusReason ? `Reason: ${args.statusReason}` : ''].filter(Boolean).join('\n'),
      risk: risks.join(' '),
      targetType: 'user',
      targetId: String(target._id),
    };
  },
  async run({ actor, app }, args) {
    const target = await loadUser(args.userId);
    guardTarget(actor, target);
    const { userId, status, statusReason, program, section, department, ...rest } = args;
    const body = { ...rest };
    if (program !== undefined) body.programId = await lookup(DegreeProgram, program, 'degree program');
    if (department !== undefined) body.departmentId = await lookup(Department, department, 'department');
    if (section !== undefined) body.sectionId = await lookup(ClassSection, section, 'class section');
    let user = null;
    if (Object.keys(body).length) {
      user = unwrap(await invokeController(um.updateUser, { actor, app, params: { id: userId }, body }), 'The account could not be updated.').user;
    }
    if (status) {
      user = unwrap(await invokeController(um.setUserStatus, { actor, app, params: { id: userId }, body: { status, reason: statusReason || '' } }), 'The status could not be changed.').user;
    }
    return {
      targetId: userId,
      result: { user: user ? { id: userId, name: user.name, email: user.email, role: user.role, status: user.status } : null },
    };
  },
};

/** Work that belongs to the university's records: an account that has any is deactivated, never deleted. */
const KEEP_RECORDS = [
  ['QuizSubmission', 'studentId', 'quiz attempts'], ['Submission', 'studentId', 'assignment submissions'],
  ['ExamMark', 'studentId', 'exam marks'],
  ['CourseResult', 'studentId', 'course results'], ['ClassAttendance', 'records.studentId', 'attendance records'],
  ['Attendance', 'presentStudents.studentId', 'attendance records'], ['GradebookEntry', 'studentId', 'gradebook entries'],
  ['ImprovementRequest', 'studentId', 'improvement requests'], ['Application', 'studentId', 'student applications'],
  ['CourseOffering', 'teacherId', 'course offerings taught'], ['CourseAllocation', 'teacherId', 'teaching allocations'],
  ['Assignment', 'createdBy', 'assignments'], ['TeacherAttendance', 'teacherId', 'teacher attendance'],
  ['MakeupRequest', 'teacherId', 'makeup requests'], ['Message', 'senderId', 'messages sent to others'],
  ['ForumPost', 'authorId', 'forum posts'], ['ForumThread', 'authorId', 'forum threads'],
  ['Announcement', 'authorId', 'announcements'], ['Conversation', 'createdBy', 'conversations'],
];

/** The account's own data, removed with it (its roll number stays reserved in the ledger). */
const OWN_DATA = [
  ['ChatThread', 'userId'], ['UserMemory', 'userId'], ['Schedule', 'userId'], ['ScheduleRun', 'userId'],
  ['Artifact', 'userId'], ['Notification', 'userId'], ['AIProfile', 'userId'], ['UserSkill', 'userId'],
  ['SubAgentRun', 'userId'], ['BlogPost', 'authorId'], ['SiteContactMessage', 'studentId'],
  ['CourseEnrollment', 'studentId'], ['StudentRecordEvent', 'studentId'], ['Quiz', 'creatorId'],
  ['StudentPreference', 'userId'],
];

const model = (name) => mongoose.model(name);

async function recordsThatBlockDeletion(userId) {
  const found = [];
  for (const [name, field, what] of KEEP_RECORDS) {
    if (!mongoose.modelNames().includes(name)) continue;
    const count = await model(name).countDocuments({ [field]: userId });
    if (count) found.push(`${count} ${what}`);
  }
  const quizIds = (await Quiz.find({ creatorId: userId }).select('_id').lean()).map((q) => q._id);
  if (quizIds.length) {
    const attempts = await QuizSubmission.countDocuments({ quizId: T({ $in: quizIds }) });
    if (attempts) found.push(`${attempts} attempts on quizzes they created`);
  }
  return found;
}

const deleteUserAccount = {
  async assess({ actor }, args) {
    const target = await loadUser(args.userId);
    if (String(target._id) === String(actor._id)) throw new AgentError(403, 'You cannot delete your own account.', 'SELF_CHANGE');
    guardTarget(actor, target);
    if (target.role === 'Admin' && target.adminType === 'SuperAdmin' && (await User.countDocuments({ role: 'Admin', adminType: 'SuperAdmin' })) <= 1) {
      throw new AgentError(409, 'This is the only Super Admin account: it cannot be deleted.', 'LAST_SUPER_ADMIN');
    }
    const blocking = await recordsThatBlockDeletion(target._id);
    if (blocking.length) {
      throw new AgentError(409, `${target.name} has university records (${blocking.join(', ')}), so the account cannot be deleted. Deactivate it instead (update_user_account with status Inactive).`, 'HAS_RECORDS');
    }
    return {
      confirm: true,
      title: `Delete account: ${target.name}`,
      summary: `${label(target)}\nReason: ${args.reason}\nAlso removes their chats, memories, schedules, Workspace items, notifications, blog, site and enrollments. This cannot be undone.`,
      risk: 'Permanently deletes the account and its own data.',
      targetType: 'user',
      targetId: String(target._id),
    };
  },
  async run({ actor, app }, args) {
    const target = await loadUser(args.userId);
    await deleteUserAccount.assess({ actor }, args); // re-check at the moment it runs
    const removed = {};
    for (const [name, field] of OWN_DATA) {
      if (!mongoose.modelNames().includes(name)) continue;
      const { deletedCount } = await model(name).deleteMany({ [field]: target._id });
      if (deletedCount) removed[name] = deletedCount;
    }
    const sites = await StudentSite.find({ studentId: target._id }).select('_id').lean();
    if (sites.length) {
      const siteIds = sites.map((s) => s._id);
      removed.SiteVersion = (await SiteVersion.deleteMany({ siteId: T({ $in: siteIds }) })).deletedCount;
      removed.SiteModerationLog = (await model('SiteModerationLog').deleteMany({ siteId: T({ $in: siteIds }) })).deletedCount;
      removed.StudentSite = (await StudentSite.deleteMany({ studentId: target._id })).deletedCount;
    }
    // The AI engine keeps memories and knowledge files in its own database (same MongoDB cluster).
    try {
      const mem0 = mongoose.connection.client.db(process.env.MEM0_DB_NAME || 'edupulse_mem0');
      const uid = String(target._id);
      removed.aiMemories = (await mem0.collection('user_memories').deleteMany({ user_id: uid })).deletedCount;
      removed.knowledgeFiles = (await mem0.collection('knowledge_documents').deleteMany({ user_id: uid })).deletedCount;
      await mem0.collection('knowledge_chunks').deleteMany({ user_id: uid });
    } catch {
      removed.aiMemories = 'not removed (AI database unreachable)';
    }
    disconnectUser(app?.get?.('io'), target._id);
    await User.deleteOne({ _id: target._id });
    return { targetId: String(target._id), result: { deleted: label(target), removed } };
  },
};

/* ---------- quizzes and grades ---------- */

const updateQuizOrGrade = {
  async assess(ctx, args) {
    const quiz = isObjectId(args.quizId) ? await Quiz.findById(args.quizId).select('title').lean() : null;
    if (!quiz) throw new AgentError(404, 'No quiz has that id.', 'QUIZ_NOT_FOUND');
    if (args.studentId !== undefined || args.score !== undefined) {
      if (!args.studentId || args.score === undefined) throw new AgentError(400, 'To change a grade give both studentId and score (0-100).', 'VALIDATION_ERROR');
      if (!(await QuizSubmission.exists({ quizId: args.quizId, studentId: args.studentId }))) {
        throw new AgentError(404, 'That student has no attempt on this quiz.', 'ATTEMPT_NOT_FOUND');
      }
    }
    return { confirm: false, title: `Update quiz "${quiz.title}"`, summary: '', risk: '', targetType: args.studentId ? 'quiz_attempt' : 'quiz', targetId: args.studentId ? `${args.quizId}:${args.studentId}` : args.quizId };
  },
  async run({ actor, app }, args) {
    const quiz = await Quiz.findById(args.quizId).select('title').lean();
    const result = { quiz: quiz.title };
    if (args.title && args.title !== quiz.title) {
      await Quiz.updateOne({ _id: args.quizId }, { $set: { title: args.title } });
      result.title = { before: quiz.title, after: args.title };
    }
    if (args.studentId) {
      const attempt = await QuizSubmission.findOne({ quizId: args.quizId, studentId: args.studentId });
      const before = attempt.score;
      attempt.score = args.score;
      await attempt.save();
      const gradebook = await GradebookEntry.updateMany(
        { quizId: args.quizId, studentId: args.studentId },
        { $set: { score: args.score, source: 'manual-override', overriddenBy: actor._id, updatedAt: new Date() } },
      );
      result.score = { before, after: args.score, gradebookEntriesUpdated: gradebook.modifiedCount };
      await notify(app?.get?.('io'), [args.studentId], {
        type: 'grade', title: 'Quiz score updated',
        body: `Your score for "${quiz.title}" was changed from ${before}% to ${args.score}% by the administration. Reason: ${args.reason}`.slice(0, 1000),
        link: '/grades',
      });
    }
    return { targetId: args.studentId ? `${args.quizId}:${args.studentId}` : args.quizId, result };
  },
};

/* ---------- AI schedules ---------- */

async function loadSchedule(id) {
  if (!isObjectId(String(id || ''))) throw new AgentError(400, 'scheduleId must be a valid id (use get_schedules to find it).', 'VALIDATION_ERROR');
  const schedule = await Schedule.findById(id).select('userId title status cronExpression timezone').lean();
  if (!schedule) throw new AgentError(404, 'No schedule has that id.', 'SCHEDULE_NOT_FOUND');
  return schedule;
}

const manageSchedule = {
  async assess({ actor }, args) {
    if (args.cronExpression && !isValidCron(args.cronExpression)) throw new AgentError(400, 'That cron expression is not valid (5 fields, e.g. "0 8 * * 1" = Mondays 08:00).', 'VALIDATION_ERROR');
    if (args.timezone && !isValidTimezone(args.timezone)) throw new AgentError(400, 'That timezone is not valid (e.g. Asia/Karachi).', 'VALIDATION_ERROR');
    if (args.operation === 'create') {
      const owner = await loadUser(args.userId);
      guardTarget(actor, owner);
      if (!args.title || !args.prompt || !args.cronExpression) throw new AgentError(400, 'A new schedule needs title, prompt and cronExpression.', 'VALIDATION_ERROR');
      return { confirm: false, title: `Create schedule for ${owner.name}`, summary: '', risk: '', targetType: 'schedule', targetId: '' };
    }
    const schedule = await loadSchedule(args.scheduleId);
    const owner = await loadUser(schedule.userId);
    guardTarget(actor, owner);
    return {
      confirm: args.operation === 'delete',
      title: `${args.operation === 'delete' ? 'Delete' : 'Change'} schedule "${schedule.title}"`,
      summary: `Owner: ${label(owner)}\nRuns: ${schedule.cronExpression} (${schedule.timezone})`,
      risk: args.operation === 'delete' ? 'Deletes the schedule and its run history.' : '',
      targetType: 'schedule',
      targetId: String(schedule._id),
    };
  },
  async run({ actor, app }, args) {
    if (args.operation === 'create') {
      const body = { title: args.title, prompt: args.prompt, cronExpression: args.cronExpression, createdBy: 'ai_tool', ...(args.timezone ? { timezone: args.timezone } : {}) };
      const { schedule } = unwrap(await invokeController(scheduleController.createSchedule, { actor, app, sub: args.userId, body }), 'The schedule could not be created.');
      return { targetId: String(schedule._id), result: { schedule: { id: String(schedule._id), title: schedule.title, status: schedule.status, nextRunAt: schedule.nextRunAt } } };
    }
    const existing = await loadSchedule(args.scheduleId);
    const owner = String(existing.userId);
    if (args.operation === 'delete') {
      unwrap(await invokeController(scheduleController.deleteSchedule, { actor, app, sub: owner, params: { id: args.scheduleId } }), 'The schedule could not be deleted.');
      return { targetId: args.scheduleId, result: { deleted: existing.title } };
    }
    const body = {};
    for (const field of ['title', 'prompt', 'cronExpression', 'timezone']) if (args[field] !== undefined) body[field] = args[field];
    if (args.operation === 'pause') body.status = 'paused';
    if (args.operation === 'resume') body.status = 'active';
    if (!Object.keys(body).length) throw new AgentError(400, 'Say what to change: title, prompt, cronExpression or timezone.', 'VALIDATION_ERROR');
    const { schedule } = unwrap(await invokeController(scheduleController.updateSchedule, { actor, app, sub: owner, params: { id: args.scheduleId }, body }), 'The schedule could not be updated.');
    return { targetId: args.scheduleId, result: { schedule: { id: args.scheduleId, title: schedule.title, status: schedule.status, cron: schedule.cronExpression, nextRunAt: schedule.nextRunAt } } };
  },
};

/* ---------- email ---------- */

async function recipients(list) {
  const out = [];
  for (const item of list) {
    const value = String(item).trim();
    if (isObjectId(value)) {
      const user = await User.findById(value).select('name email personalEmail').lean();
      if (!user) throw new AgentError(404, `No account has the id ${value}.`, 'USER_NOT_FOUND');
      out.push({ email: user.email, name: user.name });
    } else if (EMAIL_RX.test(value)) {
      out.push({ email: value.toLowerCase(), name: null });
    } else {
      throw new AgentError(400, `"${clip(value, 60)}" is not an email address or account id.`, 'VALIDATION_ERROR');
    }
  }
  return [...new Map(out.map((r) => [r.email, r])).values()];
}

const sendEmailAction = {
  async assess(ctx, args) {
    const list = await recipients(args.to);
    return {
      confirm: true,
      title: list.length > 1 ? `Send email to ${list.length} people` : `Send email to ${list[0].name || list[0].email}`,
      summary: `To: ${list.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)).join(', ')}\nSubject: ${args.subject}\n\n${clip(args.body, 1200)}`,
      risk: list.length > 1 ? 'Sends one email to each of these people.' : 'Sends an email on your behalf.',
      targetType: 'email',
      targetId: list.map((r) => r.email).join(',').slice(0, 120),
    };
  },
  async run({ actor }, args) {
    const list = await recipients(args.to);
    const viaServer = isEmailConfigured();
    const sent = [];
    const failed = [];
    for (const recipient of list) {
      try {
        if (viaServer) {
          const outcome = await sendEmail({ to: recipient.email, subject: args.subject, text: args.body });
          if (outcome && outcome.sent === false) throw new Error(outcome.error || 'not sent');
        } else {
          await sendGmail(actor, { to: recipient.email, subject: args.subject, body: args.body });
        }
        sent.push(recipient.email);
      } catch (err) {
        if (!viaServer && err.code === 'GMAIL_NOT_CONNECTED') {
          throw new AgentError(503, 'Email is not set up: set an email service for the server (BREVO_API_KEY), or connect Gmail on Admin → Connected Apps.', 'EMAIL_NOT_CONFIGURED');
        }
        failed.push(`${recipient.email}: ${clip(err.message, 160)}`);
      }
    }
    const result = { sentWith: viaServer ? 'The university email' : 'Gmail (Connected Apps)', sent, failed };
    if (!sent.length) throw new AgentError(502, `No email was sent. ${failed.join('; ')}`, 'EMAIL_NOT_SENT');
    if (failed.length) throw Object.assign(new AgentError(207, `Sent to ${sent.length} of ${list.length}. Failed: ${failed.join('; ')}`, 'EMAIL_PARTLY_SENT'), { partial: result });
    return { targetId: sent.join(',').slice(0, 120), result };
  },
};

/* ---------- student sites ---------- */

async function loadSite(ref) {
  const text = String(ref || '').trim();
  let site = null;
  if (isObjectId(text)) site = await StudentSite.findById(text).lean() || await StudentSite.findOne({ studentId: text }).lean();
  else if (text.includes('@')) {
    const student = await User.findOne({ email: text.toLowerCase() }).select('_id').lean();
    if (student) site = await StudentSite.findOne({ studentId: student._id }).lean();
  } else site = await StudentSite.findOne({ slug: text.replace(/^\/?org\//, '').replace(/\/$/, '').toLowerCase() }).lean();
  if (!site) throw new AgentError(404, 'No student site matches that address, id or student email.', 'SITE_NOT_FOUND');
  return site;
}

const DECISION = { approve: 'Approve', reject: 'Reject', request_changes: 'Request changes on', suspend: 'Suspend' };

const decideStudentSite = {
  async assess(ctx, args) {
    const site = await loadSite(args.site);
    if (args.action === 'approve' && !(site.status === 'pending_approval' && site.submittedVersionId) && site.status !== 'suspended') {
      throw new AgentError(409, `/org/${site.slug}/ is ${site.status.replace('_', ' ')}: only a submitted version (or a suspended site) can be approved.`, 'NOT_PENDING');
    }
    if (['reject', 'request_changes', 'suspend'].includes(args.action) && String(args.note || '').trim().length < 3) {
      throw new AgentError(400, 'Add a note for the student explaining why.', 'NOTE_REQUIRED');
    }
    const student = await User.findById(site.studentId).select('name email').lean();
    return {
      confirm: args.action === 'suspend',
      title: `${DECISION[args.action]} /org/${site.slug}/`,
      summary: `Student: ${student ? `${student.name} <${student.email}>` : 'unknown'}\nStatus now: ${site.status}${args.note ? `\nNote: ${args.note}` : ''}`,
      risk: args.action === 'suspend' ? 'Takes the published site offline.' : '',
      targetType: 'student_site',
      targetId: String(site._id),
    };
  },
  async run({ actor, app }, args) {
    const site = await loadSite(args.site);
    let versionId = args.versionId;
    if (args.action === 'approve' && !versionId) {
      versionId = String(site.status === 'suspended' ? site.publishedVersionId || site.submittedVersionId : site.submittedVersionId);
    }
    const body = { action: args.action, note: args.note || '', ...(versionId ? { versionId } : {}) };
    const data = unwrap(await invokeController(siteModeration.decide, { actor, app, params: { siteId: String(site._id) }, body }), 'The decision could not be saved.');
    return { targetId: String(site._id), result: { site: `/org/${site.slug}/`, status: data.site?.status || null, live: data.site?.isLive ?? null } };
  },
};

/* ---------- university structure (what a student account needs first) ---------- */

const academic = require('../../controllers/academicController');

function lazyModel(name) {
  return require(`../../models/${name}`);
}

/** Finds a faculty or department by code or name; null when there is none (so it can be created). */
async function findByCodeOrName(Model, code, name) {
  const terms = [code, name].filter(Boolean).map((v) => new RegExp(`^${escapeRegex(String(v).trim())}$`, 'i'));
  if (!terms.length) return null;
  return Model.findOne({ $or: terms.flatMap((rx) => [{ code: rx }, { name: rx }]) }).select('_id code name').lean();
}

/** Works out which faculty / department / program to create, or the exact reason it cannot. */
async function structurePlan(actor, args) {
  const AcademicFaculty = lazyModel('AcademicFaculty');
  const existingProgram = await DegreeProgram.findOne({ code: new RegExp(`^${escapeRegex(args.code)}$`, 'i') }).select('code name').lean();
  if (existingProgram) throw new AgentError(409, `The program ${existingProgram.code} ${existingProgram.name} already exists.`, 'PROGRAM_EXISTS');
  const department = await findByCodeOrName(Department, args.departmentCode, args.departmentName);
  let faculty = null;
  if (!department) {
    if (!args.departmentCode || !args.departmentName) {
      const all = await Department.find({}).select('code name').limit(15).lean();
      throw new AgentError(400, all.length
        ? `Which department is it in? Departments: ${all.map((d) => `${d.code} ${d.name}`).join(', ')}; or give departmentCode and departmentName for a new one.`
        : 'There are no departments yet: give departmentCode and departmentName (for example CS, "Computer Science") to create one.', 'DEPARTMENT_REQUIRED');
    }
    if (!can(actor, 'admin.departments.create')) throw new AgentError(403, 'Creating a department needs the Departments — Create permission.', 'MISSING_PERMISSION');
    faculty = await findByCodeOrName(AcademicFaculty, args.facultyCode, args.facultyName);
    if (!faculty) {
      if (!args.facultyCode || !args.facultyName) {
        const all = await AcademicFaculty.find({}).select('code name').limit(15).lean();
        throw new AgentError(400, all.length
          ? `Which faculty is the new department in? Faculties: ${all.map((f) => `${f.code} ${f.name}`).join(', ')}; or give facultyCode and facultyName for a new one.`
          : 'There are no faculties yet: give facultyCode and facultyName (for example FOC, "Faculty of Computing") to create one.', 'FACULTY_REQUIRED');
      }
      if (!can(actor, 'admin.faculties.create')) throw new AgentError(403, 'Creating a faculty needs the Faculties — Create permission.', 'MISSING_PERMISSION');
    }
  }
  return { department, faculty };
}

const createDegreeProgram = {
  async assess({ actor }, args) {
    const { department, faculty } = await structurePlan(actor, args);
    const lines = [];
    if (!department && !faculty) lines.push(`New faculty: ${args.facultyCode.toUpperCase()} ${args.facultyName}`);
    if (!department) lines.push(`New department: ${args.departmentCode.toUpperCase()} ${args.departmentName}${faculty ? ` (in ${faculty.code} ${faculty.name})` : ''}`);
    lines.push(`New degree program: ${args.code.toUpperCase()} ${args.name}${department ? ` (in ${department.code} ${department.name})` : ''}`);
    lines.push(`${args.degreeLevel || 'BS'} · ${args.durationYears || 4} years · ${args.totalSemesters || 8} semesters`);
    return {
      confirm: true,
      title: `Create degree program ${args.code.toUpperCase()}`,
      summary: lines.join('\n'),
      risk: 'Adds to the university structure that every admin and student sees.',
      targetType: 'degree_program',
      targetId: '',
    };
  },
  async run({ actor, app }, args) {
    let { department, faculty } = await structurePlan(actor, args);
    const created = [];
    if (!department) {
      if (!faculty) {
        const { item } = unwrap(await invokeController(academic.createFaculty, { actor, app, body: { code: args.facultyCode, name: args.facultyName } }), 'The faculty could not be created.');
        faculty = item;
        created.push(`faculty ${item.code}`);
      }
      const { item } = unwrap(await invokeController(academic.createDepartment, { actor, app, body: { code: args.departmentCode, name: args.departmentName, facultyId: String(faculty._id) } }), 'The department could not be created.');
      department = item;
      created.push(`department ${item.code}`);
    }
    const { item } = unwrap(await invokeController(academic.createProgram, {
      actor, app,
      body: {
        code: args.code, name: args.name, departmentId: String(department._id), degreeLevel: args.degreeLevel || 'BS',
        durationYears: args.durationYears || 4, totalSemesters: args.totalSemesters || 8,
      },
    }), 'The degree program could not be created.');
    created.push(`program ${item.code}`);
    return { targetId: String(item._id), result: { program: { id: String(item._id), code: item.code, name: item.name }, created } };
  },
};

const createAcademicTerm = {
  async assess(ctx, args) {
    const AcademicSession = lazyModel('AcademicSession');
    const existing = await AcademicSession.findOne({ season: args.season, year: args.year }).select('name status').lean();
    if (existing) throw new AgentError(409, `${existing.name} already exists (${existing.status}).`, 'TERM_EXISTS');
    return {
      confirm: true,
      title: `Create the ${args.season} ${args.year} term`,
      summary: `Status: ${args.status || 'Upcoming'}${args.startDate ? `\nStarts: ${args.startDate}` : ''}${args.endDate ? `\nEnds: ${args.endDate}` : ''}\nNew students are admitted into the active term, or the next upcoming one.`,
      risk: 'Adds a term for the whole university.',
      targetType: 'academic_term',
      targetId: '',
    };
  },
  async run({ actor, app }, args) {
    const body = { season: args.season, year: args.year, status: args.status || 'Upcoming', ...(args.startDate ? { startDate: args.startDate } : {}), ...(args.endDate ? { endDate: args.endDate } : {}) };
    const { item } = unwrap(await invokeController(academic.createSession, { actor, app, body }), 'The term could not be created.');
    return { targetId: String(item._id), result: { term: { id: String(item._id), name: item.name, status: item.status, starts: item.startDate, ends: item.endDate } } };
  },
};

/* ---------- university calendar ---------- */

const CalendarEvent = require('../../models/CalendarEvent');
const calendarController = require('../../controllers/calendarController');

const dayOf = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * The event to change or delete: by eventId, or by its current title (and date). The assistant often only knows the
 * title, because earlier tool results are not kept in the chat history.
 */
async function findEvent(args) {
  if (args.eventId) {
    const event = await CalendarEvent.findById(args.eventId).select('title startDate audience').lean();
    if (!event) throw new AgentError(404, 'No calendar event has that id.', 'NOT_FOUND');
    return event;
  }
  const name = args.operation === 'update' ? args.currentTitle : (args.currentTitle || args.title);
  if (!name) throw new AgentError(400, args.operation === 'update' ? 'Give the eventId, or currentTitle (the event\'s title now).' : 'Give the eventId or the event\'s title.', 'VALIDATION_ERROR');
  const filter = { title: new RegExp(`^${escapeRegex(name.trim())}$`, 'i') };
  const on = args.operation === 'update' ? args.currentDate : (args.currentDate || args.startDate);
  if (on) {
    const start = new Date(`${on}T00:00:00.000Z`);
    filter.startDate = T({ $gte: start, $lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) });
  }
  let matches = await CalendarEvent.find(filter).select('title startDate audience').sort({ startDate: 1 }).limit(6).lean();
  if (!matches.length) {
    const similar = await CalendarEvent.find({ title: new RegExp(escapeRegex(name.trim().split(/\s+/)[0] || name), 'i') }).select('title startDate').limit(5).lean();
    throw new AgentError(404, `No calendar event is called "${name}"${on ? ` on ${on}` : ''}.${similar.length ? ` Similar: ${similar.map((e) => `${e.title} (${dayOf(e.startDate)}, id ${e._id})`).join('; ')}.` : ''}`, 'NOT_FOUND');
  }
  if (matches.length > 1) {
    throw new AgentError(409, `${matches.length} events are called "${name}": ${matches.map((e) => `${dayOf(e.startDate)} for ${e.audience} (id ${e._id})`).join('; ')}. Give the eventId or the date.`, 'AMBIGUOUS');
  }
  [matches] = matches;
  return matches;
}

const manageCalendarEvent = {
  async assess(ctx, args) {
    if (args.operation === 'create' && (!args.title || !args.startDate)) {
      throw new AgentError(400, 'A new event needs a title and a startDate (YYYY-MM-DD).', 'VALIDATION_ERROR');
    }
    const existing = args.operation === 'create' ? null : await findEvent(args);
    const title = args.title || existing?.title;
    const risks = [];
    if (args.operation === 'delete') risks.push('Removes the event from everyone\'s calendar.');
    if (args.notify) risks.push(`Sends a notification to everyone in "${args.audience || existing?.audience || 'All'}".`);
    return {
      confirm: risks.length > 0,
      title: `${{ create: 'Add', update: 'Change', delete: 'Delete' }[args.operation]} calendar event: ${title}`,
      summary: [
        args.startDate ? `When: ${args.startDate}${args.endDate && args.endDate !== args.startDate ? ` to ${args.endDate}` : ''}${args.startTime ? ` ${args.startTime}${args.endTime ? `–${args.endTime}` : ''}` : ''}` : '',
        args.type ? `Type: ${args.type}` : '', args.audience ? `For: ${args.audience}` : '', args.location ? `Where: ${args.location}` : '',
        args.description ? `Details: ${clip(args.description, 400)}` : '',
      ].filter(Boolean).join('\n'),
      risk: risks.join(' '),
      targetType: 'calendar_event',
      targetId: existing ? String(existing._id) : '',
    };
  },
  async run({ actor, app }, args) {
    // currentTitle / currentDate only find the event; they are not saved on it.
    const { operation, currentTitle, currentDate, eventId: givenId, ...fields } = args;
    const eventId = operation === 'create' ? undefined : String((await findEvent(args))._id);
    if (operation === 'delete') {
      unwrap(await invokeController(calendarController.deleteEvent, { actor, app, params: { id: eventId } }), 'The event could not be deleted.');
      return { targetId: eventId, result: { deleted: eventId } };
    }
    const body = { ...fields, ...(operation === 'create' && !fields.endDate ? { endDate: fields.startDate } : {}) };
    const handler = operation === 'create' ? calendarController.createEvent : calendarController.updateEvent;
    const data = unwrap(await invokeController(handler, { actor, app, params: eventId ? { id: eventId } : {}, body }), 'The event could not be saved.');
    const item = data.item || {};
    return { targetId: String(item.id || item._id || eventId || ''), result: { event: item, notified: data.notified ?? 0 } };
  },
};

/* ---------- connected apps ---------- */

const runComposio = {
  async assess(ctx, args) {
    const entry = COMPOSIO_ACTIONS[args.action];
    if (!entry || entry.toolkit !== args.toolkit) {
      const allowed = Object.entries(COMPOSIO_ACTIONS).filter(([, a]) => a.toolkit === args.toolkit).map(([slug]) => slug);
      throw new AgentError(400, `That action is not allowed for ${TOOLKITS[args.toolkit] || args.toolkit}. Allowed: ${allowed.join(', ') || 'none'}.`, 'ACTION_NOT_ALLOWED');
    }
    return {
      confirm: entry.kind === 'write',
      title: `${TOOLKITS[args.toolkit]}: ${entry.label}`,
      summary: `Action: ${args.action}\nInput: ${clip(JSON.stringify(args.arguments || {}), 1200)}`,
      risk: entry.kind === 'write' ? `Changes data in your connected ${TOOLKITS[args.toolkit]}.` : '',
      targetType: 'connected_app',
      targetId: args.toolkit,
    };
  },
  async run({ actor }, args) {
    const data = await runComposioAction(actor, args);
    return { targetId: args.toolkit, result: data };
  },
};

module.exports = {
  create_user_account: createUserAccount,
  update_user_account: updateUserAccount,
  delete_user_account: deleteUserAccount,
  update_quiz_or_grade: updateQuizOrGrade,
  manage_schedule: manageSchedule,
  send_email: sendEmailAction,
  decide_student_site: decideStudentSite,
  manage_calendar_event: manageCalendarEvent,
  create_degree_program: createDegreeProgram,
  create_academic_term: createAcademicTerm,
  run_composio_action: runComposio,
};
