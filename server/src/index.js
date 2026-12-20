const http = require('http');
const app = require('./app');
const initSockets = require('./sockets');
const { startScheduleRunner } = require('./services/scheduleRunner');

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);

const io = initSockets(server);
app.set('io', io);

if (process.env.SCHEDULES_ENABLED === 'true') {
  app.get('dbReady').then(startScheduleRunner).catch((error) => {
    console.error('Schedule runner could not start:', error.message);
  });
}

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
