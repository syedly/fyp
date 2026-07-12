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
      geoFence: geoFence || { enabled: false },
    });
    res.status(201).json({ attendance });
  } catch (err) { next(err); }
}

async function checkIn(req, res, next) {
  try {
    const attendance = await Attendance.findById(req.params.id);
    if (!attendance) return res.status(404).json({ error: 'Session not found' });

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

module.exports = { openAttendance, checkIn, getAttendanceRecords };
