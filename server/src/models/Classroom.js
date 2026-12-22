const { Schema, model } = require('mongoose');

/** A teaching room. Feham has 50: 1C1…1C10 on floor 1 up to 5C1…5C10 on floor 5, each seating at most 25. */
const classroomSchema = new Schema(
  {
    roomNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 20 },
    building: { type: String, trim: true, default: 'Main Block', maxlength: 80 },
    floor: { type: Number, default: 1, min: 0, max: 50 },
    // Seats: every Feham classroom holds 25 to 50 students.
    capacity: { type: Number, required: true, min: [25, 'Capacity must be 25 to 50 seats'], max: [50, 'Capacity must be 25 to 50 seats'] },
    status: { type: String, enum: ['Active', 'Inactive'], default: 'Active', index: true },
    facilities: [{ type: String, trim: true, maxlength: 60 }],
  },
  { timestamps: true, collection: 'classrooms' },
);

module.exports = model('Classroom', classroomSchema);
