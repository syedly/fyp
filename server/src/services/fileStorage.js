/**
 * Course files (materials, assignment briefs, student submissions) kept on disk under server/storage/<area>/.
 * Files get random names (the original name is kept only in the database) and are never served statically:
 * every download goes through a route that checks the caller's access first, then calls sendStoredFile().
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { contentMatchesExtension } = require('./fileSignatures');

// STORAGE_DIR can point at a persistent volume (a host's own disk is emptied on every deploy).
const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR || path.join(__dirname, '..', '..', 'storage'));
const AREAS = ['materials', 'assignments', 'submissions', 'applications'];
const MAX_BYTES = 20 * 1024 * 1024;

// Extension -> MIME types browsers commonly send for it.
const ALLOWED = {
  pdf: ['application/pdf'],
  ppt: ['application/vnd.ms-powerpoint'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  doc: ['application/msword'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xls: ['application/vnd.ms-excel'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  txt: ['text/plain'],
  md: ['text/markdown', 'text/plain'],
  csv: ['text/csv', 'application/vnd.ms-excel', 'text/plain'],
  png: ['image/png'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  zip: ['application/zip', 'application/x-zip-compressed'],
};
const GENERIC = ['application/octet-stream', ''];
const ALLOWED_TEXT = Object.keys(ALLOWED).map((e) => `.${e}`).join(', ');

const extOf = (name = '') => path.extname(name).slice(1).toLowerCase();

function badFile(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'VALIDATION_ERROR';
  return err;
}

/** Runs a multer handler, then checks that each file's bytes are what its extension says. */
const withContentCheck = (handler) => (req, res, next) => handler(req, res, (err) => {
  if (err) return next(err);
  const bad = [req.file, ...(Array.isArray(req.files) ? req.files : [])]
    .find((f) => f?.buffer?.length && !contentMatchesExtension(f.buffer, extOf(f.originalname)));
  return bad ? next(badFile('The file does not match its extension')) : next();
});

/** multer middleware for one optional file field (default "file"), kept in memory until saveUpload(). */
function uploadOne(field = 'file') {
  return withContentCheck(multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 30 },
    fileFilter: (req, file, cb) => {
      const types = ALLOWED[extOf(file.originalname)];
      if (!types) return cb(badFile(`This file type is not allowed. Allowed: ${ALLOWED_TEXT}`));
      if (!types.includes(file.mimetype) && !GENERIC.includes(file.mimetype)) return cb(badFile('The file does not match its extension'));
      cb(null, true);
    },
  }).single(field));
}

/**
 * multer middleware for up to `max` files in one field, limited to the given extensions and size
 * (e.g. supporting documents of a leave application).
 */
function uploadMany(field, { max = 3, exts = Object.keys(ALLOWED), maxBytes = MAX_BYTES } = {}) {
  const allowedText = exts.map((e) => `.${e}`).join(', ');
  const handler = withContentCheck(multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: max, fields: 30 },
    fileFilter: (req, file, cb) => {
      const ext = extOf(file.originalname);
      const types = exts.includes(ext) ? ALLOWED[ext] : null;
      if (!types) return cb(badFile(`This file type is not allowed. Allowed: ${allowedText}`));
      if (!types.includes(file.mimetype) && !GENERIC.includes(file.mimetype)) return cb(badFile('The file does not match its extension'));
      cb(null, true);
    },
  }).array(field, max));
  return (req, res, next) => { req.uploadLimitMb = Math.round(maxBytes / 1048576); handler(req, res, next); };
}

/** Writes an uploaded file to storage/<area>/ and returns the metadata to store with the document. */
async function saveUpload(area, file) {
  if (!AREAS.includes(area)) throw new Error(`unknown storage area ${area}`);
  if (!file || !file.buffer?.length) return null;
  const dir = path.join(STORAGE_ROOT, area);
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = extOf(file.originalname);
  const storedName = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.promises.writeFile(path.join(dir, storedName), file.buffer, { flag: 'wx' });
  const types = ALLOWED[ext];
  return {
    storedName,
    originalName: path.basename(file.originalname).replace(/[^\w.\- ()]/g, '_').slice(0, 200) || `file.${ext}`,
    mimeType: types.includes(file.mimetype) ? file.mimetype : types[0],
    size: file.size,
  };
}

const STORED_NAME = /^[a-f0-9]{32}\.[a-z0-9]{1,5}$/;
const storedPath = (area, storedName) => (AREAS.includes(area) && STORED_NAME.test(storedName || '') ? path.join(STORAGE_ROOT, area, storedName) : null);

/** Deletes a stored file; ignores files that are already gone. */
async function removeStored(area, file) {
  const p = storedPath(area, file?.storedName);
  if (p) await fs.promises.unlink(p).catch(() => {});
}

/** Streams a stored file as a download (after the caller has checked access). */
function sendStoredFile(res, area, file) {
  const p = storedPath(area, file?.storedName);
  if (!p || !fs.existsSync(p)) return res.status(404).json({ error: 'File not found', code: 'FILE_MISSING' });
  res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${file.originalName || 'download'}"; filename*=UTF-8''${encodeURIComponent(file.originalName || 'download')}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return fs.createReadStream(p).pipe(res);
}

/** The content of a stored file, or null when it is gone. */
async function readStored(area, file) {
  const p = storedPath(area, file?.storedName);
  return p ? fs.promises.readFile(p).catch(() => null) : null;
}

/** Public part of the file metadata (never the stored name). */
const fileInfo = (file) => (file?.originalName ? { originalName: file.originalName, mimeType: file.mimeType, size: file.size } : null);

/** Mongoose sub-schema definition for a stored file. */
const fileSchemaDef = {
  storedName: String,
  originalName: String,
  mimeType: String,
  size: Number,
};

module.exports = { uploadOne, uploadMany, saveUpload, removeStored, sendStoredFile, readStored, fileInfo, fileSchemaDef, MAX_BYTES, ALLOWED_TEXT, STORAGE_ROOT };
