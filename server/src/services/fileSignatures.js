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

const starts = (buffer, bytes) => buffer.length >= bytes.length && buffer.subarray(0, bytes.length).equals(Buffer.from(bytes));
const isZip = (b) => starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06]); // the second: an empty archive
const isOle = (b) => starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // Word/Excel/PowerPoint 97-2003, and password-protected new files
const isRtf = (b) => b.toString('latin1', 0, 5) === '{\\rtf'; // Word opens .doc files that are RTF inside
const isPdf = (b) => b.subarray(0, 1024).includes('%PDF-'); // readers allow some bytes before the header

/**
 * True when a course file really is what its extension says (an HTML page renamed to .pdf is not). Files that
 * Office opens anyway (a .docx saved as .doc) and pictures with another picture's extension are accepted.
 * Plain text has no signature, so .txt, .md and .csv are not checked.
 */
function contentMatchesExtension(buffer, extension) {
  switch (extension) {
    case 'pdf': return isPdf(buffer);
    case 'doc': return isOle(buffer) || isZip(buffer) || isRtf(buffer);
    case 'xls': case 'ppt': case 'docx': case 'xlsx': case 'pptx': return isOle(buffer) || isZip(buffer);
    case 'zip': return isZip(buffer);
    case 'png': case 'jpg': case 'jpeg': return !!imageFormat(buffer);
    default: return true;
  }
}

module.exports = { imageFormat, workspaceFileType, contentMatchesExtension };
