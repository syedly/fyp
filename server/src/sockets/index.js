const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Quiz = require('../models/Quiz');
const { monitorRoom, canManage } = require('../services/quizAccess');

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
    // Live monitor (student names and scores): only the quiz creator or the course owner may join.
    socket.on('join-quiz-monitor', async (quizId, ack) => {
      try {
        const quiz = mongoose.isValidObjectId(quizId) ? await Quiz.findById(quizId).select('creatorId courseId') : null;
        const allowed = !!quiz && (await canManage(quiz, socket.user.sub));
        if (allowed) socket.join(monitorRoom(quizId));
        if (typeof ack === 'function') ack({ ok: allowed });
      } catch {
        if (typeof ack === 'function') ack({ ok: false });
      }
    });
  });

  return io;
}

module.exports = initSockets;
