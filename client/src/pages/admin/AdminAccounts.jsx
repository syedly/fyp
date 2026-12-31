/**
 * System → Accounts & Permissions (Super Admin): every admin account the university made, and next to it the boxes of
 * what the account may do. Desktop: list and account side by side; phone: the list, then the account (?account=id).
 * Teachers and students are not listed: their permissions are fixed. The server refuses anyone but the Super Admin.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, IdCard, KeyRound, Mail, Pencil, Phone, Power, Search, ShieldCheck } from 'lucide-react';
import {
  AcademicShell, EmptyState, ErrorState, Field, FormActions, FormGrid, LoadingState, Modal, PageHead, Pager, PrimaryAdd, StatusPill, Toast, labelOf, useFlash,
} from '../../components/admin/AcademicUI';
import { AdminAccountFields, CredentialsModal, EMPTY_CATALOG, adminFormOf, adminPayload, adminPreset } from '../../components/admin/AdminAccountFields';
import PermissionMatrix from '../../components/admin/PermissionMatrix';
import PhotoEditor from '../../components/PhotoEditor';
import UserAvatar from '../../components/UserAvatar';
import { useAuth } from '../../context/AuthContext';
import { usePagedList } from '../../hooks/useCrudList';
import { adminTitle } from '../../lib/permissions';
import { uploadPhoto } from '../../lib/photoStore';
import * as api from '../../lib/academicStore';

const KINDS = [['', 'All'], ['SubAdmin', 'Offices'], ['FacultyDean', 'Deans'], ['DepartmentCoordinator', 'Coordinators'], ['SuperAdmin', 'Super Admins']];
const NEW = { firstName: '', middleName: '', lastName: '', email: '', password: '', status: 'Active', mustChangePassword: true, username: '', employeeId: '', designation: '', phone: '', facultyId: '', departmentId: '' };
const isActive = (a) => (a.status || 'Active') === 'Active';
const placeOf = (a) => labelOf(a.facultyId, '') || labelOf(a.departmentId, '');
const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

export function AdminAccountsPage() {
  const { user: me } = useAuth();
  const { toast, flash } = useFlash();
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [catalog, setCatalog] = useState(EMPTY_CATALOG);
  const [lookups, setLookups] = useState({});
  const [boxes, setBoxes] = useState(null); // ticked but not saved yet (null = as saved)
  const [form, setForm] = useState(null); // { id: 'new' | account id, ...fields }
  const [photo, setPhoto] = useState(null);
  const [creds, setCreds] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { const id = setTimeout(() => setSearch(typed.trim()), 300); return () => clearTimeout(id); }, [typed]);
  const fetchPage = useCallback((p) => api.listUsers({ role: 'Admin', adminType: kind, search, ...p }), [kind, search]);
  const { items, loading, error, load, pager } = usePagedList(fetchPage, 50);
  useEffect(() => {
    Promise.all([api.fetchPermissionCatalog(), api.fetchLookups()]).then(([c, l]) => { setCatalog({ ...EMPTY_CATALOG, ...c }); setLookups(l); }).catch(() => {});
  }, []);

  const openId = params.get('account') || '';
  // An open account stays open while the list is filtered.
  const box = useRef(null);
  const last = useRef(null);
  const found = items.find((a) => String(a._id) === openId);
  if (found) last.current = found;
  const account = found || (String(last.current?._id) === openId ? last.current : null);
  const self = account && String(account._id) === String(me?._id);
  const full = account?.adminType === 'SuperAdmin';
  const saved = useMemo(() => account?.permissions || [], [account]);
  const ticked = boxes || saved;
  const changes = boxes ? boxes.filter((k) => !saved.includes(k)).length + saved.filter((k) => !boxes.includes(k)).length : 0;
  const values = account ? adminFormOf(account) : null;

  function open(id) {
    if (changes && !window.confirm('The ticked boxes of this account are not saved. Leave without saving?')) return;
    setBoxes(null);
    const next = new URLSearchParams(params);
    if (id) next.set('account', id); else next.delete('account');
    setParams(next);
  }

  // On a phone the list and the account take turns below the page header: show the one that just opened.
  const shown = useRef(openId);
  useEffect(() => {
    if (shown.current === openId) return;
    shown.current = openId;
    if (window.matchMedia('(max-width: 1023px)').matches) box.current?.scrollIntoView({ block: 'start' });
  }, [openId]);

  async function run(work, done) {
    setBusy(true);
    try {
      const r = await work(); flash(typeof done === 'function' ? done(r) : done);
      if (account && !found) { setTyped(''); setKind(''); } // filtered out of the list: show it again, with the new values
      await load(); return r;
    } catch (e) { flash(e.message, 'error'); return null; } finally { setBusy(false); }
  }
  const savePermissions = () => run(() => api.updateUser(account._id, adminPayload({ ...values, permissions: ticked })), `Permissions of ${account.name} saved; they count from now on`).then((r) => r && setBoxes(null));
  function toggleStatus() {
    let reason = '';
    if (isActive(account)) {
      reason = window.prompt(`Deactivate ${account.name}? The account is logged out at once and cannot log in.\n\nReason (optional):`, '');
      if (reason === null) return;
    }
    run(() => api.setUserStatus(account._id, isActive(account) ? 'Inactive' : 'Active', reason), `${account.name} ${isActive(account) ? 'deactivated' : 'activated'}`);
  }
  async function resetPassword() {
    if (!window.confirm(`Make a new one-time password for ${account.email}? The account is logged out everywhere.`)) return;
    const r = await run(() => api.resetUserPassword(account._id), 'New one-time password made');
    if (r) setCreds({ email: account.email, password: r.temporaryPassword });
  }

  function openForm(row) {
    setPhoto(null);
    if (row) { setForm({ id: row._id, name: row.name, email: row.email, password: '', status: row.status || 'Active', ...adminFormOf(row) }); return; }
    const first = { adminType: 'SubAdmin', subAdminOffice: catalog.offices?.[0] || '' };
    setForm({ id: 'new', ...NEW, ...first, permissions: adminPreset(catalog, first) });
  }
  async function saveForm(e) {
    e.preventDefault();
    const { id, password } = form;
    const body = { role: 'Admin', email: form.email.trim(), status: form.status, ...(password ? { password } : {}), ...adminPayload(form) };
    if (id !== 'new') {
      if (await run(() => api.updateUser(id, { ...body, name: form.name.trim() }), 'Account saved')) {
        setForm(null);
        if (form.adminType !== values?.adminType || form.subAdminOffice !== values?.subAdminOffice) setBoxes(null); // it has other usual boxes now
      }
      return;
    }
    const r = await run(async () => {
      const res = await api.createUser({ ...body, firstName: form.firstName, middleName: form.middleName, lastName: form.lastName, mustChangePassword: form.mustChangePassword });
      const problem = photo ? await uploadPhoto(res.user._id, photo).then(() => '', (e2) => ` (photo not saved: ${e2.message})`) : '';
      return { ...res, problem };
    }, (x) => `Account created with its usual permissions. Check the boxes below${x.problem}`);
    if (!r) return;
    setForm(null); setTyped(''); setKind('');
    if (r.temporaryPassword) setCreds({ email: r.user.email, password: r.temporaryPassword });
    open(r.user._id);
  }
  const text = (k, props = {}) => <input className="feham-field" value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} />;

  return (
    <AcademicShell>
      <PageHead
        title="Accounts & Permissions"
        subtitle="Every account you made for deans, offices and coordinators. Open one and tick what it may view, create, edit, delete or manage. All of them use this same Admin Dashboard and see only what is ticked."
        actions={<PrimaryAdd label="Create account" onClick={() => openForm(null)} />}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}

      <div ref={box} className={`acct ${openId ? 'is-open' : ''}`}>
        <section className="acct-list" aria-label="Admin accounts">
          <label className="afac-search"><Search className="w-4 h-4 shrink-0" aria-hidden="true" /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, email or employee ID…" aria-label="Search accounts" /></label>
          <div className="acct-kinds" role="group" aria-label="Kind of account">
            {KINDS.map(([k, label]) => <button key={k} type="button" className={`tt-chip ${kind === k ? 'is-on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>)}
          </div>
          {loading && !items.length ? <LoadingState /> : !items.length && !error ? <EmptyState title="No account found">{search || kind ? 'Try another name or kind.' : 'Create the first account for a dean or an office.'}</EmptyState> : (
            <ul>
              {items.map((a) => (
                <li key={a._id}>
                  <button type="button" className={String(a._id) === openId ? 'is-on' : ''} aria-current={String(a._id) === openId || undefined} onClick={() => String(a._id) !== openId && open(a._id)}>
                    <UserAvatar id={a._id} name={a.name} />
                    <span className="min-w-0">
                      <strong>{a.name}</strong>
                      <small>{[a.designation || adminTitle(a), placeOf(a)].filter(Boolean).join(' · ')}</small>
                      <small className={isActive(a) ? 'acct-count' : 'acct-off'}>{!isActive(a) ? a.status : a.adminType === 'SuperAdmin' ? 'Full access' : count((a.permissions || []).length, 'permission')}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pager.pages > 1 && <Pager {...pager} />}
        </section>

        <section className="acct-detail" aria-label="Permissions of the account">
          {!account ? (
            <div className="acct-none">
              {openId && loading ? <LoadingState /> : (
                <EmptyState title={openId ? 'This account is not in the list' : 'Choose an account'}>
                  {openId ? <button type="button" className="afac-view" onClick={() => open('')}>All accounts</button> : 'Its details and permission boxes open here.'}
                </EmptyState>
              )}
            </div>
          ) : (
            <>
              <button type="button" className="acct-back" onClick={() => open('')}><ArrowLeft className="w-4 h-4" aria-hidden="true" />All accounts</button>
              <header className="acct-head">
                <UserAvatar id={account._id} name={account.name} className="user-av is-medium" />
                <div className="min-w-0">
                  <h3>{account.name}</h3>
                  <p>{account.designation ? `${account.designation} · ` : ''}{adminTitle(account)}</p>
                </div>
                <StatusPill status={account.status || 'Active'} />
              </header>
              <ul className="acct-facts">
                <li><Mail aria-hidden="true" />{account.email}</li>
                {placeOf(account) && <li><Building2 aria-hidden="true" />{placeOf(account)}</li>}
                {(account.employeeId || account.username) && <li><IdCard aria-hidden="true" />{[account.employeeId, account.username && `@${account.username}`].filter(Boolean).join(' · ')}</li>}
                {account.contact?.phone && <li><Phone aria-hidden="true" />{account.contact.phone}</li>}
              </ul>
              <div className="acct-actions">
                <button type="button" className="tdash-btn-ghost" onClick={() => openForm(account)}><Pencil className="w-4 h-4" aria-hidden="true" />Edit details</button>
                {!self && <button type="button" className="tdash-btn-ghost" onClick={resetPassword} disabled={busy}><KeyRound className="w-4 h-4" aria-hidden="true" />Reset password</button>}
                {!self && <button type="button" className="tdash-btn-ghost" onClick={toggleStatus} disabled={busy}><Power className="w-4 h-4" aria-hidden="true" />{isActive(account) ? 'Deactivate' : 'Activate'}</button>}
              </div>

              {full ? (
                <p className="acct-full"><ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />{self ? 'This is your own account. ' : ''}The Super Admin has full access to every module; there is nothing to tick.</p>
              ) : (
                <>
                  <div className="acct-permhead">
                    <h4>Permissions <span>{ticked.length} ticked</span></h4>
                    <button type="button" className="tdash-btn-ghost" onClick={() => setBoxes([...adminPreset(catalog, values)])}>Usual set of the {adminTitle({ role: 'Admin', ...values })}</button>
                    <button type="button" className="tdash-btn-ghost" onClick={() => setBoxes([])}>Clear all</button>
                  </div>
                  {['FacultyDean', 'DepartmentCoordinator'].includes(values.adminType) && <p className="acct-note">Everything this account opens is limited to {placeOf(account) || 'its own part of the university'}.</p>}
                  <PermissionMatrix catalog={catalog} adminType={values.adminType} value={ticked} onChange={setBoxes} />
                  {changes > 0 && (
                    <div className="acct-save" role="status">
                      <span>{count(changes, 'change')} not saved</span>
                      <button type="button" className="tdash-btn-ghost" onClick={() => setBoxes(null)} disabled={busy}>Undo</button>
                      <button type="button" className="tdash-btn-primary" onClick={savePermissions} disabled={busy}>{busy ? 'Saving…' : 'Save permissions'}</button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      </div>

      {creds && <CredentialsModal creds={creds} onClose={() => setCreds(null)} />}
      {form && (
        <Modal
          wide
          title={form.id === 'new' ? 'Create admin account' : `Edit ${form.name}`}
          subtitle={form.id === 'new' ? 'It starts with the usual permissions of its office or role; you change them right after.' : 'Permissions are ticked on the page. A new type or office starts with its usual ones.'}
          onClose={() => setForm(null)}
        >
          <form onSubmit={saveForm}>
            {form.id === 'new' ? <PhotoEditor name={form.firstName} picked={photo} onPick={setPhoto} /> : <PhotoEditor id={form.id} name={form.name} own={form.id === me?._id} />}
            <FormGrid>
              {form.id === 'new' ? (
                <>
                  <Field label="First name" required>{text('firstName', { required: true, maxLength: 60 })}</Field>
                  <Field label="Middle name">{text('middleName', { maxLength: 60 })}</Field>
                  <Field label="Last name">{text('lastName', { maxLength: 60 })}</Field>
                </>
              ) : <Field label="Full name" required>{text('name', { required: true, maxLength: 100 })}</Field>}
              <Field label="Email (login)" required>{text('email', { type: 'email', required: true, autoComplete: 'off' })}</Field>
              <Field label={form.id === 'new' ? 'Password (blank = one-time password)' : 'New password (blank = keep)'}>
                {text('password', { type: 'password', autoComplete: 'new-password', placeholder: '8+ characters, a letter and a number', pattern: '(?=.*[a-zA-Z])(?=.*\\d).{8,128}', title: '8–128 characters with at least one letter and one number' })}
              </Field>
              <AdminAccountFields form={form} setForm={setForm} catalog={catalog} lookups={lookups} locked={form.id === me?._id} />
              {form.id === 'new' && (
                <label className="acad-perm-item self-end">
                  <input type="checkbox" checked={form.mustChangePassword} onChange={(e) => setForm({ ...form, mustChangePassword: e.target.checked })} />
                  <span>Require a new password at first login</span>
                </label>
              )}
            </FormGrid>
            <FormActions onCancel={() => setForm(null)} saving={busy} submitLabel={form.id === 'new' ? 'Create account' : 'Save account'} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}
