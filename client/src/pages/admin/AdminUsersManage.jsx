import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable,
  Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, labelOf, selectValue,
  ErrorState, Pager,
} from '../../components/admin/AcademicUI';
import { CopyButton } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { usePagedList } from '../../hooks/useCrudList';
import { adminTitle, isSuperAdmin } from '../../lib/permissions';
import * as api from '../../lib/academicStore';
import UserAvatar from '../../components/UserAvatar';
import PhotoEditor from '../../components/PhotoEditor';
import { uploadPhoto } from '../../lib/photoStore';

const PRIMARY_ROLES = ['Admin', 'Teacher', 'Student'];
const ADMIN_TYPES = [
  { value: 'SubAdmin', label: 'Sub Admin (office)' },
  { value: 'DepartmentCoordinator', label: 'Department Coordinator' },
  { value: 'SuperAdmin', label: 'Super Admin (full access)' },
];
// Teacher / Student permissions are fixed by role; admins pick from the staff modules only.
const STAFF_GROUP_KEYS = ['academic', 'exams', 'finance', 'library', 'admission', 'student_affairs', 'hr', 'it', 'audit', 'announcements', 'messaging', 'department'];
const EMPTY_CATALOG = { permissions: {}, presets: {}, moduleGroups: [], offices: [], officePresets: {} };

/** " · section BSCS-1A · enrolled in 6 course(s)" after a student is created or moved (automatic enrollment). */
function enrollmentNote(e) {
  if (!e) return '';
  if (!e.section) return e.dropped ? ` · removed from ${e.dropped} course(s)` : '';
  return ` · section ${e.section.name}${e.sectionCreated ? ' (new)' : ''} · enrolled in ${e.courses} course(s)${e.courses === 0 ? ' (add courses to this semester on the Curriculum page)' : ''}`;
}

function presetFor(catalog, form) {
  if (form.role !== 'Admin') return catalog.presets?.[form.role] || [];
  if (form.adminType === 'SubAdmin') return catalog.officePresets?.[form.subAdminOffice] || [];
  if (form.adminType === 'DepartmentCoordinator') return catalog.presets?.DepartmentCoordinator || [];
  return [];
}

function formatDate(d) {
  return d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
}

/** Shown once after the server generated a one-time password. */
function CredentialsModal({ creds, onClose }) {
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

function PermissionPicker({ catalog, form, setForm }) {
  const groups = (catalog.moduleGroups || []).filter((g) => STAFF_GROUP_KEYS.includes(g.key));
  const selected = new Set(form.permissions || []);
  const setPerms = (next) => setForm((f) => ({ ...f, permissions: [...next] }));

  function toggle(key) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    setPerms(next);
  }
  function toggleGroup(group, on) {
    const next = new Set(selected);
    group.permissions.forEach((k) => (on ? next.add(k) : next.delete(k)));
    setPerms(next);
  }

  return (
    <fieldset className="afac-modal-fieldset mt-3">
      <legend>Permissions ({selected.size} selected)</legend>
      <div className="flex flex-wrap gap-2 mb-3">
        {form.adminType !== 'SuperAdmin' && (
          <button type="button" className="tdash-btn-ghost" onClick={() => setPerms(presetFor(catalog, form))}>
            Reset to {form.adminType === 'SubAdmin' ? `${form.subAdminOffice || 'office'} preset` : 'preset'}
          </button>
        )}
        <button type="button" className="tdash-btn-ghost" onClick={() => setPerms(groups.flatMap((g) => g.permissions))}>Select all</button>
        <button type="button" className="tdash-btn-ghost" onClick={() => setPerms([])}>Clear all</button>
      </div>
      <div className="space-y-3">
        {groups.map((g) => {
          const count = g.permissions.filter((k) => selected.has(k)).length;
          return (
            <details key={g.key} className="tdash-card p-3" open={count > 0}>
              <summary className="flex items-center justify-between gap-2 cursor-pointer font-semibold text-[#1e2f4d]">
                <span>{g.label} <span className="tdash-muted text-xs font-normal">({count}/{g.permissions.length})</span></span>
                <span className="flex gap-2" onClick={(e) => e.preventDefault()}>
                  <button type="button" className="tdash-muted text-xs font-bold hover:text-[#0d8f84]" onClick={() => toggleGroup(g, true)}>All</button>
                  <button type="button" className="tdash-muted text-xs font-bold hover:text-[#0d8f84]" onClick={() => toggleGroup(g, false)}>None</button>
                </span>
              </summary>
              <div className="acad-perm-grid mt-2">
                {g.permissions.map((key) => (
                  <label key={key} className="acad-perm-item">
                    <input type="checkbox" checked={selected.has(key)} onChange={() => toggle(key)} />
                    <span>{catalog.permissions?.[key] || key}</span>
                  </label>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </fieldset>
  );
}

export function AdminUsersManagePage() {
  const { user: me, can } = useAuth();
  const superAdmin = isSuperAdmin(me);
  const { toast, flash } = useFlash();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [officeFilter, setOfficeFilter] = useState('');
  const [catalog, setCatalog] = useState(EMPTY_CATALOG);
  const [lookups, setLookups] = useState({ departments: [], programs: [] });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [creds, setCreds] = useState(null);
  const [newPhoto, setNewPhoto] = useState(null); // of an account that is being created
  const [plan, setPlan] = useState({ key: '', courses: [], credits: 0, loading: false });

  const fetchPage = useCallback(
    (p) => api.listUsers({ search, role: roleFilter, status: statusFilter, subAdminOffice: officeFilter, ...p }),
    [search, roleFilter, statusFilter, officeFilter],
  );
  const { items, loading, error, load, pager } = usePagedList(fetchPage);

  useEffect(() => {
    Promise.all([api.fetchPermissionCatalog(), api.fetchLookups()])
      .then(([c, l]) => { setCatalog({ ...EMPTY_CATALOG, ...c }); setLookups(l); })
      .catch(() => {});
  }, []);

  const roleOptions = useMemo(() => (superAdmin ? PRIMARY_ROLES : PRIMARY_ROLES.filter((r) => r !== 'Admin')), [superAdmin]);
  // Only the Super Admin may change admin accounts (the server enforces this too).
  const canTouch = (row) => superAdmin || row.role !== 'Admin';
  const isSelf = (row) => String(row._id) === String(me?._id);

  // Faculty and department of a degree program (the student form picks Faculty → Department → Program).
  function structureOf(programId) {
    const prog = (lookups.programs || []).find((x) => x._id === programId);
    const depId = prog ? String(selectValue(prog.departmentId)) : '';
    const dep = (lookups.departments || []).find((x) => x._id === depId);
    return { stuDepartmentId: depId, stuFacultyId: dep ? String(selectValue(dep.facultyId)) : '' };
  }

  // The courses a student of the chosen program semester is enrolled in (its curriculum), shown before saving.
  const planKey = editing && form.role === 'Student' && form.programId ? `${form.programId}:${form.currentSemester || 1}` : '';
  useEffect(() => {
    if (!planKey) return undefined;
    let live = true;
    const [programId, sem] = planKey.split(':');
    setPlan({ key: planKey, courses: [], credits: 0, loading: true });
    api.getCurriculum(programId)
      .then((d) => {
        if (!live) return;
        const s = (d.semesters || []).find((x) => x.number === Number(sem));
        setPlan({ key: planKey, courses: (s?.courses || []).filter((c) => c.status === 'Active'), credits: s?.credits || 0, loading: false });
      })
      .catch(() => live && setPlan({ key: planKey, courses: [], credits: 0, loading: false }));
    return () => { live = false; };
  }, [planKey]);

  // Teachers and students get an official email made from their name (middle.first@feham.edu, students on
  // student.feham.edu). This is a preview: the server fixes the address (adding a number if taken) on save.
  const [officialEmail, setOfficialEmail] = useState('');
  const autoEmail = editing === 'new' && form.role !== 'Admin';
  useEffect(() => {
    if (!autoEmail || !form.firstName?.trim()) { setOfficialEmail(''); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      api.suggestEmail({ role: form.role, firstName: form.firstName, middleName: form.middleName, lastName: form.lastName })
        .then((d) => live && setOfficialEmail(d.email || ''))
        .catch(() => live && setOfficialEmail(''));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [autoEmail, form.role, form.firstName, form.middleName, form.lastName]);

  function openCreate() {
    setEditing('new');
    setNewPhoto(null);
    setForm({
      name: '', firstName: '', middleName: '', lastName: '', email: '', personalEmail: '', password: '', role: 'Student', adminType: 'SubAdmin', subAdminOffice: catalog.offices?.[0] || '',
      permissions: [], departmentId: '', programId: '', sectionId: '', currentSemester: 1, academicStatus: 'Active', status: 'Active', mustChangePassword: true,
      stuFacultyId: '', stuDepartmentId: '',
    });
  }

  // "Add Student" / "Add Teacher" links elsewhere open the create form here
  // (/admin/users?create=Student). Wait for the office list so the defaults are complete.
  const [searchParams, setSearchParams] = useSearchParams();
  const autoOpened = useRef(false);
  useEffect(() => {
    const want = searchParams.get('create');
    if (!want || autoOpened.current || !can('admin.users.create') || !catalog.offices?.length) return;
    autoOpened.current = true;
    openCreate();
    if (roleOptions.includes(want)) setForm((f) => ({ ...f, role: want }));
    setSearchParams((p) => { const n = new URLSearchParams(p); n.delete('create'); return n; }, { replace: true });
  }, [searchParams, catalog, roleOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      email: row.email || '',
      personalEmail: row.personalEmail || '',
      password: '',
      role: row.role,
      adminType: row.adminType === 'AdminStaff' ? 'SubAdmin' : (row.adminType || 'SubAdmin'),
      subAdminOffice: row.subAdminOffice || (row.adminType === 'AdminStaff' ? 'Academic' : ''),
      permissions: row.permissions || [],
      departmentId: selectValue(row.departmentId),
      programId: selectValue(row.programId),
      sectionId: selectValue(row.sectionId),
      ...structureOf(selectValue(row.programId)),
      currentSemester: row.currentSemester || 1,
      academicStatus: row.academicStatus || 'Active',
      registrationNo: row.registrationNo || '',
      status: row.status || 'Active',
    });
  }

  function onRoleChange(role) {
    setForm((f) => {
      const next = { ...f, role };
      if (role === 'Admin') {
        next.adminType = f.adminType || 'SubAdmin';
        next.subAdminOffice = f.subAdminOffice || catalog.offices?.[0] || '';
        next.permissions = presetFor(catalog, next);
      }
      return next;
    });
  }

  function onAdminTypeChange(adminType) {
    setForm((f) => {
      const next = { ...f, adminType };
      if (adminType === 'SubAdmin' && !next.subAdminOffice) next.subAdminOffice = catalog.offices?.[0] || '';
      next.permissions = presetFor(catalog, next);
      return next;
    });
  }

  // Picking an office loads its preset; the Super Admin can then adjust the checkboxes.
  function onOfficeChange(subAdminOffice) {
    setForm((f) => {
      const next = { ...f, subAdminOffice };
      next.permissions = presetFor(catalog, next);
      return next;
    });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const isAdmin = form.role === 'Admin';
      const creating = editing === 'new';
      const payload = {
        ...(creating
          ? { firstName: form.firstName, middleName: form.middleName, lastName: form.lastName }
          : { name: form.name }),
        ...(isAdmin || !creating ? { email: form.email } : {}),
        ...(!isAdmin ? { personalEmail: form.personalEmail || '' } : {}),
        role: form.role,
        status: form.status,
        departmentId: (isAdmin && form.adminType === 'DepartmentCoordinator') || form.role === 'Teacher' ? form.departmentId || null : null,
        programId: form.role === 'Student' ? form.programId || null : null,
      };
      if (form.role === 'Student') {
        payload.sectionId = form.sectionId || null;
        payload.currentSemester = Number(form.currentSemester) || 1;
        if (editing !== 'new') payload.academicStatus = form.academicStatus;
      }
      if (form.password) payload.password = form.password;
      if (isAdmin) {
        payload.adminType = form.adminType;
        payload.subAdminOffice = form.adminType === 'SubAdmin' ? form.subAdminOffice : null;
        payload.permissions = form.adminType === 'SuperAdmin' ? [] : form.permissions;
      }
      if (editing === 'new') {
        payload.mustChangePassword = form.mustChangePassword !== false;
        const res = await api.createUser(payload);
        if (res.temporaryPassword) setCreds({ email: res.user.email, password: res.temporaryPassword });
        // The account exists now; a photo that fails can be added again with Edit.
        const photoProblem = newPhoto ? await uploadPhoto(res.user._id, newPhoto).then(() => '', (e2) => ` · photo not saved: ${e2.message}`) : '';
        flash(`User created${enrollmentNote(res.enrollment)}${photoProblem}`);
      } else {
        const res = await api.updateUser(editing._id, payload);
        flash(`User updated${enrollmentNote(res.enrollment)}`);
      }
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function resetPw(row) {
    if (!window.confirm(`Generate a new one-time password for ${row.email}? Their current sessions end.`)) return;
    try {
      const res = await api.resetUserPassword(row._id);
      setCreds({ email: row.email, password: res.temporaryPassword });
    } catch (err) {
      flash(err.message);
    }
  }

  async function toggleStatus(row) {
    const active = (row.status || 'Active') === 'Active';
    let reason = '';
    if (active) {
      reason = window.prompt(`Deactivate ${row.name}? They are logged out at once and cannot log in.\n\nReason (optional):`, '');
      if (reason === null) return;
    }
    try {
      await api.setUserStatus(row._id, active ? 'Inactive' : 'Active', reason);
      flash(active ? `${row.name} deactivated` : `${row.name} activated`);
      load();
    } catch (err) {
      flash(err.message);
    }
  }

  const isAdminForm = form.role === 'Admin';

  return (
    <AcademicShell>
      <PageHead
        title="All Users"
        subtitle={superAdmin
          ? 'Create accounts, assign Sub Admin offices and checkbox permissions, activate or deactivate users.'
          : 'Manage teacher and student accounts. Admin accounts are managed by the Super Admin.'}
        actions={can('admin.users.create') ? <PrimaryAdd label="Create User" onClick={openCreate} /> : null}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search name or email…"
        filters={(
          <>
            <select className="feham-field" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Role">
              <option value="">All roles</option>
              {PRIMARY_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select className="feham-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status">
              <option value="">Any status</option>
              <option>Active</option>
              <option>Inactive</option>
              <option>Suspended</option>
            </select>
            <select className="feham-field" value={officeFilter} onChange={(e) => setOfficeFilter(e.target.value)} aria-label="Office">
              <option value="">All offices</option>
              {(catalog.offices || []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </>
        )}
      />
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'name', label: 'Name', render: (r) => <span className="with-av"><UserAvatar id={r._id} name={r.name} /><strong>{r.name}</strong></span> },
          { key: 'email', label: 'Email', render: (r) => (<>{r.email}{r.registrationNo && <div className="tdash-muted text-xs">{r.registrationNo}</div>}</>) },
          { key: 'role', label: 'Role', render: (r) => (r.role === 'Admin' ? adminTitle(r) : r.role) },
          { key: 'dept', label: 'Department / Program', render: (r) => (<>{labelOf(r.departmentId, '') || labelOf(r.programId)}{r.role === 'Student' && r.sectionId && <div className="tdash-muted text-xs">Section {r.sectionId.name} · Semester {r.currentSemester || r.sectionId.semesterNumber || 1}</div>}</>) },
          { key: 'last', label: 'Last login', render: (r) => <span className="tdash-muted text-xs">{formatDate(r.lastLoginAt)}</span> },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status || 'Active'} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (canTouch(r) ? (
              <RowActions>
                {can('admin.users.edit') && <button type="button" className="afac-view" onClick={() => openEdit(r)}>Edit</button>}
                {!isSelf(r) && can('admin.users.status', 'admin.users.edit') && (
                  <button type="button" className="tdash-btn-ghost" onClick={() => toggleStatus(r)}>
                    {(r.status || 'Active') === 'Active' ? 'Deactivate' : 'Activate'}
                  </button>
                )}
                {can('admin.users.edit', 'it.accounts.reset') && (
                  <button type="button" className="tdash-btn-ghost" onClick={() => resetPw(r)}>Reset password</button>
                )}
              </RowActions>
            ) : <span className="tdash-muted text-xs">Super Admin only</span>),
          },
        ]}
      />
      <Pager {...pager} />

      {creds && <CredentialsModal creds={creds} onClose={() => setCreds(null)} />}

      {editing && (
        <Modal
          wide
          title={editing === 'new' ? 'Create User' : `Edit ${editing.name}`}
          subtitle="Role decides the dashboard · permissions decide the modules"
          onClose={() => setEditing(null)}
        >
          <form onSubmit={save}>
            {editing === 'new'
              ? <PhotoEditor name={form.firstName} picked={newPhoto} onPick={setNewPhoto} />
              : <PhotoEditor id={editing._id} name={editing.name} own={isSelf(editing)} />}
            <FormGrid>
              {editing === 'new' ? (
                <>
                  <Field label="First name" required>
                    <input className="feham-field" value={form.firstName || ''} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required maxLength={60} placeholder="e.g. Syed" />
                  </Field>
                  <Field label="Middle name">
                    <input className="feham-field" value={form.middleName || ''} onChange={(e) => setForm({ ...form, middleName: e.target.value })} maxLength={60} placeholder="e.g. Hassnain" />
                  </Field>
                  <Field label="Last name">
                    <input className="feham-field" value={form.lastName || ''} onChange={(e) => setForm({ ...form, lastName: e.target.value })} maxLength={60} placeholder="e.g. Khalid" />
                  </Field>
                </>
              ) : (
                <Field label="Full name" required>
                  <input className="feham-field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} />
                </Field>
              )}
              {autoEmail ? (
                <Field label={`Official ${form.role === 'Teacher' ? 'teacher' : 'student'} email (automatic)`}>
                  <input className="feham-field bg-[#f6f8fb]" value={officialEmail} readOnly placeholder="Made from the name: middle.first@…" aria-readonly="true" />
                </Field>
              ) : (
                <Field label={form.role === 'Admin' ? 'Email' : 'Official email (login)'} required>
                  <input className="feham-field" type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                </Field>
              )}
              {form.role !== 'Admin' && (
                <Field label="Personal email (optional)">
                  <input className="feham-field" type="email" value={form.personalEmail || ''} onChange={(e) => setForm({ ...form, personalEmail: e.target.value })} placeholder="e.g. name123@gmail.com" />
                </Field>
              )}
              <Field label={editing === 'new' ? 'Password (leave blank to generate a one-time password)' : 'New password (leave blank to keep)'}>
                <input
                  className="feham-field"
                  type="password"
                  value={form.password || ''}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  autoComplete="new-password"
                  placeholder="8+ characters, a letter and a number"
                  pattern="(?=.*[a-zA-Z])(?=.*\d).{8,128}"
                  title="8–128 characters with at least one letter and one number"
                />
              </Field>
              <Field label="Primary role (dashboard)" required>
                <select className="feham-field" value={form.role} onChange={(e) => onRoleChange(e.target.value)} disabled={editing !== 'new' && isSelf(editing)}>
                  {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
              {isAdminForm && (
                <Field label="Admin type" required>
                  <select className="feham-field" value={form.adminType} onChange={(e) => onAdminTypeChange(e.target.value)} disabled={editing !== 'new' && isSelf(editing)}>
                    {ADMIN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </Field>
              )}
              {isAdminForm && form.adminType === 'SubAdmin' && (
                <Field label="Office" required>
                  <select className="feham-field" value={form.subAdminOffice || ''} onChange={(e) => onOfficeChange(e.target.value)} required disabled={editing !== 'new' && isSelf(editing)}>
                    {(catalog.offices || []).map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </Field>
              )}
              {((isAdminForm && form.adminType === 'DepartmentCoordinator') || form.role === 'Teacher') && (
                <Field label="Department" required={isAdminForm}>
                  <select className="feham-field" value={form.departmentId || ''} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required={isAdminForm}>
                    <option value="">{isAdminForm ? 'Select' : 'Optional'}</option>
                    {(lookups.departments || []).map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                  </select>
                </Field>
              )}
              {form.role === 'Student' && (
                <>
                  <Field label="Faculty" required>
                    <select
                      className="feham-field"
                      value={form.stuFacultyId || ''}
                      required
                      onChange={(e) => setForm({ ...form, stuFacultyId: e.target.value, stuDepartmentId: '', programId: '', sectionId: '' })}
                    >
                      <option value="">Select</option>
                      {(lookups.faculties || []).map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Department" required>
                    <select
                      className="feham-field"
                      value={form.stuDepartmentId || ''}
                      required
                      disabled={!form.stuFacultyId}
                      onChange={(e) => setForm({ ...form, stuDepartmentId: e.target.value, programId: '', sectionId: '' })}
                    >
                      <option value="">{form.stuFacultyId ? 'Select' : 'Choose a faculty first'}</option>
                      {(lookups.departments || []).filter((d) => String(selectValue(d.facultyId)) === form.stuFacultyId).map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Degree program" required>
                    <select
                      className="feham-field"
                      value={form.programId || ''}
                      required
                      disabled={!form.stuDepartmentId}
                      onChange={(e) => {
                        const sec = (lookups.sections || []).find((x) => x._id === form.sectionId);
                        const keep = sec && selectValue(sec.programId) === e.target.value;
                        setForm({ ...form, programId: e.target.value, sectionId: keep ? form.sectionId : '' });
                      }}
                    >
                      <option value="">{form.stuDepartmentId ? 'Select' : 'Choose a department first'}</option>
                      {(lookups.programs || []).filter((p) => String(selectValue(p.departmentId)) === form.stuDepartmentId).map((p) => <option key={p._id} value={p._id}>{p.code ? `${p.code} — ${p.name}` : p.name}</option>)}
                    </select>
                  </Field>
                </>
              )}
              {form.role === 'Student' && (
                <>
                  <Field label="Class section">
                    <select
                      className="feham-field"
                      value={form.sectionId || ''}
                      onChange={(e) => {
                        const sec = (lookups.sections || []).find((x) => x._id === e.target.value);
                        setForm({ ...form, sectionId: e.target.value, ...(sec ? { programId: selectValue(sec.programId) || form.programId, currentSemester: sec.semesterNumber || form.currentSemester } : {}) });
                      }}
                    >
                      <option value="">{form.programId ? 'Automatic (a section of this program semester with free seats)' : 'Not assigned'}</option>
                      {(lookups.sections || []).filter((x) => (!form.programId || selectValue(x.programId) === form.programId) && (!form.programId || Number(x.semesterNumber || 1) === Number(form.currentSemester || 1))).map((x) => (
                        <option key={x._id} value={x._id}>{x.name} · Semester {x.semesterNumber || 1}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Current semester">
                    <select
                      className="feham-field"
                      value={form.currentSemester || 1}
                      onChange={(e) => {
                        const sec = (lookups.sections || []).find((x) => x._id === form.sectionId);
                        const keep = sec && Number(sec.semesterNumber || 1) === Number(e.target.value);
                        setForm({ ...form, currentSemester: Number(e.target.value), sectionId: keep ? form.sectionId : '' });
                      }}
                    >
                      {Array.from({ length: Math.max(Number((lookups.programs || []).find((p) => p._id === form.programId)?.totalSemesters) || 8, Number(form.currentSemester) || 1) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Semester {n}</option>)}
                    </select>
                  </Field>
                  {form.programId && (
                    <div className="sm:col-span-2 afac-modal-span stu-plan">
                      <p className="text-xs tdash-muted">
                        On save the student joins a section of this program semester and is enrolled in all of its courses (with their teachers, timetable and rooms). No manual enrollment needed.
                      </p>
                      {plan.key === planKey && (plan.loading ? <p className="text-xs tdash-muted mt-1">Loading courses…</p> : plan.courses.length === 0 ? (
                        <p className="text-xs text-amber-700 mt-1">Semester {form.currentSemester || 1} of this program has no curriculum courses yet: add them under University Structure → Curriculum.</p>
                      ) : (
                        <>
                          <p className="text-xs font-semibold mt-2">Semester {form.currentSemester || 1} courses · {plan.credits} credit hours</p>
                          <ul className="stu-plan-list">
                            {plan.courses.map((c) => <li key={c._id}><b>{c.course.code}</b> {c.course.title} <span>{c.course.creditHours} CH</span></li>)}
                          </ul>
                        </>
                      ))}
                    </div>
                  )}
                  {editing !== 'new' && (
                    <>
                      <Field label="Roll no.">
                        <input className="feham-field" value={form.registrationNo || 'Assigned on save'} readOnly />
                      </Field>
                      <Field label="Academic status">
                        <select className="feham-field" value={form.academicStatus || 'Active'} onChange={(e) => setForm({ ...form, academicStatus: e.target.value })}>
                          {['Active', 'Graduated', 'Withdrawn', 'Suspended'].map((x) => <option key={x}>{x}</option>)}
                        </select>
                      </Field>
                    </>
                  )}
                </>
              )}
              <Field label="Status">
                <select className="feham-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={editing !== 'new' && isSelf(editing)}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Suspended</option>
                </select>
              </Field>
              {editing === 'new' && (
                <label className="acad-perm-item self-end">
                  <input type="checkbox" checked={form.mustChangePassword !== false} onChange={(e) => setForm({ ...form, mustChangePassword: e.target.checked })} />
                  <span>Require a new password at first login</span>
                </label>
              )}
            </FormGrid>

            {isAdminForm && form.adminType !== 'SuperAdmin' && !(editing !== 'new' && isSelf(editing)) && (
              <PermissionPicker catalog={catalog} form={form} setForm={setForm} />
            )}
            {isAdminForm && form.adminType === 'SuperAdmin' && (
              <p className="tdash-muted text-sm mt-3">The Super Admin bypasses checkbox permissions and can open every module.</p>
            )}
            {!isAdminForm && (
              <p className="tdash-muted text-sm mt-3">
                {form.role} accounts get the fixed {form.role.toLowerCase()} permissions; what they see is limited to their own
                {form.role === 'Teacher' ? ' allocated courses' : ' enrollments and records'}.
              </p>
            )}

            <FormActions onCancel={() => setEditing(null)} saving={saving} submitLabel={editing === 'new' ? 'Create user' : 'Save user'} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminRolesPermissionsPage() {
  const [catalog, setCatalog] = useState(EMPTY_CATALOG);
  const [office, setOffice] = useState('');
  useEffect(() => {
    api.fetchPermissionCatalog().then((c) => {
      setCatalog({ ...EMPTY_CATALOG, ...c });
      setOffice(c.offices?.[0] || '');
    }).catch(() => {});
  }, []);
  const preset = new Set(catalog.officePresets?.[office] || []);

  return (
    <AcademicShell>
      <PageHead
        title="Roles & Permissions"
        subtitle="Every permission by module, and the default checkboxes of each Sub Admin office. The Super Admin has full access."
      />
      <div className="tdash-card mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="font-semibold text-[#1e2f4d]" htmlFor="office-preview">Office preset</label>
          <select id="office-preview" className="feham-field max-w-xs" value={office} onChange={(e) => setOffice(e.target.value)}>
            {(catalog.offices || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <span className="tdash-muted text-sm">{preset.size} permissions ticked by default — highlighted below.</span>
        </div>
      </div>
      <div className="space-y-4">
        {(catalog.moduleGroups || []).map((g) => (
          <div key={g.key} className="tdash-card">
            <h2 className="font-bold text-[#1e2f4d] mb-2">{g.label}</h2>
            <ul className="grid sm:grid-cols-2 gap-1 text-sm">
              {g.permissions.map((k) => (
                <li key={k} className={preset.has(k) ? 'text-[#0d8f84] font-semibold' : 'text-[#5a6b7d]'}>
                  {preset.has(k) ? '✓' : '•'} {catalog.permissions?.[k] || k}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </AcademicShell>
  );
}
