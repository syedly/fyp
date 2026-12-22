const { Schema, model } = require('mongoose');

/** One in-app notification for one user (the bell). Sent live as the 'notification' socket event too. */
const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true }, // announcement, course-announcement, message, application, forum, fee, …
    title: { type: String, required: true, maxlength: 300 },
    body: { type: String, default: '', maxlength: 1000 },
    link: { type: String, default: '' }, // client path, e.g. /student/applications
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });
// Old notifications are removed after 90 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = model('Notification', notificationSchema);
