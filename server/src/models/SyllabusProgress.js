const { Schema, model } = require('mongoose');

/** The teaching status of one syllabus topic in one course offering. Topics come from CatalogCourse.syllabus. */
const syllabusProgressSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    topicId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['Not Started', 'In Progress', 'Completed'], default: 'Not Started' },
    makeupSessionId: { type: Schema.Types.ObjectId, ref: 'MakeupSession', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
syllabusProgressSchema.index({ offeringId: 1, topicId: 1 }, { unique: true });

module.exports = model('SyllabusProgress', syllabusProgressSchema);
