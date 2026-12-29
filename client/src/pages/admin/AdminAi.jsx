/**
 * Super Admin: AI settings and usage (spec v2 Phase 13). Turn AI on or off for teachers, students and Sub Admins,
 * pick the features of each, choose whether AI quizzes / assignments need the teacher's approval, and see who used
 * which AI feature. The server enforces admin.ai.manage / admin.ai.usage.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ai from '../../lib/aiStore';
import { AcademicShell, DataTable, EmptyState, ErrorState, LoadingState, PageHead, Toast, useFlash } from '../../components/admin/AcademicUI';
import ExportButtons from '../../components/ExportButtons';

const GROUP_LABEL = { Teacher: 'Teachers', Student: 'Students', SubAdmin: 'Sub Admins (office staff)' };
const RESULT_STYLE = { ok: 'bg-emerald-100 text-emerald-800', error: 'bg-red-100 text-red-700', blocked: 'bg-amber-100 text-amber-800' };

function Settings({ canEdit, flash }) {
  const [data, setData] = useState(null);
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { ai.getPolicy().then((d) => { setData(d); setP(d.policy); }).catch((e) => setErr(friendlyError(e))); }, []);
  if (!p) return err ? <ErrorState message={err} /> : <LoadingState />;
  const toggleFeature = (g, f) => setP({ ...p, [g]: { ...p[g], features: p[g].features.includes(f) ? p[g].features.filter((x) => x !== f) : [...p[g].features, f] } });
  async function save() {
    setSaving(true); setErr('');
    try { const r = await ai.updatePolicy(p); setP(r.policy); ai.reloadAiFeatures(); flash('AI settings saved. They apply to every new AI request at once.'); } catch (e) { setErr(friendlyError(e)); } finally { setSaving(false); }
  }
  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-3 gap-3">
        {Object.entries(data.groups).map(([g, feats]) => (
          <fieldset key={g} className="feham-card p-4" disabled={!canEdit}>
            <legend className="sr-only">{GROUP_LABEL[g]}</legend>
            <label className="flex items-center justify-between gap-2 font-semibold text-[#1e2f4d]">
              {GROUP_LABEL[g]}
              <span className="ai-switch">
                <input type="checkbox" checked={p[g].enabled} onChange={(e) => setP({ ...p, [g]: { ...p[g], enabled: e.target.checked } })} aria-label={`AI for ${GROUP_LABEL[g]}`} />
                <span>{p[g].enabled ? 'On' : 'Off'}</span>
              </span>
            </label>
            <ul className={`mt-3 space-y-2 ${p[g].enabled ? '' : 'opacity-50'}`}>
              {feats.map((f) => (
                <li key={f}><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={p[g].features.includes(f)} disabled={!p[g].enabled} onChange={() => toggleFeature(g, f)} /> <span>{data.features[f]}</span></label></li>
              ))}
            </ul>
          </fieldset>
        ))}
      </div>
      <fieldset className="feham-card p-4" disabled={!canEdit}>
        <legend className="float-left w-full font-semibold text-[#1e2f4d]">AI-generated quizzes and assignments</legend>
        <label className="flex items-start gap-2 clear-both text-sm pt-2"><input type="radio" name="publish" checked={p.publish === 'review'} onChange={() => setP({ ...p, publish: 'review' })} /> <span><strong>Teacher approval required.</strong> The teacher must review and approve AI content before a quiz can go live or content can be published.</span></label>
        <label className="flex items-start gap-2 text-sm mt-2"><input type="radio" name="publish" checked={p.publish === 'direct'} onChange={() => setP({ ...p, publish: 'direct' })} /> <span><strong>Publish directly.</strong> Teachers may publish AI content without a separate approval step.</span></label>
      </fieldset>
      <p className="text-xs text-gray-500">The Super Admin can always use the AI chat. Turning a feature off takes effect for new requests at once; the AI engine itself refuses calls the settings do not allow.</p>
      <ErrorState message={err} />
      {canEdit && <div className="flex justify-end"><button type="button" className="tdash-btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save AI settings'}</button></div>}
    </div>
  );
}

function Usage() {
  const [f, setF] = useState({ feature: '', role: '', status: '', from: '', to: '', page: 1 });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => ai.usage(f).then(setData).catch((e) => setErr(friendlyError(e))), [f]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, page: 1 });
  const s = data?.last30Days;
  return (
    <>
      {s && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
          {Object.entries(ai.FEATURE_LABEL).map(([k, label]) => {
            const v = s.features[k] || {};
            return (
              <div key={k} className="tdash-card p-3">
                <p className="text-xs text-gray-500">{label}</p>
                <p className="text-xl font-bold text-[#1e2f4d]">{v.ok || 0}</p>
                <p className="text-xs text-gray-500">{v.error ? `${v.error} failed · ` : ''}{v.blocked ? `${v.blocked} blocked · ` : ''}last 30 days</p>
              </div>
            );
          })}
        </div>
      )}
      {s?.topUsers?.length > 0 && <p className="text-sm text-gray-600 mb-3">Most active (30 days): {s.topUsers.map((u) => `${u.name} (${u.role}, ${u.n})`).join(' · ')}</p>}
      <div className="m-filters flex flex-wrap gap-2 items-end mb-3">
        <select className="feham-field sm:!w-44" value={f.feature} onChange={set('feature')} aria-label="Feature"><option value="">All features</option>{Object.entries(ai.FEATURE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="feham-field sm:!w-36" value={f.role} onChange={set('role')} aria-label="Group"><option value="">All users</option><option>Teacher</option><option>Student</option><option value="SubAdmin">Sub Admin</option><option value="SuperAdmin">Super Admin</option></select>
        <select className="feham-field sm:!w-32" value={f.status} onChange={set('status')} aria-label="Result"><option value="">Any result</option><option value="ok">Worked</option><option value="error">Failed</option><option value="blocked">Blocked</option></select>
        <label className="text-xs">From<input type="date" className="feham-field" value={f.from} onChange={set('from')} /></label>
        <label className="text-xs">To<input type="date" className="feham-field" value={f.to} onChange={set('to')} /></label>
        <div className="flex-1" />
        <ExportButtons onExport={(type) => ai.usageCsv(f, type).catch((e) => setErr(friendlyError(e)))} />
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={!data && !err}
        rows={data?.items || []}
        empty={<EmptyState title="No AI activity" />}
        columns={[
          { key: 'w', label: 'When', render: (u) => <span className="whitespace-nowrap">{new Date(u.createdAt).toLocaleString()}</span> },
          { key: 'u', label: 'User', render: (u) => <span>{u.userId?.name}<div className="text-xs text-gray-400">{u.role}</div></span> },
          { key: 'f', label: 'Feature', render: (u) => ai.FEATURE_LABEL[u.feature] || u.feature },
          { key: 'a', label: 'Activity', render: (u) => <span>{u.action}{u.error ? <div className="text-xs text-red-600">{u.error}</div> : null}</span> },
          { key: 'r', label: 'Result', render: (u) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${RESULT_STYLE[u.status]}`}>{u.status === 'ok' ? 'Worked' : u.status === 'error' ? 'Failed' : 'Blocked'}</span> },
          { key: 'm', label: 'Model / time', render: (u) => <span className="text-xs">{u.model || '—'}{u.ms != null ? ` · ${(u.ms / 1000).toFixed(1)} s` : ''}</span> },
        ]}
      />
      {data && data.pages > 1 && (
        <div className="flex justify-center gap-2 mt-3 text-sm items-center">
          <button type="button" className="tdash-btn-ghost" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Previous</button>
          <span>Page {data.page} of {data.pages}</span>
          <button type="button" className="tdash-btn-ghost" disabled={f.page >= data.pages} onClick={() => setF({ ...f, page: f.page + 1 })}>Next</button>
        </div>
      )}
    </>
  );
}

export default function AdminAiPage() {
  const { can } = useAuth();
  const { toast, flash } = useFlash();
  const showSettings = can('admin.ai.manage', 'admin.ai.usage');
  const showUsage = can('admin.ai.usage', 'admin.ai.manage');
  const [tab, setTab] = useState(showSettings ? 'settings' : 'usage');
  return (
    <AcademicShell>
      <PageHead title="AI Settings & Usage" subtitle="Who may use which AI feature, how AI content is published, and the AI activity log." actions={<span className="feham-ai-mark is-lg" aria-hidden="true"><img src="/feham-ai-bot-face.png" alt="" width={40} height={40} /></span>} />
      <Toast message={toast} />
      <div className="feham-tabs mb-4" role="tablist">
        {showSettings && <button type="button" role="tab" aria-selected={tab === 'settings'} className="feham-tab" onClick={() => setTab('settings')}>AI permissions</button>}
        {showUsage && <button type="button" role="tab" aria-selected={tab === 'usage'} className="feham-tab" onClick={() => setTab('usage')}>Usage & activity</button>}
      </div>
      {tab === 'settings' && <Settings canEdit={can('admin.ai.manage')} flash={flash} />}
      {tab === 'usage' && <Usage />}
    </AcademicShell>
  );
}
