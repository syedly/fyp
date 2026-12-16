/**
 * Accounts office: overview, fee structures, vouchers (generate, one-off, payments, discounts, fine waiver,
 * cancel, PDF, CSV) and defaulters. Tabs and buttons follow finance.* permissions; the server enforces them.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Download, FilePlus2, Receipt, Wallet } from 'lucide-react';
import { ConcessionsTab, PlansTab, VoucherPlan } from './FinancePlans';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as academic from '../../lib/academicStore';
import * as fin from '../../lib/financeStore';
import {
  AcademicShell, DataTable, EmptyState, ErrorState, Field, FormActions, FormGrid, LoadingState, Modal, PageHead, PrimaryAdd, RowActions, Toast, useFlash,
} from '../../components/admin/AcademicUI';

const Pill = ({ status }) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${fin.STATUS_STYLE[status] || ''}`}>{status}</span>;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

function ItemsEditor({ items, setItems }) {
  const set = (i, k, v) => setItems(items.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const total = items.reduce((n, r) => n + (Number(r.amount) || 0), 0);
  return (
    <div className="afac-modal-span">
      <span className="text-sm font-medium">Fee heads *</span>
      {items.map((r, i) => (
        <div key={i} className="flex gap-2 mt-1">
          <input className="feham-field" placeholder="e.g. Tuition" maxLength={80} value={r.head} onChange={(e) => set(i, 'head', e.target.value)} required />
          <input type="number" min={0} className="feham-field !w-40" placeholder="Amount" value={r.amount} onChange={(e) => set(i, 'amount', e.target.value)} required />
          {items.length > 1 && <button type="button" className="text-red-600 text-xs" onClick={() => setItems(items.filter((_, j) => j !== i))}>Remove</button>}
        </div>
      ))}
      <div className="flex justify-between mt-2 text-sm">
        <button type="button" className="tdash-btn-ghost" onClick={() => setItems([...items, { head: '', amount: '' }])}>Add head</button>
        <strong>Total {fin.rs(total)}</strong>
      </div>
    </div>
  );
}

/* ───────── Overview ───────── */

function Overview() {
  const [data, setData] = useState(null);
  const [defs, setDefs] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fin.financeSummary().then(setData).catch((e) => setErr(friendlyError(e)));
    fin.defaulters().then((d) => setDefs(d.items || [])).catch(() => setDefs([]));
  }, []);
  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  const t = data.totals;
  const tiles = [['Billed', fin.rs(t.billed)], ['Collected', fin.rs(t.collected)], ['Outstanding', fin.rs(t.outstanding)], ['Collection rate', t.collectionRate == null ? '—' : `${t.collectionRate}%`], ['Vouchers paid', `${t.paid}/${t.vouchers}`], ['Overdue vouchers', t.overdue]];
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        {tiles.map(([k, v]) => <div key={k} className="tdash-card"><p className="text-xs text-gray-500">{k}</p><p className="text-xl font-bold text-[#1e2f4d] whitespace-nowrap">{v}</p></div>)}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="tdash-card">
          <h3 className="font-semibold text-[#1e2f4d] mb-2">By program</h3>
          {data.byProgram.length === 0 ? <p className="text-sm text-gray-500">No vouchers yet.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-1">Program</th><th className="text-right">Billed</th><th className="text-right">Collected</th><th className="text-right">Outstanding</th></tr></thead>
              <tbody>{data.byProgram.map((p) => <tr key={p.program} className="border-b"><td className="py-1">{p.program}</td><td className="text-right">{fin.rs(p.billed)}</td><td className="text-right">{fin.rs(p.collected)}</td><td className="text-right">{fin.rs(p.outstanding)}</td></tr>)}</tbody>
            </table>
          )}
          <p className="text-xs text-gray-500 mt-3">Last 30 days: {data.last30Days.length ? data.last30Days.map((m) => `${m.method} ${fin.rs(m.amount)} (${m.payments})`).join(' · ') : 'no payments'}</p>
        </div>
        <div className="tdash-card">
          <h3 className="font-semibold text-[#1e2f4d] mb-2">Defaulters (overdue)</h3>
          {!defs ? <LoadingState /> : defs.length === 0 ? <p className="text-sm text-gray-500">Nobody is overdue.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-1">Student</th><th>Since</th><th className="text-right">Outstanding</th></tr></thead>
              <tbody>{defs.slice(0, 15).map((d) => <tr key={d.student?._id} className="border-b"><td className="py-1">{d.student?.name}<div className="text-xs text-gray-400">{d.program}</div></td><td>{fmtDate(d.oldestDue)}</td><td className="text-right text-red-700 font-semibold">{fin.rs(d.outstanding)}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

/* ───────── Fee structures ───────── */

function StructureForm({ item, lookups, onClose, onSaved }) {
  const [form, setForm] = useState(item
    ? { title: item.title, dueDays: item.dueDays, lateFinePerDay: item.lateFinePerDay, maxFine: item.maxFine, status: item.status }
    : { title: '', programId: '', semesterNumber: 1, sessionId: '', dueDays: 14, lateFinePerDay: 100, maxFine: 3000 });
  const [items, setItems] = useState(item ? item.items.map((i) => ({ ...i })) : [{ head: 'Tuition fee', amount: '' }]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function save(e) {
    e.preventDefault(); setSaving(true); setErr('');
    try {
      const body = { ...form, dueDays: Number(form.dueDays), lateFinePerDay: Number(form.lateFinePerDay), maxFine: Number(form.maxFine), items: items.map((i) => ({ head: i.head, amount: Number(i.amount) })) };
      if (item) await fin.updateStructure(item._id, body);
      else await fin.createStructure({ ...body, semesterNumber: Number(form.semesterNumber), sessionId: form.sessionId || undefined });
      onSaved(item ? 'Fee structure updated' : 'Fee structure created');
    } catch (x) { setErr(friendlyError(x)); } finally { setSaving(false); }
  }
  return (
    <Modal title={item ? 'Edit fee structure' : 'New fee structure'} subtitle={item ? `${item.programId?.name} · semester ${item.semesterNumber}` : 'Fees for one program and semester number.'} onClose={onClose} wide>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <FormGrid>
          <Field label="Title" required className="afac-modal-span"><input className="feham-field" maxLength={120} value={form.title} onChange={set('title')} required placeholder="e.g. BSCS semester fee" /></Field>
          {!item && (
            <>
              <Field label="Program" required>
                <select className="feham-field" value={form.programId} onChange={set('programId')} required>
                  <option value="">Select</option>{(lookups.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Semester number" required><input type="number" min={1} max={12} className="feham-field" value={form.semesterNumber} onChange={set('semesterNumber')} required /></Field>
              <Field label="Session (intake, optional)">
                <select className="feham-field" value={form.sessionId} onChange={set('sessionId')}>
                  <option value="">Any</option>{(lookups.sessions || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </Field>
            </>
          )}
          <Field label="Due after (days)"><input type="number" min={0} max={120} className="feham-field" value={form.dueDays} onChange={set('dueDays')} /></Field>
          <Field label="Late fine per day (Rs)"><input type="number" min={0} className="feham-field" value={form.lateFinePerDay} onChange={set('lateFinePerDay')} /></Field>
          <Field label="Maximum fine (Rs)"><input type="number" min={0} className="feham-field" value={form.maxFine} onChange={set('maxFine')} /></Field>
          {item && (
            <Field label="Status"><select className="feham-field" value={form.status} onChange={set('status')}><option>Active</option><option>Archived</option></select></Field>
          )}
          <ItemsEditor items={items} setItems={setItems} />
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

function GenerateForm({ structure, lookups, onClose, onDone }) {
  const [semesterId, setSemesterId] = useState(lookups.semesters?.[0]?._id || '');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault(); setSaving(true); setErr('');
    try {
      const r = await fin.generateVouchers({ feeStructureId: structure._id, semesterId, dueDate: dueDate || undefined });
      onDone(`${r.created} voucher(s) issued${r.withConcession ? ` (${r.withConcession} with a scholarship / concession)` : ''}${r.skipped ? `, ${r.skipped} already had one` : ''}${r.students === 0 ? ' — no students of this program are enrolled in that semester' : ''}`);
    } catch (x) { setErr(friendlyError(x)); } finally { setSaving(false); }
  }
  return (
    <Modal title="Generate vouchers" subtitle={`${structure.title} · ${structure.programId?.name} · ${fin.rs(structure.total)} each`} onClose={onClose}>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <p className="text-sm text-gray-600 mb-3">Issues one voucher to every active student of this program enrolled in the chosen semester. Students who already have one are skipped, so it is safe to run again after late enrollments.</p>
        <FormGrid>
          <Field label="Semester" required>
            <select className="feham-field" value={semesterId} onChange={(e) => setSemesterId(e.target.value)} required>
              {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label={`Due date (default: in ${structure.dueDays} days)`}><input type="date" className="feham-field" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} submitLabel="Generate" />
      </form>
    </Modal>
  );
}

function Structures({ can, flash }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [lookups, setLookups] = useState({});
  const [editing, setEditing] = useState(null);
  const [generating, setGenerating] = useState(null);
  const load = useCallback(() => fin.listStructures().then((d) => setItems(d.items || [])).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); academic.fetchLookups().then(setLookups).catch(() => {}); }, [load]);
  return (
    <>
      <div className="flex justify-end mb-3">{can('finance.fees.manage') && <PrimaryAdd label="New fee structure" onClick={() => setEditing('new')} />}</div>
      <ErrorState message={err} />
      <DataTable
        loading={!items && !err}
        rows={items || []}
        empty={<EmptyState title="No fee structures">Create one per program and semester number.</EmptyState>}
        columns={[
          { key: 't', label: 'Fee structure', render: (s) => <span>{s.title}<div className="text-xs text-gray-400">{s.items.map((i) => `${i.head} ${fin.rs(i.amount)}`).join(' · ')}</div></span> },
          { key: 'p', label: 'Program', render: (s) => <span>{s.programId?.name}<div className="text-xs text-gray-400">Semester {s.semesterNumber}{s.sessionId ? ` · ${s.sessionId.name}` : ''}</div></span> },
          { key: 'total', label: 'Total', render: (s) => <strong>{fin.rs(s.total)}</strong> },
          { key: 'fine', label: 'Late fine', render: (s) => `${fin.rs(s.lateFinePerDay)}/day, max ${fin.rs(s.maxFine)}` },
          { key: 'st', label: 'Status', render: (s) => s.status },
          {
            key: 'a', label: '', render: (s) => (
              <RowActions>
                {can('finance.vouchers.manage') && s.status === 'Active' && <button type="button" className="afac-view" onClick={() => setGenerating(s)}>Generate vouchers</button>}
                {can('finance.fees.manage') && <button type="button" className="tdash-btn-ghost" onClick={() => setEditing(s)}>Edit</button>}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && <StructureForm item={editing === 'new' ? null : editing} lookups={lookups} onClose={() => setEditing(null)} onSaved={(m) => { flash(m); setEditing(null); load(); }} />}
      {generating && <GenerateForm structure={generating} lookups={lookups} onClose={() => setGenerating(null)} onDone={(m) => { flash(m); setGenerating(null); }} />}
    </>
  );
}

/* ───────── Vouchers ───────── */

function VoucherDetail({ id, can, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [pay, setPay] = useState({ amount: '', method: 'Cash', reference: '' });
  const [discount, setDiscount] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fin.getVoucher(id).then((d) => { setData(d); setPay((p) => ({ ...p, amount: d.item.outstanding || '' })); setDiscount(d.item.discount || ''); }).catch((e) => setErr(friendlyError(e))), [id]);
  useEffect(() => { load(); }, [load]);
  async function act(fn, msg) {
    setBusy(true); setErr('');
    try { await fn(); onChanged(msg); load(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const v = data?.item;
  return (
    <Modal title={v ? `${v.voucherNo} — ${v.studentId?.name}` : 'Voucher'} subtitle={v ? `${v.title} · due ${fmtDate(v.dueDate)}` : ''} onClose={onClose} wide>
      <ErrorState message={err} />
      {!v ? <LoadingState /> : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <table className="w-full text-sm">
                <tbody>
                  {v.items.map((i) => <tr key={i.head}><td className="py-0.5">{i.head}</td><td className="text-right">{fin.rs(i.amount)}</td></tr>)}
                  <tr className="border-t"><td className="py-0.5">Total</td><td className="text-right">{fin.rs(v.amount)}</td></tr>
                  {v.discount > 0 && <tr><td>Discount{v.concessions?.length ? <div className="text-xs text-gray-400">{v.concessions.map((c) => `${c.title} ${fin.rs(c.amount)}`).join(' · ')}</div> : null}</td><td className="text-right">−{fin.rs(v.discount)}</td></tr>}
                  <tr><td>Late fine{v.fineWaived ? ' (waived)' : ''}</td><td className="text-right">{fin.rs(v.fine)}</td></tr>
                  <tr className="font-semibold"><td>Payable</td><td className="text-right">{fin.rs(v.payable)}</td></tr>
                  <tr><td>Paid</td><td className="text-right">{fin.rs(v.paidAmount)}</td></tr>
                  <tr className="font-bold text-[#1e2f4d]"><td>Outstanding</td><td className="text-right">{fin.rs(v.outstanding)}</td></tr>
                </tbody>
              </table>
              <p className="mt-2"><Pill status={v.displayStatus} /></p>
            </div>
            <div>
              <h4 className="font-semibold text-sm mb-1">Payments</h4>
              {data.payments.length === 0 ? <p className="text-sm text-gray-500">None yet.</p> : (
                <ul className="text-sm space-y-1">
                  {data.payments.map((p) => <li key={p._id} className="flex justify-between gap-2"><span className="min-w-0 break-words">{fmtDate(p.paidAt)} · {p.method}{p.reference ? ` · ${p.reference}` : ''}<div className="text-xs text-gray-400">{p.receiptNo}{p.receivedBy ? ` · ${p.receivedBy.name}` : ''}</div></span><strong>{fin.rs(p.amount)}</strong></li>)}
                </ul>
              )}
            </div>
          </div>
          <VoucherPlan v={v} can={can} busy={busy} act={act} />
          {['Unpaid', 'Partial'].includes(v.status) && (
            <div className="mt-4 border-t pt-3 space-y-3">
              {can('finance.payments.record') && (
                <div className="flex flex-wrap gap-2 items-end">
                  <label className="text-sm">Amount<input type="number" min={1} max={v.outstanding} className="feham-field mt-1 !w-36" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
                  <label className="text-sm">Method<select className="feham-field mt-1" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}><option>Cash</option><option>Bank</option><option>Cheque</option><option>Online</option></select></label>
                  <label className="text-sm flex-1 min-w-[160px]">Reference<input className="feham-field mt-1" maxLength={100} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Slip / cheque no." /></label>
                  <button type="button" className="tdash-btn-primary" disabled={busy || !pay.amount} onClick={() => act(() => fin.addPayment(v._id, { ...pay, amount: Number(pay.amount) }), 'Payment recorded')}><Receipt className="w-4 h-4" /> Record payment</button>
                </div>
              )}
              {can('finance.vouchers.manage') && (
                <div className="flex flex-wrap gap-2 items-end">
                  <label className="text-sm">Discount / scholarship<input type="number" min={0} max={v.amount} className="feham-field mt-1 !w-36" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
                  <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => act(() => fin.updateVoucher(v._id, { discount: Number(discount) || 0 }), 'Discount saved')}>Save discount</button>
                  {v.fine > 0 && <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => act(() => fin.updateVoucher(v._id, { waiveFine: true }), 'Fine waived')}>Waive fine</button>}
                  {v.paidAmount === 0 && <button type="button" className="tdash-btn-ghost text-red-600" disabled={busy} onClick={() => window.confirm('Cancel this voucher?') && act(() => fin.updateVoucher(v._id, { status: 'Cancelled' }), 'Voucher cancelled')}>Cancel voucher</button>}
                </div>
              )}
            </div>
          )}
          <footer className="afac-modal-foot">
            <button type="button" className="tdash-btn-ghost" onClick={() => fin.voucherPdf(v._id, v.voucherNo).catch((x) => setErr(friendlyError(x)))}><Download className="w-4 h-4" /> Voucher PDF</button>
          </footer>
        </>
      )}
    </Modal>
  );
}

function OneOffForm({ onClose, onSaved }) {
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState({ studentId: '', title: '', dueDate: '', remarks: '' });
  const [items, setItems] = useState([{ head: '', amount: '' }]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { academic.fetchLookups().then((l) => setStudents(l.students || [])).catch(() => {}); }, []);
  async function save(e) {
    e.preventDefault(); setSaving(true); setErr('');
    try {
      await fin.createVoucher({ ...form, dueDate: new Date(form.dueDate).toISOString(), items: items.map((i) => ({ head: i.head, amount: Number(i.amount) })) });
      onSaved('Voucher issued');
    } catch (x) { setErr(friendlyError(x)); } finally { setSaving(false); }
  }
  return (
    <Modal title="One-off voucher" subtitle="E.g. re-admission, transcript or library fee." onClose={onClose} wide>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <FormGrid>
          <Field label="Student" required className="afac-modal-span">
            <select className="feham-field" value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} required>
              <option value="">Select</option>{students.map((s) => <option key={s._id} value={s._id}>{s.name} — {s.email}</option>)}
            </select>
          </Field>
          <Field label="Title" required><input className="feham-field" maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
          <Field label="Due date" required><input type="date" className="feham-field" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} required /></Field>
          <ItemsEditor items={items} setItems={setItems} />
          <Field label="Remarks" className="afac-modal-span"><input className="feham-field" maxLength={500} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} submitLabel="Issue voucher" />
      </form>
    </Modal>
  );
}

function Vouchers({ can, flash }) {
  const [filters, setFilters] = useState({ status: '', search: '', page: 1 });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [oneOff, setOneOff] = useState(false);
  const load = useCallback(() => fin.listVouchers(filters).then(setData).catch((e) => setErr(friendlyError(e))), [filters]);
  useEffect(() => { const id = setTimeout(load, 200); return () => clearTimeout(id); }, [load]);
  return (
    <>
      <div className="flex flex-wrap gap-3 items-end mb-3">
        <input className="feham-field !w-64" placeholder="Search voucher no., student" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value, page: 1 })} />
        <select className="feham-field !w-40" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}>
          <option value="">All statuses</option>{['Unpaid', 'Partial', 'Overdue', 'Paid', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <div className="flex-1" />
        {can('finance.reports.view', 'finance.vouchers.manage') && <button type="button" className="tdash-btn-ghost" onClick={() => fin.exportVouchers({ status: filters.status, search: filters.search }).catch((e) => flash(friendlyError(e)))}><Download className="w-4 h-4" /> CSV</button>}
        {can('finance.vouchers.manage', 'finance.payments.record') && (
          <button type="button" className="tdash-btn-ghost" title="Notify students whose fee or installment is due within 3 days or overdue (also sent automatically every day)" onClick={() => fin.sendReminders(3).then((r) => flash(r.sent ? `Reminder sent to ${r.sent} voucher holder(s)` : 'No one to remind (everyone was reminded in the last 3 days or nothing is due)')).catch((e) => flash(friendlyError(e)))}>
            <BellRing className="w-4 h-4" /> Send fee reminders
          </button>
        )}
        {can('finance.vouchers.manage') && <button type="button" className="tdash-btn-primary" onClick={() => setOneOff(true)}><FilePlus2 className="w-4 h-4" /> One-off voucher</button>}
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={!data && !err}
        rows={data?.items || []}
        empty={<EmptyState title="No vouchers">Generate vouchers from a fee structure.</EmptyState>}
        columns={[
          { key: 'no', label: 'Voucher', render: (v) => <span className="whitespace-nowrap">{v.voucherNo}<div className="text-xs text-gray-400">{fmtDate(v.issueDate)}</div></span> },
          { key: 's', label: 'Student', render: (v) => <span>{v.studentId?.name}<div className="text-xs text-gray-400">{v.programId?.code || ''} {v.semesterId?.name || ''}</div></span> },
          { key: 't', label: 'Title', render: (v) => v.title },
          { key: 'p', label: 'Payable', render: (v) => fin.rs(v.payable) },
          { key: 'o', label: 'Outstanding', render: (v) => <strong className={v.outstanding ? 'text-red-700' : ''}>{fin.rs(v.outstanding)}</strong> },
          { key: 'd', label: 'Due', render: (v) => <span className="whitespace-nowrap">{fmtDate(v.dueDate)}{v.nextInstallment?.no ? <div className="text-xs text-gray-400">Installment {v.nextInstallment.no}/{v.nextInstallment.of}</div> : null}</span> },
          { key: 'st', label: 'Status', render: (v) => <Pill status={v.displayStatus} /> },
          { key: 'a', label: '', render: (v) => <button type="button" className="afac-view" onClick={() => setOpen(v._id)}>Open</button> },
        ]}
      />
      {data && data.pages > 1 && (
        <div className="flex justify-center gap-2 mt-3 text-sm items-center">
          <button type="button" className="tdash-btn-ghost" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
          <span>Page {data.page} of {data.pages} · {data.total} vouchers</span>
          <button type="button" className="tdash-btn-ghost" disabled={filters.page >= data.pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
        </div>
      )}
      {open && <VoucherDetail id={open} can={can} onClose={() => setOpen(null)} onChanged={(m) => { flash(m); load(); }} />}
      {oneOff && <OneOffForm onClose={() => setOneOff(false)} onSaved={(m) => { flash(m); setOneOff(false); load(); }} />}
    </>
  );
}

export default function AdminFinancePage() {
  const { can } = useAuth();
  const { toast, flash } = useFlash();
  const tabs = useMemo(() => [
    { key: 'overview', label: 'Overview', show: can('finance.reports.view', 'finance.fees.view') },
    { key: 'vouchers', label: 'Vouchers & payments', show: can('finance.fees.view', 'finance.vouchers.manage', 'finance.payments.record', 'finance.reports.view') },
    { key: 'structures', label: 'Fee structures', show: can('finance.fees.view', 'finance.fees.manage', 'finance.vouchers.manage') },
    { key: 'plans', label: 'Installment plans', show: can('finance.fees.view', 'finance.fees.manage', 'finance.vouchers.manage') },
    { key: 'concessions', label: 'Scholarships & concessions', show: can('finance.fees.view', 'finance.vouchers.manage') },
  ].filter((t) => t.show), [can]);
  const [tab, setTab] = useState(tabs[0]?.key);
  return (
    <AcademicShell>
      <PageHead title="Fees & Finance" subtitle="Fee structures, vouchers, installment plans, scholarships, payments, fines and dues." actions={<Wallet className="w-6 h-6 text-[#2ebfb0]" />} />
      <Toast message={toast} />
      <div className="feham-tabs mb-4" role="tablist">
        {tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className="feham-tab" onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'vouchers' && <Vouchers can={can} flash={flash} />}
      {tab === 'structures' && <Structures can={can} flash={flash} />}
      {tab === 'plans' && <PlansTab can={can} flash={flash} />}
      {tab === 'concessions' && <ConcessionsTab can={can} flash={flash} />}
    </AcademicShell>
  );
}
