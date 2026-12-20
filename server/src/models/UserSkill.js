const { Schema, model } = require('mongoose');
const { CUSTOM_SKILL_ACTIONS } = require('../services/skillCatalog');

const userSkillSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  nameKey: { type: String, required: true, maxlength: 60 },
  description: { type: String, required: true, trim: true, maxlength: 240 },
  instructions: { type: String, required: true, trim: true, maxlength: 2000 },
  action: { type: String, enum: CUSTOM_SKILL_ACTIONS, default: 'none' },
  enabled: { type: Boolean, default: true },
}, { timestamps: true });

userSkillSchema.index({ userId: 1, nameKey: 1 }, { unique: true });

module.exports = model('UserSkill', userSkillSchema);
