const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { PERMISSIONS, ROLE_PRESETS, PERMISSION_GROUPS } = require('../constants/permissions');

function escapeRegex(s = '') {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function publicUser(u) {
  if (!u) return null;
  const o = u.toObject ? u.toObject() : { ...u };
  delete o.passwordHash;
  delete o.refreshTokenHash;
  return o;
}

function permissionCatalog(req, res) {
  res.json({ permissions: PERMISSIONS, presets: ROLE_PRESETS, groups: PERMISSION_GROUPS });
}

async function listUsers(req, res, next) {
  try {
    const q = {};
    if (req.query.role) q.role = req.query.role;
    if (req.query.status) q.status = req.query.status;
    if (req.query.adminType) q.adminType = req.query.adminType;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = [{ name: r }, { email: r }];
    }
    if (req.adminUser?.adminType === 'DepartmentCoordinator' && req.adminUser.departmentId) {
      q.departmentId = req.adminUser.departmentId;
    }
    const items = await User.find(q)
      .select('-passwordHash -refreshTokenHash')
      .populate('departmentId', 'name code')
      .populate('programId', 'name code')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createUser(req, res, next) {
  try {
    const {
      name, email, password, role, roles, adminType, permissions, departmentId, programId, status,
    } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || !role) {
      return res.status(400).json({ error: 'Name, email, password, and role are required' });
    }
    if (!['Student', 'Teacher', 'Admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid primary role' });
    }
    if (role === 'Admin' && adminType === 'SuperAdmin' && req.adminUser?.adminType !== 'SuperAdmin') {
      return res.status(403).json({ error: 'Only Super Admin can create Super Admin accounts' });
    }

    const exists = await User.findOne({ email: email.trim().toLowerCase() });
    if (exists) return res.status(409).json({ error: 'Email already registered' });

    const passwordHash = await bcrypt.hash(String(password), 12);
    const user = await User.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash,
      role,
      roles: Array.isArray(roles) && roles.length ? roles : [role],
      adminType: role === 'Admin' ? (adminType || 'AdminStaff') : null,
      permissions: Array.isArray(permissions) ? permissions : (ROLE_PRESETS[adminType || role] || []),
      departmentId: departmentId || null,
      programId: programId || null,
      status: status || 'Active',
    });
    res.status(201).json({ user: publicUser(user) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Email already registered' });
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (String(user._id) === String(req.user.sub) && req.body.permissions) {
      // prevent self privilege escalation of permission list by non-super
      if (req.adminUser?.adminType !== 'SuperAdmin') {
        return res.status(403).json({ error: 'You cannot change your own permissions' });
      }
    }

    const body = req.body || {};
    if (body.name != null) user.name = body.name.trim();
    if (body.email != null) user.email = body.email.trim().toLowerCase();
    if (body.role && ['Student', 'Teacher', 'Admin'].includes(body.role)) user.role = body.role;
    if (Array.isArray(body.roles)) user.roles = body.roles;
    if (body.adminType !== undefined) {
      if (body.adminType === 'SuperAdmin' && req.adminUser?.adminType !== 'SuperAdmin') {
        return res.status(403).json({ error: 'Only Super Admin can assign Super Admin' });
      }
      user.adminType = user.role === 'Admin' ? body.adminType : null;
    }
    if (Array.isArray(body.permissions)) {
      if (req.adminUser?.adminType !== 'SuperAdmin' && String(user._id) === String(req.user.sub)) {
        return res.status(403).json({ error: 'Cannot grant yourself permissions' });
      }
      user.permissions = body.permissions;
    }
    if (body.departmentId !== undefined) user.departmentId = body.departmentId || null;
    if (body.programId !== undefined) user.programId = body.programId || null;
    if (body.status) user.status = body.status;
    if (body.password) {
      user.passwordHash = await bcrypt.hash(String(body.password), 12);
      user.refreshTokenHash = null;
    }
    await user.save();
    res.json({ user: publicUser(user) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Email already registered' });
    next(err);
  }
}

async function resetPassword(req, res, next) {
  try {
    const { password } = req.body || {};
    if (!password || String(password).length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    user.passwordHash = await bcrypt.hash(String(password), 12);
    user.refreshTokenHash = null;
    await user.save();
    res.json({ success: true, message: 'Password reset' });
  } catch (err) { next(err); }
}

module.exports = {
  permissionCatalog,
  listUsers,
  createUser,
  updateUser,
  resetPassword,
};
