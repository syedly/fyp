const http = require('http');
const app = require('./app');
const connectDB = require('./config/db');
const { activeProvider } = require('./services/mediaStorage');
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
