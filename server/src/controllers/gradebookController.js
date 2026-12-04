const GradebookEntry = require('../models/GradebookEntry');
const Course = require('../models/Course');

async function getGradebook(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    const entries = await GradebookEntry.find({ courseId: req.params.courseId })
      .populate('studentId', 'name email')
      .populate('quizId', 'title');
    res.json({ entries });
  } catch (err) { next(err); }
}

async function getMyGradebook(req, res, next) {
  try {
    const entries = await GradebookEntry.find({ courseId: req.params.courseId, studentId: req.user.sub })
      .populate('quizId', 'title');
    res.json({ entries });
  } catch (err) { next(err); }
}

// Manual override: only the teacher who owns the entry's course.
async function overrideGrade(req, res, next) {
  try {
    const entry = await GradebookEntry.findById(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Entry not found' });
    const owns = await Course.exists({ _id: entry.courseId, teacherId: req.user.sub });
    if (!owns) return res.status(403).json({ error: 'Not your course' });

    entry.score = req.body.score;
    entry.source = 'manual-override';
    entry.overriddenBy = req.user.sub;
    entry.updatedAt = new Date();
    await entry.save();
    res.json({ entry });
  } catch (err) { next(err); }
}

module.exports = { getGradebook, getMyGradebook, overrideGrade };
