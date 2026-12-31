/**
 * University calendar: one feed for every dashboard calendar.
 * Sources: CalendarEvent (made by authorised admins, for the university or one faculty, department, program, class or
 * course), semester dates (start / end, classes begin, midterm and final exam weeks, holidays, exam preparation days),
 * exam schedules, and the person's own days (services/calendarFeed: classes, cancelled and makeup classes, papers,
 * assignment deadlines, announcements). A Holiday event also cancels the classes of its days (services/missedClasses).
 * Only CalendarEvent rows are edited here; semester dates are edited on the
 * Semesters page. The old System Settings event list was moved here once (services/calendarImport).
 */
const CalendarEvent = require('../models/CalendarEvent');
const { notify } = require('../services/notify');
const { calendarChanged } = require('../services/calendarBus');
const { hasPermission, isScoped } = require('../constants/permissions');
const { deny } = require('../services/adminScope');
const { syncTerms } = require('../services/missedClasses');
const feed = require('../services/calendarFeed');

const DAY = 24 * 60 * 60 * 1000;
const fail = (res, status, error, code) => res.status(status).json({ error, code });

const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const dayUTC = (v) => { const d = new Date(v); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };

/** Whom the event is about: { level, <id field>, label } or null for the whole university. */
function scopeView(e) {
  const level = feed.levelOf(e);
  if (level === 'university') return null;
  const field = feed.SCOPE_FIELD[level];
  return { level, [field]: e.scope[field]?._id || e.scope[field], label: feed.scopeLabel(e.scope) };
}

function view(e, canEdit) {
  return {
    _id: e._id, source: 'event', title: e.title, description: e.description || '', type: e.type,
    start: isoDay(e.startDate), end: isoDay(e.endDate), startTime: e.startTime || '', endTime: e.endTime || '',
    location: e.location || '', audience: e.audience, editable: canEdit, updatedAt: e.updatedAt, scope: scopeView(e),
  };
}

/** GET /calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD (defaults: last month to three months ahead). */
async function listEvents(req, res, next) {
  try {
    const now = dayUTC(new Date());
    const from = req.query.from ? dayUTC(req.query.from) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    let to = req.query.to ? dayUTC(req.query.to) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 0));
    if (to < from) return fail(res, 400, '"to" is before "from"', 'VALIDATION_ERROR');
    if (to - from > 400 * DAY) to = new Date(from.getTime() + 400 * DAY);
    const canEdit = hasPermission(req.authUser, 'admin.calendar.manage');

    // Independent reads run together (each round trip to the database costs ~75 ms).
    const [events, personal, terms] = await Promise.all([
      feed.officeEvents(req.authUser, from, to).then((rows) => Promise.all(rows.map(async (e) => view(e, canEdit && await feed.mayManage(req.authUser, e))))),
      feed.personalFeed(req.authUser, from, to),
      feed.termItems(req.authUser, from, to),
    ]);
    const inRange = (e) => e.start <= isoDay(to) && e.end >= isoDay(from);
    const items = [...events, ...personal, ...terms]
      .filter(inRange)
      .sort((a, b) => a.start.localeCompare(b.start) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
    // A Dean or Coordinator makes events for their own area; holidays are university-wide.
    const own = isScoped(req.authUser);
    res.json({
      from: isoDay(from), to: isoDay(to), items, canEdit, audiences: CalendarEvent.AUDIENCES,
      types: CalendarEvent.EVENT_TYPES.filter((x) => !own || x !== 'Holiday'), scopes: CalendarEvent.SCOPE_LEVELS.filter((x) => !own || x !== 'university'),
    });
  } catch (err) { next(err); }
}

function fieldsFrom(body, existing = null) {
  const f = {};
  for (const k of ['title', 'description', 'type', 'startTime', 'endTime', 'location', 'audience']) if (body[k] !== undefined) f[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
  if (body.startDate) f.startDate = dayUTC(body.startDate);
  if (body.endDate !== undefined) f.endDate = body.endDate ? dayUTC(body.endDate) : (f.startDate || existing?.startDate);
  if (f.startDate && !f.endDate && !existing) f.endDate = f.startDate;
  return f;
}

/** The scope the caller chose: sets f.scope, or answers and returns false. */
async function takeScope(req, res, f, existing = null) {
  if (existing && req.body.scope === undefined) return true;
  const r = await feed.checkScope(req.authUser, req.body.scope);
  if (r.error) { fail(res, r.status || 400, r.error, r.code); return false; }
  f.scope = r.scope;
  return true;
}

/** Holidays close the university, so classes can be cancelled for everybody. Returns the message when this one does not. */
const holidayProblem = (e) => (e.type === 'Holiday' && (e.audience !== 'All' || feed.levelOf(e) !== 'university')
  ? 'A holiday cancels the classes of its days, so it is for everyone at the university' : null);

/** Cancels (or gives back) the classes on the days of a holiday that was added, moved or removed. */
async function applyHoliday(req, ...states) {
  const days = states.filter((e) => e?.type === 'Holiday');
  if (!days.length) return null;
  const from = new Date(Math.min(...days.map((e) => e.startDate)));
  const to = new Date(Math.max(...days.map((e) => e.endDate)));
  return syncTerms({ io: req.app.get('io'), from, to });
}

/** An event of one faculty, class … is not broadcast with its text; every open calendar just reloads. */
const broadcast = (req, action, out) => calendarChanged(req, out.scope || out.audience !== 'All' ? { action } : { action, item: out });

/** Tells the event's audience (bell + live) when the admin ticks "notify". */
async function announce(req, e, verb) {
  const ids = await feed.peopleFor(e);
  const when = e.start === e.end ? e.start : `${e.start} to ${e.end}`;
  return notify(req.app.get('io'), ids, { type: 'calendar', title: `${verb}: ${e.title}`, body: `${e.type} · ${when}${e.location ? ` · ${e.location}` : ''}`, link: '/calendar' });
}

async function createEvent(req, res, next) {
  try {
    const f = fieldsFrom(req.body);
    if (!(await takeScope(req, res, f))) return;
    const item = new CalendarEvent({ ...f, createdBy: req.user.sub, updatedBy: req.user.sub });
    const problem = holidayProblem(item);
    if (problem) return fail(res, 400, problem, 'HOLIDAY_FOR_ALL');
    await item.save();
    const out = view((await item.populate(feed.SCOPE_POP)).toObject(), true);
    const classes = await applyHoliday(req, item);
    broadcast(req, 'created', out);
    const notified = req.body.notify ? await announce(req, out, 'New calendar event') : 0;
    res.status(201).json({ item: out, notified, classes });
  } catch (err) {
    if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors)[0]?.message || 'Invalid event', 'VALIDATION_ERROR');
    next(err);
  }
}

async function updateEvent(req, res, next) {
  try {
    const item = await CalendarEvent.findById(req.params.id);
    if (!item) return fail(res, 404, 'Event not found', 'NOT_FOUND');
    if (!(await feed.mayManage(req.authUser, item))) return deny(res);
    const before = item.toObject();
    const f = fieldsFrom(req.body, item);
    if (!(await takeScope(req, res, f, item))) return;
    Object.assign(item, f, { updatedBy: req.user.sub });
    const problem = holidayProblem(item);
    if (problem) return fail(res, 400, problem, 'HOLIDAY_FOR_ALL');
    await item.save();
    const out = view((await item.populate(feed.SCOPE_POP)).toObject(), true);
    const classes = await applyHoliday(req, before, item);
    broadcast(req, 'updated', out);
    const notified = req.body.notify ? await announce(req, out, 'Calendar event updated') : 0;
    res.json({ item: out, notified, classes });
  } catch (err) {
    if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors)[0]?.message || 'Invalid event', 'VALIDATION_ERROR');
    next(err);
  }
}

async function deleteEvent(req, res, next) {
  try {
    const item = await CalendarEvent.findById(req.params.id);
    if (!item) return fail(res, 404, 'Event not found', 'NOT_FOUND');
    if (!(await feed.mayManage(req.authUser, item))) return deny(res);
    await item.deleteOne();
    const classes = await applyHoliday(req, item);
    calendarChanged(req, { action: 'deleted', id: String(item._id) });
    res.json({ ok: true, classes });
  } catch (err) { next(err); }
}

module.exports = { listEvents, createEvent, updateEvent, deleteEvent };
