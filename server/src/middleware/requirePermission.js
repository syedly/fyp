const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { scopeGuard, scopeDepts, deny } = require('../services/adminScope');

/**
 * Server-side permission gate for admin modules. Use after requireAuth (which loads req.authUser fresh from
 * the database and has already rejected inactive accounts).
 *
 * - Only role Admin passes.
 * - A Super Admin passes every check.
 * - Everyone else needs at least ONE of the listed permissions among their stored checkboxes.
 *   An admin with no adminType or no permissions gets nothing (there is no implicit bypass).
 * - requirePermission() with no arguments only requires an active admin account.
 * - A Department Coordinator or Faculty Dean must also stay inside their area (services/adminScope.js).
 * Sets req.adminUser for controllers (department scoping, Super Admin rules).
 */
function requirePermission(...needed) {
  return (req, res, next) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    if (user.role !== 'Admin') {
      return res.status(403).json({ error: 'Admin access required', code: 'FORBIDDEN' });
    }
    if (needed.length && !isSuperAdmin(user) && !hasPermission(user, ...needed)) {
      return res.status(403).json({ error: 'You do not have permission for this action', code: 'MISSING_PERMISSION', required: needed });
    }
    req.adminUser = user;
    if (!scopeDepts(user)) return next();
    return scopeGuard(user, req.originalUrl.split('?')[0], req.params, req.query, req.body)
      .then((ok) => (ok ? next() : deny(res)), next);
  };
}

/** Super Admin only (e.g. creating other admins). */
function requireSuperAdmin(req, res, next) {
  if (!isSuperAdmin(req.authUser)) {
    return res.status(403).json({ error: 'Only the Super Admin can do this', code: 'SUPER_ADMIN_ONLY' });
  }
  req.adminUser = req.authUser;
  next();
}

module.exports = requirePermission;
module.exports.requirePermission = requirePermission;
module.exports.requireActiveAdmin = requirePermission();
module.exports.requireSuperAdmin = requireSuperAdmin;
