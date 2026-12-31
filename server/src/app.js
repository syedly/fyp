require('./config/env');
const mongoose = require('mongoose');
// Wraps any user-supplied { $operator } object in a query filter as a literal value (NoSQL injection guard).
// Our own operator filters are marked with mongoose.trusted().
mongoose.set('sanitizeFilter', true);
// Must load before any model: registers the write hooks that keep the response cache fresh.
const { clearOnWrite } = require('./services/responseCache');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const errorHandler = require('./middleware/errorHandler');
const { GENERATED_DIR, WORKSPACE_DIR, PROFILES_DIR, publicUploads } = require('./services/uploadStorage');
const { auditTrail } = require('./middleware/audit');
const { visitorIp } = require('./middleware/visitorIp');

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
// connectDB() is called from index.js (on Vercel: connectForServerless() below); this fires once the connection opens.
mongoose.connection.once('open', () => {
  require('./services/calendarImport')
    .importSettingsCalendar()
    .catch((e) => console.error('Calendar import failed:', e.message));
});

app.disable('x-powered-by');
// Behind a host's proxy the visitor's address is in X-Forwarded-For. TRUST_PROXY = how many proxies are in front, so
// rate limits and the audit log see each visitor and not the proxy. Unset (local): the header is ignored.
const proxies = Number(process.env.TRUST_PROXY);
if (Number.isInteger(proxies) && proxies > 0) app.set('trust proxy', proxies);
app.use(visitorIp); // the visitor behind the website's own host (PROXY_SECRET)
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
// Vercel loads this file directly (src/index.js, which calls connectDB(), never runs there), so connect here: start
// as soon as the function loads, and let each request wait for the connection, so routes never hit the 10-second
// "buffering timed out" error. /api/health answers without the database. Locally and in tests nothing changes.
if (process.env.VERCEL) {
  const { connectForServerless } = require('./config/db');
  app.set('dbReady', connectForServerless().catch(() => {})); // the error is logged; a request tries again
  app.use((req, res, next) => {
    if (req.path === '/api/health') return next();
    return connectForServerless().then(() => next(), () => res.status(503).json({
      error: 'The database is not reachable right now. Please try again in a moment.',
      code: 'DB_UNAVAILABLE',
    }));
  });
}

// AI Site Studio public hosting: org.<slug>.<base> / <slug>.org.<base> hosts (only with STUDENT_SITES_BASE_DOMAIN)
// are answered here before anything else, and /org/<slug> serves approved sites. Both set their own strict CSP.
app.use(publicSites.siteHostMiddleware);
app.use(publicSites);

// The client is on another origin, so every request with a token is preceded by a CORS preflight (OPTIONS): one
// more round trip each. Browsers may reuse a preflight answer for maxAge seconds (Chrome caps it at 2 hours).
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true, maxAge: 7200, exposedHeaders: ['Content-Disposition'] })); // so downloads keep the server's file name
app.use(cookieParser());

app.use(express.json({ limit: '1mb' }));
app.use(clearOnWrite);
app.use('/uploads/generated', publicUploads(GENERATED_DIR));
app.use('/uploads/workspace', publicUploads(WORKSPACE_DIR));
app.use('/uploads/profiles', publicUploads(PROFILES_DIR));

// Who / what / when / IP for every authenticated create, update and delete (see middleware/audit.js).
app.use(auditTrail);

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
// For the host's health check: 200 only when the database answers, so a deploy that cannot reach it never goes live.
app.get('/api/health/ready', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) throw new Error('not connected');
    await mongoose.connection.db.admin().ping({ maxTimeMS: 4000 });
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'starting', database: 'not connected' });
  }
});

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
app.use('/api/timetable-feed', require('./routes/timetableFeed'));
app.use('/api/preferences', require('./routes/preferences'));
app.use('/api/photos', require('./routes/photos'));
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
app.use('/api/watch', require('./routes/academicWatch'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/gpa', require('./routes/gpa'));
app.use('/api/admin-ai', require('./routes/adminAi'));
app.use('/api', courseworkRoutes);
app.use('/api', communicationRoutes);

app.use(errorHandler);

module.exports = app;
