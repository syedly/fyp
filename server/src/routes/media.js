const router = require('express').Router();
const multer = require('multer');
const requireAuth = require('../middleware/auth');
const { uploadGeneratedImage } = require('../controllers/mediaController');

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      return callback(null, true);
    }
    const error = new Error('Choose a PNG, JPEG, or WebP image.');
    error.status = 400;
    error.code = 'VALIDATION_ERROR';
    callback(error);
  },
});

router.post('/upload', requireAuth, imageUpload.single('imageFile'), uploadGeneratedImage);

module.exports = router;
