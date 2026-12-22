/**
 * System Settings: university information, attendance rules, password policy, teaching workload and the admissions
 * switch. The grading scale is edited by the Examination office; calendar events live on the University Calendar.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save } from 'lucide-react';
import { AcademicShell, Field, FormGrid, PageHead, Toast, useFlash } from '../../components/admin/AcademicUI';
import { ErrorState, LoadingState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';


function Section({ title, subtitle, children }) {
  return (
    <section className="tdash-card mb-4">
      <h2 className="font-semibold text-gray-800">{title}</h2>
      {subtitle && <p className="text-xs text-gray-500 mb-3">{subtitle}</p>}
      {children}
    </section>
  );
}

export default function AdminSettingsPage() {
  const { can } = useAuth();
  const editable = can('admin.settings.edit');
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const { toast, flash } = useFlash();
  useEffect(() => { ums.settings().then((d) => setS(d.settings)).catch((e) => setErr(friendlyError(e))); }, []);
  const set = (k) => (e) => setS((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setPolicy = (k) => (e) => setS((x) => ({ ...x, passwordPolicy: { ...x.passwordPolicy, [k]: e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value) } }));

  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try {
      const body = {
        universityName: s.universityName, universityShortName: s.universityShortName, address: s.address, contactEmail: s.contactEmail || undefined, contactPhone: s.contactPhone,
        attendanceThreshold: Number(s.attendanceThreshold), attendanceLateWeight: Number(s.attendanceLateWeight ?? 100), attendanceLeavePolicy: s.attendanceLeavePolicy || 'Excused', passwordPolicy: s.passwordPolicy,
        admissionsOpen: !!s.admissionsOpen,
        maxTeachingCreditHours: Number(s.maxTeachingCreditHours ?? 12), allowWorkloadOverride: s.allowWorkloadOverride !== false, mergedWorkloadPolicy: s.mergedWorkloadPolicy || 'once',
      };
      const r = await ums.saveSettings(body);
      setS(r.settings);
      flash('Settings saved');
    } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }

  return (
    <AcademicShell>
      <PageHead title="System Settings" subtitle="University-wide rules. Changes apply at once." />
      <Toast message={toast} />
      <ErrorState message={err} />
      {!s ? <LoadingState /> : (
        <form onSubmit={save}>
          <fieldset disabled={!editable}>
            <Section title="University">
              <FormGrid>
                <Field label="Name"><input className="feham-field" maxLength={150} value={s.universityName || ''} onChange={set('universityName')} /></Field>
                <Field label="Short name"><input className="feham-field" maxLength={40} value={s.universityShortName || ''} onChange={set('universityShortName')} /></Field>
                <Field label="Contact email"><input type="email" className="feham-field" value={s.contactEmail || ''} onChange={set('contactEmail')} /></Field>
                <Field label="Contact phone"><input className="feham-field" maxLength={40} value={s.contactPhone || ''} onChange={set('contactPhone')} /></Field>
                <Field label="Address" className="sm:col-span-2"><input className="feham-field" maxLength={300} value={s.address || ''} onChange={set('address')} /></Field>
              </FormGrid>
            </Section>
            <Section title="Academics" subtitle="The grading scale and passing percentage are managed by the Examination office.">
              <FormGrid>
                <Field label="Attendance threshold (%)"><input type="number" min="0" max="100" className="feham-field" value={s.attendanceThreshold} onChange={set('attendanceThreshold')} /></Field>
                <Field label="A Late counts as (% of a class)"><input type="number" min="0" max="100" className="feham-field" value={s.attendanceLateWeight ?? 100} onChange={set('attendanceLateWeight')} /></Field>
                <Field label="Approved leave in attendance %">
                  <select className="feham-field" value={s.attendanceLeavePolicy || 'Excused'} onChange={set('attendanceLeavePolicy')}>
                    <option value="Excused">Excused: left out of the total</option>
                    <option value="Present">Counted as attended</option>
                    <option value="Absent">Counted as absent</option>
                  </select>
                </Field>
                <div className="text-sm self-end pb-2">Grading: {s.gradingScale?.length} grades, pass at {s.passingPercent}% · <Link className="text-teal-700 underline" to="/admin/teaching?tab=exams">Edit grading scale</Link></div>
              </FormGrid>
            </Section>
            <Section title="Password policy" subtitle="Applies to every new or changed password. A letter is always required.">
              <div className="flex flex-wrap gap-4 items-center text-sm">
                <label className="flex items-center gap-2">Minimum length <input type="number" min="6" max="64" className="feham-field w-20" value={s.passwordPolicy?.minLength} onChange={setPolicy('minLength')} /></label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={!!s.passwordPolicy?.requireUppercase} onChange={setPolicy('requireUppercase')} /> Capital letter</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={!!s.passwordPolicy?.requireNumber} onChange={setPolicy('requireNumber')} /> Number</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={!!s.passwordPolicy?.requireSymbol} onChange={setPolicy('requireSymbol')} /> Symbol</label>
              </div>
            </Section>
            <Section title="Teaching workload" subtitle="Used by Teacher Course Assignment. A teacher profile may set its own limit.">
              <FormGrid>
                <Field label="Default limit per teacher (credit hours)"><input type="number" min="1" max="60" className="feham-field" value={s.maxTeachingCreditHours ?? 12} onChange={set('maxTeachingCreditHours')} /></Field>
                <label className="flex items-center gap-2 text-sm self-end pb-2"><input type="checkbox" checked={s.allowWorkloadOverride !== false} onChange={set('allowWorkloadOverride')} /> Staff with the override right may assign past the limit (with a reason)</label>
                <Field label="Merged classes count towards workload">
                  <select className="feham-field" value={s.mergedWorkloadPolicy || 'once'} onChange={set('mergedWorkloadPolicy')}>
                    <option value="once">Once (one class taught together)</option>
                    <option value="each">Each original offering</option>
                  </select>
                </Field>
              </FormGrid>
            </Section>
            <Section title="Admissions and calendar">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.admissionsOpen} onChange={set('admissionsOpen')} /> Online admission form is open</label>
              <p className="text-sm text-gray-600 mt-3">Semester dates, exams, holidays and deadlines are managed on the <Link className="text-teal-700 underline" to="/calendar">University Calendar</Link>.</p>
            </Section>
          </fieldset>
          {editable && <div className="flex justify-end"><button type="submit" className="tdash-btn-primary" disabled={saving}><Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save settings'}</button></div>}
        </form>
      )}
    </AcademicShell>
  );
}
