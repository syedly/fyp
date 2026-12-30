/** Profile photos (services/profilePhotos). Reading is batched: a page asks once for everybody it shows. */
const mongoose = require('mongoose');
const User = require('../models/User');
const photos = require('../services/profilePhotos');

/** GET /api/photos?ids=a,b,c -> { photos: { a: url, b: '' } }; '' = no photo, or not for this viewer. */
async function list(req, res, next) {
  try {
    const ids = [...new Set(req.query.ids.split(','))];
    const users = await User.find({ _id: mongoose.trusted({ $in: ids }) }).select('role photo.url').lean();
    const found = new Map(users.map((u) => [String(u._id), u]));
    res.json({
      photos: Object.fromEntries(ids.map((id) => {
        const user = found.get(id);
        return [id, user && photos.canSeePhoto(req.authUser, user) ? user.photo?.url || '' : ''];
      })),
    });
  } catch (err) { next(err); }
}

/** The account whose photo is changed ("me" or an id), or null after answering with the reason. */
async function target(req, res) {
  const user = await User.findById(req.params.id || req.user.sub).select('role departmentId').lean();
  if (!user) {
    res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
    return null;
  }
  if (!photos.canChangePhoto(req.authUser, user)) {
    res.status(403).json({ error: 'You may not change this photo', code: 'FORBIDDEN' });
    return null;
  }
  return user;
}

/** Before the upload is read, so nobody can send files for an account they may not change. */
async function allowed(req, res, next) {
  try { if (await target(req, res)) next(); } catch (err) { next(err); }
}

async function upload(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a photo', code: 'VALIDATION_ERROR' });
    const id = String(req.params.id || req.user.sub);
    res.json({ id, url: await photos.setPhoto(id, req.file.buffer) });
  } catch (err) { next(err); }
}

async function remove(req, res, next) {
  try {
    const id = String(req.params.id || req.user.sub);
    const { warning } = await photos.clearPhoto(id);
    res.json({ id, url: '', warning });
  } catch (err) { next(err); }
}

module.exports = { list, allowed, upload, remove };
