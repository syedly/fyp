const { Schema, model } = require('mongoose');

/**
 * One row per create / update / delete request (and per login attempt): who, what, when, from which IP.
 * Written by middleware/audit.js and authController; read on the Super Admin "Audit Logs" page.
 */
const auditLogSchema = new Schema({
  actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  actorName: { type: String, default: '' },
  actorEmail: { type: String, default: '', index: true },
  actorRole: { type: String, default: '' },
  actorAdminType: { type: String, default: '' },
  action: { type: String, required: true, index: true }, // create | update | delete | login | login-failed | <verb>
  method: { type: String, default: '' },
  path: { type: String, default: '' },
  resource: { type: String, default: '', index: true }, // e.g. academic/departments
  resourceId: { type: String, default: '' },
  statusCode: { type: Number, default: 0 },
  success: { type: Boolean, default: true, index: true },
  ip: { type: String, default: '' },
  userAgent: { type: String, default: '' },
  changes: { type: Schema.Types.Mixed, default: null }, // request body summary, secrets redacted
  createdAt: { type: Date, default: Date.now, index: true },
});

auditLogSchema.index({ createdAt: -1, resource: 1 });

module.exports = model('AuditLog', auditLogSchema);
