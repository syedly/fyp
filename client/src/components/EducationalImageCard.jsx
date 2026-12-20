import { useEffect, useState } from 'react';
import { Loader2, X, ZoomIn } from 'lucide-react';
import { publicMediaUrl } from '../lib/api';

export default function EducationalImageCard({
  imageUrl,
  caption = '',
  loading = false,
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const src = publicMediaUrl(imageUrl);

  useEffect(() => {
    if (!expanded) return undefined;
    const closeOnEscape = (event) => { if (event.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [expanded]);

  if (loading && !imageUrl) {
    return (
      <div role="status" className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex aspect-video items-center justify-center bg-slate-100 text-sm text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Generating educational visual…
        </div>
      </div>
    );
  }
  if (!imageUrl) return null;

  return (
    <figure className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="relative block min-h-40 w-full bg-slate-50 text-left"
        aria-label="Expand educational visual"
      >
        {!loaded && !failed && (
          <div className="absolute inset-0 flex aspect-video items-center justify-center bg-slate-100">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-500" />
          </div>
        )}
        {failed ? (
          <div className="flex aspect-video items-center justify-center px-4 text-sm text-slate-500">
            This visual could not be loaded.
          </div>
        ) : (
          <img
            src={src}
            alt={caption || 'Educational diagram'}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`max-h-96 w-full object-contain transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`}
          />
        )}
        {!failed && (
          <span className="absolute bottom-2 right-2 rounded-full bg-slate-900/70 p-1.5 text-white">
            <ZoomIn size={15} />
          </span>
        )}
      </button>
      {caption && <figcaption className="px-3 py-2 text-xs leading-relaxed text-slate-600">{caption}</figcaption>}
      {expanded && !failed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={caption || 'Expanded educational visual'}
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/85 p-4"
        >
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Close expanded visual"
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
          >
            <X size={20} />
          </button>
          <img
            src={src}
            alt={caption || 'Educational diagram'}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] max-w-full rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </figure>
  );
}
