/**
 * IT support tickets. Anyone signed in opens tickets and sees their own; the IT office (it.tickets.view /
 * it.tickets.manage) sees all, assigns, changes status and adds internal notes (hidden from the requester).
 * The requester can close their ticket or reopen a resolved one.
 */
const crypto = require('crypto');
const SupportTicket = require('../models/SupportTicket');
const User = require('../models/User');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { notify, officeStaff } = require('../services/notify');

const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const isIT = (u) => u.role === 'Admin' && (isSuperAdmin(u) || hasPermission(u, 'it.tickets.view', 'it.tickets.manage'));
const POPULATE = [{ path: 'userId', select: 'name email role' }, { path: 'assignedTo', select: 'name email' }];
const forRequester = (tk) => ({ ...tk, comments: (tk.comments || []).filter((c) => !c.internal) });

async function create(req, res, next) {
  try {
    const me = req.authUser;
    const tk = await SupportTicket.create({
      ticketNo: `TCK-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId: me._id, category: req.body.category, priority: req.body.priority || 'Normal', subject: req.body.subject, description: req.body.description,
    });
    notify(req.app.get('io'), await officeStaff('IT', 'it.tickets.view'), { type: 'ticket', title: `New ${tk.priority.toLowerCase()} ticket ${tk.ticketNo}`, body: `${me.name}: ${tk.subject}`, link: '/admin/it' });
    res.status(201).json({ item: tk });
  } catch (err) { next(err); }
}

async function mine(req, res, next) {
  try {
    const items = await SupportTicket.find({ userId: req.user.sub }).populate(POPULATE).sort({ updatedAt: -1 }).limit(200).lean();
    res.json({ items: items.map(forRequester) });
  } catch (err) { next(err); }
}

async function list(req, res, next) {
  try {
    const filter = {};
    for (const f of ['status', 'priority', 'category']) if (req.query[f]) filter[f] = req.query[f];
    if (req.query.assigned === 'me') filter.assignedTo = req.user.sub;
    const [items, counts] = await Promise.all([
      SupportTicket.find(filter).populate(POPULATE).sort({ updatedAt: -1 }).limit(500).lean(),
      SupportTicket.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    const staff = await User.find({ role: 'Admin', status: 'Active', $or: [{ adminType: 'SuperAdmin' }, { subAdminOffice: 'IT' }] }).select('name').lean();
    res.json({ items, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])), staff });
  } catch (err) { next(err); }
}

async function getOne(req, res, next) {
  try {
    const tk = await SupportTicket.findById(req.params.id).populate(POPULATE).lean();
    if (!tk) return fail(res, 404, 'Ticket not found');
    const own = String(tk.userId?._id) === req.user.sub;
    if (isIT(req.authUser)) return res.json({ item: tk, staffView: true });
    if (!own) return fail(res, 403, 'This is not your ticket', 'FORBIDDEN');
    res.json({ item: forRequester(tk), staffView: false });
  } catch (err) { next(err); }
}

async function comment(req, res, next) {
  try {
    const me = req.authUser;
    const tk = await SupportTicket.findById(req.params.id);
    if (!tk) return fail(res, 404, 'Ticket not found');
    const own = String(tk.userId) === String(me._id);
    const staff = isIT(me);
    if (!own && !staff) return fail(res, 403, 'This is not your ticket', 'FORBIDDEN');
    if (tk.status === 'Closed') return fail(res, 409, 'This ticket is closed', 'TICKET_CLOSED');
    const internal = staff && req.body.internal === true;
    tk.comments.push({ by: me._id, byName: me.name, byRole: me.role, body: req.body.body, internal });
    if (own && tk.status === 'Resolved') tk.status = 'Open';
    await tk.save();
    const io = req.app.get('io');
    if (!internal && !own) notify(io, [tk.userId], { type: 'ticket', title: `IT replied on ${tk.ticketNo}`, body: req.body.body.slice(0, 140), link: '/support' });
    if (own) notify(io, tk.assignedTo ? [tk.assignedTo] : await officeStaff('IT', 'it.tickets.view'), { type: 'ticket', title: `New reply on ${tk.ticketNo}`, body: req.body.body.slice(0, 140), link: '/admin/it' });
    res.status(201).json({ item: own && !staff ? forRequester(tk.toObject()) : tk });
  } catch (err) { next(err); }
}

/** IT staff: status, priority, assignee. Requester: close, or reopen a resolved ticket. */
async function update(req, res, next) {
  try {
    const me = req.authUser;
    const tk = await SupportTicket.findById(req.params.id);
    if (!tk) return fail(res, 404, 'Ticket not found');
    const own = String(tk.userId) === String(me._id);
    const manage = me.role === 'Admin' && (isSuperAdmin(me) || hasPermission(me, 'it.tickets.manage'));
    if (!manage) {
      if (!own) return fail(res, 403, 'This is not your ticket', 'FORBIDDEN');
      const ok = (req.body.status === 'Closed') || (req.body.status === 'Open' && tk.status === 'Resolved');
      if (!ok || req.body.priority || req.body.assignedTo !== undefined) return fail(res, 403, 'You can only close your ticket or reopen a resolved one', 'FORBIDDEN');
    }
    if (req.body.assignedTo !== undefined) {
      if (req.body.assignedTo && !(await User.exists({ _id: req.body.assignedTo, role: 'Admin', status: 'Active' }))) return fail(res, 400, 'assignedTo: choose an active admin', 'VALIDATION_ERROR');
      tk.assignedTo = req.body.assignedTo || null;
    }
    if (req.body.priority) tk.priority = req.body.priority;
    if (req.body.status && req.body.status !== tk.status) {
      tk.status = req.body.status;
      if (tk.status === 'Resolved') tk.resolvedAt = new Date();
      tk.comments.push({ by: me._id, byName: me.name, byRole: me.role, body: `Status changed to ${tk.status}${req.body.note ? `: ${req.body.note}` : ''}`, internal: false });
      if (!own) notify(req.app.get('io'), [tk.userId], { type: 'ticket', title: `Ticket ${tk.ticketNo} is ${tk.status === 'InProgress' ? 'in progress' : tk.status.toLowerCase()}`, body: req.body.note || tk.subject, link: '/support' });
    }
    await tk.save();
    res.json({ item: await SupportTicket.findById(tk._id).populate(POPULATE).lean() });
  } catch (err) { next(err); }
}

module.exports = { create, mine, list, getOne, comment, update };
