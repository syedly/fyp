const { Server } = require('socket.io');
const mongoose = require('mongoose');
const Quiz = require('../models/Quiz');
const Attendance = require('../models/Attendance');
const Course = require('../models/Course');
const User = require('../models/User');
const { verifyAccessToken, sessionEnded } = require('../middleware/auth');

const userRoom = (id) => `user:${id}`;
const { monitorRoom, canManage, quizAccess, loadAccessUser } = require('../services/quizAccess');

// Runs a room-join check; joins only when it passes and answers the optional ack with { ok }.
function guardedJoin(socket, event, check) {
  socket.on(event, async (id, ack) => {
    let ok = false;
    try {
      const room = mongoose.isValidObjectId(id) ? await check(String(id)) : null;
      if (room) {
        socket.join(room);
        ok = true;
      }
    } catch (err) {
      console.error(`socket ${event} check failed:`, err.message);
    }
    if (typeof ack === 'function') ack({ ok });
  });
}

function initSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL, credentials: true },
  });

  io.use(async (socket, next) => {
    try {
      socket.user = verifyAccessToken(socket.handshake.auth?.token); // refresh tokens are rejected
      const user = await User.findById(socket.user.sub).select('status role +endedSessions').lean();
      if (!user || user.role !== socket.user.role || (user.status && user.status !== 'Active') || sessionEnded(socket.user, user)) {
        return next(new Error('unauthorized'));
      }
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const uid = socket.user.sub;
    // Personal room: notifications later, and disconnectUser() when an account is deactivated.
    socket.join(userRoom(uid));

    // Quiz room (quiz-ended): creator, course owner, enrolled students (teacher-led) or invited emails (peer-to-peer).
    guardedJoin(socket, 'join-quiz-room', async (quizId) => {
      const [quiz, user] = await Promise.all([Quiz.findById(quizId).select('creatorId courseId mode sharedWithEmails'), loadAccessUser(uid)]);
      if (!quiz || !user) return null;
      return (await quizAccess(quiz, user)).allowed ? `quiz:${quizId}` : null;
    });

    // Live monitor (student names and scores): only the quiz creator or the course owner.
    guardedJoin(socket, 'join-quiz-monitor', async (quizId) => {
      const quiz = await Quiz.findById(quizId).select('creatorId courseId');
      return quiz && (await canManage(quiz, uid)) ? monitorRoom(quizId) : null;
    });

    // Attendance tracker: only the teacher who owns the session's course.
    guardedJoin(socket, 'join-attendance-room', async (attendanceId) => {
      const session = await Attendance.findById(attendanceId).select('courseId');
      if (!session) return null;
      return (await Course.exists({ _id: session.courseId, teacherId: uid })) ? `attendance:${attendanceId}` : null;
    });
  });

  return io;
}

/** Drops every live socket of a user (used when an account is deactivated or its sessions are revoked). */
function disconnectUser(io, userId) {
  if (!io || !userId) return;
  io.in(userRoom(String(userId))).disconnectSockets(true);
}

module.exports = initSockets;
module.exports.disconnectUser = disconnectUser;
module.exports.userRoom = userRoom;
