/**
 * One booking at a time. "Is the room free?" and "save the class" are two steps, so two people saving at the same
 * moment could both see the room free. Every write of a weekly class or a makeup session therefore runs inside
 * withTimetableLock(). The lock is a document in the database, so it also holds between several servers.
 */
const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const TimetableLock = require('../models/TimetableLock');

const KEY = 'timetable';
const HOLD_MS = 60000; // a lock left behind by a stopped server frees itself after this
const RENEW_MS = 15000;
const WAIT_MS = 15000;

class TimetableBusyError extends Error {
  constructor() {
    super('Someone else is saving the timetable right now. Try again in a moment.');
    this.status = 409;
    this.code = 'TIMETABLE_BUSY';
  }
}

async function acquire(owner) {
  try {
    const now = Date.now();
    await TimetableLock.findOneAndUpdate({ _id: KEY, until: mongoose.trusted({ $lt: new Date(now) }) }, { $set: { owner, until: new Date(now + HOLD_MS) } }, { upsert: true });
    return true;
  } catch (err) {
    if (err.code === 11000) return false; // held by somebody else
    throw err;
  }
}

/** Runs fn alone; waits up to 15 seconds for its turn, then throws TimetableBusyError (409). */
async function withTimetableLock(fn) {
  const owner = randomUUID();
  const deadline = Date.now() + WAIT_MS;
  while (!(await acquire(owner))) { // eslint-disable-line no-await-in-loop
    if (Date.now() > deadline) throw new TimetableBusyError();
    await new Promise((r) => { setTimeout(r, 150 + Math.random() * 150); }); // eslint-disable-line no-await-in-loop
  }
  const renew = setInterval(() => { TimetableLock.updateOne({ _id: KEY, owner }, { $set: { until: new Date(Date.now() + HOLD_MS) } }).catch(() => {}); }, RENEW_MS);
  try { return await fn(); } finally {
    clearInterval(renew);
    await TimetableLock.deleteOne({ _id: KEY, owner }).catch(() => {});
  }
}

module.exports = { withTimetableLock, TimetableBusyError };
