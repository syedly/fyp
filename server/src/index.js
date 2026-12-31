const http = require('http');
const app = require('./app');
const connectDB = require('./config/db');
const { activeProvider } = require('./services/mediaStorage');
const { findSender, isEmailConfigured } = require('./services/email');
const initSockets = require('./sockets');
const { startScheduleRunner } = require('./services/scheduleRunner');

const PORT = process.env.PORT || 5000;
// Connected here rather than in app.js, so tests can load the app without a database.
app.set('dbReady', connectDB());
console.log(`Media storage: ${activeProvider() === 'cloudinary' ? 'Cloudinary (local fallback)' : 'local uploads folder'}`);
const server = http.createServer(app);

const io = initSockets(server);
app.set('io', io);

if (process.env.SCHEDULES_ENABLED === 'true') {
  app.get('dbReady').then(startScheduleRunner).catch((error) => {
    console.error('Schedule runner could not start:', error.message);
  });
}

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));

// Email: with a Brevo key but no BREVO_SENDER, ask Brevo for the verified sender.
findSender().then(() => console.log(`Email: ${isEmailConfigured() ? 'on' : 'off'}`));

// Ended Fall/Spring sessions move their students to the next semester (checked hourly).
if (process.env.NODE_ENV !== 'test') require('./services/sessionRollover').startScheduler(app);

// Make sure every active teacher assignment is also on its offering (students and teachers read it from there).
if (process.env.NODE_ENV !== 'test') {
  require('./services/teacherAcademics').reconcileAssignments()
    .then((n) => { if (n) console.log(`Repaired ${n} teacher assignment(s) on their offerings`); })
    .catch((e) => console.error('Assignment repair skipped:', e.message));
}
