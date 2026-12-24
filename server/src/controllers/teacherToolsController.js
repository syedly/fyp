const mongoose = require('mongoose');
const ClassSchedule = require('../models/ClassSchedule');
const CourseOffering = require('../models/CourseOffering');
const MergedClass = require('../models/MergedClass');
const Course = require('../models/Course');
const Quiz = require('../models/Quiz');
const QuizSubmission = require('../models/QuizSubmission');
const FacultyMember = require('../models/FacultyMember');
const { syncAssignedCourses } = require('../services/facultyCourseSync');
const { clock } = require('../constants/timetable');

const t = mongoose.trusted;

/**
 * The teacher's weekly classes from the official timetable (ClassSchedule), in the slot shape the teacher screens use:
 * { _id, day, time, title, room, courseId }. A merged class meets once, on its host offering's slot.
 */
async function officialSlots(teacherId) {
  const own = await CourseOffering.find({ teacherId, status: t({ $in: ['Planned', 'Active'] }) }).distinct('_id');
  const merges = await MergedClass.find({ status: 'Active', $or: t([{ teacherIds: teacherId }, { courseOfferingIds: t({ $in: own }) }]) })
    .select('hostOfferingId lmsCourseId').lean();
  const combinedCourse = new Map(merges.map((m) => [String(m.hostOfferingId), m.lmsCourseId]));
  const ids = [...new Set([...own, ...merges.map((m) => m.hostOfferingId)].map(String))];
  const rows = await ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() })
    .populate({ path: 'offeringId', select: 'catalogCourseId lmsCourseId', populate: { path: 'catalogCourseId', select: 'code title' } })
    .populate('roomId', 'roomNumber').sort({ day: 1, startMin: 1 }).lean();
  return rows.filter((r) => r.offeringId).map((r) => ({
    _id: r._id, day: r.day, startMin: r.startMin, time: `${clock(r.startMin)}–${clock(r.endMin)}`,
    title: [r.offeringId.catalogCourseId?.code, r.offeringId.catalogCourseId?.title].filter(Boolean).join(' '),
    room: r.roomId?.roomNumber || '', offeringId: r.offeringId._id,
    courseId: combinedCourse.get(String(r.offeringId._id)) || r.offeringId.lmsCourseId || null,
  }));
}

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
    const [slots, courses, quizzes] = await Promise.all([
      officialSlots(teacherId),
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
    res.json({ slots: await officialSlots(req.user.sub) });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getTeacherProfile,
  getDashboardExtras,
  listTimetable,
};
