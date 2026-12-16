/** IT office: support tickets and account password resets. */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { AcademicShell, DataTable, Modal, PageHead, Toast, useFlash } from '../../components/admin/AcademicUI';
import TicketThread from '../../components/support/TicketThread';
import { ErrorState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';
import { listUsers, resetUserPassword } from '../../lib/academicStore';

function AccountReset() {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { const t = setTimeout(() => { if (q.trim().length > 1) listUsers({ search: q }).then((d) => setUsers((d.items || []).slice(0, 20))).catch((e) => setErr(friendlyError(e))); }, 300); return () => clearTimeout(t); }, [q]);
  async function reset(u) {
    if (!window.confirm(`Reset the password of ${u.name}? They will get a one-time password and be signed out everywhere.`)) return;
    setErr('');
    try { const r = await resetUserPassword(u._id); setResult({ user: u, password: r.temporaryPassword }); } catch (e) { setErr(friendlyError(e)); }
  }
  return (
    <div className="tdash-card space-y-3">
      <p className="text-sm text-gray-600">Find a student or teacher and give them a one-time password (they must change it at first login). Admin accounts can only be reset by the Super Admin.</p>
      <input className="feham-field max-w-md" placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorState message={err} />
      {result && <p className="p-3 rounded bg-amber-50 text-amber-900 text-sm"><KeyRound className="w-4 h-4 inline" /> One-time password for {result.user.name}: <code className="font-bold">{result.password}</code></p>}
      <ul className="divide-y text-sm">
        {users.map((u) => (
          <li key={u._id} className="py-2 flex justify-between gap-2"><span>{u.name}<span className="block text-xs text-gray-500">{u.role} · {u.email} · {u.status}</span></span><button type="button" className="tdash-btn-ghost text-xs" onClick={() => reset(u)}>Reset password</button></li>
        ))}
      </ul>
    </div>
  );
}

export default function AdminITPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'tickets';
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({ status: '', priority: '', assigned: '' });
  const [open, setOpen] = useState(null);
  const [err, setErr] = useState('');
  const { toast } = useFlash();
  const load = useCallback(() => ums.tickets(filters).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(friendlyError(e))), [filters]);
  useEffect(() => { if (can('it.tickets.view', 'it.tickets.manage')) load(); }, [load, can]);

  const cols = [
    { key: 'ticketNo', label: 'Ticket' },
    { key: 'subject', label: 'Subject', render: (t) => <span>{t.subject}<span className="block text-xs text-gray-500">{t.category}</span></span> },
    { key: 'user', label: 'From', render: (t) => <span>{t.userId?.name}<span className="block text-xs text-gray-500">{t.userId?.role}</span></span> },
    { key: 'priority', label: 'Priority', render: (t) => <span className={t.priority === 'Urgent' || t.priority === 'High' ? 'text-red-700 font-semibold' : ''}>{t.priority}</span> },
    { key: 'assignedTo', label: 'Assigned', render: (t) => t.assignedTo?.name || '—' },
    { key: 'updatedAt', label: 'Updated', render: (t) => ums.day(t.updatedAt) },
    { key: 'status', label: 'Status', render: (t) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${ums.TICKET_STATUS_STYLE[t.status]}`}>{ums.spaced(t.status)}</span> },
    { key: 'open', label: '', render: (t) => <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setOpen(t)}>Open</button> },
  ];
  const tabs = [can('it.tickets.view', 'it.tickets.manage') && ['tickets', 'Support tickets'], can('it.accounts.reset', 'admin.users.edit') && ['accounts', 'Account resets']].filter(Boolean);

  return (
    <AcademicShell>
      <PageHead title="IT office" subtitle="Support tickets from students, teachers and staff." />
      <Toast message={toast} />
      <div className="feham-tabs mb-4" role="tablist">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setParams(k === 'tickets' ? {} : { tab: k })}>{l}</button>)}
      </div>
      {tab === 'accounts' ? <AccountReset /> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            {['Open', 'InProgress', 'Resolved', 'Closed'].map((s) => (
              <button key={s} type="button" className="tdash-card text-left" onClick={() => setFilters((f) => ({ ...f, status: f.status === s ? '' : s }))}><p className="text-xs text-gray-500">{ums.spaced(s)}</p><p className="text-2xl font-bold">{data?.counts?.[s] || 0}</p></button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            <select className="feham-field max-w-[12rem]" value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))} aria-label="Priority"><option value="">All priorities</option>{['Urgent', 'High', 'Normal', 'Low'].map((p) => <option key={p}>{p}</option>)}</select>
            <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={filters.assigned === 'me'} onChange={(e) => setFilters((f) => ({ ...f, assigned: e.target.checked ? 'me' : '' }))} /> Assigned to me</label>
          </div>
          <ErrorState message={err} onRetry={load} />
          <DataTable columns={cols} rows={data?.items} loading={!data && !err} />
        </>
      )}
      {open && (
        <Modal title={open.subject} onClose={() => { setOpen(null); load(); }} wide>
          <TicketThread id={open._id} staffView staff={data?.staff || []} onChanged={load} />
        </Modal>
      )}
    </AcademicShell>
  );
}
