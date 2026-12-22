/** The signed-in user's notifications (the bell). Only ever their own rows. */
const Notification = require('../models/Notification');

async function listMine(req, res, next) {
  try {
    const filter = { userId: req.user.sub };
    if (req.query.unread === 'true') filter.readAt = null;
    const [items, unread] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 30, 100)).lean(),
      Notification.countDocuments({ userId: req.user.sub, readAt: null }),
    ]);
    res.json({ notifications: items, unread });
  } catch (err) { next(err); }
}

async function markRead(req, res, next) {
  try {
    const r = await Notification.updateOne({ _id: req.params.id, userId: req.user.sub, readAt: null }, { $set: { readAt: new Date() } });
    if (!r.matchedCount && !(await Notification.exists({ _id: req.params.id, userId: req.user.sub }))) return res.status(404).json({ error: 'Notification not found' });
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function markAllRead(req, res, next) {
  try {
    const r = await Notification.updateMany({ userId: req.user.sub, readAt: null }, { $set: { readAt: new Date() } });
    res.json({ updated: r.modifiedCount });
  } catch (err) { next(err); }
}

module.exports = { listMine, markRead, markAllRead };
