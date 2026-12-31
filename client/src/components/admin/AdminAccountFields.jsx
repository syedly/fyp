/** The parts of an admin account's form that All Users and Accounts & Permissions share. */
import { CopyButton } from '../ui';
import { Field, Modal } from './AcademicUI';

export const EMPTY_CATALOG = { permissions: {}, presets: {}, offices: [], officePresets: {}, matrix: [], assignable: {}, areas: {} };
const ADMIN_TYPES = [
  { value: 'SubAdmin', label: 'Sub Admin (office)' },
  { value: 'FacultyDean', label: 'Faculty Dean (one faculty)' },
  { value: 'DepartmentCoordinator', label: 'Department Coordinator (one department)' },
  { value: 'SuperAdmin', label: 'Super Admin (full access)' },
];
const idOf = (v) => String(v?._id || v || '');

/** The usual boxes of an account type or office. */
export function adminPreset(catalog, { adminType, subAdminOffice }) {
  if (adminType === 'SubAdmin') return catalog.officePresets?.[subAdminOffice] || [];
  return adminType === 'SuperAdmin' ? [] : catalog.presets?.[adminType] || [];
}

/** Form values of an existing admin account (AdminStaff = the old name of the Academic office). */
export const adminFormOf = (row) => ({
  adminType: row.adminType === 'AdminStaff' ? 'SubAdmin' : row.adminType || 'SubAdmin',
  subAdminOffice: row.subAdminOffice || (row.adminType === 'AdminStaff' ? 'Academic' : ''),
  facultyId: idOf(row.facultyId),
  departmentId: idOf(row.departmentId),
  permissions: row.permissions || [],
  username: row.username || '',
  employeeId: row.employeeId || '',
  designation: row.designation || '',
  phone: row.contact?.phone || '',
});

/** The same values as the server takes them. */
export const adminPayload = (form) => ({
  adminType: form.adminType,
  subAdminOffice: form.adminType === 'SubAdmin' ? form.subAdminOffice : null,
  facultyId: form.adminType === 'FacultyDean' ? form.facultyId : null,
  departmentId: form.adminType === 'DepartmentCoordinator' ? form.departmentId || null : null,
  ...Object.fromEntries(['username', 'employeeId', 'designation', 'phone'].map((k) => [k, (form[k] || '').trim()])),
  permissions: form.adminType === 'SuperAdmin' ? [] : form.permissions,
});

/** Type, office / faculty / department and the office details. A new type or office starts with its usual boxes. */
export function AdminAccountFields({ form, setForm, catalog, lookups, locked = false }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const place = (patch) => {
    const next = { ...form, ...patch };
    if (next.adminType === 'SubAdmin' && !next.subAdminOffice) next.subAdminOffice = catalog.offices?.[0] || '';
    setForm({ ...next, permissions: adminPreset(catalog, next) });
  };
  return (
    <>
      <Field label="Admin type" required>
        <select className="feham-field" value={form.adminType} onChange={(e) => place({ adminType: e.target.value })} disabled={locked}>
          {ADMIN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </Field>
      {form.adminType === 'SubAdmin' && (
        <Field label="Office" required>
          <select className="feham-field" value={form.subAdminOffice || ''} onChange={(e) => place({ subAdminOffice: e.target.value })} required disabled={locked}>
            {(catalog.offices || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </Field>
      )}
      {form.adminType === 'FacultyDean' && (
        <Field label="Faculty of the Dean" required>
          <select className="feham-field" value={form.facultyId || ''} onChange={set('facultyId')} required>
            <option value="">Select</option>
            {(lookups.faculties || []).map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
          </select>
        </Field>
      )}
      {form.adminType === 'DepartmentCoordinator' && (
        <Field label="Department" required>
          <select className="feham-field" value={form.departmentId || ''} onChange={set('departmentId')} required>
            <option value="">Select</option>
            {(lookups.departments || []).map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Designation"><input className="feham-field" value={form.designation || ''} onChange={set('designation')} maxLength={100} placeholder="e.g. Student Affairs Officer" /></Field>
      <Field label="Employee ID"><input className="feham-field" value={form.employeeId || ''} onChange={set('employeeId')} maxLength={40} placeholder="e.g. EMP-0142" /></Field>
      <Field label="Username"><input className="feham-field" value={form.username || ''} onChange={set('username')} minLength={3} maxLength={40} pattern="[A-Za-z0-9._\-]{3,40}" title="3–40 letters, numbers, dots, dashes or underscores" placeholder="e.g. sana.malik" autoComplete="off" /></Field>
      <Field label="Contact number"><input className="feham-field" type="tel" value={form.phone || ''} onChange={set('phone')} maxLength={30} placeholder="e.g. 0300 1234567" /></Field>
    </>
  );
}

/** Shown once after the server generated a one-time password. */
export function CredentialsModal({ creds, onClose }) {
  return (
    <Modal title="One-time password" subtitle="Shown only once — share it securely with the user." onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p><span className="tdash-muted">Login email:</span> <strong>{creds.email}</strong></p>
        <p className="flex items-center gap-3 flex-wrap">
          <span className="tdash-muted">Password:</span>
          <code className="px-2 py-1 rounded bg-[#eef5f4] font-bold tracking-wide">{creds.password}</code>
          <CopyButton text={creds.password} />
        </p>
        <p className="tdash-muted text-xs">The user must choose their own password the first time they log in.</p>
      </div>
      <footer className="afac-modal-foot">
        <button type="button" className="tdash-btn-primary" onClick={onClose}>Done</button>
      </footer>
    </Modal>
  );
}
