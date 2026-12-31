/** "8 of 14 regular classes completed (57.14%)" with the other counts of a course. Makeup classes are counted on their own. */
export function progressText(s) {
  return `${s.completed} of ${s.total} regular classes completed (${s.percent}%)`;
}

export default function ClassProgress({ summary: s, compact = false }) {
  if (!s) return null;
  const m = s.makeup;
  const facts = [
    ['Cancelled', s.cancelled, 'red'], ['Pending', s.pending, 'gray'], ['Not marked', s.notMarked, 'amber'],
    ['Makeup required', m.required, 'amber'], ['Makeup scheduled', m.scheduled, 'blue'], ['Makeup completed', m.completed, 'green'],
  ];
  return (
    <div className={`cprog ${compact ? 'is-compact' : ''}`}>
      <div className="cprog-line"><strong>{compact ? `${s.completed} of ${s.total}` : progressText(s)}</strong>{compact && <span>{s.percent}%</span>}</div>
      <div className="tt-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={s.total} aria-valuenow={s.completed} aria-label={progressText(s)}><div className="tt-progress-fill" style={{ width: `${s.percent}%` }} /></div>
      <p className="cprog-facts">
        {facts.filter(([, n], i) => n > 0 || (!compact && i < 2)).map(([label, n, tone]) => <span key={label} className={`tt-tag tt-${n ? tone : 'gray'}`}>{n} {label.toLowerCase()}</span>)}
      </p>
    </div>
  );
}
