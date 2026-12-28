/**
 * Publish university, department and office announcements. What each admin may publish comes from the
 * server (canUniversity / canOffice / departmentAccess) and is enforced there too.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Megaphone, Pencil, Pin, Trash2 } from 'lucide-react';
import { AcademicShell, FormActions, FormGrid, Field, Modal, PageHead, PrimaryAdd, Toast, useFlash } from '../../components/admin/AcademicUI';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { AnnouncementCard } from '../comm/AnnouncementsPage';
import { friendlyError } from '../../lib/api';
import * as comm from '../../lib/commStore';

const AUDIENCES = [['all', 'Everyone'], ['students', 'Students'], ['teachers', 'Teachers'], ['staff', 'Staff']];

function AnnouncementForm({ meta, item, onClose, onSaved }) {
  const scopes = [meta.canUniversity && ['university', 'University-wide'], meta.departmentAccess !== 'none' && ['department', 'A department'], meta.canOffice && ['office', `${meta.office} office`]].filter(Boolean);
  const [f, setF] = useState(() => item ? { ...item, departmentId: item.departmentId?._id || '', expiresAt: item.expiresAt ? item.expiresAt.slice(0, 10) : '' } : { scope: scopes[0]?.[0] || '', audience: 'all', title: '', body: '', pinned: false, departmentId: '', expiresAt: '' });
  const [deps, setDeps] = useState([]);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (meta.departmentAccess !== 'none') comm.announcementDepartments().then((d) => setDeps(d.departments)).catch(() => {}); }, [meta.departmentAccess]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const sending = useRef(false); // set at once, so a second press in the same instant cannot publish twice
  async function save(e) {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setSaving(true); setErr('');
    try {
      const body = { audience: f.audience, title: f.title, body: f.body, pinned: !!f.pinned, expiresAt: f.expiresAt || null };
      if (item) await comm.updateAnnouncement(item._id, body);
      else await comm.createAnnouncement({ ...body, scope: f.scope, ...(f.scope === 'department' ? { departmentId: f.departmentId } : {}) });
      onSaved(item ? 'Announcement updated' : 'Announcement published — recipients were notified');
    } catch (e2) { setErr(friendlyError(e2)); } finally { sending.current = false; setSaving(false); }
  }

  return (
    <Modal title={item ? 'Edit announcement' : 'New announcement'} subtitle="Recipients get a bell notification." onClose={onClose} wide>
      <form onSubmit={save}>
        <FormGrid>
          {!item && (
            <Field label="Publish to" required>
              <select className="feham-field" value={f.scope} onChange={set('scope')} required>{scopes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </Field>
          )}
          {!item && f.scope === 'department' && (
            <Field label="Department" required>
              <select className="feham-field" value={f.departmentId} onChange={set('departmentId')} required>
                <option value="">Choose…</option>
                {deps.map((d) => <option key={d._id} value={d._id}>{d.name}{d.code ? ` (${d.code})` : ''}</option>)}
              </select>
            </Field>
          )}
          <Field label="Audience"><select className="feham-field" value={f.audience} onChange={set('audience')}>{AUDIENCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Show until (optional)"><input type="date" className="feham-field" value={f.expiresAt} onChange={set('expiresAt')} /></Field>
          <Field label="Title" required className="sm:col-span-2"><input className="feham-field" maxLength={200} required value={f.title} onChange={set('title')} /></Field>
          <Field label="Message" required className="sm:col-span-2"><textarea className="feham-field" rows={6} maxLength={5000} required value={f.body} onChange={set('body')} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.pinned} onChange={set('pinned')} /> Pin to the top</label>
        </FormGrid>
        <ErrorState message={err} />
        <FormActions onCancel={onClose} saving={saving} submitLabel={item ? 'Save' : 'Publish'} />
      </form>
    </Modal>
  );
}

export default function AdminAnnouncementsPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [scope, setScope] = useState('');
  const [editing, setEditing] = useState(null);
  const { toast, flash } = useFlash();
  const load = useCallback(() => comm.manageAnnouncements({ scope }).then(setData).catch((e) => setErr(friendlyError(e))), [scope]);
  useEffect(() => { load(); }, [load]);

  async function remove(a) {
    if (!window.confirm(`Delete "${a.title}"?`)) return;
    try { await comm.deleteAnnouncement(a._id); flash('Announcement deleted'); load(); } catch (e) { setErr(friendlyError(e)); }
  }

  const canPost = data && (data.canUniversity || data.canOffice || data.departmentAccess !== 'none');
  return (
    <AcademicShell>
      <PageHead title="Announcements" subtitle="University-wide, department and office notices. Everyone addressed gets a notification." actions={canPost && <PrimaryAdd label="New announcement" onClick={() => setEditing('new')} />} />
      <Toast message={toast} />
      <div className="feham-tabs mb-4" role="tablist">
        {[['', 'All'], ['university', 'University'], ['department', 'Department'], ['office', 'Office']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={scope === k} className="feham-tab" onClick={() => setScope(k)}>{l}</button>
        ))}
      </div>
      <ErrorState message={err} onRetry={load} />
      {!data ? <LoadingState /> : data.announcements.length === 0 ? <EmptyState title="No announcements yet"><Megaphone className="w-5 h-5 inline" /> Publish the first one.</EmptyState> : (
        <div className="space-y-3">
          {data.announcements.map((a) => (
            <AnnouncementCard key={a._id} a={a}>
              <div className="flex gap-2 mt-3">
                <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setEditing(a)}><Pencil className="w-3.5 h-3.5" /> Edit</button>
                <button type="button" className="tdash-btn-ghost text-xs" onClick={() => comm.updateAnnouncement(a._id, { pinned: !a.pinned }).then(load).catch((e) => setErr(friendlyError(e)))}><Pin className="w-3.5 h-3.5" /> {a.pinned ? 'Unpin' : 'Pin'}</button>
                <button type="button" className="tdash-btn-ghost text-xs text-red-700" onClick={() => remove(a)}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
              </div>
            </AnnouncementCard>
          ))}
        </div>
      )}
      {editing && <AnnouncementForm meta={data} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); flash(m); load(); }} />}
    </AcademicShell>
  );
}
