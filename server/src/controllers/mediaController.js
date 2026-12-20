const { imageFormat } = require('../services/fileSignatures');
const { storeFile } = require('../services/mediaStorage');

// Called by the AI engine with an image it generated for a chat reply.
async function uploadGeneratedImage(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a PNG, JPEG, or WebP image.' });
    const format = imageFormat(req.file.buffer);
    if (!format || format.mimeType !== req.file.mimetype) {
      return res.status(400).json({ error: 'The uploaded file is not a supported image.' });
    }

    const stored = await storeFile('generated', req.file.buffer, format);
    res.status(201).json({
      // A Cloudinary secure_url, or /uploads/generated/... when the image is kept on this server.
      imageUrl: stored.url,
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      resourceType: stored.resourceType,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { imageFormat, uploadGeneratedImage };
