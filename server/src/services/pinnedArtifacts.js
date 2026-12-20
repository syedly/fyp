// Workspace items a user pins to a chat message with "@": checked against the items the user may open
// (their own and ones shared with them) and kept on the message (and its thread) as short references,
// never as content.
const mongoose = require('mongoose');
const Artifact = require('../models/Artifact');
const { readableBy } = require('./artifactAccess');

const MAX_PINNED = 5;

function pinnedIds(value) {
  const ids = (Array.isArray(value) ? value : [])
    .map((id) => String(id).trim().toLowerCase())
    .filter((id) => /^[a-f0-9]{24}$/.test(id));
  return [...new Set(ids)].slice(0, MAX_PINNED);
}

// The items among `ids` the user may open, as { id, title, type, version }, in the order given.
// Ids of deleted items or of items not shared with the user are dropped.
async function pinnedRefs(userId, value) {
  const ids = pinnedIds(value);
  if (!ids.length) return [];
  const found = await Artifact.find({ ...readableBy(userId), _id: mongoose.trusted({ $in: ids }) })
    .select('title type version')
    .lean();
  const byId = new Map(found.map((artifact) => [String(artifact._id), artifact]));
  return ids.filter((id) => byId.has(id)).map((id) => {
    const { title, type, version } = byId.get(id);
    return { id, title, type, version };
  });
}

module.exports = { MAX_PINNED, pinnedIds, pinnedRefs };
