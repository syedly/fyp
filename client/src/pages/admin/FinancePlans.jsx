/**
 * Accounts office, spec v2 Phase 12: installment plans (which ones students may choose and how they split),
 * scholarships / concessions, and a voucher's plan. The server checks finance.* permissions on every call.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { friendlyError } from '../../lib/api';
import * as academic from '../../lib/academicStore';
import * as fin from '../../lib/financeStore';
import {
  DataTable, EmptyState, ErrorState, Field, FormActions, FormGrid, Modal, PrimaryAdd, RowActions,
} from '../../components/admin/AcademicUI';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

function PlanForm({ item, onClose, onSaved }) {
  const [f, setF] = useState(item
    ? { name: item.name, description: item.description || '', installments: item.installments, intervalMonths: item.intervalMonths, percents: (item.percents || []).join(', '), minAmount: item.minAmount || 0, active: item.active, order: item.order || 0 }
    : { name: '', description: '', installments: 2, intervalMonths: 1, percents: '', minAmount: 0, active: true, order: 10 });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const n = Number(f.installments) || 1;
  const shares = f.percents.trim() ? f.percents.split(/[,\s/]+/).filter(Boolean).map(Number) : [];
  const shareSum = shares.reduce((a, b) => a + b, 0);
  async function save(e) {
    e.preventDefault();
    if (shares.length && (shares.length !== n || Math.abs(shareSum - 100) > 0.001)) { setErr(`Give ${n} shares that add up to 100 (now ${shares.length} adding up to ${shareSum}), or leave it empty for equal parts.`); return; }
    setSaving(true); setErr('');
    const body = { name: f.name, description: f.description, installments: n, intervalMonths: Number(f.intervalMonths), percents: shares.length ? shares : null, minAmount: Number(f.minAmount) || 0, active: f.active, order: Number(f.order) || 0 };
    try {
      if (item) await fin.updatePlan(item._id, body); else await fin.createPlan(body);
      onSaved(item ? 'Plan updated' : 'Plan created');
    } catch (x) { setErr(friendlyError(x)); } finally { setSaving(false); }
  }
  return (
    <Modal title={item ? 'Edit installment plan' : 'New installment plan'} subtitle="Students choose a plan for their semester fee voucher before its due date." onClose={onClose} wide>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <FormGrid>
          <Field label="Name" required><input className="feham-field" required maxLength={80} value={f.name} onChange={set('name')} placeholder="e.g. Three installments" /></Field>
          <Field label="Number of installments" required><input type="number" min={1} max={12} className="feham-field" required value={f.installments} onChange={set('installments')} /></Field>
          <Field label="Months between installments"><input type="number" min={0} max={6} className="feham-field" value={n === 1 ? 0 : f.intervalMonths} disabled={n === 1} onChange={set('intervalMonths')} /></Field>
          <Field label="Shares in % (optional)"><input className="feham-field" value={f.percents} onChange={set('percents')} placeholder={n > 1 ? `Equal parts, or e.g. ${n === 2 ? '60, 40' : '50, 25, 25'}` : 'Not needed'} disabled={n === 1} /></Field>
          <Field label="Only for fees of at least (Rs)"><input type="number" min={0} className="feham-field" value={f.minAmount} onChange={set('minAmount')} /></Field>
          <Field label="Order in the list"><input type="number" min={0} max={1000} className="feham-field" value={f.order} onChange={set('order')} /></Field>
          <Field label="Description" className="afac-modal-span"><input className="feham-field" maxLength={300} value={f.description} onChange={set('description')} placeholder="Shown to students" /></Field>
          <label className="text-sm flex items-center gap-2 afac-modal-span"><input type="checkbox" checked={f.active} onChange={set('active')} /> Offered to students</label>
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

export function PlansTab({ can, flash }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => fin.listPlans().then((d) => setItems(d.items)).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  const manage = can('finance.fees.manage');
  async function toggle(p) {
    try { await fin.updatePlan(p._id, { active: !p.active }); flash(p.active ? `${p.name} is no longer offered` : `${p.name} is offered again`); load(); } catch (e) { setErr(friendlyError(e)); }
  }
  return (
    <>
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <p className="text-sm text-gray-600 max-w-2xl">Students pick one of the offered plans for a semester fee voucher, before its due date and before paying anything. The first installment is due on the voucher&apos;s due date. A late fine runs on each installment that is overdue. Changing a plan here does not change vouchers already on it.</p>
        {manage && <PrimaryAdd label="New plan" onClick={() => setEditing('new')} />}
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={!items && !err}
        rows={items || []}
        empty={<EmptyState title="No plans" />}
        columns={[
          { key: 'n', label: 'Plan', render: (p) => <span>{p.name}<div className="text-xs text-gray-400">{p.description}</div></span> },
          { key: 's', label: 'Split', render: (p) => fin.planText(p) },
          { key: 'm', label: 'Minimum fee', render: (p) => (p.minAmount ? fin.rs(p.minAmount) : 'Any') },
          { key: 'u', label: 'Vouchers on it', render: (p) => p.vouchers },
          { key: 'a', label: 'Offered', render: (p) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${p.active ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>{p.active ? 'Yes' : 'No'}</span> },
          {
            key: 'x', label: '', render: (p) => manage && (
              <RowActions>
                <button type="button" className="tdash-btn-ghost" onClick={() => setEditing(p)}>Edit</button>
                <button type="button" className="tdash-btn-ghost" onClick={() => toggle(p)}>{p.active ? 'Switch off' : 'Offer'}</button>
              </RowActions>
            ),
          },
        ]}
      />
      {editing && <PlanForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { flash(m); setEditing(null); load(); }} />}
    </>
  );
}

function ConcessionForm({ onClose, onSaved }) {
  const [lookups, setLookups] = useState({});
  const [f, setF] = useState({ studentId: '', kind: 'Scholarship', title: '', by: 'percent', value: '', semesterId: '', remarks: '' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { academic.fetchLookups().then(setLookups).catch(() => {}); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault(); setSaving(true); setErr('');
    try {
      const r = await fin.createConcession({ studentId: f.studentId, kind: f.kind, title: f.title, [f.by]: Number(f.value), semesterId: f.semesterId || undefined, remarks: f.remarks });
      onSaved(`${f.kind} saved${r.appliedTo ? ` and applied to ${r.appliedTo} open voucher(s)` : ''}`);
    } catch (x) { setErr(friendlyError(x)); } finally { setSaving(false); }
  }
  return (
    <Modal title="Grant a scholarship or concession" subtitle="Applied as a discount on the student's semester fee vouchers: open ones now, new ones when issued." onClose={onClose} wide>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <FormGrid>
          <Field label="Student" required className="afac-modal-span">
            <select className="feham-field" required value={f.studentId} onChange={set('studentId')}>
              <option value="">Select</option>{(lookups.students || []).map((s) => <option key={s._id} value={s._id}>{s.name} — {s.email}</option>)}
            </select>
          </Field>
          <Field label="Type"><select className="feham-field" value={f.kind} onChange={set('kind')}><option>Scholarship</option><option>Concession</option></select></Field>
          <Field label="Title" required><input className="feham-field" required maxLength={120} value={f.title} onChange={set('title')} placeholder="e.g. Merit scholarship, Sibling concession" /></Field>
          <Field label="Discount as">
            <select className="feham-field" value={f.by} onChange={set('by')}><option value="percent">Percentage of the fee</option><option value="amount">Fixed amount (Rs)</option></select>
          </Field>
          <Field label={f.by === 'percent' ? 'Percentage' : 'Amount (Rs)'} required>
            <input type="number" required min={f.by === 'percent' ? 0.01 : 1} max={f.by === 'percent' ? 100 : undefined} step="any" className="feham-field" value={f.value} onChange={set('value')} />
          </Field>
          <Field label="Semester">
            <select className="feham-field" value={f.semesterId} onChange={set('semesterId')}><option value="">Every semester</option>{(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</select>
          </Field>
          <Field label="Remarks"><input className="feham-field" maxLength={500} value={f.remarks} onChange={set('remarks')} /></Field>
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} submitLabel="Grant" />
      </form>
    </Modal>
  );
}

export function ConcessionsTab({ can, flash }) {
  const [status, setStatus] = useState('Active');
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  // Only the newest request may fill the list, so switching the status filter quickly never shows the old list.
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = ++seq.current;
    return fin.listConcessions({ status }).then((d) => { if (n === seq.current) setItems(d.items); }).catch((e) => n === seq.current && setErr(friendlyError(e)));
  }, [status]);
  useEffect(() => { load(); }, [load]);
  const manage = can('finance.vouchers.manage');
  async function revoke(c) {
    if (!window.confirm(`Revoke "${c.title}" for ${c.studentId?.name}? Vouchers already issued keep their discount.`)) return;
    try { await fin.updateConcession(c._id, { status: 'Revoked' }); flash('Revoked'); load(); } catch (e) { setErr(friendlyError(e)); }
  }
  return (
    <>
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <select className="feham-field !w-40" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option>Active</option><option>Revoked</option></select>
        {manage && <PrimaryAdd label="Grant scholarship / concession" onClick={() => setAdding(true)} />}
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={!items && !err}
        rows={items || []}
        empty={<EmptyState title={status === 'Active' ? 'No scholarships or concessions' : 'Nothing revoked'} />}
        columns={[
          { key: 's', label: 'Student', render: (c) => <span>{c.studentId?.name}<div className="text-xs text-gray-400">{c.studentId?.registrationNo || c.studentId?.email}</div></span> },
          { key: 't', label: 'Scholarship / concession', render: (c) => <span>{c.title}<div className="text-xs text-gray-400">{c.kind}{c.remarks ? ` · ${c.remarks}` : ''}</div></span> },
          { key: 'v', label: 'Discount', render: (c) => <strong>{c.percent ? `${c.percent}%` : fin.rs(c.amount)}</strong> },
          { key: 'sem', label: 'Semester', render: (c) => c.semesterId?.name || 'Every semester' },
          { key: 'd', label: 'Granted', render: (c) => <span>{fmtDate(c.createdAt)}<div className="text-xs text-gray-400">{c.createdBy?.name}</div></span> },
          { key: 'x', label: '', render: (c) => manage && c.status === 'Active' && <button type="button" className="tdash-btn-ghost text-red-600" onClick={() => revoke(c)}>Revoke</button> },
        ]}
      />
      {adding && <ConcessionForm onClose={() => setAdding(false)} onSaved={(m) => { flash(m); setAdding(false); load(); }} />}
    </>
  );
}

/** In the voucher detail: the installment schedule, and setting / changing / removing the plan. */
export function VoucherPlan({ v, can, busy, act }) {
  const [plans, setPlans] = useState(null);
  const [planId, setPlanId] = useState('');
  const [first, setFirst] = useState('');
  const editable = can('finance.vouchers.manage') && ['Unpaid', 'Partial'].includes(v.status) && !v.paidAmount;
  useEffect(() => { if (editable) fin.listPlans().then((d) => setPlans(d.items)).catch(() => setPlans([])); }, [editable]);
  return (
    <div className="mt-4 border-t pt-3">
      <h4 className="font-semibold text-sm mb-1">Installments{v.plan ? ` — ${v.plan.name}` : ''}</h4>
      {v.plan && <p className="text-xs text-gray-500 mb-2">{v.plan.byOffice ? 'Set by the office' : 'Chosen by the student'} on {fmtDate(v.plan.chosenAt)}{v.fineAccrued ? ` · fine kept from late installments ${fin.rs(v.fineAccrued)}` : ''}</p>}
      {v.installments ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm [&_td]:px-1 [&_th]:px-1 [&_td]:whitespace-nowrap">
            <thead><tr className="text-left text-gray-500 border-b"><th className="py-1">#</th><th>Due</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th className="text-right">Status</th></tr></thead>
            <tbody>
              {v.installments.map((i) => (
                <tr key={i.no} className="border-b last:border-0"><td className="py-1">{i.no}</td><td>{fmtDate(i.dueDate)}</td><td className="text-right">{fin.rs(i.amount)}</td><td className="text-right">{fin.rs(i.paid)}</td>
                  <td className="text-right"><span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${fin.INSTALLMENT_STYLE[i.status] || ''}`}>{i.status}</span></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-gray-500">One payment, due {fmtDate(v.dueDate)}.{v.feeStructureId && !v.paidAmount && v.status === 'Unpaid' ? ' The student can still choose a plan before the due date.' : ''}</p>}
      {editable && plans && (
        <div className="flex flex-wrap gap-2 items-end mt-2">
          <label className="text-sm">Plan
            <select className="feham-field mt-1" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">Choose…</option>{plans.map((p) => <option key={p._id} value={p._id}>{p.name}{p.active ? '' : ' (not offered)'}</option>)}
            </select>
          </label>
          <label className="text-sm">First due date<input type="date" className="feham-field mt-1" value={first} onChange={(e) => setFirst(e.target.value)} /></label>
          <button type="button" className="tdash-btn-ghost" disabled={busy || !planId} onClick={() => act(() => fin.setVoucherPlan(v._id, planId, first || undefined), 'Plan set; the student was notified')}>{v.plan ? 'Change plan' : 'Set plan'}</button>
          {v.plan && <button type="button" className="tdash-btn-ghost text-red-600" disabled={busy} onClick={() => act(() => fin.setVoucherPlan(v._id, null), 'Plan removed')}>Remove plan</button>}
        </div>
      )}
    </div>
  );
}
