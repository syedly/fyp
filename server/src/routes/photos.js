/** Profile photos of students, teachers and staff. Mounted at /api/photos. */
const router = require('express').Router();
const multer = require('multer');
const requireAuth = require('../middleware/auth');
const { validate, idParam, query } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const { photoLimiter } = require('../middleware/rateLimiter');
const { MAX_PHOTO_BYTES } = require('../services/profilePhotos');
const c = require('../controllers/photoController');

const readPhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 2 },
  fileFilter: (req, file, cb) => {
    if (['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error('The photo must be a PNG, JPEG or WebP picture'), { status: 400, code: 'VALIDATION_ERROR' }));
  },
}).single('photo');
const onePhoto = (req, res, next) => { req.uploadLimitMb = MAX_PHOTO_BYTES / 1048576; readPhoto(req, res, next); };

router.use(requireAuth, plainQuery);

router.get('/', validate(
  query('ids').isString().withMessage('is required').bail()
    .matches(/^[a-f0-9]{24}(,[a-f0-9]{24}){0,99}$/i).withMessage('must be 1 to 100 ids separated by commas'),
), c.list);
router.post('/me', c.allowed, photoLimiter, onePhoto, c.upload);
router.delete('/me', c.allowed, c.remove);
router.post('/:id', validate(idParam('id')), c.allowed, photoLimiter, onePhoto, c.upload);
router.delete('/:id', validate(idParam('id')), c.allowed, c.remove);

module.exports = router;
