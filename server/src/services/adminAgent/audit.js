const AdminAgentAuditLog = require('../../models/AdminAgentAuditLog');

const SECRET_KEYS = /pass(word)?|secret|token|api[-_]?key|authorization|cookie/i;

/** The tool input as JSON for the audit log: no secrets, long text shortened. */
function redact(value, depth = 0) {
  if (depth > 5) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 60).map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, SECRET_KEYS.test(key) ? '[removed]' : redact(v, depth + 1)]));
  }
  if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}

/** Writes one audit row; an audit failure is logged but never hides the action's own result. */
async function audit({ actor, action, targetType = '', targetId = '', payload = {}, resultStatus, error = '', via = 'ai_chat', proposalId = null }) {
  try {
    await AdminAgentAuditLog.create({
      adminId: actor._id,
      action,
      targetType,
      targetId: String(targetId || '').slice(0, 120),
      payloadJson: JSON.stringify(redact(payload)).slice(0, 20000),
      resultStatus,
      error: String(error || '').slice(0, 2000),
      via,
      proposalId,
    });
  } catch (err) {
    console.error('[admin-agent] audit log write failed:', err.message);
  }
}

module.exports = { audit, redact };
