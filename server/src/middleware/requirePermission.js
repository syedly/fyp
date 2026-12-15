const User = require('../models/User');

/**
 * Backend permission gate for Admin academic modules.
 * SuperAdmin (or empty permissions with adminType SuperAdmin) bypasses checks.
 */
function requirePermission(...needed) {
  return async (req, res, next) => {
    try {
      if (!req.user?.sub) return res.status(401).json({ error: 'Unauthorized' });
      if (req.user.role !== 'Admin') {
        return res.status(403).json({ error: 'Admin access required' });
      }

      const user = await User.findById(req.user.sub)
        .select('role adminType permissions status departmentId')
        .lean();
      if (!user) return res.status(401).json({ error: 'Unauthorized' });
      if (user.status && user.status !== 'Active') {
        return res.status(403).json({ error: 'Account is not active' });
      }

      if (user.adminType === 'SuperAdmin' || !user.adminType) {
        req.adminUser = user;
        return next();
      }

      const perms = new Set(user.permissions || []);
      const ok = needed.some((p) => perms.has(p) || perms.has('*'));
      if (!ok) {
        return res.status(403).json({ error: 'Missing permission', required: needed });
      }

      req.adminUser = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = requirePermission;
