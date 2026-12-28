// The student-site HTML packages (htmlparser2, domutils, domhandler, dom-serializer, and sanitize-html's own
// htmlparser2) ship only as ES modules; this CommonJS server loads them with require(), which Node does by default
// from 20.19, 22.12 and every release from 23 on (24.x, 26.x, ...; see "engines" in package.json). Their older
// CommonJS versions have known XSS and DoS bugs, so stop here with a clear message on an older Node instead of
// crashing later with ERR_REQUIRE_ESM. The check uses the version number only, so newer Node releases always pass.
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const nodeLoadsEsmWithRequire = nodeMajor >= 23
  || (nodeMajor === 22 && nodeMinor >= 12)
  || (nodeMajor === 20 && nodeMinor >= 19);
if (!nodeLoadsEsmWithRequire) {
  throw new Error(
    `Feham's server needs Node.js 20.19+, 22.12+, or 23 and later (24.x, 26.x, ...): it loads ES-module packages with require(); this is Node ${process.version}. `
    + 'On Vercel set Project Settings → Build and Deployment → Node.js Version to 22.x, 24.x or newer and redeploy.',
  );
}

require('dotenv').config();
const mongoose = require('mongoose');
// Wraps any user-supplied { $operator } object in a query filter as a literal value (NoSQL injection guard).
// Our own operator filters are marked with mongoose.trusted().
mongoose.set('sanitizeFilter', true);
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const errorHandler = require('./middleware/errorHandler');
const { GENERATED_DIR, WORKSPACE_DIR, publicUploads } = require('./services/uploadStorage');
const { auditTrail } = require('./middleware/audit');

const authRoutes = require('./routes/auth');
const courseRoutes = require('./routes/courses');
const lectureRoutes = require('./routes/lectures');
const attendanceRoutes = require('./routes/attendance');
const quizRoutes = require('./routes/quizzes');
const gradebookRoutes = require('./routes/gradebook');

// AI assistant stack
const aiRoutes = require('./routes/ai');
const skillRoutes = require('./routes/skills');
const scheduleRoutes = require('./routes/schedules');
const mediaRoutes = require('./routes/media');
const artifactRoutes = require('./routes/artifacts');
const subAgentRoutes = require('./routes/subagents');

// University Management System (UMS) stack
const teacherRoutes = require('./routes/teacher');
const adminRoutes = require('./routes/admin');
const publicSites = require('./routes/publicSites');
const siteStudio = require('./routes/siteStudio');
const academicRoutes = require('./routes/academic');
const auditRoutes = require('./routes/audit');
const courseworkRoutes = require('./routes/coursework');
const settingsRoutes = require('./routes/settings');
const examRoutes = require('./routes/exams');
const communicationRoutes = require('./routes/communication');
const admissionRoutes = require('./routes/admissions');
const reportRoutes = require('./routes/reports');
const dashboardRoutes = require('./routes/dashboard');
const timetableRoutes = require('./routes/timetable');
const makeupRoutes = require('./routes/makeup');
const syllabusRoutes = require('./routes/syllabus');
const classAttendanceRoutes = require('./routes/classAttendance');

const app = express();

// One-time move of the old System Settings event list into the University Calendar (no-op once done).
// connectDB() is called from index.js; this listener fires once that connection opens.
mongoose.connection.once('open', () => {
  require('./services/calendarImport')
    .importSettingsCalendar()
    .catch((e) => console.error('Calendar import failed:', e.message));
});

app.disable('x-powered-by');
app.use(helmet({
  // Allow the React client to embed YouTube lectures in iframes.
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      frameSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com'],
      childSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com'],
    },
  },
}));
// AI Site Studio public hosting: org.<slug>.<base> / <slug>.org.<base> hosts (only with STUDENT_SITES_BASE_DOMAIN)
// are answered here before anything else, and /org/<slug> serves approved sites. Both set their own strict CSP.
app.use(publicSites.siteHostMiddleware);
app.use(publicSites);

app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(cookieParser());

app.use(express.json({ limit: '1mb' }));
app.use('/uploads/generated', publicUploads(GENERATED_DIR));
app.use('/uploads/workspace', publicUploads(WORKSPACE_DIR));

// Who / what / when / IP for every authenticated create, update and delete (see middleware/audit.js).
app.use(auditTrail);

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/courses', lectureRoutes);
app.use('/api/courses', attendanceRoutes);
app.use('/api/lectures', lectureRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/gradebook', gradebookRoutes);
app.use('/api/courses', gradebookRoutes);

// AI assistant stack
app.use('/api/ai', aiRoutes);
// UMS AI features (policy, usage, teacher assistant drafts, My Reports), restored after the merge.
app.use('/api/ai', require('./routes/aiFeatures'));
app.use('/api/skills', skillRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/artifacts', artifactRoutes);
app.use('/api/subagents', subAgentRoutes);
app.use('/api/chat-threads', subAgentRoutes.threadRouter);

// University Management System (UMS) stack
app.use('/api/teacher', teacherRoutes);
app.use('/api/site-studio', siteStudio.studioRouter);
app.use('/api/admin/student-sites', siteStudio.adminRouter);
app.use('/api/blog', require('./routes/blog'));
app.use('/api/admin-agent', require('./routes/adminAgent'));
app.use('/api/admin', adminRoutes);
app.use('/api/academic', academicRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/admissions', admissionRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/calendar', require('./routes/calendar'));
app.use('/api/exam-schedules', require('./routes/examSchedules'));
app.use('/api/improvements', require('./routes/improvements'));
app.use('/api/teacher-assignments', require('./routes/teacherAssignments'));
app.use('/api/merged-classes', require('./routes/mergedClasses'));
app.use('/api/makeup', makeupRoutes);
app.use('/api/syllabus', syllabusRoutes);
app.use('/api/class-attendance', classAttendanceRoutes);
app.use('/api/teacher-attendance', require('./routes/teacherAttendance'));
app.use('/api/records', require('./routes/records'));
app.use('/api', courseworkRoutes);
app.use('/api', communicationRoutes);

app.use(errorHandler);

module.exports = app;
