const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const Course = require('../models/Course');

function randomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function haversineDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function openAttendance(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });

    const { durationMinutes = 15, geoFence } = req.body;
    const now = new Date();
    const attendance = await Attendance.create({
      courseId: course._id,
      date: now,
      sessionCode: randomCode(),
      sessionOpenedAt: now,
      sessionExpiresAt: new Date(now.getTime() + durationMinutes * 60000),
      // Only known geofence fields (validated in the route); never the raw body object.
      geoFence: geoFence?.enabled
        ? { enabled: true, centerLat: geoFence.centerLat, centerLng: geoFence.centerLng, radiusMeters: geoFence.radiusMeters }
        : { enabled: false },
    });
    res.status(201).json({ attendance });
  } catch (err) { next(err); }
}

// Student: the open session for a course they're enrolled in. Never returns the session code.
async function getActiveSession(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.courseId)) return res.status(400).json({ error: 'Invalid course id' });
    const enrolled = await Course.exists({ _id: req.params.courseId, enrolledStudents: req.user.sub });
    if (!enrolled) return res.status(403).json({ error: 'You are not enrolled in this course' });

    const session = await Attendance.findOne({ courseId: req.params.courseId, sessionExpiresAt: mongoose.trusted({ $gt: new Date() }) })
      .sort({ sessionOpenedAt: -1 })
      .select('_id sessionExpiresAt geoFence.enabled');
    if (!session) return res.status(404).json({ error: 'No open attendance session' });
    res.json({
      session: { _id: session._id, sessionExpiresAt: session.sessionExpiresAt, geoFenceEnabled: !!session.geoFence?.enabled },
    });
  } catch (err) { next(err); }
}

async function checkIn(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Session not found' });
    const attendance = await Attendance.findById(req.params.id);
    if (!attendance) return res.status(404).json({ error: 'Session not found' });

    const enrolled = await Course.exists({ _id: attendance.courseId, enrolledStudents: req.user.sub });
    if (!enrolled) return res.status(403).json({ error: 'You are not enrolled in this course' });

    const { sessionCode, lat, lng } = req.body;
    if (attendance.sessionCode !== sessionCode) return res.status(400).json({ error: 'Wrong code' });
    if (new Date() > attendance.sessionExpiresAt) return res.status(400).json({ error: 'Session expired' });

    if (attendance.geoFence?.enabled) {
      if (lat == null || lng == null) return res.status(400).json({ error: 'Location required' });
      const dist = haversineDistance(attendance.geoFence.centerLat, attendance.geoFence.centerLng, lat, lng);
      if (dist > attendance.geoFence.radiusMeters) return res.status(400).json({ error: 'Outside allowed location' });
    }

    const alreadyIn = attendance.presentStudents.some(s => s.studentId.toString() === req.user.sub);
    if (!alreadyIn) {
      attendance.presentStudents.push({ studentId: req.user.sub, checkedInAt: new Date() });
      await attendance.save();

      const io = req.app.get('io');
      if (io) {
        io.to(`attendance:${attendance._id}`).emit('checkin-update', {
          totalCheckedIn: attendance.presentStudents.length,
          latestStudentId: req.user.sub,
        });
      }
    }
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function getAttendanceRecords(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    const records = await Attendance.find({ courseId: req.params.courseId }).sort({ date: -1 });
    res.json({ records });
  } catch (err) { next(err); }
}

module.exports = { openAttendance, getActiveSession, checkIn, getAttendanceRecords };
