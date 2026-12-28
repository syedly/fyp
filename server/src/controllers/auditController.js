const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');

function escapeRegex(s = '') {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Filters shared by the list and the CSV export. */
function buildFilter(q) {
  const filter = {};
  if (q.actorId) filter.actorId = q.actorId;
  if (q.action) filter.action = q.action;
  if (q.resource) filter.resource = new RegExp(`^${escapeRegex(q.resource)}`, 'i');
  if (q.role) filter.actorRole = q.role;
  if (q.outcome === 'success') filter.success = true;
  if (q.outcome === 'failed') filter.success = false;
  if (q.ip) filter.ip = q.ip;
  if (q.search) {
    const r = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = mongoose.trusted([{ actorName: r }, { actorEmail: r }, { path: r }, { resourceId: r }]);
  }
  if (q.from || q.to) {
    const range = {};
    if (q.from) range.$gte = new Date(q.from);
    if (q.to) {
      const to = new Date(q.to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(q.to)) to.setUTCHours(23, 59, 59, 999); // a whole day
      range.$lte = to;
    }
    filter.createdAt = mongoose.trusted(range);
  }
  return filter;
}

async function listAuditLogs(req, res, next) {
  try {
    const page = req.query.page || 1;
    const limit = req.query.limit || 50;
    const filter = buildFilter(req.query);
    const [items, total, actions, resources] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(filter),
      AuditLog.distinct('action'),
      AuditLog.distinct('resource'),
    ]);
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)), facets: { actions: actions.sort(), resources: resources.sort() } });
  } catch (err) { next(err); }
}

const csvCell = (v) => {
  const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Quote, and neutralise spreadsheet formulas (=, +, -, @ at the start).
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

async function exportAuditLogs(req, res, next) {
  try {
    const header = ['time', 'actor', 'email', 'role', 'adminType', 'action', 'method', 'resource', 'resourceId', 'status', 'success', 'ip', 'path', 'changes'];
    // Only the values are read, as one array per row: the field names would repeat 5,000 times over a slow connection.
    const fields = ['$createdAt', '$actorName', '$actorEmail', '$actorRole', '$actorAdminType', '$action', '$method', '$resource', '$resourceId', '$statusCode', '$success', '$ip', '$path', '$changes'];
    const items = await AuditLog.find(buildFilter(req.query), { _id: 0, cells: fields }).sort({ createdAt: -1 }).limit(5000).lean();
    const raw = items.map(({ cells: [time, ...rest] }) => [time?.toISOString(), ...rest]);
    if (req.query.format === 'xlsx') {
      const cells = raw.map((r) => r.map((v) => (v != null && typeof v === 'object' ? JSON.stringify(v) : v == null ? '' : String(v))));
      return require('../services/xlsx').sendXlsx(res, { filename: `feham-audit-${new Date().toISOString().slice(0, 10)}.xlsx`, title: 'Audit log', columns: header, rows: cells, sheet: 'Audit log' });
    }
    const rows = raw.map((r) => r.map(csvCell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="feham-audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send([header.join(','), ...rows].join('\n'));
  } catch (err) { next(err); }
}

module.exports = { listAuditLogs, exportAuditLogs };
