// Who may do what with a Workspace item: the owner does everything; users it is shared with may view it
// (open, download, pin with "@", attach to email) or, with "edit", also change it in place.
const mongoose = require('mongoose');
const User = require('../models/User');

// Items a user can open: their own, and ones shared with them.
function readableBy(userId) {
  return { $or: [{ userId }, { 'sharedWith.userId': userId }] };
}

// Items a user can change in place: their own, and ones shared with them to edit.
function editableBy(userId) {
  return {
    $or: [
      { userId },
      { sharedWith: mongoose.trusted({ $elemMatch: { userId, permission: 'edit' } }) },
    ],
  };
}

// "owner", "edit", "view", or null.
function accessOf(artifact, userId) {
  if (String(artifact.userId) === String(userId)) return 'owner';
  const share = (artifact.sharedWith || []).find((entry) => String(entry.userId) === String(userId));
  return share ? share.permission : null;
}

// Names and emails of the owners of items shared with this user.
async function ownersOf(artifacts, userId) {
  const ids = [...new Set(artifacts.map((item) => String(item.userId)).filter((id) => id !== String(userId)))];
  if (!ids.length) return new Map();
  const owners = await User.find({ _id: mongoose.trusted({ $in: ids }) }).select('name email').lean();
  return new Map(owners.map((owner) => [String(owner._id), { name: owner.name, email: owner.email }]));
}

// An item as this user sees it: owners also see who it is shared with; others see who shared it with them
// and their permission, but not the other people it is shared with.
function forViewer(artifact, userId, owners = new Map()) {
  const access = accessOf(artifact, userId);
  if (access === 'owner') return { ...artifact, access };
  const { sharedWith, ...item } = artifact;
  return { ...item, access, owner: owners.get(String(artifact.userId)) || null };
}

module.exports = { accessOf, editableBy, forViewer, ownersOf, readableBy };
