const TimetableSlot = require('../models/TimetableSlot');
const LeaveRequest = require('../models/LeaveRequest');
const Course = require('../models/Course');
const Quiz = require('../models/Quiz');
const QuizSubmission = require('../models/QuizSubmission');
const FacultyMember = require('../models/FacultyMember');
const { syncAssignedCourses } = require('../services/facultyCourseSync');

async function submissionCounts(quizIds) {
  if (!quizIds.length) return new Map();
  const rows = await QuizSubmission.aggregate([
    { $match: { quizId: { $in: quizIds } } },
    { $group: { _id: '$quizId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.count]));
}

async function getTeacherProfile(req, res, next) {
  try {
    const teacherId = req.user.sub;
    const faculty = await FacultyMember.findOne({ userId: teacherId }).lean();

    if (faculty?.academic?.courses?.length) {
      await syncAssignedCourses(teacherId, faculty.academic.courses);
    }

    const courses = await Course.find({ teacherId })
      .populate('lectures')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      faculty: faculty
        ? {
            _id: faculty._id,
            photo: faculty.photo || '',
            displayName: faculty.displayName || '',
            facultyId: faculty.facultyId,
            employeeId: faculty.employeeId,
            status: faculty.status,
            designation: faculty.professional?.designation || '',
            department: faculty.professional?.department || '',
            facultyUnit: faculty.professional?.faculty || '',
            office: faculty.professional?.office || '',
            empType: faculty.professional?.empType || '',
            specialization:
              faculty.research?.specialization
              || faculty.professional?.specialization
              || '',
            assignedCourses: faculty.academic?.courses || [],
          }
        : null,
      courses,
    });
  } catch (err) {
    next(err);
  }
}

async function getDashboardExtras(req, res, next) {
  try {
    const teacherId = req.user.sub;
    const today = new Date().getDay();
    const [slots, leaves, courses, quizzes] = await Promise.all([
      TimetableSlot.find({ teacherId }).sort({ day: 1, time: 1 }).lean(),
      LeaveRequest.find({ teacherId }).sort({ createdAt: -1 }).limit(50).lean(),
      Course.find({ teacherId }).select('title enrolledStudents lectures').lean(),
      Quiz.find({ creatorId: teacherId })
        .select('title isLive questions createdAt courseId')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    const counts = await submissionCounts(quizzes.map((q) => q._id));
    const quizzesWithCounts = quizzes.map((q) => ({
      ...q,
      questionCount: q.questions?.length || 0,
      submissionCount: counts.get(q._id.toString()) || 0,
      questions: undefined,
    }));

    const todaySlots = slots.filter((s) => s.day === today);
    const pendingLeaves = leaves.filter((l) => l.status === 'pending').length;
    const students = courses.reduce((n, c) => n + (c.enrolledStudents?.length || 0), 0);
    const submissions = quizzesWithCounts.reduce((n, q) => n + (q.submissionCount || 0), 0);

    // Calendar marks: days in current month that have timetable slots matching weekday
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daySet = new Set(slots.map((s) => s.day));
    const markedDays = [];
    for (let d = 1; d <= daysInMonth; d += 1) {
      if (daySet.has(new Date(year, month, d).getDay())) markedDays.push(d);
    }

    res.json({
      timetable: slots,
      todaySchedule: todaySlots,
      leaves,
      pendingLeaves,
      markedDays,
      stats: {
        courses: courses.length,
        students,
        quizzes: quizzesWithCounts.length,
        submissions,
        live: quizzesWithCounts.filter((q) => q.isLive).length,
        todayClasses: todaySlots.length,
      },
      quizzes: quizzesWithCounts,
    });
  } catch (err) {
    next(err);
  }
}

async function listTimetable(req, res, next) {
  try {
    const slots = await TimetableSlot.find({ teacherId: req.user.sub }).sort({ day: 1, time: 1 }).lean();
    res.json({ slots });
  } catch (err) {
    next(err);
  }
}

async function createTimetableSlot(req, res, next) {
  try {
    const { courseId, title, time, room, day } = req.body;
    let resolvedTitle = title;
    let resolvedCourseId = courseId || null;
    if (courseId) {
      const course = await Course.findOne({ _id: courseId, teacherId: req.user.sub }).select('title');
      if (!course) return res.status(404).json({ error: 'Course not found' });
      resolvedTitle = course.title;
      resolvedCourseId = course._id;
    }
    if (!resolvedTitle || !time || day === undefined || day === null) {
      return res.status(400).json({ error: 'title/time/day are required' });
    }
    const slot = await TimetableSlot.create({
      teacherId: req.user.sub,
      courseId: resolvedCourseId,
      title: resolvedTitle,
      time: String(time).trim(),
      room: (room || 'Classroom').trim(),
      day: Number(day),
    });
    res.status(201).json({ slot });
  } catch (err) {
    next(err);
  }
}

async function deleteTimetableSlot(req, res, next) {
  try {
    const slot = await TimetableSlot.findOneAndDelete({ _id: req.params.id, teacherId: req.user.sub });
    if (!slot) return res.status(404).json({ error: 'Slot not found' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

async function listLeaves(req, res, next) {
  try {
    const leaves = await LeaveRequest.find({ teacherId: req.user.sub }).sort({ createdAt: -1 }).lean();
    res.json({ leaves });
  } catch (err) {
    next(err);
  }
}

async function createLeave(req, res, next) {
  try {
    const { studentName, courseTitle, reason, from, to } = req.body;
    if (!studentName || !reason || !from || !to) {
      return res.status(400).json({ error: 'studentName, reason, from, and to are required' });
    }
    const leave = await LeaveRequest.create({
      teacherId: req.user.sub,
      studentName: String(studentName).trim(),
      courseTitle: (courseTitle || 'General').trim(),
      reason: String(reason).trim(),
      from,
      to,
      status: 'pending',
    });
    res.status(201).json({ leave });
  } catch (err) {
    next(err);
  }
}

async function updateLeaveStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'status must be pending, approved, or rejected' });
    }
    const leave = await LeaveRequest.findOneAndUpdate(
      { _id: req.params.id, teacherId: req.user.sub },
      { status },
      { returnDocument: 'after' },
    );
    if (!leave) return res.status(404).json({ error: 'Leave request not found' });
    res.json({ leave });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getTeacherProfile,
  getDashboardExtras,
  listTimetable,
  createTimetableSlot,
  deleteTimetableSlot,
  listLeaves,
  createLeave,
  updateLeaveStatus,
};
