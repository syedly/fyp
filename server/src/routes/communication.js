/**
 * Communication and student services (UMS Phase 5). Mounted at /api.
 * Notifications (own only), university / department / office announcements, messaging, course forum and
 * student applications. Roles are checked here; ownership and office rules in the controllers.
 */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery } = require('../middleware/fieldRules');
const { validate, body, query, param, idParam, text, oneOf } = require('../middleware/validate');
const { SUB_ADMIN_OFFICES } = require('../constants/permissions');
const { APPLICATION_TYPES, CERTIFICATE_TYPES, LEAVE_TYPES } = require('../models/Application');
const notif = require('../controllers/notificationController');
const ann = require('../controllers/campusAnnouncementController');
const msg = require('../controllers/messageController');
const forum = require('../controllers/forumController');
const apps = require('../controllers/applicationController');
const { uploadMany } = require('../services/fileStorage');
const { LEAVE_TEMPLATES, MAX_LEAVE_FILES, MAX_LEAVE_FILE_MB, LEAVE_FILE_EXTS } = require('../constants/leaveTemplates');

const auth = [requireAuth, plainQuery];
const member = [...auth, requireRole('Teacher', 'Student')];
const student = [...auth, requireRole('Student')];
const flag = (field) => body(field).optional({ values: 'null' }).isBoolean().withMessage('must be true or false').toBoolean();
const optDate = (field) => body(field).optional({ values: 'falsy' }).isISO8601().withMessage('must be a date').toDate();

/* Notifications (the bell) */
router.get('/notifications', ...auth, validate(oneOf('unread', ['true', 'false'], { optional: true, location: query })), notif.listMine);
router.post('/notifications/read-all', ...auth, notif.markAllRead);
router.post('/notifications/:id/read', ...auth, validate(idParam()), notif.markRead);

/* University / department / office announcements */
const AUDIENCES = ['all', 'students', 'teachers', 'staff'];
router.get('/announcements/feed', ...auth, ann.feed);
router.get('/announcements/manage', ...auth, requirePermission('announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'), validate(oneOf('scope', ['university', 'department', 'office'], { optional: true, location: query })), ann.manageList);
router.get('/announcements/departments', ...auth, requirePermission('announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'), ann.departmentOptions);
router.post('/announcements', ...auth, requirePermission('announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'), validate(
  oneOf('scope', ['university', 'department', 'office']),
  body('departmentId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  oneOf('audience', AUDIENCES, { optional: true }),
  text('title', { max: 200 }), text('body', { max: 5000 }), flag('pinned'), optDate('expiresAt'),
), ann.create);
router.patch('/announcements/:id', ...auth, requirePermission('announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'), validate(
  idParam(), oneOf('audience', AUDIENCES, { optional: true }), text('title', { max: 200, optional: true }), text('body', { max: 5000, optional: true }), flag('pinned'), optDate('expiresAt'),
), ann.update);
router.delete('/announcements/:id', ...auth, requirePermission('announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'), validate(idParam()), ann.remove);

/* Messaging */
router.get('/messages/contacts', ...auth, validate(query('q').optional().isLength({ max: 60 }).withMessage('is too long')), msg.contacts);
router.get('/messages/unread', ...auth, msg.unreadCount);
router.get('/messages/conversations', ...auth, validate(oneOf('box', ['mine', 'office'], { optional: true, location: query }), oneOf('office', SUB_ADMIN_OFFICES, { optional: true, location: query })), msg.listConversations);
router.post('/messages/conversations', ...auth, validate(
  body('toUserId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  oneOf('office', SUB_ADMIN_OFFICES, { optional: true }),
  text('subject', { max: 200 }), text('body', { max: 5000 }),
), msg.startConversation);
router.get('/messages/conversations/:id', ...auth, validate(idParam()), msg.getConversation);
router.post('/messages/conversations/:id', ...auth, validate(idParam(), text('body', { max: 5000 })), msg.reply);
router.patch('/messages/conversations/:id', ...auth, validate(idParam(), oneOf('status', ['Open', 'Closed'])), msg.setStatus);

/* Course forum */
router.get('/courses/:courseId/forum', ...member, validate(idParam('courseId')), forum.listThreads);
router.post('/courses/:courseId/forum', ...member, validate(idParam('courseId'), text('title', { max: 200 }), text('body', { max: 10000 })), forum.createThread);
router.get('/forum/threads/:id', ...member, validate(idParam()), forum.getThread);
router.post('/forum/threads/:id/replies', ...member, validate(idParam(), text('body', { max: 10000 })), forum.replyThread);
router.patch('/forum/threads/:id', ...member, validate(idParam(), flag('pinned'), flag('locked')), forum.moderateThread);
router.delete('/forum/threads/:id', ...member, validate(idParam()), forum.deleteThread);
router.delete('/forum/posts/:id', ...member, validate(idParam()), forum.deletePost);

/* Student applications */
router.post('/applications', ...student, validate(
  oneOf('type', APPLICATION_TYPES), text('subject', { max: 200 }), text('details', { max: 5000 }),
  optDate('fromDate'), optDate('toDate'), oneOf('certificateType', CERTIFICATE_TYPES, { optional: true }),
  oneOf('leaveType', LEAVE_TYPES, { optional: true }),
  oneOf('office', SUB_ADMIN_OFFICES, { optional: true }),
), apps.create);
router.get('/applications/mine', ...student, apps.mine);
// Leave letter (spec v2 Phase 11): auto-filled form data, then multipart submit with up to 3 supporting documents.
router.get('/applications/leave/form', ...student, apps.leaveForm);
router.post('/applications/leave', ...student, uploadMany('attachments', { max: MAX_LEAVE_FILES, exts: LEAVE_FILE_EXTS, maxBytes: MAX_LEAVE_FILE_MB * 1024 * 1024 }), validate(
  oneOf('template', LEAVE_TEMPLATES.map((x) => x.key)), oneOf('leaveType', LEAVE_TYPES, { optional: true }),
  text('leaveReason', { min: 3, max: 200 }), text('details', { min: 20, max: 5000 }),
  body('fromDate').isISO8601().withMessage('must be a date'), body('toDate').isISO8601().withMessage('must be a date'),
), apps.createLeave);
router.get('/applications/:id/pdf', ...auth, validate(idParam()), apps.leavePdf);
router.get('/applications/:id/attachments/:index', ...auth, validate(idParam(), param('index').isInt({ min: 0, max: 9 }).withMessage('must be a file number')), apps.attachment);
router.post('/applications/:id/withdraw', ...student, validate(idParam()), apps.withdraw);
router.get('/applications/office', ...auth, requirePermission(), validate(
  oneOf('status', ['Submitted', 'InReview', 'Approved', 'Rejected', 'Withdrawn'], { optional: true, location: query }),
  oneOf('type', APPLICATION_TYPES, { optional: true, location: query }),
  oneOf('office', SUB_ADMIN_OFFICES, { optional: true, location: query }),
), apps.officeList);
router.get('/applications/:id', ...auth, validate(idParam()), apps.getOne);
router.patch('/applications/:id', ...auth, requirePermission(), validate(
  idParam(), oneOf('status', ['InReview', 'Approved', 'Rejected'], { optional: true }),
  text('remarks', { min: 0, max: 2000, optional: true }), oneOf('office', SUB_ADMIN_OFFICES, { optional: true }),
), apps.decide);

module.exports = router;
