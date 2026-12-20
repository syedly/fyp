// Identifies uploads by their bytes, not by the client's filename or MIME claim.

function imageFormat(buffer) {
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) return { extension: 'png', mimeType: 'image/png' };
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', mimeType: 'image/jpeg' };
  }
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) return { extension: 'webp', mimeType: 'image/webp' };
  return null;
}

const OFFICE_TYPES = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const TEXT_TYPES = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
};
const utf8 = new TextDecoder('utf-8', { fatal: true });

function decodedText(buffer) {
  if (buffer.includes(0)) return null;
  try {
    return utf8.decode(buffer);
  } catch {
    return null;
  }
}

// Returns { extension, mimeType, text? } for a supported Workspace file, or null.
// HTML, SVG, scripts and executables are never accepted, so served files cannot run in the page.
function workspaceFileType(buffer, originalFilename = '') {
  const image = imageFormat(buffer);
  if (image) return image;
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') {
    return { extension: 'pdf', mimeType: 'application/pdf' };
  }
  const extension = (originalFilename.split('.').pop() || '').toLowerCase();
  if (
    OFFICE_TYPES[extension]
    && buffer.length >= 4
    && buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
    && buffer.includes('[Content_Types].xml')
  ) return { extension, mimeType: OFFICE_TYPES[extension] };
  if (TEXT_TYPES[extension]) {
    const text = decodedText(buffer);
    if (text !== null) {
      return {
        extension: extension === 'markdown' ? 'md' : extension,
        mimeType: TEXT_TYPES[extension],
        text,
      };
    }
  }
  return null;
}

module.exports = { imageFormat, workspaceFileType };
