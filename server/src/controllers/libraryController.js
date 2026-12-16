/**
 * Library: catalogue, issue / return with due dates, late fines.
 * Rules (System Settings): loan days, fine per day after the due date, maximum books per member.
 * A member with an unpaid fine cannot borrow. Copies are taken with an atomic check, so two issues at the
 * same moment can't lend more copies than exist. Students and teachers see the catalogue and their own loans.
 */
const mongoose = require('mongoose');
const Book = require('../models/Book');
const BookIssue = require('../models/BookIssue');
const User = require('../models/User');
const { getSettings } = require('../services/settings');
const { notify } = require('../services/notify');
const { sendCsv } = require('../services/csv');

const t = mongoose.trusted;
const DAY = 24 * 60 * 60 * 1000;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const rx = (q) => new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60), 'i');

const daysLate = (due, at = new Date()) => Math.max(0, Math.floor((new Date(at) - new Date(due)) / DAY));
function issueView(i) {
  const running = i.status === 'Issued' ? daysLate(i.dueAt) * (i.finePerDay || 0) : i.fine;
  return { ...i, overdue: i.status === 'Issued' && new Date(i.dueAt) < new Date(), currentFine: running, daysLate: daysLate(i.dueAt, i.returnedAt || new Date()) };
}

/* ───────── Catalogue ───────── */

async function listBooks(req, res, next) {
  try {
    const filter = {};
    if (req.query.q) { const r = rx(req.query.q); filter.$or = [{ title: t({ $regex: r }) }, { author: t({ $regex: r }) }, { isbn: t({ $regex: r }) }, { accessionNo: t({ $regex: r }) }]; }
    if (req.query.category) filter.category = req.query.category;
    if (req.query.available === 'true') filter.available = t({ $gt: 0 });
    const [items, categories] = await Promise.all([Book.find(filter).sort({ title: 1 }).limit(500).lean(), Book.distinct('category')]);
    res.json({ items, categories: categories.sort() });
  } catch (err) { next(err); }
}

async function createBook(req, res, next) {
  try {
    const { copies = 1 } = req.body;
    const item = await Book.create({ ...req.body, copies, available: copies });
    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A book with this accession number already exists', 'DUPLICATE');
    next(err);
  }
}

async function updateBook(req, res, next) {
  try {
    const book = await Book.findById(req.params.id);
    if (!book) return fail(res, 404, 'Book not found');
    const onLoan = book.copies - book.available;
    if (req.body.copies !== undefined) {
      if (req.body.copies < onLoan) return fail(res, 409, `${onLoan} copies are on loan; copies can't go below that`, 'COPIES_ON_LOAN');
      book.available = req.body.copies - onLoan;
      book.copies = req.body.copies;
    }
    for (const f of ['isbn', 'title', 'author', 'publisher', 'year', 'category', 'shelf']) if (req.body[f] !== undefined) book[f] = req.body[f];
    await book.save();
    res.json({ item: book });
  } catch (err) { next(err); }
}

async function deleteBook(req, res, next) {
  try {
    if (await BookIssue.exists({ bookId: req.params.id, status: 'Issued' })) return fail(res, 409, 'Copies of this book are on loan', 'COPIES_ON_LOAN');
    const r = await Book.deleteOne({ _id: req.params.id });
    if (!r.deletedCount) return fail(res, 404, 'Book not found');
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Members, issue, return, fines ───────── */

async function members(req, res, next) {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ items: [] });
    const r = rx(q);
    const users = await User.find({ role: t({ $in: ['Student', 'Teacher'] }), status: 'Active', $or: [{ name: t({ $regex: r }) }, { email: t({ $regex: r }) }] }).select('name email role').limit(20).lean();
    res.json({ items: users });
  } catch (err) { next(err); }
}

async function issueBook(req, res, next) {
  try {
    const settings = await getSettings();
    const member = await User.findById(req.body.userId).select('name role status').lean();
    if (!member || !['Student', 'Teacher'].includes(member.role) || member.status !== 'Active') return fail(res, 400, 'Choose an active student or teacher', 'VALIDATION_ERROR');
    const [active, unpaid, same] = await Promise.all([
      BookIssue.countDocuments({ userId: member._id, status: 'Issued' }),
      BookIssue.exists({ userId: member._id, fineStatus: 'Unpaid' }),
      BookIssue.exists({ userId: member._id, bookId: req.body.bookId, status: 'Issued' }),
    ]);
    if (unpaid) return fail(res, 409, `${member.name} has an unpaid library fine`, 'UNPAID_FINE');
    if (active >= settings.libraryMaxBooks) return fail(res, 409, `${member.name} already has ${active} book(s); the limit is ${settings.libraryMaxBooks}`, 'LIMIT_REACHED');
    if (same) return fail(res, 409, `${member.name} already has this book`, 'ALREADY_ISSUED');
    const book = await Book.findOneAndUpdate({ _id: req.body.bookId, available: t({ $gt: 0 }) }, { $inc: { available: -1 } }, { returnDocument: 'after' });
    if (!book) return (await Book.exists({ _id: req.body.bookId })) ? fail(res, 409, 'No copy of this book is available', 'NOT_AVAILABLE') : fail(res, 404, 'Book not found');
    const days = req.body.days || settings.libraryLoanDays;
    try {
      const issue = await BookIssue.create({ bookId: book._id, userId: member._id, dueAt: new Date(Date.now() + days * DAY), finePerDay: settings.libraryFinePerDay, issuedBy: req.user.sub });
      notify(req.app.get('io'), [member._id], { type: 'library', title: `Book issued: ${book.title}`, body: `Return by ${issue.dueAt.toDateString()} to avoid a fine.`, link: '/library' });
      res.status(201).json({ item: issueView(issue.toObject()) });
    } catch (err) {
      await Book.updateOne({ _id: book._id }, { $inc: { available: 1 } });
      throw err;
    }
  } catch (err) { next(err); }
}

async function returnBook(req, res, next) {
  try {
    const now = new Date();
    const issue = await BookIssue.findOne({ _id: req.params.id });
    if (!issue) return fail(res, 404, 'Loan not found');
    if (issue.status === 'Returned') return fail(res, 409, 'This book was already returned', 'ALREADY_RETURNED');
    const fine = daysLate(issue.dueAt, now) * (issue.finePerDay || 0);
    const done = await BookIssue.findOneAndUpdate({ _id: issue._id, status: 'Issued' }, { $set: { status: 'Returned', returnedAt: now, fine, fineStatus: fine > 0 ? 'Unpaid' : 'None', returnedTo: req.user.sub } }, { returnDocument: 'after' }).lean();
    if (!done) return fail(res, 409, 'This book was already returned', 'ALREADY_RETURNED');
    await Book.updateOne({ _id: issue.bookId }, { $inc: { available: 1 } });
    res.json({ item: issueView(done) });
  } catch (err) { next(err); }
}

async function settleFine(req, res, next) {
  try {
    const issue = await BookIssue.findById(req.params.id);
    if (!issue) return fail(res, 404, 'Loan not found');
    if (issue.fineStatus !== 'Unpaid') return fail(res, 409, 'There is no unpaid fine on this loan', 'NO_FINE');
    issue.fineStatus = req.body.action === 'waive' ? 'Waived' : 'Paid';
    await issue.save();
    res.json({ item: issueView(issue.toObject()) });
  } catch (err) { next(err); }
}

async function loanFilter(query) {
  const filter = {};
  if (query.status === 'Overdue') { filter.status = 'Issued'; filter.dueAt = t({ $lt: new Date() }); } else if (query.status) filter.status = query.status;
  if (query.fine === 'Unpaid') filter.fineStatus = 'Unpaid';
  if (query.userId) filter.userId = query.userId;
  if (query.q) {
    const r = rx(query.q);
    const [users, books] = await Promise.all([User.distinct('_id', { $or: [{ name: t({ $regex: r }) }, { email: t({ $regex: r }) }] }), Book.distinct('_id', { title: t({ $regex: r }) })]);
    filter.$or = [{ userId: t({ $in: users }) }, { bookId: t({ $in: books }) }];
  }
  return filter;
}

async function listLoans(req, res, next) {
  try {
    const items = await BookIssue.find(await loanFilter(req.query)).populate('bookId', 'title author accessionNo').populate('userId', 'name email role').sort({ issuedAt: -1 }).limit(500).lean();
    res.json({ items: items.map(issueView) });
  } catch (err) { next(err); }
}

async function exportLoans(req, res, next) {
  try {
    const items = (await BookIssue.find(await loanFilter(req.query)).populate('bookId', 'title accessionNo').populate('userId', 'name email role').sort({ issuedAt: -1 }).limit(10000).lean()).map(issueView);
    sendCsv(res, 'library-loans.csv', ['Accession', 'Title', 'Member', 'Email', 'Role', 'Issued', 'Due', 'Returned', 'Days late', 'Fine', 'Fine status'],
      items.map((i) => [i.bookId?.accessionNo, i.bookId?.title, i.userId?.name, i.userId?.email, i.userId?.role, i.issuedAt?.toISOString().slice(0, 10), i.dueAt?.toISOString().slice(0, 10), i.returnedAt?.toISOString().slice(0, 10) || '', i.daysLate, i.currentFine, i.fineStatus]));
  } catch (err) { next(err); }
}

async function summary(req, res, next) {
  try {
    const now = new Date();
    const [titles, copies, issued, overdue, fines, settings] = await Promise.all([
      Book.countDocuments(), Book.aggregate([{ $group: { _id: null, copies: { $sum: '$copies' }, available: { $sum: '$available' } } }]),
      BookIssue.countDocuments({ status: 'Issued' }), BookIssue.find({ status: 'Issued', dueAt: t({ $lt: now }) }).select('dueAt finePerDay').lean(),
      BookIssue.aggregate([{ $match: { fineStatus: 'Unpaid' } }, { $group: { _id: null, total: { $sum: '$fine' }, n: { $sum: 1 } } }]),
      getSettings(),
    ]);
    res.json({
      titles, copies: copies[0]?.copies || 0, available: copies[0]?.available || 0, issued, overdue: overdue.length,
      runningFines: overdue.reduce((n, i) => n + daysLate(i.dueAt) * (i.finePerDay || 0), 0),
      unpaidFines: fines[0]?.total || 0, unpaidFineCount: fines[0]?.n || 0,
      rules: { loanDays: settings.libraryLoanDays, finePerDay: settings.libraryFinePerDay, maxBooks: settings.libraryMaxBooks },
    });
  } catch (err) { next(err); }
}

/** A student's or teacher's own loans and fines. */
async function myLoans(req, res, next) {
  try {
    const [items, settings] = await Promise.all([
      BookIssue.find({ userId: req.user.sub }).populate('bookId', 'title author accessionNo').sort({ issuedAt: -1 }).limit(200).lean(),
      getSettings(),
    ]);
    const views = items.map(issueView);
    res.json({
      items: views,
      totals: { onLoan: views.filter((i) => i.status === 'Issued').length, overdue: views.filter((i) => i.overdue).length, unpaidFines: views.filter((i) => i.fineStatus === 'Unpaid').reduce((n, i) => n + i.fine, 0) + views.filter((i) => i.overdue).reduce((n, i) => n + i.currentFine, 0) },
      rules: { loanDays: settings.libraryLoanDays, finePerDay: settings.libraryFinePerDay, maxBooks: settings.libraryMaxBooks },
    });
  } catch (err) { next(err); }
}

module.exports = { listBooks, createBook, updateBook, deleteBook, members, issueBook, returnBook, settleFine, listLoans, exportLoans, summary, myLoans, issueView };
