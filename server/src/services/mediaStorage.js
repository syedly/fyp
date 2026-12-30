// Where uploaded and generated files are kept: Cloudinary when it is configured, otherwise the local
// uploads folder. A stored file is described by { url, storageProvider, storageKey, resourceType }.
//
// Every Cloudinary failure falls back to (or is reported as) something the app can live with:
// an upload that Cloudinary refuses (for example a 401/403 for a key whose role may not upload raw
// files) is stored locally instead, and a delete it refuses leaves the asset with a clear warning.
const { randomUUID } = require('crypto');
const { v2: cloudinary } = require('cloudinary');
const local = require('./uploadStorage');

const KINDS = ['generated', 'workspace'];
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const IMAGE_EXTENSIONS = '(?:png|jpe?g|webp)';
const UPLOAD_TIMEOUT_MS = 60000;
const PERMISSION_CODES = new Set([401, 403]);
// After Cloudinary refuses an upload for lack of permission, new files skip it for a while,
// so each upload does not wait for a refusal (and log it) before being stored locally.
const PERMISSION_COOLDOWN_MS = 10 * 60 * 1000;
const refusedUntil = new Map();

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cloudinarySettings() {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) return null;
  const folder = (process.env.CLOUDINARY_FOLDER || '').trim().replace(/^\/+|\/+$/g, '') || 'feham';
  return { cloudName, apiKey, apiSecret, folder };
}

// MEDIA_STORAGE=local keeps every new file on this server, even when Cloudinary is configured.
function activeProvider() {
  if ((process.env.MEDIA_STORAGE || '').trim().toLowerCase() === 'local') return 'local';
  return cloudinarySettings() ? 'cloudinary' : 'local';
}

// For logs and warnings: Cloudinary's status and message, never the key or secret.
function describeError(error, settings) {
  let message = String(error?.message || error || 'unknown error');
  for (const secret of [settings?.apiKey, settings?.apiSecret]) {
    if (secret) message = message.split(secret).join('[redacted]');
  }
  return error?.http_code ? `HTTP ${error.http_code}: ${message}` : message;
}

function credentials(settings) {
  return {
    cloud_name: settings.cloudName,
    api_key: settings.apiKey,
    api_secret: settings.apiSecret,
    secure: true,
  };
}

function uploadToCloudinary(settings, buffer, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { ...options, ...credentials(settings), timeout: UPLOAD_TIMEOUT_MS },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
    stream.on('error', reject);
    stream.end(buffer);
  });
}

async function storeLocally(kind, buffer, extension, resourceType) {
  const filename = await local.saveUpload(local.directoryFor(kind), buffer, extension);
  return { url: `/uploads/${kind}/${filename}`, storageProvider: 'local', storageKey: filename, resourceType };
}

/**
 * Stores a file under a random name and returns where it went.
 * kind: 'generated' (AI chat images) or 'workspace' (user uploads).
 */
async function storeFile(kind, buffer, { extension, mimeType }) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown media kind: ${kind}`);
  const resourceType = String(mimeType).startsWith('image/') ? 'image' : 'raw';
  const id = randomUUID();
  return store(kind, buffer, extension, resourceType, (folder) => ({
    // An explicit path gives the same URL shape in fixed- and dynamic-folder accounts.
    // Raw files keep their extension in the public ID, so the URL still names the file type.
    public_id: `${folder}/${kind}/${resourceType === 'raw' ? `${id}.${extension}` : id}`,
    asset_folder: `${folder}/${kind}`,
    overwrite: false,
  }));
}

/**
 * Stores a person's photo under their database id, in a folder per group (students, teachers, staff): a new photo
 * replaces the old one. Cloudinary cuts it to a square around the face and drops the camera data (place, device).
 */
async function storePhoto(group, userId, buffer, { extension }) {
  return store('profiles', buffer, extension, 'image', (folder) => ({
    public_id: `${folder}/profiles/${group}/${userId}`,
    asset_folder: `${folder}/profiles/${group}`,
    overwrite: true,
    invalidate: true,
    transformation: [{ width: 600, height: 600, crop: 'lfill', gravity: 'face' }],
  }));
}

/** Sends the file to Cloudinary with the given placement, or keeps it here when Cloudinary is off or refuses it. */
async function store(kind, buffer, extension, resourceType, placement) {
  const settings = activeProvider() === 'cloudinary' ? cloudinarySettings() : null;
  if (!settings || (refusedUntil.get(resourceType) || 0) > Date.now()) {
    return storeLocally(kind, buffer, extension, resourceType);
  }

  try {
    const result = await uploadToCloudinary(settings, buffer, {
      resource_type: resourceType,
      ...placement(settings.folder),
      unique_filename: false,
    });
    if (!result?.secure_url || !result.public_id) throw new Error('Cloudinary returned no file URL.');
    return {
      url: result.secure_url,
      storageProvider: 'cloudinary',
      storageKey: result.public_id,
      resourceType: result.resource_type || resourceType,
    };
  } catch (error) {
    const refused = PERMISSION_CODES.has(error?.http_code);
    if (refused) refusedUntil.set(resourceType, Date.now() + PERMISSION_COOLDOWN_MS);
    console.warn(refused
      ? `Cloudinary refused to store ${resourceType === 'image' ? 'an image' : 'a raw'} file (${describeError(error, settings)}): its API key `
        + 'lacks upload ("create") permission. Storing new files on this server for the next 10 minutes; '
        + 'use a Cloudinary API key whose role can upload (and delete) assets.'
      : `Cloudinary did not store a ${kind} ${resourceType} file (${describeError(error, settings)}). `
        + 'Stored it on this server instead.');
    return storeLocally(kind, buffer, extension, resourceType);
  }
}

// A file record from before storage metadata existed: work out where it lives from its URL.
function storedFileFromUrl(fileUrl) {
  const localFile = local.parseLocalFileUrl(fileUrl);
  if (localFile) {
    return { storageProvider: 'local', storageKey: localFile.filename, kind: localFile.kind };
  }
  return null;
}

/**
 * Deletes a stored file. Never throws: returns { removed, warning? } so a deleted database record
 * is not undone because the file could not be removed.
 */
async function removeFile({ storageProvider, storageKey, resourceType, fileUrl } = {}) {
  const file = storageProvider && storageKey
    ? { storageProvider, storageKey, kind: local.parseLocalFileUrl(fileUrl)?.kind || 'workspace' }
    : storedFileFromUrl(fileUrl);
  if (!file) return { removed: false };

  if (file.storageProvider === 'local') {
    try {
      return { removed: await local.removeLocalFile(file.kind, file.storageKey) };
    } catch (error) {
      console.error('Could not delete a stored file:', error.message);
      return { removed: false, warning: 'The file could not be removed from this server.' };
    }
  }

  const settings = cloudinarySettings();
  if (!settings) {
    return {
      removed: false,
      warning: 'Cloudinary is not configured, so the file was left in Cloudinary.',
    };
  }
  try {
    const result = await cloudinary.uploader.destroy(storageKey, {
      ...credentials(settings),
      resource_type: resourceType || 'image',
      invalidate: true,
    });
    return { removed: result?.result === 'ok' };
  } catch (error) {
    console.warn(`Cloudinary did not delete ${storageKey} (${describeError(error, settings)}).`);
    return {
      removed: false,
      warning: PERMISSION_CODES.has(error?.http_code)
        ? 'Cloudinary did not allow deleting this file (its API key lacks delete permission). Remove it in the Cloudinary Media Library.'
        : 'The file could not be removed from Cloudinary. Remove it in the Cloudinary Media Library.',
    };
  }
}

// Files this app stored in Cloudinary: https://res.cloudinary.com/<cloud>/<type>/upload/v<n>/<folder>/<kind>/<uuid>...
function cloudinaryUrlPattern(kind, resourceTypes, extension) {
  const settings = cloudinarySettings();
  if (!settings) return null;
  return new RegExp(
    `^https://res\\.cloudinary\\.com/${escapeRegex(settings.cloudName)}/(?:${resourceTypes})/upload/`
    + `(?:v\\d+/)?${escapeRegex(settings.folder)}/${kind}/${UUID}${extension}$`,
  );
}

// An AI-generated chat image this app stored (locally or in Cloudinary).
function isGeneratedImageUrl(value) {
  if (typeof value !== 'string') return false;
  if (local.parseLocalFileUrl(value)?.kind === 'generated') return true;
  return Boolean(cloudinaryUrlPattern('generated', 'image', `\\.${IMAGE_EXTENSIONS}`)?.test(value));
}

// A user's Workspace upload this app stored (locally or in Cloudinary).
function isWorkspaceFileUrl(value) {
  if (typeof value !== 'string') return false;
  if (local.parseLocalFileUrl(value)?.kind === 'workspace') return true;
  return Boolean(cloudinaryUrlPattern('workspace', 'image|raw', '\\.[a-z0-9]{1,5}')?.test(value));
}

function isStoredFileUrl(value) {
  return isGeneratedImageUrl(value) || isWorkspaceFileUrl(value);
}

// For tests: forget earlier permission refusals.
function resetCloudinaryRefusals() {
  refusedUntil.clear();
}

module.exports = {
  activeProvider,
  resetCloudinaryRefusals,
  isGeneratedImageUrl,
  isStoredFileUrl,
  isWorkspaceFileUrl,
  removeFile,
  storeFile,
  storePhoto,
};
