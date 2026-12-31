import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable, Modal, ErrorState,
} from '../../components/admin/AcademicUI';
import { apiDownload } from '../../lib/api';
import * as api from '../../lib/academicStore';
import ExportButtons from '../../components/ExportButtons';

const ACTION_LABELS = {
  create: 'Created', update: 'Updated', delete: 'Deleted', login: 'Logged in', 'login-failed': 'Failed login',
  'change-password': 'Changed password', register: 'Signed up', status: 'Status change',
  'reset-password': 'Password reset', archive: 'Archived', duplicate: 'Duplicated', drop: 'Dropped',
};

function when(d) {
  return new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
}

export default function AdminAuditLogsPage() {
  const { toast, flash } = useFlash();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ action: '', resource: '', role: '', outcome: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pages: 1, facets: { actions: [], resources: [] } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);

  const params = { ...filters, search, page, limit: 50 };
  const latest = useRef(0); // a slow older search never replaces the newest one
  const load = useCallback(() => {
    const id = ++latest.current;
    setLoading(true);
    setError('');
    api.listAuditLogs({ ...filters, search, page, limit: 50 })
      .then((d) => { if (id === latest.current) setData(d); })
      .catch((e) => { if (id === latest.current) setError(e.message); })
      .finally(() => { if (id === latest.current) setLoading(false); });
  }, [filters, search, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [filters, search]);

  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  async function exportCsv(type = 'csv') {
    try {
      const { page: _p, limit: _l, ...rest } = params;
      await apiDownload(api.auditExportPath(type === 'xlsx' ? { ...rest, format: 'xlsx' } : rest), `feham-audit.${type}`);
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Audit Logs"
        subtitle="Who changed what, when, and from which IP. Every create, update and delete, plus logins and failed logins."
        actions={(
          <ExportButtons onExport={exportCsv} />
        )}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search user, email, path or record id…"
        filters={(
          <>
            <select className="feham-field" value={filters.action} onChange={setF('action')} aria-label="Action">
              <option value="">All actions</option>
              {(data.facets?.actions || []).map((a) => <option key={a} value={a}>{ACTION_LABELS[a] || a}</option>)}
            </select>
            <select className="feham-field" value={filters.resource} onChange={setF('resource')} aria-label="Module">
              <option value="">All modules</option>
              {(data.facets?.resources || []).map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select className="feham-field" value={filters.role} onChange={setF('role')} aria-label="Role">
              <option value="">All roles</option>
              <option>Admin</option>
              <option>Teacher</option>
              <option>Student</option>
            </select>
            <select className="feham-field" value={filters.outcome} onChange={setF('outcome')} aria-label="Outcome">
              <option value="">Any outcome</option>
              <option value="success">Succeeded</option>
              <option value="failed">Failed / denied</option>
            </select>
            <input className="feham-field" type="date" value={filters.from} onChange={setF('from')} aria-label="From date" />
            <input className="feham-field" type="date" value={filters.to} onChange={setF('to')} aria-label="To date" />
          </>
        )}
      />
      <p className="tdash-muted text-xs mb-2">{data.total} record(s)</p>
      <DataTable
        loading={loading}
        rows={data.items}
        columns={[
          { key: 'time', label: 'When', render: (l) => <span className="text-xs whitespace-nowrap">{when(l.createdAt)}</span> },
          {
            key: 'actor',
            label: 'Who',
            render: (l) => (
              <span>
                <strong>{l.actorName || l.actorEmail || '—'}</strong>
                <span className="block tdash-muted text-xs">{[l.actorRole, l.actorAdminType].filter(Boolean).join(' · ')}</span>
              </span>
            ),
          },
          { key: 'action', label: 'Action', render: (l) => ACTION_LABELS[l.action] || l.action },
          { key: 'resource', label: 'Module', render: (l) => <code className="text-xs">{l.resource}</code> },
          { key: 'ip', label: 'IP', render: (l) => <span className="text-xs">{l.ip || '—'}</span> },
          { key: 'ok', label: 'Result', render: (l) => <StatusPill status={l.success ? 'Completed' : `Failed ${l.statusCode}`} /> },
          { key: 'd', label: '', render: (l) => <button type="button" className="afac-view" onClick={() => setDetail(l)}>Details</button> },
        ]}
      />
      {data.pages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-4">
          <button type="button" className="tdash-btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Newer</button>
          <span className="tdash-muted text-sm">Page {page} of {data.pages}</span>
          <button type="button" className="tdash-btn-ghost" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Older →</button>
        </div>
      )}

      {detail && (
        <Modal wide title={`${ACTION_LABELS[detail.action] || detail.action} · ${detail.resource}`} subtitle={when(detail.createdAt)} onClose={() => setDetail(null)}>
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="tdash-muted">User</dt><dd>{detail.actorName} ({detail.actorEmail || 'unknown'})</dd>
            <dt className="tdash-muted">Role</dt><dd>{[detail.actorRole, detail.actorAdminType].filter(Boolean).join(' · ') || '—'}</dd>
            <dt className="tdash-muted">Request</dt><dd><code>{detail.method} {detail.path}</code></dd>
            <dt className="tdash-muted">Record id</dt><dd><code>{detail.resourceId || '—'}</code></dd>
            <dt className="tdash-muted">Result</dt><dd>HTTP {detail.statusCode} ({detail.success ? 'succeeded' : 'failed or denied'})</dd>
            <dt className="tdash-muted">IP address</dt><dd>{detail.ip || '—'}</dd>
            <dt className="tdash-muted">Browser</dt><dd className="text-xs break-all">{detail.userAgent || '—'}</dd>
          </dl>
          <p className="font-semibold text-[#1e2f4d] mt-4 mb-1 text-sm">Submitted data (passwords and tokens are never stored)</p>
          <pre className="text-xs bg-[#f4f7f9] rounded p-3 overflow-auto max-h-80">{JSON.stringify(detail.changes, null, 2) || '—'}</pre>
        </Modal>
      )}
    </AcademicShell>
  );
}
