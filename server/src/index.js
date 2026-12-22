const http = require('http');
const app = require('./app');
const initSockets = require('./sockets');

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);

const io = initSockets(server);
app.set('io', io);

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));

// Ended Fall/Spring sessions move their students to the next semester (checked hourly).
if (process.env.NODE_ENV !== 'test') require('./services/sessionRollover').startScheduler(app);

// Make sure every active teacher assignment is also on its offering (students and teachers read it from there).
if (process.env.NODE_ENV !== 'test') {
  require('./services/teacherAcademics').reconcileAssignments()
    .then((n) => { if (n) console.log(`Repaired ${n} teacher assignment(s) on their offerings`); })
    .catch((e) => console.error('Assignment repair skipped:', e.message));
}
