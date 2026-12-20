const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, body, param, text, oneOf } = require('../middleware/validate');
const {
  listSkills,
  listActiveSkills,
  updateBuiltInSkill,
  createCustomSkill,
  updateCustomSkill,
  deleteCustomSkill,
} = require('../controllers/skillController');

router.get('/active', requireAuth, listActiveSkills);
router.get('/', requireAuth, listSkills);
router.put('/builtins/:skillId', requireAuth, validate(
  param('skillId').matches(/^[a-z0-9_]+$/).withMessage('must be a valid skill id'),
  body('enabled').isBoolean({ strict: true }).withMessage('must be true or false'),
), updateBuiltInSkill);
router.post('/custom', requireAuth, validate(
  text('name', { min: 2, max: 60 }),
  text('description', { min: 5, max: 240 }),
  text('instructions', { min: 20, max: 2000 }),
  oneOf('action', ['none', 'create_quiz', 'get_my_learning_data', 'build_study_plan', 'create_lesson_plan'], { optional: true }),
), createCustomSkill);
router.patch('/custom/:skillId', requireAuth, validate(
  param('skillId').isMongoId().withMessage('must be a valid skill id'),
  body('enabled').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  text('name', { min: 2, max: 60, optional: true }),
  text('description', { min: 5, max: 240, optional: true }),
  text('instructions', { min: 20, max: 2000, optional: true }),
  oneOf('action', ['none', 'create_quiz', 'get_my_learning_data', 'build_study_plan', 'create_lesson_plan'], { optional: true }),
), updateCustomSkill);
router.delete('/custom/:skillId', requireAuth, validate(
  param('skillId').isMongoId().withMessage('must be a valid skill id'),
), deleteCustomSkill);

module.exports = router;
