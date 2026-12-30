// Local-disk storage for uploads: used when Cloudinary is not configured or refuses a file
// (see mediaStorage.js, which callers use instead of this module).
const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const express = require('express');

// UPLOADS_DIR can point at a persistent volume; tests point it at a temporary folder.
const UPLOADS_ROOT = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '../../uploads'));
const GENERATED_DIR = path.join(UPLOADS_ROOT, 'generated');
const WORKSPACE_DIR = path.join(UPLOADS_ROOT, 'workspace');
const PROFILES_DIR = path.join(UPLOADS_ROOT, 'profiles');
const DIRECTORIES = { generated: GENERATED_DIR, workspace: WORKSPACE_DIR, profiles: PROFILES_DIR };

const LOCAL_FILE_URL = /^\/uploads\/(generated|workspace|profiles)\/([a-f0-9-]{36}\.[a-z0-9]{1,5})$/;
const IMAGE_ONLY_KINDS = new Set(['generated', 'profiles']);
const GENERATED_EXTENSIONS = new Set(['png', 'jpg', 'webp']);
// Shown in the browser; every other stored type (DOCX, Markdown, CSV, ...) downloads instead.
const INLINE_EXTENSIONS = new Set(['.png', '.jpg', '.webp', '.pdf', '.txt']);

// Stored files are public by unguessable URL and loaded by the client from another origin,
// so they need a cross-origin resource policy instead of helmet's same-origin default.
function publicUploads(directory) {
  return express.static(directory, {
    index: false,
    dotfiles: 'deny',
    setHeaders(res, filePath) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      if (!INLINE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
        res.setHeader('Content-Disposition', 'attachment');
      }
    },
  });
}

function directoryFor(kind) {
  const directory = DIRECTORIES[kind];
  if (!directory) throw new Error(`Unknown upload kind: ${kind}`);
  return directory;
}

// Saves under a random name so URLs cannot be guessed and user filenames never reach the disk.
async function saveUpload(directory, buffer, extension) {
  await fs.mkdir(directory, { recursive: true });
  const filename = `${randomUUID()}.${extension}`;
  await fs.writeFile(path.join(directory, filename), buffer, { flag: 'wx', mode: 0o644 });
  return filename;
}

// { kind, filename } for a URL of a file saved here, otherwise null.
function parseLocalFileUrl(value) {
  const match = LOCAL_FILE_URL.exec(typeof value === 'string' ? value : '');
  if (!match) return null;
  const [, kind, filename] = match;
  if (IMAGE_ONLY_KINDS.has(kind) && !GENERATED_EXTENSIONS.has(path.extname(filename).slice(1))) return null;
  return { kind, filename };
}

async function removeLocalFile(kind, filename) {
  if (!/^[a-f0-9-]{36}\.[a-z0-9]{1,5}$/.test(filename || '')) return false;
  try {
    await fs.unlink(path.join(directoryFor(kind), filename));
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

module.exports = {
  GENERATED_DIR,
  WORKSPACE_DIR,
  PROFILES_DIR,
  directoryFor,
  parseLocalFileUrl,
  publicUploads,
  removeLocalFile,
  saveUpload,
};
