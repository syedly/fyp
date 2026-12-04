const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, query, oneOf } = require('../middleware/validate');
const { getLeaderboard } = require('../controllers/leaderboardController');

router.get('/', requireAuth, validate(
  oneOf('scope', ['global', 'course'], { optional: true, location: query }),
  query('courseId').if(query('scope').equals('course')).isMongoId().withMessage('is required for scope=course'),
), getLeaderboard);

module.exports = router;
