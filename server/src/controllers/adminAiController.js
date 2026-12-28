/**
 * Admin AI assistant data endpoints (/api/admin-ai). The Feham AI chat calls these with the admin's own token, so
 * every permission and department rule applies to the AI exactly as it does on screen:
 *   - people: find a student / teacher from anything typed, their complete record, and that record as a PDF;
 *   - allocation: unassigned course offerings with ranked teachers, and assigning one (Course Allocation — Manage).
 * Calendar events from the chat use the existing /api/calendar/events (University Calendar permission).
 */
const { accessFor, canSearch, searchPeople, dossierFor } = require('../services/personDossier');
const { sendDossierPdf, dossierSections } = require('../services/dossierPdf');
const { allocationGaps, offeringCourse } = require('../services/aiAllocation');
const { coordinatorDept } = require('../services/offeringScope');
const ta = require('../services/teacherAcademics');
const { notify } = require('../services/notify');
const { getSettings } = require('../services/settings');
const { writeAuditLog, clientIp } = require('../middleware/audit');
const { isSuperAdmin, hasPermission } = require('../constants/permissions');

const NO_ACCESS = { error: 'You do not have permission to look up students or teachers', code: 'MISSING_PERMISSION' };
const NOT_FOUND = { error: 'No student or teacher with that id is in your access', code: 'NOT_FOUND' };

function access(req, res) {
  const a = accessFor(req.authUser);
  if (!canSearch(a)) { res.status(403).json(NO_ACCESS); return null; }
  return a;
}

/** Viewing someone's full record is logged (who looked at whom, from where). */
function logView(req, d, what) {
  const u = req.authUser || {};
  writeAuditLog({
    actorId: req.user.sub, actorName: u.name || '', actorEmail: u.email || '', actorRole: u.role || '', actorAdminType: u.adminType || '',
    action: 'view', method: 'GET', path: req.originalUrl.split('?')[0].slice(0, 300), resource: 'person-record', resourceId: String(req.params.id),
    statusCode: 200, success: true, ip: clientIp(req), userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    changes: { viewed: what, person: d.account?.name, type: d.type },
  });
}

async function people(req, res, next) {
  try {
    const a = access(req, res);
    if (!a) return;
    const items = await searchPeople(req.query.q, a, { role: req.query.role || '', limit: req.query.limit });
    res.json({ query: req.query.q, count: items.length, items });
  } catch (err) { next(err); }
}

async function person(req, res, next) {
  try {
    const a = access(req, res);
    if (!a) return;
    const d = await dossierFor(req.params.id, a);
    if (!d) return res.status(404).json(NOT_FOUND);
    logView(req, d, 'record');
    const out = { record: d, reportPage: `/admin/people/report/${req.params.id}`, pdf: `/api/admin-ai/people/${req.params.id}/pdf` };
    // The report page shows the same labelled sections as the PDF.
    if (req.query.view === 'sections') out.sections = dossierSections(d);
    res.json(out);
  } catch (err) { next(err); }
}

async function personPdf(req, res, next) {
  try {
    const a = access(req, res);
    if (!a) return;
    const d = await dossierFor(req.params.id, a);
    if (!d) return res.status(404).json(NOT_FOUND);
    logView(req, d, 'pdf');
    const settings = await getSettings();
    const id = d.academic?.rollNumber || d.employment?.facultyId || req.params.id;
    const name = String(d.account?.name || 'record').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
    sendDossierPdf(res, d, { university: settings.universityName, filename: `${name}-${String(id).replace(/[^\w-]+/g, '')}-record.pdf` });
  } catch (err) { next(err); }
}

async function gaps(req, res, next) {
  try {
    const result = await allocationGaps({ q: req.query.q, deptId: coordinatorDept(req.adminUser), limit: req.query.limit });
    res.json({
      ...result,
      canAssign: isSuperAdmin(req.adminUser) || hasPermission(req.adminUser, 'admin.allocation.manage'),
    });
  } catch (err) { next(err); }
}

async function assign(req, res, next) {
  try {
    const { offeringId, teacherId, instructorRole = 'Primary', overrideWorkload, overrideReason } = req.body;
    const found = await offeringCourse(offeringId);
    if (!found?.course) return res.status(404).json({ error: 'Course offering not found', code: 'NOT_FOUND' });
    const dept = coordinatorDept(req.adminUser);
    if (dept && String(found.course.departmentId) !== dept) {
      return res.status(403).json({ error: 'This course belongs to another department', code: 'FORBIDDEN' });
    }
    const result = await ta.assignTeacher({
      offeringId, teacherId, role: instructorRole, override: overrideWorkload === true, reason: overrideReason, actor: req.authUser,
    });
    const { course, offering } = found;
    notify(req.app.get('io'), [teacherId], {
      type: 'allocation',
      title: `New course assignment: ${course.code} ${course.title}`,
      body: `${result.allocation.instructorRole === 'Assistant' ? 'Assistant' : 'Primary'} teacher · section ${offering.sectionId?.name || '-'} · ${course.creditHours} credit hours`,
      link: '/teacher/dashboard',
    });
    res.status(201).json({
      item: {
        allocationId: result.allocation.allocationId,
        role: result.allocation.instructorRole,
        offeringCode: offering.offeringId,
        section: offering.sectionId?.name || null,
        course: { code: course.code, title: course.title, creditHours: course.creditHours },
        teacher: { _id: result.teacher._id, name: result.teacher.name },
        override: !!result.allocation.workloadOverride,
      },
      workload: result.workload,
    });
  } catch (err) {
    if (err instanceof ta.AssignmentError) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    next(err);
  }
}

module.exports = { people, person, personPdf, gaps, assign };
