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

const authRoutes = require('./routes/auth');
const courseRoutes = require('./routes/courses');
const lectureRoutes = require('./routes/lectures');
const attendanceRoutes = require('./routes/attendance');
const quizRoutes = require('./routes/quizzes');
const gradebookRoutes = require('./routes/gradebook');
const marketplaceRoutes = require('./routes/marketplace');
const paymentRoutes = require('./routes/payments');
const leaderboardRoutes = require('./routes/leaderboard');
const assignmentRoutes = require('./routes/assignments');
const aiRoutes = require('./routes/ai');
const skillRoutes = require('./routes/skills');
const scheduleRoutes = require('./routes/schedules');
const mediaRoutes = require('./routes/media');
const artifactRoutes = require('./routes/artifacts');
const subAgentRoutes = require('./routes/subagents');

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(cookieParser());

// Raw body for Stripe webhook must come before express.json()
app.use('/api/payments/webhook', express.raw({ type: 'application/json', limit: '1mb' }));

app.use(express.json({ limit: '1mb' }));
app.use('/uploads/generated', publicUploads(GENERATED_DIR));
app.use('/uploads/workspace', publicUploads(WORKSPACE_DIR));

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
app.use('/api/marketplace', marketplaceRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api', assignmentRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/skills', skillRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/artifacts', artifactRoutes);
app.use('/api/subagents', subAgentRoutes);
app.use('/api/chat-threads', subAgentRoutes.threadRouter);

app.use(errorHandler);

module.exports = app;
