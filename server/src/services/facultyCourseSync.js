const Course = require('../models/Course');
const User = require('../models/User');

function courseTitle(c = {}) {
  const fromName = String(c.name || '').trim();
  if (fromName) return fromName;
  return `${c.code || ''} ${c.title || ''}`.replace(/\s+/g, ' ').trim() || 'Untitled Course';
}

function courseDescription(c = {}) {
  return [
    c.code && `Code: ${c.code}`,
    c.type && `Type: ${c.type}`,
    (c.credits != null && c.credits !== '') && `Credits: ${c.credits}`,
    c.section && `Section: ${c.section}`,
    'Assigned by Admin',
  ].filter(Boolean).join(' · ');
}

/**
 * Ensure each admin-assigned faculty course exists as a real Course
 * owned by the teacher so the teacher dashboard can use it end-to-end.
 */
async function syncAssignedCourses(teacherUserId, academicCourses = []) {
  if (!teacherUserId || !Array.isArray(academicCourses) || !academicCourses.length) {
    return [];
  }

  const synced = [];
  for (const raw of academicCourses) {
    const title = courseTitle(raw);
    if (!title) continue;

    let course = await Course.findOne({ teacherId: teacherUserId, title });
    if (!course) {
      course = await Course.create({
        title,
        description: courseDescription(raw),
        teacherId: teacherUserId,
      });
      await User.findByIdAndUpdate(teacherUserId, {
        $addToSet: { teachingCourses: course._id },
      });
    } else if (!course.description || !/Assigned by Admin/i.test(course.description)) {
      course.description = courseDescription(raw);
      await course.save();
    }
    synced.push(course);
  }
  return synced;
}

module.exports = { syncAssignedCourses, courseTitle, courseDescription };
