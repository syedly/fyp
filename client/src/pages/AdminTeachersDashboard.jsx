import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Users,
  Briefcase,
  UserCheck,
  Activity,
  X,
} from 'lucide-react';
import AdminDashLayout from '../components/AdminDashLayout';
import { deleteFaculty, fetchFacultyList, updateFaculty } from '../lib/adminStore';
import { fetchLookups } from '../lib/academicStore';
import { ErrorState, LoadingState } from '../components/ui';
import { Modal } from '../components/admin/AcademicUI';
import TeacherAcademicFields, { academicsFromProfile, academicsPayload, academicsProblem } from '../components/admin/TeacherAcademicFields';
import { fetchSpecialties, updateTeacherAcademics } from '../lib/teacherAssignmentStore';
import { publicSettings } from '../lib/umsStore';
import { useAuth } from '../context/AuthContext';

/** Official academic part of a profile: faculties → departments, specialties, workload limit. Course history is untouched. */
function AcademicProfileModal({ person, onClose, onSaved }) {
  const { can } = useAuth();
  const [value, setValue] = useState(() => academicsFromProfile(person));
  const [lookups, setLookups] = useState(null);
  const [specialties, setSpecialties] = useState([]);
  const [limit, setLimit] = useState(12);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchLookups().then(setLookups).catch((e) => setError(e.message));
    fetchSpecialties().then(setSpecialties).catch(() => {});
    publicSettings().then((d) => { if (d?.settings?.maxTeachingCreditHours) setLimit(d.settings.maxTeachingCreditHours); }).catch(() => {});
  }, []);

  async function save(e) {
    e.preventDefault();
    const problem = academicsProblem(value, lookups?.faculties || []);
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError('');
    try {
      const res = await updateTeacherAcademics(person._id, academicsPayload(value));
      onSaved(res.faculty);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Academic profile — ${person.name}`} subtitle="Faculties, departments, specialties and workload limit. Existing course assignments are kept." onClose={onClose} wide>
      <form onSubmit={save}>
        {!lookups && !error && <LoadingState text="Loading faculties and departments…" />}
        {lookups && (
          <TeacherAcademicFields
            faculties={lookups.faculties || []}
            departments={lookups.departments || []}
            value={value}
            onChange={setValue}
            specialtyOptions={specialties}
            canAddSpecialty={can('admin.specialties.manage')}
            onSpecialtyAdded={setSpecialties}
            defaultLimit={limit}
          />
        )}
        {error && <p className="afac-modal-error" role="alert">{error}</p>}
        <footer className="afac-modal-foot">
          <button type="button" className="tdash-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="tdash-btn-primary" disabled={saving || !lookups}>{saving ? 'Saving…' : 'Save academic profile'}</button>
        </footer>
      </form>
    </Modal>
  );
}

function initials(name = '') {
  const parts = String(name).replace(/^Dr\.|^Engr\./i, '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'F';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function FacultyAvatar({ person, large = false }) {
  const [broken, setBroken] = useState(false);
  if (person?.photo && !broken) {
    return (
      <img
        src={person.photo}
        alt=""
        className={`afac-avatar ${large ? 'lg' : ''} has-photo`}
        width={large ? 56 : 36}
        height={large ? 56 : 36}
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span className={`afac-avatar ${large ? 'lg' : ''}`} aria-hidden="true">
      {initials(person?.name)}
    </span>
  );
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function absoluteUrl(path) {
  if (!path) return '';
  if (/^https?:|^data:/i.test(path)) return path;
  return `${window.location.origin}${path.startsWith('/') ? '' : '/'}${path}`;
}

function facultyPdfSection(r, index) {
  const courses = (r.courses || [])
    .map((c) => `<li><strong>${escapeHtml(c.code)}</strong> — ${escapeHtml(c.title)} <span class="muted">(${escapeHtml(c.cr)} Cr)</span></li>`)
    .join('');
  const roles = (r.roles || []).map((role) => `<span class="chip">${escapeHtml(role)}</span>`).join('');
  const photo = absoluteUrl(r.photo);

  return `
    <section class="faculty-card">
      <div class="faculty-head">
        <div class="faculty-id">#${index + 1}</div>
        ${photo ? `<img class="photo" src="${escapeHtml(photo)}" alt="" />` : `<div class="photo fallback">${escapeHtml(initials(r.name))}</div>`}
        <div class="faculty-title">
          <h2>${escapeHtml(r.name)}</h2>
          <p class="desig">${escapeHtml(r.designationType || r.designation || '—')}</p>
          <p class="meta"><strong>Faculty ID:</strong> ${escapeHtml(r.id)} &nbsp;·&nbsp; <strong>Status:</strong> <span class="status">${escapeHtml(r.status || '—')}</span></p>
        </div>
      </div>

      <div class="grid">
        <div class="block">
          <h3>Contact</h3>
          <table class="kv">
            <tr><th>Official Email</th><td>${escapeHtml(r.email || '—')}</td></tr>
            <tr><th>Mobile</th><td>${escapeHtml(r.mobile || '—')}</td></tr>
            <tr><th>Office</th><td>${escapeHtml(r.office || '—')}</td></tr>
          </table>
        </div>
        <div class="block">
          <h3>Academic Unit</h3>
          <table class="kv">
            <tr><th>Faculty &amp; Dept</th><td>${escapeHtml(r.facultyDept || '—')}</td></tr>
            <tr><th>Faculty</th><td>${escapeHtml(r.faculty || '—')}</td></tr>
            <tr><th>Department</th><td>${escapeHtml(r.dept || '—')}</td></tr>
            <tr><th>Employment</th><td>${escapeHtml(r.empType || '—')}</td></tr>
          </table>
        </div>
        <div class="block">
          <h3>Teaching Load</h3>
          <table class="kv">
            <tr><th>Assigned Courses</th><td>${escapeHtml(r.coursesCount ?? (r.courses || []).length)} courses</td></tr>
            <tr><th>Credit Hours</th><td>${escapeHtml(r.credits ?? '—')} Cr</td></tr>
          </table>
          ${courses ? `<ul class="course-list">${courses}</ul>` : '<p class="muted">No courses listed.</p>'}
        </div>
        <div class="block">
          <h3>Research Profile</h3>
          <table class="kv">
            <tr><th>ORCID</th><td>${escapeHtml(r.orcid || '—')}</td></tr>
            <tr><th>Specialization</th><td>${escapeHtml(r.specialization || '—')}</td></tr>
            <tr><th>Journals</th><td>${escapeHtml(r.pubs?.journals ?? '—')}</td></tr>
            <tr><th>Conferences</th><td>${escapeHtml(r.pubs?.conferences ?? '—')}</td></tr>
          </table>
          <p class="paper"><strong>Recent paper:</strong> ${escapeHtml(r.recentPaper || '—')}</p>
          ${roles ? `<div class="roles">${roles}</div>` : ''}
        </div>
      </div>
    </section>
  `;
}

/** Opens a Feham-branded print view so the admin can Save as PDF. */
function exportFacultyPdf(rows, { title = 'Faculty Directory Report' } = {}) {
  if (!rows?.length) {
    window.alert('No faculty records to export.');
    return;
  }

  const logoUrl = absoluteUrl('/feham-logo.png');
  const generatedAt = new Date().toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const sections = rows.map((r, i) => facultyPdfSection(r, i)).join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Feham — ${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 14mm 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", "Source Sans 3", Arial, sans-serif;
      color: #1e2f4d;
      font-size: 10.5pt;
      line-height: 1.45;
      background: #fff;
    }
    .cover {
      border: 1px solid #d9e2ee;
      border-radius: 12px;
      padding: 18px 20px;
      margin-bottom: 16px;
      background:
        radial-gradient(600px 220px at 0% 0%, rgba(20, 168, 154, 0.16), transparent 55%),
        linear-gradient(180deg, #f7fafb, #fff);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 10px;
    }
    .brand img {
      height: 42px;
      width: auto;
      object-fit: contain;
    }
    .brand-name {
      font-size: 18pt;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #0d8f84;
      margin: 0;
    }
    .brand-sub {
      margin: 2px 0 0;
      font-size: 9pt;
      color: #5a6b7d;
      font-weight: 600;
    }
    h1 {
      margin: 8px 0 4px;
      font-size: 16pt;
      color: #1e2f4d;
    }
    .cover-meta {
      margin: 0;
      color: #5a6b7d;
      font-size: 9pt;
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .pill {
      background: #e7f7f5;
      color: #0b726b;
      font-size: 8.5pt;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
    }
    .faculty-card {
      border: 1px solid #d9e2ee;
      border-radius: 12px;
      padding: 14px 16px;
      margin: 0 0 14px;
      page-break-inside: avoid;
      break-inside: avoid;
      background: #fff;
    }
    .faculty-head {
      display: grid;
      grid-template-columns: auto auto 1fr;
      gap: 12px;
      align-items: center;
      padding-bottom: 10px;
      border-bottom: 2px solid #0d8f84;
      margin-bottom: 12px;
    }
    .faculty-id {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      background: #0d8f84;
      color: #fff;
      font-size: 9pt;
      font-weight: 800;
      display: grid;
      place-items: center;
    }
    .photo {
      width: 64px;
      height: 64px;
      border-radius: 999px;
      object-fit: cover;
      border: 2px solid #e7f7f5;
      box-shadow: 0 0 0 1px rgba(13,143,132,0.25);
    }
    .photo.fallback {
      display: grid;
      place-items: center;
      background: linear-gradient(135deg, #14a89a, #0d8f84);
      color: #fff;
      font-weight: 800;
      font-size: 12pt;
    }
    .faculty-title h2 {
      margin: 0;
      font-size: 13pt;
      color: #1e2f4d;
    }
    .desig {
      margin: 2px 0;
      font-size: 9.5pt;
      font-weight: 700;
      color: #0d8f84;
    }
    .meta {
      margin: 0;
      font-size: 9pt;
      color: #5a6b7d;
    }
    .status {
      color: #0b726b;
      font-weight: 800;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .block {
      border: 1px solid #e8edf2;
      border-radius: 8px;
      padding: 8px 10px;
      background: #fafcfd;
    }
    .block h3 {
      margin: 0 0 6px;
      font-size: 9pt;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #0d8f84;
    }
    .kv {
      width: 100%;
      border-collapse: collapse;
      font-size: 9pt;
    }
    .kv th {
      text-align: left;
      width: 38%;
      color: #5a6b7d;
      font-weight: 700;
      padding: 2px 6px 2px 0;
      vertical-align: top;
    }
    .kv td {
      padding: 2px 0;
      color: #1e2f4d;
      font-weight: 600;
      vertical-align: top;
    }
    .course-list {
      margin: 6px 0 0;
      padding-left: 16px;
      font-size: 8.5pt;
    }
    .course-list li { margin-bottom: 2px; }
    .muted { color: #5a6b7d; font-weight: 600; }
    .paper {
      margin: 6px 0 0;
      font-size: 8.5pt;
      color: #5a6b7d;
      border-left: 3px solid #0d8f84;
      padding: 4px 8px;
      background: #f7fbfb;
      border-radius: 0 6px 6px 0;
    }
    .roles { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px; }
    .chip {
      display: inline-block;
      background: #e7f7f5;
      color: #0b726b;
      font-size: 8pt;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .footer {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid #d9e2ee;
      font-size: 8pt;
      color: #5a6b7d;
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    @media print {
      .no-print { display: none !important; }
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 5;
      display: flex;
      gap: 8px;
      justify-content: flex-end;
      padding: 8px 0 12px;
      background: #fff;
    }
    .toolbar button {
      border: 0;
      border-radius: 8px;
      padding: 8px 14px;
      font-weight: 700;
      cursor: pointer;
    }
    .toolbar .primary { background: #0d8f84; color: #fff; }
    .toolbar .ghost { background: #f3f6f8; color: #1e2f4d; }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <button type="button" class="ghost" onclick="window.close()">Close</button>
    <button type="button" class="primary" onclick="window.print()">Save / Print PDF</button>
  </div>

  <header class="cover">
    <div class="brand">
      <img src="${escapeHtml(logoUrl)}" alt="Feham logo" />
      <div>
        <p class="brand-name">FEHAM</p>
        <p class="brand-sub">Admin Portal · Faculty Report</p>
      </div>
    </div>
    <h1>${escapeHtml(title)}</h1>
    <p class="cover-meta">Structured faculty profiles for university records and review.</p>
    <div class="summary">
      <span class="pill">${rows.length} faculty record${rows.length === 1 ? '' : 's'}</span>
      <span class="pill">Generated ${escapeHtml(generatedAt)}</span>
      <span class="pill">Confidential · Internal use</span>
    </div>
  </header>

  ${sections}

  <footer class="footer">
    <span>© Feham LMS · Teachers &amp; Faculty</span>
    <span>feham.edu · Admin export</span>
  </footer>

</body>
</html>`;

  // Prefer an in-page iframe so print works even when pop-ups are blocked.
  // (window.open with "noopener" returns null and breaks document.write.)
  const printViaIframe = () => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', 'Faculty PDF export');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(iframe);
    const idoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!idoc) {
      iframe.remove();
      return false;
    }
    idoc.open();
    idoc.write(html);
    idoc.close();

    const runPrint = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch {
        window.alert('Could not open the print dialog. Use your browser Print → Save as PDF.');
      }
      window.setTimeout(() => iframe.remove(), 2500);
    };

    const images = Array.from(idoc.images || []);
    if (!images.length) {
      window.setTimeout(runPrint, 280);
      return true;
    }
    let pending = images.length;
    let printed = false;
    const maybePrint = () => {
      if (printed) return;
      pending -= 1;
      if (pending <= 0) {
        printed = true;
        window.setTimeout(runPrint, 200);
      }
    };
    images.forEach((img) => {
      if (img.complete) maybePrint();
      else {
        img.addEventListener('load', maybePrint, { once: true });
        img.addEventListener('error', maybePrint, { once: true });
      }
    });
    window.setTimeout(() => {
      if (!printed) {
        printed = true;
        runPrint();
      }
    }, 1600);
    return true;
  };

  if (printViaIframe()) return;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (!win) {
    const a = document.createElement('a');
    a.href = url;
    a.download = `feham-faculty-${Date.now()}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.alert('Pop-up blocked. An HTML report was downloaded — open it and choose Print → Save as PDF.');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      /* user can print manually from the opened tab */
    }
  }, 500);
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

function blankEditForm() {
  return {
    firstName: '',
    middleName: '',
    lastName: '',
    officialEmail: '',
    mobile: '',
    office: '',
    facultyId: '',
    departmentId: '',
    faculty: '',
    department: '',
    designation: '',
    empType: 'Permanent',
    status: 'Active',
    specialization: '',
    orcid: '',
    journalCount: 0,
    conferenceCount: 0,
    recentPaper: '',
  };
}

function matchLookupId(list, name) {
  if (!name) return '';
  const hit = (list || []).find((x) => String(x.name).toLowerCase() === String(name).toLowerCase());
  return hit?._id || '';
}

function buildEditForm(person, lookups = {}) {
  if (!person) return blankEditForm();
  const dash = (v) => (v && v !== '—' ? v : '');
  const facultyName = person.professional?.faculty || '';
  const departmentName = person.professional?.department || '';
  return {
    firstName: person.personal?.firstName || '',
    middleName: person.personal?.middleName || '',
    lastName: person.personal?.lastName || '',
    officialEmail: person.personal?.officialEmail || person.email || '',
    mobile: person.personal?.mobile || person.mobile || '',
    office: person.professional?.office || person.office || '',
    facultyId: matchLookupId(lookups.faculties, facultyName),
    departmentId: matchLookupId(lookups.departments, departmentName),
    faculty: facultyName,
    department: departmentName,
    designation: person.professional?.designation || person.designation || '',
    empType: person.professional?.empType || person.empType || 'Permanent',
    status: person.status || 'Active',
    specialization: dash(person.research?.specialization || person.professional?.specialization || person.specialization),
    orcid: dash(person.research?.orcid || person.orcid),
    journalCount: person.research?.journalCount ?? person.pubs?.journals ?? 0,
    conferenceCount: person.research?.conferenceCount ?? person.pubs?.conferences ?? 0,
    recentPaper: dash(person.research?.recentPaper || person.recentPaper),
  };
}

function EditFacultyModal({ person, onClose, onSaved }) {
  const [lookups, setLookups] = useState({ faculties: [], departments: [] });
  const [form, setForm] = useState(() => buildEditForm(person));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchLookups()
      .then((data) => {
        if (cancelled) return;
        const next = {
          faculties: data.faculties || [],
          departments: data.departments || [],
        };
        setLookups(next);
        setForm(buildEditForm(person, next));
      })
      .catch(() => {
        if (cancelled) return;
        setForm(buildEditForm(person));
      });
    return () => { cancelled = true; };
  }, [person]);

  const editDepartments = useMemo(
    () => (lookups.departments || []).filter(
      (d) => !form.facultyId || String(d.facultyId) === String(form.facultyId),
    ),
    [lookups.departments, form.facultyId],
  );

  if (!person) return null;

  function setField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }
  // Profiles with official associations change faculty / department in the Faculties & Specialties editor only.
  const linked = (person.facultyDepartmentAssignments || []).length > 0;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim() || !form.officialEmail.trim()) {
      setError('First name, last name, and official email are required.');
      return;
    }
    if ((!linked && (!form.faculty.trim() || !form.department.trim())) || !form.designation.trim()) {
      setError('Faculty, department, and designation are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await updateFaculty(person._id, {
        status: form.status,
        personal: {
          firstName: form.firstName.trim(),
          middleName: form.middleName.trim(),
          lastName: form.lastName.trim(),
          officialEmail: form.officialEmail.trim().toLowerCase(),
          mobile: form.mobile.trim(),
        },
        professional: {
          facultyId: form.facultyId || undefined,
          departmentId: form.departmentId || undefined,
          faculty: form.faculty.trim(),
          department: form.department.trim(),
          designation: form.designation.trim(),
          empType: form.empType,
          office: form.office.trim(),
          specialization: form.specialization.trim(),
          statusActive: form.status === 'Active',
        },
        research: {
          orcid: form.orcid.trim(),
          specialization: form.specialization.trim(),
          journalCount: Number(form.journalCount) || 0,
          conferenceCount: Number(form.conferenceCount) || 0,
          recentPaper: form.recentPaper.trim(),
        },
      });
      onSaved?.(res.faculty);
    } catch (err) {
      setError(err.message || 'Could not save faculty profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="afac-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="afac-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="afac-edit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="afac-modal-head">
          <div>
            <h2 id="afac-edit-title">Edit Faculty Profile</h2>
            <p className="tdash-muted text-xs">{person.facultyId || person.id}</p>
          </div>
          <button type="button" className="tdash-icon-btn sm" aria-label="Close" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </header>

        <form className="afac-modal-body" onSubmit={handleSubmit}>
          {error && <p className="afac-modal-error" role="alert">{error}</p>}

          <fieldset className="afac-modal-fieldset">
            <legend>Personal &amp; contact</legend>
            <div className="afac-modal-grid">
              <label>
                <span>First name *</span>
                <input className="feham-field" value={form.firstName} onChange={(e) => setField('firstName', e.target.value)} required />
              </label>
              <label>
                <span>Middle name</span>
                <input className="feham-field" value={form.middleName} onChange={(e) => setField('middleName', e.target.value)} />
              </label>
              <label>
                <span>Last name *</span>
                <input className="feham-field" value={form.lastName} onChange={(e) => setField('lastName', e.target.value)} required />
              </label>
              <label>
                <span>Official email *</span>
                <input className="feham-field" type="email" value={form.officialEmail} onChange={(e) => setField('officialEmail', e.target.value)} required />
              </label>
              <label>
                <span>Mobile</span>
                <input className="feham-field" value={form.mobile} onChange={(e) => setField('mobile', e.target.value)} />
              </label>
              <label>
                <span>Office</span>
                <input className="feham-field" value={form.office} onChange={(e) => setField('office', e.target.value)} />
              </label>
            </div>
          </fieldset>

          <fieldset className="afac-modal-fieldset">
            <legend>Professional</legend>
            <div className="afac-modal-grid">
              {linked ? (
                <p className="afac-modal-span tdash-muted text-sm">
                  Faculties and departments: <strong>{person.faculty}</strong> — {person.dept}. Change them with <em>Faculties &amp; Specialties</em> on the profile.
                </p>
              ) : (
                <>
              <label>
                <span>Faculty *</span>
                <select
                  className="feham-field"
                  value={form.facultyId}
                  onChange={(e) => {
                    const facultyId = e.target.value;
                    const faculty = lookups.faculties.find((f) => String(f._id) === String(facultyId))?.name || '';
                    setForm((prev) => ({
                      ...prev,
                      facultyId,
                      faculty,
                      departmentId: '',
                      department: '',
                    }));
                  }}
                  required
                >
                  <option value="">Select faculty</option>
                  {(lookups.faculties || []).map((f) => (
                    <option key={f._id} value={f._id}>{f.name}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Department *</span>
                <select
                  className="feham-field"
                  value={form.departmentId}
                  onChange={(e) => {
                    const departmentId = e.target.value;
                    const department = lookups.departments.find((d) => String(d._id) === String(departmentId))?.name || '';
                    setForm((prev) => ({ ...prev, departmentId, department }));
                  }}
                  disabled={!form.facultyId}
                  required
                >
                  <option value="">{form.facultyId ? 'Select department' : 'Select faculty first'}</option>
                  {editDepartments.map((d) => (
                    <option key={d._id} value={d._id}>{d.name}</option>
                  ))}
                </select>
              </label>
                </>
              )}
              <label>
                <span>Designation *</span>
                <select className="feham-field" value={form.designation} onChange={(e) => setField('designation', e.target.value)} required>
                  <option value="">Select</option>
                  <option>Professor</option>
                  <option>Associate Professor</option>
                  <option>Assistant Professor</option>
                  <option>Lecturer</option>
                  <option>Lab Engineer</option>
                </select>
              </label>
              <label>
                <span>Employment type</span>
                <select className="feham-field" value={form.empType} onChange={(e) => setField('empType', e.target.value)}>
                  <option>Permanent</option>
                  <option>Full-time</option>
                  <option>Visiting</option>
                  <option>Adjunct</option>
                  <option>Part-time</option>
                </select>
              </label>
              <label>
                <span>Status</span>
                <select className="feham-field" value={form.status} onChange={(e) => setField('status', e.target.value)}>
                  <option>Active</option>
                  <option>On Leave</option>
                  <option>Inactive</option>
                </select>
              </label>
              <label>
                <span>Specialization</span>
                <input className="feham-field" value={form.specialization} onChange={(e) => setField('specialization', e.target.value)} />
              </label>
            </div>
          </fieldset>

          <fieldset className="afac-modal-fieldset">
            <legend>Research</legend>
            <div className="afac-modal-grid">
              <label>
                <span>ORCID</span>
                <input className="feham-field" value={form.orcid} onChange={(e) => setField('orcid', e.target.value)} placeholder="0000-0000-0000-0000" />
              </label>
              <label>
                <span>Journal papers</span>
                <input className="feham-field" type="number" min="0" value={form.journalCount} onChange={(e) => setField('journalCount', e.target.value)} />
              </label>
              <label>
                <span>Conference papers</span>
                <input className="feham-field" type="number" min="0" value={form.conferenceCount} onChange={(e) => setField('conferenceCount', e.target.value)} />
              </label>
              <label className="afac-modal-span">
                <span>Recent paper</span>
                <input className="feham-field" value={form.recentPaper} onChange={(e) => setField('recentPaper', e.target.value)} />
              </label>
            </div>
          </fieldset>

          <footer className="afac-modal-foot">
            <button type="button" className="tdash-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="tdash-btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

function FacultyQuickProfile({ person, tab, setTab, onClose, onDelete, onEdit, onEditAcademics }) {
  const { can } = useAuth();
  if (!person) {
    return (
      <div className="tdash-card afac-empty-panel">
        <p className="tdash-muted text-sm">Select a faculty member to open the quick profile.</p>
      </div>
    );
  }

  return (
    <div className="tdash-card afac-profile">
      <div className="afac-profile-head">
        <FacultyAvatar person={person} large />
        <div className="min-w-0 flex-1">
          <div className="afac-profile-title-row">
            <h3 className="afac-profile-name">{person.name}</h3>
            <button type="button" className="tdash-icon-btn sm" aria-label="Close profile" onClick={onClose}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="tdash-muted text-xs">{person.id}</p>
          <p className="afac-profile-desig">{person.designation}</p>
          <span className={`afac-status ${person.status === 'Active' ? 'is-active' : 'is-leave'}`}>
            {person.status}
          </span>
        </div>
      </div>

      <nav className="afac-profile-tabs" aria-label="Profile sections">
        {[
          ['overview', 'Overview'],
          ['courses', 'Courses'],
          ['research', 'Research & Publications'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`afac-profile-tab ${tab === key ? 'is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <>
          <section className="afac-block">
            <h4>Personal & Contact</h4>
            <dl className="afac-dl">
              <div><dt>Official Email</dt><dd>{person.email}</dd></div>
              <div><dt>Mobile</dt><dd>{person.mobile}</dd></div>
              <div><dt>Office</dt><dd>{person.office}</dd></div>
            </dl>
          </section>
          <section className="afac-block">
            <h4>Academic Assignment</h4>
            <dl className="afac-dl">
              <div><dt>Faculty</dt><dd>{person.faculty}</dd></div>
              <div><dt>Department</dt><dd>{person.dept}</dd></div>
              <div><dt>Specialties</dt><dd>{person.specialties?.length ? person.specialties.join(', ') : '—'}</dd></div>
              <div><dt>Workload limit</dt><dd>{person.maxCreditHours ? `${person.maxCreditHours} CH` : 'University default'}</dd></div>
            </dl>
            <ul className="afac-course-mini">
              {(person.courses || []).slice(0, 2).map((c) => (
                <li key={c.code || c.name}><strong>{c.code}</strong> {c.title}</li>
              ))}
            </ul>
            {(person.courses || []).length > 2 && (
              <button type="button" className="afac-more-link" onClick={() => setTab('courses')}>
                +{person.courses.length - 2} more courses
              </button>
            )}
            <p className="afac-roles">{(person.roles || []).join(' · ')}</p>
          </section>
        </>
      )}

      {tab === 'courses' && (
        <section className="afac-block">
          <h4>Assigned Courses</h4>
          <ul className="afac-course-list">
            {(person.courses || []).map((c) => (
              <li key={c.code || c.name}>
                <div>
                  <strong>{c.code}</strong>
                  <span>{c.title}</span>
                </div>
                <em>{c.cr ?? c.credits} Cr</em>
              </li>
            ))}
          </ul>
          <p className="tdash-muted text-xs mt-2">
            {person.coursesCount} courses · {person.credits} credit hours
          </p>
        </section>
      )}

      {tab === 'research' && (
        <section className="afac-block">
          <h4>Research Snapshot</h4>
          <dl className="afac-dl">
            <div><dt>ORCID</dt><dd>{person.orcid}</dd></div>
            <div><dt>Specialization</dt><dd>{person.specialization}</dd></div>
            <div><dt>Journals</dt><dd>{person.pubs?.journals ?? 0}</dd></div>
            <div><dt>Conferences</dt><dd>{person.pubs?.conferences ?? 0}</dd></div>
          </dl>
          <p className="afac-paper">{person.recentPaper}</p>
        </section>
      )}

      <div className="afac-profile-actions">
        <button type="button" className="tdash-btn-primary" onClick={() => onEdit?.(person)}>
          Edit Profile
        </button>
        {can('admin.teachers.manage', 'admin.teachers.academics') && (
          <button type="button" className="tdash-btn-ghost" onClick={() => onEditAcademics?.(person)}>
            Faculties &amp; Specialties
          </button>
        )}
        <button
          type="button"
          className="tdash-btn-ghost"
          onClick={() => exportFacultyPdf([person], { title: `Faculty Profile — ${person.name}` })}
        >
          Export Full Profile PDF
        </button>
        <button type="button" className="tdash-btn-ghost" onClick={() => onDelete?.(person)}>
          Delete Profile
        </button>
      </div>
    </div>
  );
}

export default function AdminTeachersDashboard() {
  const [facultyList, setFacultyList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [designation, setDesignation] = useState('all');
  const [empType, setEmpType] = useState('all');
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [profileTab, setProfileTab] = useState('overview');
  const [checked, setChecked] = useState(() => new Set());
  const [menuId, setMenuId] = useState(null);
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const [toast, setToast] = useState('');
  const [editing, setEditing] = useState(null);
  const [editingAcademics, setEditingAcademics] = useState(null);

  function loadFaculty() {
    setLoading(true);
    setError('');
    fetchFacultyList()
      .then((list) => {
        setFacultyList(list);
        setSelectedId((prev) => {
          if (prev && list.some((f) => f.id === prev || f._id === prev)) return prev;
          return list[0]?.id || null;
        });
      })
      .catch((e) => setError(e.message || 'Could not load faculty'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadFaculty();
  }, []);

  const metrics = useMemo(() => {
    const total = facultyList.length;
    const permanent = facultyList.filter((f) => f.empType === 'Permanent' || f.empType === 'Full-time').length;
    const visiting = facultyList.filter((f) => /visiting|adjunct|part/i.test(f.empType)).length;
    const active = facultyList.filter((f) => f.status === 'Active').length;
    const onLeave = total - active;
    return { total, permanent, visiting, active, onLeave };
  }, [facultyList]);

  const tabCounts = useMemo(() => ({
    all: facultyList.length,
    computing: facultyList.filter((f) => f.tabKeys?.includes('computing')).length,
    engineering: facultyList.filter((f) => f.tabKeys?.includes('engineering')).length,
    business: facultyList.filter((f) => f.tabKeys?.includes('business')).length,
    research: facultyList.filter((f) => f.tabKeys?.includes('research')).length,
  }), [facultyList]);

  const filtered = useMemo(() => {
    let list = facultyList.slice();
    if (tab !== 'all') list = list.filter((f) => f.tabKeys?.includes(tab));
    if (designation !== 'all') list = list.filter((f) => f.designation === designation);
    if (empType !== 'all') list = list.filter((f) => f.empType === empType);
    if (status !== 'all') list = list.filter((f) => f.status === status);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((f) =>
        [f.name, f.email, f.id, f.facultyDept, f.designation].join(' ').toLowerCase().includes(q));
    }
    return list;
  }, [facultyList, tab, designation, empType, status, query]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / perPage));
  const pageSafe = Math.min(page, pageCount);
  const pageRows = filtered.slice((pageSafe - 1) * perPage, pageSafe * perPage);
  const selected = facultyList.find((f) => f.id === selectedId || f._id === selectedId) || null;

  async function removeFaculty(person) {
    if (!person?._id) return;
    if (!window.confirm(`Remove faculty profile for ${person.name}? This cannot be undone.`)) return;
    try {
      await deleteFaculty(person._id);
      if (selectedId === person.id || selectedId === person._id) setSelectedId(null);
      flash('Faculty profile removed');
      loadFaculty();
    } catch (err) {
      flash(err.message || 'Could not delete faculty');
    }
  }

  function toggleAll(on) {
    if (!on) {
      setChecked(new Set());
      return;
    }
    setChecked(new Set(pageRows.map((r) => r.id)));
  }

  function toggleOne(id) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectPerson(id) {
    setSelectedId(id);
    setProfileTab('overview');
    setMenuId(null);
  }

  function flash(msg) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2200);
  }

  function openEdit(person) {
    setEditing(person);
    setMenuId(null);
  }

  function handleEdited(updated) {
    setFacultyList((prev) => prev.map((f) => (f._id === updated._id ? updated : f)));
    setSelectedId(updated.id || updated.facultyId);
    setEditing(null);
    flash('Faculty profile updated');
  }

  const rightPanel = (
    <FacultyQuickProfile
      person={selected}
      tab={profileTab}
      setTab={setProfileTab}
      onClose={() => setSelectedId(null)}
      onDelete={removeFaculty}
      onEdit={openEdit}
      onEditAcademics={setEditingAcademics}
    />
  );

  return (
    <AdminDashLayout
      rightPanel={rightPanel}
      bodyClassName={`afac-body ${selected ? 'has-profile' : ''}`.trim()}
    >
      {editingAcademics && (
        <AcademicProfileModal
          person={editingAcademics}
          onClose={() => setEditingAcademics(null)}
          onSaved={(updated) => {
            setEditingAcademics(null);
            handleEdited(updated);
          }}
        />
      )}
      {editing && (
        <EditFacultyModal
          person={editing}
          onClose={() => setEditing(null)}
          onSaved={handleEdited}
        />
      )}
      <div className="afac">
        <div className="tdash-page-head afac-head">
          <div className="afac-head-copy">
            <h1 className="tdash-page-title">Teachers &amp; Faculty</h1>
            <p className="tdash-lead">
              Manage university faculty members, designations, course loads, and status without cluttering the list.
            </p>
          </div>
          <div className="tdash-page-actions afac-head-actions">
            <button
              type="button"
              className="tdash-btn-ghost"
              onClick={() => exportFacultyPdf(filtered, { title: 'Faculty Directory Report' })}
            >
              <Download className="w-4 h-4" /> Export PDF
            </button>
            <Link to="/admin/teachers/add" className="tdash-btn-primary">
              <Plus className="w-4 h-4" /> Add Faculty Member
            </Link>
          </div>
        </div>

        {toast && <p className="afac-toast" role="status">{toast}</p>}
        {error && <ErrorState message={error} onRetry={loadFaculty} />}
        {loading && <LoadingState text="Loading faculty from database…" />}

        <section className="afac-metrics" aria-label="Faculty metrics">
          <article>
            <div className="afac-metric-icon"><Users className="w-4 h-4" /></div>
            <div className="afac-metric-body">
              <p className="label">Total Faculty</p>
              <p className="value">{metrics.total} <em>Enrolled</em></p>
              <p className="hint">Stored in Feham database</p>
            </div>
          </article>
          <article>
            <div className="afac-metric-icon"><Briefcase className="w-4 h-4" /></div>
            <div className="afac-metric-body">
              <p className="label">Permanent &amp; Full-Time</p>
              <p className="value">{metrics.permanent} <em>Active</em></p>
              <p className="hint">Tenured / Contract</p>
            </div>
          </article>
          <article>
            <div className="afac-metric-icon"><UserCheck className="w-4 h-4" /></div>
            <div className="afac-metric-body">
              <p className="label">Visiting &amp; Adjunct</p>
              <p className="value">{metrics.visiting} <em>Active</em></p>
              <p className="hint">Part-time &amp; visiting</p>
            </div>
          </article>
          <article>
            <div className="afac-metric-icon"><Activity className="w-4 h-4" /></div>
            <div className="afac-metric-body">
              <p className="label">Active Profiles</p>
              <p className="value">{metrics.active} <em>/ {metrics.total}</em></p>
              <p className="hint">{metrics.onLeave} on leave</p>
            </div>
          </article>
        </section>

        <nav className="afac-tabs" aria-label="Faculty groups">
          {[
            ['all', `All Faculty (${tabCounts.all})`],
            ['computing', `Computing (${tabCounts.computing})`],
            ['engineering', `Engineering (${tabCounts.engineering})`],
            ['business', `Business (${tabCounts.business})`],
            ['research', `Research Supervisors (${tabCounts.research})`],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`afac-tab ${tab === key ? 'is-active' : ''}`}
              onClick={() => { setTab(key); setPage(1); }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="afac-toolbar">
          <label className="afac-search">
            <Search className="w-4 h-4" aria-hidden="true" />
            <span className="sr-only">Search faculty</span>
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              placeholder="Search name, ID, email, department…"
            />
          </label>
          <select value={designation} onChange={(e) => { setDesignation(e.target.value); setPage(1); }} aria-label="Designation">
            <option value="all">All Designations</option>
            <option value="Professor">Professor</option>
            <option value="Associate Professor">Associate Professor</option>
            <option value="Assistant Professor">Assistant Professor</option>
            <option value="Lecturer">Lecturer</option>
          </select>
          <select value={empType} onChange={(e) => { setEmpType(e.target.value); setPage(1); }} aria-label="Employment type">
            <option value="all">All Employment Types</option>
            <option value="Permanent">Permanent</option>
            <option value="Full-time">Full-time</option>
            <option value="Visiting">Visiting</option>
            <option value="Adjunct">Adjunct</option>
          </select>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status">
            <option value="all">Active / Inactive</option>
            <option value="Active">Active</option>
            <option value="On Leave">On Leave</option>
          </select>
        </div>

        <section className="afac-table-card">
          <div className="afac-table-wrap">
            <table className="afac-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={pageRows.length > 0 && pageRows.every((r) => checked.has(r.id))}
                      onChange={(e) => toggleAll(e.target.checked)}
                    />
                  </th>
                  <th>Faculty Member</th>
                  <th>Faculty &amp; Dept</th>
                  <th>Designation &amp; Type</th>
                  <th>Assigned Courses</th>
                  <th className="afac-col-status">Status</th>
                  <th className="afac-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr
                    key={r.id}
                    className={selectedId === r.id ? 'is-selected' : ''}
                    onClick={() => selectPerson(r.id)}
                  >
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.name}`}
                        checked={checked.has(r.id)}
                        onChange={() => toggleOne(r.id)}
                      />
                    </td>
                    <td>
                      <div className="afac-person">
                        <FacultyAvatar person={r} />
                        <div>
                          <strong>{r.name}</strong>
                          <span>{r.id}</span>
                          <span className="afac-email">{r.email}</span>
                        </div>
                      </div>
                    </td>
                    <td><span className="afac-cell">{r.facultyDept}</span></td>
                    <td><span className="afac-cell">{r.designationType}</span></td>
                    <td><span className="afac-cell">{r.coursesCount} Courses · {r.credits} Cr</span></td>
                    <td className="afac-col-status">
                      <span className={`afac-status ${r.status === 'Active' ? 'is-active' : 'is-leave'}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="afac-col-actions" onClick={(e) => e.stopPropagation()}>
                      <div className="afac-row-actions">
                        <button type="button" className="afac-view" onClick={() => selectPerson(r.id)}>
                          View Profile
                        </button>
                        <button type="button" className="tdash-icon-btn sm" aria-label="Edit" onClick={() => openEdit(r)}>
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <div className="afac-menu-wrap">
                          <button
                            type="button"
                            className="tdash-icon-btn sm"
                            aria-label="More actions"
                            onClick={() => setMenuId((id) => (id === r.id ? null : r.id))}
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                          {menuId === r.id && (
                            <div className="afac-menu" role="menu">
                              <button type="button" role="menuitem" onClick={() => { selectPerson(r.id); setMenuId(null); }}>
                                Open quick profile
                              </button>
                              <button type="button" role="menuitem" onClick={() => openEdit(r)}>
                                Edit profile
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenuId(null);
                                  exportFacultyPdf([r], { title: `Faculty Profile — ${r.name}` });
                                }}
                              >
                                Export PDF
                              </button>
                              <button type="button" role="menuitem" onClick={() => { setMenuId(null); removeFaculty(r); }}>
                                Delete profile
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && pageRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="afac-empty">
                      {facultyList.length === 0
                        ? 'No faculty in the database yet. Click Add Faculty Member to create one.'
                        : 'No faculty match these filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="afac-pager">
            <p>
              Showing {(filtered.length === 0 ? 0 : (pageSafe - 1) * perPage + 1)}–
              {Math.min(pageSafe * perPage, filtered.length)} of {filtered.length} faculty
            </p>
            <div className="afac-pager-controls">
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`afac-page-btn ${pageSafe === n ? 'is-active' : ''}`}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
              <label className="afac-per">
                <span className="sr-only">Rows per page</span>
                <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }}>
                  <option value={10}>10 per page</option>
                  <option value={25}>25 per page</option>
                </select>
              </label>
            </div>
          </div>
        </section>
      </div>
    </AdminDashLayout>
  );
}
