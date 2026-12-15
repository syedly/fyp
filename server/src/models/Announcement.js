const { Schema, model } = require('mongoose');

/**
 * Announcements at every level. Phase 2 uses scope 'course' (a teacher to the students of one LMS course);
 * 'university', 'department' and 'office' are used by the communication module.
 */
const announcementSchema = new Schema(
  {
    scope: { type: String, enum: ['course', 'university', 'department', 'office'], required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    office: { type: String, default: null },
    // Who it is for (university/department scope); course announcements go to the course's students.
    audience: { type: String, enum: ['all', 'students', 'teachers', 'staff'], default: 'all' },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true },
    pinned: { type: Boolean, default: false },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: String,
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true },
);

announcementSchema.index({ scope: 1, createdAt: -1 });

module.exports = model('Announcement', announcementSchema);
