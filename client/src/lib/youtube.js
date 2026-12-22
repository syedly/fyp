/**
 * Extract a YouTube video id from common share/watch/embed URLs.
 */
export function getYouTubeId(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const input = raw.trim();
  if (!input) return null;

  const already = input.match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{6,})/i);
  if (already) return already[1];

  let id = null;
  try {
    const url = new URL(input.startsWith('http') ? input : `https://${input}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      id = url.pathname.split('/').filter(Boolean)[0] || null;
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else if (url.pathname.startsWith('/shorts/')) id = url.pathname.split('/')[2] || null;
      else if (url.pathname.startsWith('/live/')) id = url.pathname.split('/')[2] || null;
      else if (url.pathname.startsWith('/embed/')) id = url.pathname.split('/')[2] || null;
      else if (url.pathname.startsWith('/v/')) id = url.pathname.split('/')[2] || null;
    }
  } catch {
    // Fall through to regex
  }

  if (!id) {
    const m = input.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([a-zA-Z0-9_-]{6,})/i);
    id = m?.[1] || null;
  }

  if (!id || !/^[a-zA-Z0-9_-]{6,}$/.test(id)) return null;
  return id;
}

/**
 * Convert common YouTube share/watch URLs into an embeddable iframe src.
 * Watch pages refuse iframes ("refused to connect"); only /embed/VIDEO_ID works.
 */
export function toYouTubeEmbedUrl(raw) {
  const id = getYouTubeId(raw);
  return id ? `https://www.youtube.com/embed/${id}` : null;
}

export function toYouTubeThumbUrl(raw) {
  const id = getYouTubeId(raw);
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
}
