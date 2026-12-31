/**
 * The permission table of an admin account: one row per module with View / Create / Edit / Delete boxes, and its other
 * rights (approve, publish, schedule, …) under Manage. The rows and what an account type may hold come from the server's
 * catalog; the server refuses anything else and checks every request again.
 */
const LEVEL_LABELS = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete' };

const keysOf = (row) => [row.view, row.create, row.edit, row.delete, ...row.manage.map((m) => m.key)].filter(Boolean);

/** The rows an account type may use, without the boxes it may not have. */
export function matrixFor(catalog, adminType) {
  const allowed = new Set(catalog.assignable?.[adminType] || catalog.adminAssignable || []);
  const only = (k) => (k && allowed.has(k) ? k : null);
  return (catalog.matrix || [])
    .map((r) => ({ ...r, view: only(r.view), create: only(r.create), edit: only(r.edit), delete: only(r.delete), manage: r.manage.filter((m) => allowed.has(m.key)) }))
    .filter((r) => keysOf(r).length);
}

export default function PermissionMatrix({ catalog, adminType, value = [], onChange }) {
  const rows = matrixFor(catalog, adminType);
  const areas = [...new Set(rows.map((r) => r.area))];
  const selected = new Set(value);
  const readOnly = !onChange;

  /** A right to change something is useless without seeing it: ticking it ticks View, unticking View clears the row. */
  function toggle(row, key) {
    const next = new Set(selected);
    if (next.has(key)) {
      next.delete(key);
      if (key === row.view) keysOf(row).forEach((k) => next.delete(k));
    } else {
      next.add(key);
      if (row.view) next.add(row.view);
    }
    onChange([...next]);
  }
  function setRows(list, on) {
    const next = new Set(selected);
    list.flatMap(keysOf).forEach((k) => (on ? next.add(k) : next.delete(k)));
    onChange([...next]);
  }
  const box = (row, key, label) => (
    <label className="pmx-box" title={catalog.permissions?.[key]}>
      <input type="checkbox" checked={selected.has(key)} disabled={readOnly} onChange={() => toggle(row, key)} />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="pmx">
      {areas.map((area) => {
        const list = rows.filter((r) => r.area === area);
        const all = list.flatMap(keysOf);
        const count = all.filter((k) => selected.has(k)).length;
        return (
          <section key={area} className="pmx-area" aria-label={catalog.areas?.[area] || area}>
            <header>
              <h4>{catalog.areas?.[area] || area} <span>{count} of {all.length}</span></h4>
              {!readOnly && <button type="button" onClick={() => setRows(list, count < all.length)}>{count < all.length ? 'Tick all' : 'Clear'}</button>}
            </header>
            {list.map((row) => (
              <div key={row.id} className={`pmx-row ${keysOf(row).some((k) => selected.has(k)) ? 'is-on' : ''}`} role="group" aria-label={row.label}>
                <strong>{row.label}</strong>
                <div className="pmx-boxes">
                  {Object.entries(LEVEL_LABELS).map(([level, label]) => <span key={level} className={`pmx-cell ${row[level] ? '' : 'is-none'}`}>{row[level] ? box(row, row[level], label) : <i aria-hidden="true">–</i>}</span>)}
                  {row.manage.length > 0 && <div className="pmx-manage">{row.manage.map((m) => <span key={m.key}>{box(row, m.key, m.label)}</span>)}</div>}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
