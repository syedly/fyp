const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

function initSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL, credentials: true },
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('join-quiz-room', (quizId) => {
      socket.join(`quiz:${quizId}`);
    });
    socket.on('join-attendance-room', (attendanceId) => {
      socket.join(`attendance:${attendanceId}`);
    });
  });

  return io;
}

module.exports = initSockets;
