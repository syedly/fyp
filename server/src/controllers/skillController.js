const mongoose = require('mongoose');
const User = require('../models/User');
const UserSkill = require('../models/UserSkill');
const {
  BUILT_IN_SKILLS,
  BUILT_IN_SKILL_IDS,
  CUSTOM_SKILL_ACTIONS,
  DEFAULT_ENABLED_SKILLS,
  LATER_DEFAULT_SKILLS,
} = require('../services/skillCatalog');

const MAX_CUSTOM_SKILLS = 20;

// A built-in skill is only ever on for the roles it is made for (the Skills page hides the others too).
const forRole = (role) => new Set(BUILT_IN_SKILLS.filter((skill) => skill.audience.includes(role)).map((skill) => skill.id));

/**
 * The built-in skills that are on for this user: their saved list, plus skills added after their account was made
 * (LATER_DEFAULT_SKILLS) unless they turned those off, limited to the skills made for their role.
 */
function enabledBuiltIns(user) {
  const saved = Array.isArray(user.enabledSkills) ? user.enabledSkills : DEFAULT_ENABLED_SKILLS;
  const turnedOff = new Set(user.disabledSkills || []);
  const allowed = forRole(user.role);
  const ids = [...saved, ...LATER_DEFAULT_SKILLS.filter((id) => !turnedOff.has(id))];
  return [...new Set(ids.filter((id) => BUILT_IN_SKILL_IDS.includes(id) && allowed.has(id)))];
}

function customSkillDto(skill) {
  return {
    id: String(skill._id),
    name: skill.name,
    description: skill.description,
    instructions: skill.instructions,
    action: skill.action,
    enabled: skill.enabled,
    createdAt: skill.createdAt,
  };
}

async function findUser(userId) {
  return User.findById(userId).select('enabledSkills disabledSkills role');
}

async function listSkills(req, res, next) {
  try {
    const user = await findUser(req.user.sub);
    if (!user) return res.status(404).json({ error: 'User account not found.' });
    const customSkills = await UserSkill.find({ userId: req.user.sub })
      .sort({ createdAt: -1 })
      .limit(MAX_CUSTOM_SKILLS)
      .lean();
    const enabled = enabledBuiltIns(user);
    res.json({
      builtInSkills: BUILT_IN_SKILLS.map((skill) => ({ ...skill, enabled: enabled.includes(skill.id) })),
      customSkills: customSkills.map(customSkillDto),
    });
  } catch (err) { next(err); }
}

/**
 * Admin assistant tools the AI chat may use for this admin, from their permissions (the endpoints check again).
 * They are not user toggles: an admin gets exactly the tools their role allows.
 */
function adminSkills(authUser) {
  if (authUser?.role !== 'Admin') return [];
  const { accessFor, canSearch } = require('../services/personDossier');
  const { hasPermission } = require('../constants/permissions');
  const out = [];
  if (canSearch(accessFor(authUser))) out.push('admin_people_records');
  if (hasPermission(authUser, 'admin.allocation.view', 'admin.allocation.manage')) out.push('admin_teacher_allocation');
  if (hasPermission(authUser, 'admin.calendar.manage')) out.push('admin_calendar_events');
  return out;
}

async function listActiveSkills(req, res, next) {
  try {
    const user = await findUser(req.user.sub);
    if (!user) return res.status(404).json({ error: 'User account not found.' });
    const customSkills = await UserSkill.find({ userId: req.user.sub, enabled: true })
      .sort({ createdAt: -1 })
      .limit(MAX_CUSTOM_SKILLS)
      .lean();
    res.json({
      enabledBuiltIns: [...enabledBuiltIns(user), ...adminSkills(req.authUser)],
      customSkills: customSkills.map(customSkillDto),
    });
  } catch (err) { next(err); }
}

async function updateBuiltInSkill(req, res, next) {
  try {
    const { skillId } = req.params;
    if (!BUILT_IN_SKILL_IDS.includes(skillId)) {
      return res.status(404).json({ error: 'Built-in skill not found.', code: 'SKILL_NOT_FOUND' });
    }
    const user = await findUser(req.user.sub);
    if (!user) return res.status(404).json({ error: 'User account not found.' });
    if (!forRole(user.role).has(skillId)) {
      return res.status(403).json({ error: 'This skill is not available for your role.', code: 'SKILL_NOT_FOR_ROLE' });
    }
    const enabled = new Set(enabledBuiltIns(user));
    if (req.body.enabled) enabled.add(skillId);
    else enabled.delete(skillId);
    user.enabledSkills = [...enabled];
    // Remember that a later-added skill was turned off, so it does not switch itself back on.
    const off = new Set(user.disabledSkills || []);
    if (req.body.enabled) off.delete(skillId); else if (LATER_DEFAULT_SKILLS.includes(skillId)) off.add(skillId);
    user.disabledSkills = [...off];
    await user.save();
    res.json({ skillId, enabled: enabled.has(skillId) });
  } catch (err) { next(err); }
}

async function createCustomSkill(req, res, next) {
  try {
    const { name, description, instructions } = req.body;
    const action = req.body.action || 'none';
    const nameKey = name.trim().toLocaleLowerCase('en-US');
    const existing = await UserSkill.findOne({ userId: req.user.sub, nameKey }).select('_id');
    if (existing) {
      return res.status(409).json({ error: 'You already have a skill with that name.', code: 'SKILL_NAME_CONFLICT' });
    }
    const count = await UserSkill.countDocuments({ userId: req.user.sub });
    if (count >= MAX_CUSTOM_SKILLS) {
      return res.status(409).json({ error: `You can create up to ${MAX_CUSTOM_SKILLS} custom skills.`, code: 'SKILL_LIMIT_REACHED' });
    }
    if (!CUSTOM_SKILL_ACTIONS.includes(action)) {
      return res.status(400).json({ error: 'Choose a supported skill action.', code: 'VALIDATION_ERROR' });
    }
    const skill = await UserSkill.create({
      userId: req.user.sub,
      name: name.trim(),
      nameKey,
      description: description.trim(),
      instructions: instructions.trim(),
      action,
    });
    res.status(201).json({ skill: customSkillDto(skill) });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'You already have a skill with that name.', code: 'SKILL_NAME_CONFLICT' });
    }
    next(err);
  }
}

async function updateCustomSkill(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.skillId)) {
      return res.status(400).json({ error: 'Skill id is invalid.', code: 'VALIDATION_ERROR' });
    }
    const skill = await UserSkill.findOne({ _id: req.params.skillId, userId: req.user.sub });
    if (!skill) return res.status(404).json({ error: 'Custom skill not found.', code: 'SKILL_NOT_FOUND' });
    const { name, description, instructions, action, enabled } = req.body || {};
    if ([name, description, instructions, action, enabled].every((value) => value === undefined)) {
      return res.status(400).json({ error: 'Provide at least one skill field to update.', code: 'VALIDATION_ERROR' });
    }
    if (name !== undefined) {
      const nameKey = name.trim().toLocaleLowerCase('en-US');
      const existing = await UserSkill.findOne({ userId: req.user.sub, nameKey }).select('_id');
      if (existing && String(existing._id) !== String(skill._id)) {
        return res.status(409).json({ error: 'You already have a skill with that name.', code: 'SKILL_NAME_CONFLICT' });
      }
      skill.name = name.trim();
      skill.nameKey = nameKey;
    }
    if (description !== undefined) skill.description = description.trim();
    if (instructions !== undefined) skill.instructions = instructions.trim();
    if (action !== undefined) skill.action = action;
    if (enabled !== undefined) skill.enabled = enabled;
    await skill.save();
    res.json({ skill: customSkillDto(skill) });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'You already have a skill with that name.', code: 'SKILL_NAME_CONFLICT' });
    }
    next(err);
  }
}

async function deleteCustomSkill(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.skillId)) {
      return res.status(400).json({ error: 'Skill id is invalid.', code: 'VALIDATION_ERROR' });
    }
    const deleted = await UserSkill.findOneAndDelete({ _id: req.params.skillId, userId: req.user.sub });
    if (!deleted) return res.status(404).json({ error: 'Custom skill not found.', code: 'SKILL_NOT_FOUND' });
    res.json({ success: true });
  } catch (err) { next(err); }
}

module.exports = {
  listSkills,
  listActiveSkills,
  updateBuiltInSkill,
  createCustomSkill,
  updateCustomSkill,
  deleteCustomSkill,
};
