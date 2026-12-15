import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable,
  Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, labelOf, selectValue,
  ErrorState,
} from '../../components/admin/AcademicUI';
import * as api from '../../lib/academicStore';

const PRIMARY_ROLES = ['Admin', 'Teacher', 'Student'];
const ADMIN_TYPES = [
  { value: 'SuperAdmin', label: 'Super Admin' },
  { value: 'AdminStaff', label: 'Admin Staff' },
  { value: 'DepartmentCoordinator', label: 'Department Coordinator' },
];

export function AdminUsersManagePage() {
  const { toast, flash } = useFlash();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [catalog, setCatalog] = useState({ permissions: {}, presets: {}, groups: {} });
  const [lookups, setLookups] = useState({ departments: [], programs: [] });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);

  const loader = useCallback(
    () => api.listUsers({ search, role: roleFilter }),
    [search, roleFilter],
  );
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    loader()
      .then((d) => setItems(d.items || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [loader]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    Promise.all([api.fetchPermissionCatalog(), api.fetchLookups()])
      .then(([c, l]) => { setCatalog(c); setLookups(l); })
      .catch(() => {});
  }, []);

  const permissionKeys = useMemo(() => {
    if (form.role === 'Teacher') return catalog.groups?.Teacher || [];
    if (form.role === 'Student') return catalog.groups?.Student || [];
    if (form.adminType === 'DepartmentCoordinator') return catalog.groups?.DepartmentCoordinator || [];
    if (form.adminType === 'AdminStaff' || form.adminType === 'SuperAdmin') return catalog.groups?.AdminStaff || [];
    return catalog.groups?.AdminStaff || [];
  }, [form.role, form.adminType, catalog.groups]);

  function openCreate() {
    setEditing('new');
    setForm({
      name: '',
      email: '',
      password: '',
      role: 'Teacher',
      adminType: '',
      permissions: catalog.presets?.Teacher || [],
      departmentId: '',
      programId: '',
      status: 'Active',
      roles: ['Teacher'],
    });
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      email: row.email || '',
      password: '',
      role: row.role,
      adminType: row.adminType || (row.role === 'Admin' ? 'AdminStaff' : ''),
      permissions: row.permissions || [],
      departmentId: selectValue(row.departmentId),
      programId: selectValue(row.programId),
      status: row.status || 'Active',
      roles: row.roles || [row.role],
    });
  }

  function togglePerm(key) {
    setForm((f) => {
      const set = new Set(f.permissions || []);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      return { ...f, permissions: [...set] };
    });
  }

  function selectAllPerms() {
    setForm((f) => ({ ...f, permissions: [...permissionKeys] }));
  }
  function clearPerms() {
    setForm((f) => ({ ...f, permissions: [] }));
  }

  function onRoleChange(role) {
    const presetKey = role === 'Admin' ? (form.adminType || 'AdminStaff') : role;
    setForm((f) => ({
      ...f,
      role,
      roles: [role],
      adminType: role === 'Admin' ? (f.adminType || 'AdminStaff') : '',
      permissions: catalog.presets?.[presetKey] || catalog.presets?.[role] || [],
    }));
  }

  function onAdminTypeChange(adminType) {
    setForm((f) => ({
      ...f,
      adminType,
      permissions: adminType === 'SuperAdmin' ? [] : (catalog.presets?.[adminType] || []),
    }));
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        departmentId: form.departmentId || null,
        programId: form.programId || null,
        adminType: form.role === 'Admin' ? form.adminType || 'AdminStaff' : null,
        permissions: form.adminType === 'SuperAdmin' ? [] : form.permissions,
      };
      if (editing === 'new') {
        if (!form.password) throw new Error('Password is required');
        await api.createUser(payload);
        flash('User created');
      } else {
        const body = { ...payload };
        if (!body.password) delete body.password;
        await api.updateUser(editing._id, body);
        flash('User updated');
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
    const password = window.prompt(`New password for ${row.email}`);
    if (!password) return;
    try {
      await api.resetUserPassword(row._id, password);
      flash('Password reset');
    } catch (err) {
      flash(err.message);
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="All Users"
        subtitle="Admin creates accounts and assigns roles & checkbox permissions."
        actions={<PrimaryAdd label="Create User" onClick={openCreate} />}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search name or email…"
        filters={(
          <select className="feham-field" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">All roles</option>
            {PRIMARY_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        )}
      />
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'name', label: 'Name', render: (r) => <strong>{r.name}</strong> },
          { key: 'email', label: 'Email' },
          { key: 'role', label: 'Dashboard role' },
          { key: 'adminType', label: 'Admin type', render: (r) => r.adminType || '—' },
          { key: 'dept', label: 'Department', render: (r) => labelOf(r.departmentId) },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status || 'Active'} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" onClick={() => openEdit(r)}>Edit</button>
                <button type="button" className="tdash-btn-ghost" onClick={() => resetPw(r)}>Reset password</button>
              </RowActions>
            ),
          },
        ]}
      />

      {editing && (
        <Modal
          wide
          title={editing === 'new' ? 'Create User' : `Edit ${editing.name}`}
          subtitle="Role decides dashboard · Permissions decide modules"
          onClose={() => setEditing(null)}
        >
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Full name" required>
                <input className="feham-field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="Email" required>
                <input className="feham-field" type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
              </Field>
              <Field label={editing === 'new' ? 'Password *' : 'Password (leave blank to keep)'}>
                <input className="feham-field" type="password" value={form.password || ''} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
              </Field>
              <Field label="Primary role (dashboard)" required>
                <select className="feham-field" value={form.role || 'Teacher'} onChange={(e) => onRoleChange(e.target.value)}>
                  {PRIMARY_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
              {form.role === 'Admin' && (
                <Field label="Admin type" required>
                  <select className="feham-field" value={form.adminType || 'AdminStaff'} onChange={(e) => onAdminTypeChange(e.target.value)}>
                    {ADMIN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Status">
                <select className="feham-field" value={form.status || 'Active'} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Suspended</option>
                </select>
              </Field>
              {(form.role === 'Admin' && form.adminType === 'DepartmentCoordinator') && (
                <Field label="Assigned department" required>
                  <select className="feham-field" value={form.departmentId || ''} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required>
                    <option value="">Select</option>
                    {(lookups.departments || []).map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                  </select>
                </Field>
              )}
              {form.role === 'Student' && (
                <Field label="Degree program">
                  <select className="feham-field" value={form.programId || ''} onChange={(e) => setForm({ ...form, programId: e.target.value })}>
                    <option value="">Optional</option>
                    {(lookups.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                  </select>
                </Field>
              )}
            </FormGrid>

            {form.adminType !== 'SuperAdmin' && (
              <fieldset className="afac-modal-fieldset mt-3">
                <legend>Roles &amp; Permissions</legend>
                <div className="flex gap-2 mb-3">
                  <button type="button" className="tdash-btn-ghost" onClick={selectAllPerms}>Select all</button>
                  <button type="button" className="tdash-btn-ghost" onClick={clearPerms}>Clear all</button>
                </div>
                <div className="acad-perm-grid">
                  {permissionKeys.map((key) => (
                    <label key={key} className="acad-perm-item">
                      <input
                        type="checkbox"
                        checked={(form.permissions || []).includes(key)}
                        onChange={() => togglePerm(key)}
                      />
                      <span>{catalog.permissions?.[key] || key}</span>
                    </label>
                  ))}
                </div>
                {form.adminType === 'SuperAdmin' && (
                  <p className="tdash-muted text-xs mt-2">Super Admin has full access automatically.</p>
                )}
              </fieldset>
            )}
            {form.adminType === 'SuperAdmin' && (
              <p className="tdash-muted text-sm mt-3">Super Admin bypasses checkbox permissions and can access every module.</p>
            )}

            <FormActions onCancel={() => setEditing(null)} saving={saving} submitLabel={editing === 'new' ? 'Create user' : 'Save user'} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminRolesPermissionsPage() {
  const [catalog, setCatalog] = useState({ permissions: {}, presets: {}, groups: {} });
  useEffect(() => {
    api.fetchPermissionCatalog().then(setCatalog).catch(() => {});
  }, []);
  return (
    <AcademicShell>
      <PageHead
        title="Roles & Permissions"
        subtitle="Checkbox permission catalog used when creating users. Super Admin has full access."
      />
      <div className="space-y-4">
        {Object.entries(catalog.groups || {}).map(([group, keys]) => (
          <div key={group} className="tdash-card">
            <h2 className="font-bold text-[#1e2f4d] mb-2">{group}</h2>
            <ul className="grid sm:grid-cols-2 gap-1 text-sm">
              {(keys || []).map((k) => (
                <li key={k} className="text-[#5a6b7d]">• {catalog.permissions?.[k] || k}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </AcademicShell>
  );
}
