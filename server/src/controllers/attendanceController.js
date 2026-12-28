const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const Course = require('../models/Course');
const User = require('../models/User');
const CourseOffering = require('../models/CourseOffering');
const { threshold, attendanceCounts, row } = require('../services/attendanceStats');
const ca = require('../services/classAttendance');
const { hasPermission } = require('../constants/permissions');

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
    if (!session) return res.json({ session: null }); // nothing open right now is a normal answer, not an error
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
      if (lat == null || lng == null) return res.status(400).json({ error: 'Location required', code: 'LOCATION_REQUIRED' });
      const dist = haversineDistance(attendance.geoFence.centerLat, attendance.geoFence.centerLng, lat, lng);
      if (dist > attendance.geoFence.radiusMeters) {
        return res.status(403).json({
          error: `You are about ${Math.round(dist)} m from the classroom; you must be within ${attendance.geoFence.radiusMeters} m to check in.`,
          code: 'OUTSIDE_GEOFENCE',
        });
      }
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
    const course = await Course.findById(req.params.courseId).select('teacherId enrolledStudents');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    const records = await Attendance.find({ courseId: course._id })
      .sort({ sessionOpenedAt: -1 })
      .populate('presentStudents.studentId', 'name email')
      .lean();
    const now = new Date();
    res.json({
      // enrolledCount is today's enrolment (we don't store who was enrolled at the time of each session).
      enrolledCount: course.enrolledStudents.length,
      records: records.map((r) => ({
        _id: r._id,
        sessionOpenedAt: r.sessionOpenedAt,
        sessionExpiresAt: r.sessionExpiresAt,
        isOpen: r.sessionExpiresAt > now,
        geoFence: { enabled: !!r.geoFence?.enabled, radiusMeters: r.geoFence?.radiusMeters ?? null },
        checkedInCount: r.presentStudents.length,
        checkedIn: r.presentStudents.map((p) => ({
          studentId: p.studentId?._id ?? null,
          name: p.studentId?.name || 'Deleted user',
          email: p.studentId?.email || '',
          checkedInAt: p.checkedInAt,
        })),
      })),
    });
  } catch (err) { next(err); }
}

// Course owner: every enrolled student's percentage with shortage flags. Enrolled student: only their own row.
async function getAttendanceSummary(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId).select('teacherId enrolledStudents title');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const isOwner = course.teacherId.toString() === req.user.sub;
    const isEnrolled = course.enrolledStudents.some((s) => s.toString() === req.user.sub);
    if (!isOwner && !isEnrolled) return res.status(403).json({ error: 'You do not have access to this course' });
    const [limit, counts] = await Promise.all([threshold(), attendanceCounts([course._id])]);
    const c = counts[String(course._id)];
    if (!isOwner) return res.json({ threshold: limit, totalSessions: c.held, me: row(c, req.user.sub, limit) });
    const students = await User.find({ _id: mongoose.trusted({ $in: course.enrolledStudents }) }).select('name email').sort({ name: 1 }).lean();
    const rows = students.map((st) => ({ _id: st._id, name: st.name, email: st.email, ...row(c, st._id, limit) }));
    res.json({ threshold: limit, totalSessions: c.held, students: rows, shortCount: rows.filter((r) => r.short).length });
  } catch (err) { next(err); }
}

// Student: attendance in each enrolled course, with shortage alerts.
async function myAttendance(req, res, next) {
  try {
    const courses = await Course.find({ enrolledStudents: req.user.sub }).select('title teacherId').populate('teacherId', 'name').lean();
    const [limit, counts] = await Promise.all([threshold(), attendanceCounts(courses.map((c) => c._id))]);
    const rows = courses.map((c) => ({ courseId: c._id, title: c.title, teacher: c.teacherId?.name || '', ...row(counts[String(c._id)], req.user.sub, limit) }));
    res.json({ threshold: limit, courses: rows, alerts: rows.filter((r) => r.short) });
  } catch (err) { next(err); }
}

// Admin report: students below the threshold in academic offerings (optionally one offering / semester), from the
// official attendance (registers, makeup classes, code check-ins) under the attendance policy. A Department
// Coordinator sees only their department.
async function shortageReport(req, res, next) {
  try {
    const q = { status: mongoose.trusted({ $nin: ['Cancelled', 'Archived'] }) };
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.offeringId) q._id = req.query.offeringId;
    let offerings = await CourseOffering.find(q).select('offeringId catalogCourseId teacherId programId')
      .populate('catalogCourseId', 'code title departmentId').populate('teacherId', 'name').populate('programId', 'departmentId').lean();
    const me = req.authUser;
    if (me?.adminType === 'DepartmentCoordinator' && !hasPermission(me, 'admin.reports.view', 'admin.attendance.view')) {
      const dep = String(me.departmentId || '');
      offerings = offerings.filter((o) => [o.catalogCourseId?.departmentId, o.programId?.departmentId].some((d) => d && String(d) === dep));
    }
    const [entries, p] = await Promise.all([ca.entriesFor(offerings.map((o) => o._id)), ca.policy()]);
    const per = ca.summarize(entries, (e) => `${e.offeringId}|${e.studentId}`);
    const shortRows = [...per.entries()].map(([k, c]) => [k, ca.withPercent(c, p)]).filter(([, r]) => r.short);
    const studentIds = [...new Set(shortRows.map(([k]) => k.split('|')[1]))];
    const studentsById = Object.fromEntries((await User.find({ _id: mongoose.trusted({ $in: studentIds }) }).select('name email registrationNo').lean()).map((u) => [String(u._id), u]));
    const byId = new Map(offerings.map((o) => [String(o._id), o]));
    const rows = shortRows.map(([k, r]) => {
      const [oid, sid] = k.split('|');
      const o = byId.get(oid);
      return {
        offeringId: o?.offeringId, offering: oid, course: `${o?.catalogCourseId?.code || ''} ${o?.catalogCourseId?.title || ''}`.trim(), teacher: o?.teacherId?.name || '',
        student: { _id: sid, name: studentsById[sid]?.name, email: studentsById[sid]?.email, registrationNo: studentsById[sid]?.registrationNo || '' }, ...r,
      };
    }).sort((a, b) => a.percent - b.percent);
    res.json({ threshold: p.threshold, policy: p, items: rows });
  } catch (err) { next(err); }
}

module.exports = { getAttendanceSummary, myAttendance, shortageReport, openAttendance, getActiveSession, checkIn, getAttendanceRecords };
