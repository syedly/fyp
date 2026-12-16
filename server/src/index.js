const http = require('http');
const app = require('./app');
const initSockets = require('./sockets');
const { startFeeReminders } = require('./controllers/feePlanController');

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);

const io = initSockets(server);
app.set('io', io);

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
// Daily fee reminders: installments due within 3 days or overdue (spec v2 Phase 12).
startFeeReminders(io);
