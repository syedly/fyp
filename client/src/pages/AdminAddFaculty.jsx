import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Lock,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import AdminDashLayout from '../components/AdminDashLayout';
import { createFaculty } from '../lib/adminStore';
import { fetchLookups, suggestEmail } from '../lib/academicStore';
import { Modal } from '../components/admin/AcademicUI';
import { CopyButton } from '../components/ui';
import TeacherAcademicFields, { emptyAcademics, academicsPayload, academicsProblem } from '../components/admin/TeacherAcademicFields';
import { fetchSpecialties } from '../lib/teacherAssignmentStore';
import { publicSettings } from '../lib/umsStore';
import { useAuth } from '../context/AuthContext';

const STEPS = [
  { key: 'personal', label: 'Personal Info' },
  { key: 'professional', label: 'Professional Details' },
  { key: 'qualifications', label: 'Qualifications' },
  { key: 'academic', label: 'Academic Assignment' },
  { key: 'research', label: 'Research & Publications' },
];

const DRAFT_KEY = 'feham.admin.faculty.draft.v2';

const emptyQualification = () => ({
  id: crypto.randomUUID(),
  highest: 'MS / MPhil',
  degreeTitle: '',
  specialization: '',
  university: '',
  country: 'Pakistan',
  thesis: '',
  year: '',
  cgpa: '',
  certificateName: '',
  verified: false,
});

const emptyCourse = () => ({
  id: crypto.randomUUID(),
  catalogCourseId: '',
  name: '',
  code: '',
  title: '',
  type: 'Theory',
  credits: 3,
  section: '',
});

const emptyProfessional = () => ({
  facultyId: '',
  departmentId: '',
  faculty: '',
  department: '',
  designation: '',
  empType: 'Permanent',
  // Pay from the university: monthly for Permanent / Full-time, per lecture for Visiting / Adjunct (can be changed).
  salaryBasis: 'Monthly',
  salaryBasisChosen: false,
  salaryAmount: '',
  joiningDate: '',
  experience: '0',
  specialization: '',
  previousUniversity: '',
  statusActive: true,
  office: '',
  history: '',
});

const withoutSalary = ({ salaryBasis, salaryBasisChosen, salaryAmount, ...rest }) => rest; // eslint-disable-line no-unused-vars

const emptyAcademic = () => ({
  facultyId: '',
  departmentId: '',
  faculty: '',
  department: '',
  sessionId: '',
  session: '',
  programIds: [],
  programs: [],
  semesterIds: [],
  semesters: [],
  sectionIds: [],
  sections: [],
  courses: [],
  teachingType: 'Theory + Lab',
  academicAdvisor: false,
  researchSupervisor: false,
  officeHours: [],
});

function loadDraft() {
  try {
    localStorage.removeItem('feham.admin.faculty.draft');
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function labelById(list, id) {
  const row = (list || []).find((x) => String(x._id) === String(id));
  return row?.name || row?.code || '';
}

function Field({ label, required, children, className = '' }) {
  return (
    <label className={`afadd-field ${className}`.trim()}>
      <span className="afadd-label">
        {label}
        {required && <em aria-hidden="true">*</em>}
      </span>
      {children}
    </label>
  );
}

export default function AdminAddFaculty() {
  const navigate = useNavigate();
  const photoRef = useRef(null);
  const draft = loadDraft();

  const [step, setStep] = useState(0);
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState(false);
  const [creds, setCreds] = useState(null); // one-time teacher login, shown once after saving
  const [photoPreview, setPhotoPreview] = useState(draft?.photoPreview || '');
  const [facultyId] = useState(draft?.facultyId || `FAC-2026-${String(Math.floor(90 + Math.random() * 90)).padStart(3, '0')}`);
  const [employeeId] = useState(draft?.employeeId || `EMP-2026-${String(Math.floor(300 + Math.random() * 99)).padStart(3, '0')}`);

  const [personal, setPersonal] = useState(draft?.personal || {
    firstName: '',
    middleName: '',
    lastName: '',
    fatherName: '',
    gender: '',
    dob: '',
    nationality: 'Pakistani',
    cnic: '',
    officialEmail: '',
    personalEmail: '',
    mobile: '',
    altMobile: '',
    currentAddress: '',
    permanentAddress: '',
  });

  const [lookups, setLookups] = useState({
    faculties: [],
    departments: [],
    programs: [],
    sessions: [],
    semesters: [],
    sections: [],
    courses: [],
  });
  const [lookupsError, setLookupsError] = useState('');

  const [professional, setProfessional] = useState(draft?.professional || emptyProfessional());

  const [qualifications, setQualifications] = useState(draft?.qualifications || [emptyQualification()]);
  const [savedQuals, setSavedQuals] = useState(draft?.savedQuals || []);

  const [academic, setAcademic] = useState(draft?.academic || emptyAcademic());
  // Official associations (one or many faculties → their departments), specialties and workload limit.
  const { can } = useAuth();
  const canSetSalary = can('admin.teachers.manage', 'hr.staff.manage');
  const [acad, setAcadState] = useState(draft?.acad || emptyAcademics());
  const [specialtyOptions, setSpecialtyOptions] = useState([]);
  const [defaultLimit, setDefaultLimit] = useState(12);
  useEffect(() => {
    fetchSpecialties().then(setSpecialtyOptions).catch(() => {});
    publicSettings().then((d) => { if (d?.settings?.maxTeachingCreditHours) setDefaultLimit(d.settings.maxTeachingCreditHours); }).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchLookups()
      .then((data) => {
        if (cancelled) return;
        setLookups({
          faculties: data.faculties || [],
          departments: data.departments || [],
          programs: data.programs || [],
          sessions: data.sessions || [],
          semesters: data.semesters || [],
          sections: data.sections || [],
          courses: data.courses || [],
        });
        setLookupsError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setLookupsError(err.message || 'Could not load faculties, departments, and courses from database');
      });
    return () => { cancelled = true; };
  }, []);

  const acadDepartments = useMemo(
    () => (lookups.departments || []).filter(
      (d) => academic.facultyId && String(d.facultyId) === String(academic.facultyId),
    ),
    [lookups.departments, academic.facultyId],
  );

  const acadPrograms = useMemo(
    () => (lookups.programs || []).filter(
      (p) => academic.departmentId && String(p.departmentId) === String(academic.departmentId),
    ),
    [lookups.programs, academic.departmentId],
  );

  const acadSemesters = useMemo(
    () => (lookups.semesters || []).filter(
      (s) => !academic.sessionId || String(s.sessionId) === String(academic.sessionId),
    ),
    [lookups.semesters, academic.sessionId],
  );

  const acadSections = useMemo(
    () => (lookups.sections || []).filter((s) => {
      if (academic.programIds?.length && !academic.programIds.map(String).includes(String(s.programId))) return false;
      if (academic.sessionId && String(s.sessionId) !== String(academic.sessionId)) return false;
      if (academic.semesterIds?.length && !academic.semesterIds.map(String).includes(String(s.semesterId))) return false;
      return true;
    }),
    [lookups.sections, academic.programIds, academic.sessionId, academic.semesterIds],
  );

  const catalogCourses = useMemo(
    () => (lookups.courses || []).filter((c) => {
      if (academic.facultyId && c.facultyId && String(c.facultyId) !== String(academic.facultyId)) return false;
      if (academic.departmentId && c.departmentId && String(c.departmentId) !== String(academic.departmentId)) return false;
      return true;
    }),
    [lookups.courses, academic.facultyId, academic.departmentId],
  );

  const [research, setResearch] = useState(draft?.research || {
    orcid: '',
    googleScholar: '',
    researchGate: '',
    specialization: '',
    interests: '',
    journalCount: '0',
    conferenceCount: '0',
    recentPaper: '',
    hIndex: '0',
  });

  const totalCredits = useMemo(
    () => academic.courses.reduce((n, c) => n + Number(c.credits || 0), 0),
    [academic.courses],
  );

  function flash(msg) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2200);
  }

  function saveDraft(showToast = true) {
    const payload = {
      facultyId,
      employeeId,
      photoPreview,
      personal,
      professional,
      qualifications,
      savedQuals,
      academic,
      acad,
      research,
      step,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
    if (showToast) flash('Draft saved locally');
  }

  function onPhoto(file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|jpg|webp)$/i.test(file.type)) {
      flash('Use JPEG or PNG (max 2MB)');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      flash('Photo must be 2MB or smaller');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPhotoPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  function validateStep() {
    if (step === 0) {
      if (!personal.firstName.trim() || !personal.lastName.trim()) return 'First and last name are required';
      if (!personal.mobile.trim()) return 'Mobile number is required';
    }
    if (step === 1) {
      const problem = academicsProblem(acad, lookups.faculties);
      if (problem) return problem;
      if (!professional.designation) return 'Designation is required';
      if (!professional.joiningDate) return 'Joining date is required';
    }
    return '';
  }

  function next() {
    const err = validateStep();
    if (err) {
      flash(err);
      return;
    }
    if (step === 1) {
      setAcademic((a) => ({
        ...a,
        facultyId: a.facultyId || professional.facultyId,
        faculty: a.faculty || professional.faculty,
        departmentId: a.departmentId || professional.departmentId,
        department: a.department || professional.department,
      }));
    }
    if (step === 2) {
      const filled = qualifications.filter((q) => q.degreeTitle.trim());
      if (filled.length) {
        setSavedQuals((prev) => [
          ...prev,
          ...filled.map((q) => ({ ...q, verified: true })),
        ]);
        setQualifications([emptyQualification()]);
      }
    }
    saveDraft(false);
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }

  function back() {
    setStep((s) => Math.max(0, s - 1));
  }

  async function finish() {
    const err = validateStep();
    if (err) {
      flash(err);
      return;
    }
    const problem = academicsProblem(acad, lookups.faculties);
    if (problem) {
      flash(problem);
      setStep(1);
      return;
    }
    setSaving(true);
    try {
      const allQuals = [
        ...savedQuals,
        ...qualifications.filter((q) => q.degreeTitle.trim()),
      ];
      const assignedCourses = academic.courses
        .filter((c) => c.catalogCourseId || (c.name || '').trim())
        .map((c) => ({
          catalogCourseId: c.catalogCourseId || undefined,
          code: c.code || (c.name || '').split(/\s+/)[0] || 'CRS',
          title: c.title || (c.name || '').replace(/^\S+\s*/, '') || c.name,
          name: c.name || `${c.code || ''} ${c.title || ''}`.trim(),
          type: c.type || 'Theory',
          credits: Number(c.credits) || 0,
          section: c.section || '',
        }));

      const res = await createFaculty({
        facultyId,
        employeeId,
        photo: photoPreview || '',
        status: professional.statusActive ? 'Active' : 'Inactive',
        ...academicsPayload(acad),
        departmentId: professional.departmentId || academic.departmentId || undefined,
        programId: academic.programIds?.[0] || undefined,
        personal,
        ...(canSetSalary && professional.salaryAmount !== '' && professional.salaryAmount != null
          ? { salary: { basis: professional.salaryBasis || 'Monthly', amount: Number(professional.salaryAmount) } }
          : {}),
        professional: {
          ...withoutSalary(professional),
          faculty: professional.faculty || labelById(lookups.faculties, professional.facultyId),
          department: professional.department || labelById(lookups.departments, professional.departmentId),
          experience: Number(professional.experience) || 0,
        },
        qualifications: allQuals,
        academic: {
          facultyId: academic.facultyId || professional.facultyId,
          departmentId: academic.departmentId || professional.departmentId,
          faculty: academic.faculty || professional.faculty || labelById(lookups.faculties, academic.facultyId || professional.facultyId),
          department: academic.department || professional.department || labelById(lookups.departments, academic.departmentId || professional.departmentId),
          sessionId: academic.sessionId,
          session: academic.session || labelById(lookups.sessions, academic.sessionId),
          programIds: academic.programIds,
          programs: academic.programs,
          semesterIds: academic.semesterIds,
          semesters: academic.semesters,
          sectionIds: academic.sectionIds,
          sections: academic.sections,
          courses: assignedCourses,
          teachingType: academic.teachingType || 'Theory + Lab',
          academicAdvisor: !!academic.academicAdvisor,
          researchSupervisor: !!academic.researchSupervisor,
          officeHours: academic.officeHours || [],
        },
        research: {
          ...research,
          journalCount: Number(research.journalCount) || 0,
          conferenceCount: Number(research.conferenceCount) || 0,
          hIndex: Number(research.hIndex) || 0,
        },
      });
      localStorage.removeItem(DRAFT_KEY);
      if (res.temporaryPassword) {
        setCreds({ email: res.loginEmail, password: res.temporaryPassword });
      } else {
        flash(res.message || 'Faculty saved to database');
        window.setTimeout(() => navigate('/admin/teachers'), 900);
      }
    } catch (e) {
      flash(e.message || 'Could not save faculty to database');
    } finally {
      setSaving(false);
    }
  }

  // Official email = middle.first@feham.edu (first.last@ without a middle name), made from the name; the server
  // fixes the final address on save, adding a number if it is taken.
  useEffect(() => {
    if (!personal.firstName?.trim()) { setPersonal((p) => (p.officialEmail ? { ...p, officialEmail: '' } : p)); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      suggestEmail({ role: 'Teacher', firstName: personal.firstName, middleName: personal.middleName, lastName: personal.lastName })
        .then((d) => live && setPersonal((p) => ({ ...p, officialEmail: d.email || '' })))
        .catch(() => {});
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [personal.firstName, personal.middleName, personal.lastName]);

  function setP(key, value) {
    setPersonal((p) => ({ ...p, [key]: value }));
  }
  function setPro(key, value) {
    setProfessional((p) => {
      const next = { ...p, [key]: value };
      if (key === 'empType' && !p.salaryBasisChosen) next.salaryBasis = /visiting|adjunct/i.test(value) ? 'PerLecture' : 'Monthly';
      if (key === 'salaryBasis') next.salaryBasisChosen = true;
      return next;
    });
  }
  function setRes(key, value) {
    setResearch((p) => ({ ...p, [key]: value }));
  }

  // The first association also fills the single faculty / department used by the later steps.
  function setAcad(next) {
    setAcadState(next);
    const first = next.assignments[0];
    const facultyId = first?.facultyId || '';
    const departmentId = first?.departmentIds?.[0] || '';
    setProfessional((p) => ({
      ...p,
      facultyId,
      faculty: labelById(lookups.faculties, facultyId),
      departmentId,
      department: labelById(lookups.departments, departmentId),
    }));
    setAcademic((a) => (a.facultyId ? a : {
      ...a, facultyId, faculty: labelById(lookups.faculties, facultyId), departmentId, department: labelById(lookups.departments, departmentId),
    }));
  }

  function setAcademicFaculty(facultyId) {
    const faculty = labelById(lookups.faculties, facultyId);
    setAcademic((a) => ({
      ...a,
      facultyId,
      faculty,
      departmentId: '',
      department: '',
      programIds: [],
      programs: [],
      sectionIds: [],
      sections: [],
      courses: a.courses.map((c) => ({ ...emptyCourse(), id: c.id })),
    }));
  }

  function setAcademicDepartment(departmentId) {
    const department = labelById(lookups.departments, departmentId);
    setAcademic((a) => ({
      ...a,
      departmentId,
      department,
      programIds: [],
      programs: [],
      sectionIds: [],
      sections: [],
      courses: a.courses.map((c) => ({ ...emptyCourse(), id: c.id })),
    }));
  }

  function toggleLookupChip(idKey, nameKey, id, name) {
    setAcademic((a) => {
      const ids = a[idKey] || [];
      const names = a[nameKey] || [];
      const has = ids.map(String).includes(String(id));
      return {
        ...a,
        [idKey]: has ? ids.filter((x) => String(x) !== String(id)) : [...ids, id],
        [nameKey]: has ? names.filter((x) => x !== name) : [...names, name],
      };
    });
  }

  function assignCatalogCourse(rowId, catalogCourseId) {
    const course = (lookups.courses || []).find((c) => String(c._id) === String(catalogCourseId));
    setAcademic((a) => ({
      ...a,
      courses: a.courses.map((row) => {
        if (row.id !== rowId) return row;
        if (!course) {
          return { ...row, catalogCourseId: '', name: '', code: '', title: '' };
        }
        const name = `${course.code} ${course.title}`.trim();
        return {
          ...row,
          catalogCourseId: course._id,
          code: course.code || '',
          title: course.title || '',
          name,
          credits: Number(course.creditHours) || row.credits || 3,
        };
      }),
    }));
  }

  function addChip(listKey, value) {
    const v = value.trim();
    if (!v) return;
    setAcademic((a) => ({
      ...a,
      [listKey]: a[listKey].includes(v) ? a[listKey] : [...a[listKey], v],
    }));
  }

  function removeChip(listKey, value) {
    setAcademic((a) => ({ ...a, [listKey]: a[listKey].filter((x) => x !== value) }));
  }

  const nextLabel = [
    'Save & Next: Professional Details →',
    'Save & Next: Qualifications →',
    'Save & Next: Academic Assignment →',
    'Save & Next: Research & Publications →',
    'Register Faculty Member',
  ][step];

  return (
    <AdminDashLayout rightPanel={false} bodyClassName="afadd-body">
      <div className="afadd">
        <div className="tcourse-crumbs">
          <Link to="/dashboard">Dashboard</Link>
          <span>/</span>
          <Link to="/admin/teachers">Teachers &amp; Faculty</Link>
          <span>/</span>
          <span>Add Faculty Member</span>
        </div>

        <div className="tdash-page-head">
          <div>
            <h1 className="tdash-page-title">Add New Faculty Member</h1>
            <p className="tdash-lead">Register a new university faculty member across 5 guided steps.</p>
          </div>
          <span className="afadd-step-badge">Step {step + 1} of 5: {STEPS[step].label}</span>
        </div>

        {toast && <p className="afac-toast" role="status">{toast}</p>}

        <ol className="afadd-stepper" aria-label="Faculty onboarding steps">
          {STEPS.map((s, i) => {
            const done = i < step;
            const active = i === step;
            return (
              <li key={s.key} className={`afadd-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
                <span className="afadd-step-dot" aria-hidden="true">
                  {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
                </span>
                <span className="afadd-step-label">{s.label}</span>
              </li>
            );
          })}
        </ol>

        <section className="afadd-card">
          {step === 0 && (
            <>
              <header className="afadd-card-head">
                <div>
                  <h2>Step 1: Personal Information</h2>
                  <p>Enter primary identity and contact details.</p>
                </div>
                <span className="afadd-id-badge">Faculty ID: {facultyId} <em>*</em></span>
              </header>

              <div className="afadd-photo-row">
                <div className="afadd-photo">
                  {photoPreview ? (
                    <img src={photoPreview} alt="Faculty preview" />
                  ) : (
                    <span className="afadd-photo-empty" aria-hidden="true">📷</span>
                  )}
                </div>
                <div className="afadd-photo-meta">
                  <strong>Upload Photo</strong>
                  <p>Drag &amp; drop or click to upload (JPEG, PNG, Max 2MB)</p>
                  <input
                    ref={photoRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => onPhoto(e.target.files?.[0])}
                  />
                  <button type="button" className="tdash-btn-ghost" onClick={() => photoRef.current?.click()}>
                    <Upload className="w-4 h-4" /> Upload Photo
                  </button>
                </div>
              </div>

              <div className="afadd-grid-3">
                <Field label="First Name" required>
                  <input className="feham-field" value={personal.firstName} onChange={(e) => setP('firstName', e.target.value)} placeholder="e.g. Muhammad" />
                </Field>
                <Field label="Middle Name">
                  <input className="feham-field" value={personal.middleName} onChange={(e) => setP('middleName', e.target.value)} placeholder="e.g. Ali" />
                </Field>
                <Field label="Last Name" required>
                  <input className="feham-field" value={personal.lastName} onChange={(e) => setP('lastName', e.target.value)} placeholder="e.g. Khan" />
                </Field>

                <Field label="Father Name">
                  <input className="feham-field" value={personal.fatherName} onChange={(e) => setP('fatherName', e.target.value)} placeholder="e.g. Ahmed Khan" />
                </Field>
                <Field label="Gender" required>
                  <select className="feham-field" value={personal.gender} onChange={(e) => setP('gender', e.target.value)}>
                    <option value="">Select Gender</option>
                    <option>Male</option>
                    <option>Female</option>
                    <option>Other</option>
                  </select>
                </Field>
                <Field label="Date of Birth">
                  <input className="feham-field" type="date" value={personal.dob} onChange={(e) => setP('dob', e.target.value)} />
                </Field>

                <Field label="Nationality">
                  <select className="feham-field" value={personal.nationality} onChange={(e) => setP('nationality', e.target.value)}>
                    <option>Pakistani</option>
                    <option>Other</option>
                  </select>
                </Field>
                <Field label="CNIC / Passport">
                  <input className="feham-field" value={personal.cnic} onChange={(e) => setP('cnic', e.target.value)} placeholder="42101-XXXXXXX-X" />
                </Field>
                <Field label="Official University Email (automatic)">
                  <input className="feham-field bg-[#f6f8fb]" type="email" value={personal.officialEmail} readOnly aria-readonly="true" placeholder="Made from the name: middle.first@feham.edu" />
                </Field>

                <Field label="Personal Email">
                  <input className="feham-field" type="email" value={personal.personalEmail} onChange={(e) => setP('personalEmail', e.target.value)} placeholder="e.g. alikhan123@gmail.com" />
                </Field>
                <Field label="Mobile Number" required>
                  <input className="feham-field" value={personal.mobile} onChange={(e) => setP('mobile', e.target.value)} placeholder="e.g. +92 300 XXXXXXX" />
                </Field>
                <Field label="Alternative Number">
                  <input className="feham-field" value={personal.altMobile} onChange={(e) => setP('altMobile', e.target.value)} placeholder="e.g. +92 321 XXXXXXX" />
                </Field>
              </div>

              <div className="afadd-grid-2">
                <Field label="Current Address">
                  <textarea className="feham-field afadd-textarea" rows={3} value={personal.currentAddress} onChange={(e) => setP('currentAddress', e.target.value)} placeholder="Enter complete current residential address" />
                </Field>
                <Field label="Permanent Address">
                  <textarea className="feham-field afadd-textarea" rows={3} value={personal.permanentAddress} onChange={(e) => setP('permanentAddress', e.target.value)} placeholder="Enter permanent address (as on CNIC)" />
                </Field>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <header className="afadd-card-head">
                <div>
                  <h2>Step 2: Professional &amp; Employment Details</h2>
                  <p>Faculties, departments and specialties, then designation and employment status.</p>
                </div>
              </header>

              <section className="afadd-span-all tacad-card" aria-label="Faculties, departments and specialties">
                <h3>Academic associations</h3>
                <p className="tdash-muted text-sm">A teacher can belong to several faculties and departments. Course assignment lists this teacher only for courses of these departments.</p>
                {lookupsError && <p className="afac-modal-error" role="alert">{lookupsError}</p>}
                <TeacherAcademicFields
                  faculties={lookups.faculties}
                  departments={lookups.departments}
                  value={acad}
                  onChange={setAcad}
                  specialtyOptions={specialtyOptions}
                  canAddSpecialty={can('admin.specialties.manage')}
                  onSpecialtyAdded={setSpecialtyOptions}
                  defaultLimit={defaultLimit}
                />
              </section>

              <div className="afadd-grid-3">
                <Field label="Employee ID" required>
                  <span className="afadd-locked">
                    <Lock className="w-3.5 h-3.5" />
                    <input className="feham-field" value={employeeId} readOnly />
                  </span>
                </Field>

                <Field label="Designation" required>
                  <select className="feham-field" value={professional.designation} onChange={(e) => setPro('designation', e.target.value)}>
                    <option value="">Select designation</option>
                    <option>Professor</option>
                    <option>Associate Professor</option>
                    <option>Assistant Professor</option>
                    <option>Lecturer</option>
                    <option>Lab Engineer</option>
                  </select>
                </Field>
                <Field label="Employment Type" required>
                  <select className="feham-field" value={professional.empType} onChange={(e) => setPro('empType', e.target.value)}>
                    <option>Permanent</option>
                    <option>Full-time</option>
                    <option>Visiting</option>
                    <option>Adjunct</option>
                  </select>
                </Field>
                {canSetSalary && (
                  <>
                    <Field label="Salary basis">
                      <select className="feham-field" value={professional.salaryBasis || 'Monthly'} onChange={(e) => setPro('salaryBasis', e.target.value)}>
                        <option value="Monthly">Monthly salary</option>
                        <option value="PerLecture">Per lecture</option>
                      </select>
                    </Field>
                    <Field label={professional.salaryBasis === 'PerLecture' ? 'Pay per lecture (PKR)' : 'Monthly salary (PKR)'}>
                      <input
                        className="feham-field"
                        type="number"
                        min="0"
                        step="500"
                        value={professional.salaryAmount ?? ''}
                        onChange={(e) => setPro('salaryAmount', e.target.value)}
                        placeholder={professional.salaryBasis === 'PerLecture' ? 'e.g. 3000' : 'e.g. 150000'}
                      />
                    </Field>
                  </>
                )}
                <Field label="Joining Date" required>
                  <input className="feham-field" type="date" value={professional.joiningDate} onChange={(e) => setPro('joiningDate', e.target.value)} />
                </Field>

                <Field label="Experience (Years)">
                  <input className="feham-field" type="number" min="0" value={professional.experience} onChange={(e) => setPro('experience', e.target.value)} />
                </Field>
                <Field label="Specialization">
                  <input className="feham-field" value={professional.specialization} onChange={(e) => setPro('specialization', e.target.value)} placeholder="e.g. Machine Learning & Computer Vision" />
                </Field>
                <Field label="Previous University">
                  <input className="feham-field" value={professional.previousUniversity} onChange={(e) => setPro('previousUniversity', e.target.value)} placeholder="e.g. NUST" />
                </Field>
              </div>

              <div className="afadd-grid-2">
                <Field label="Faculty Status" required>
                  <button
                    type="button"
                    className={`afadd-toggle ${professional.statusActive ? 'is-on' : ''}`}
                    onClick={() => setPro('statusActive', !professional.statusActive)}
                  >
                    <span className="afadd-toggle-knob" />
                    {professional.statusActive ? 'Active' : 'Inactive'}
                  </button>
                </Field>
                <Field label="Office / Room Number">
                  <input className="feham-field" value={professional.office} onChange={(e) => setPro('office', e.target.value)} placeholder="Block C, Room 304" />
                </Field>
              </div>

              <Field label="Previous Employment History" className="afadd-span-all">
                <textarea className="feham-field afadd-textarea" rows={4} value={professional.history} onChange={(e) => setPro('history', e.target.value)} placeholder="Summarise previous teaching and research roles…" />
              </Field>
            </>
          )}

          {step === 2 && (
            <>
              <header className="afadd-card-head">
                <div>
                  <h2>Step 3: Educational Qualifications</h2>
                  <p>Add degree details, university, specialization, and upload certificates.</p>
                </div>
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  onClick={() => setQualifications((q) => [...q, emptyQualification()])}
                >
                  <Plus className="w-4 h-4" /> Add Another Qualification
                </button>
              </header>

              {savedQuals.map((q, idx) => (
                <article key={q.id} className="afadd-qual-saved">
                  <div>
                    <strong>Qualification #{idx + 1}: {q.degreeTitle || q.highest}</strong>
                    <p>{q.university || '—'} · {q.country} · {q.year}</p>
                  </div>
                  <div className="afadd-qual-saved-actions">
                    <span className="afac-status is-active">Verified</span>
                    <button type="button" className="tdash-icon-btn sm" aria-label="Remove" onClick={() => setSavedQuals((list) => list.filter((x) => x.id !== q.id))}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}

              {qualifications.map((q, idx) => (
                <div key={q.id} className="afadd-qual-card">
                  <div className="afadd-qual-card-head">
                    <h3>Qualification #{savedQuals.length + idx + 1}</h3>
                    {qualifications.length > 1 && (
                      <button type="button" className="tdash-icon-btn sm" aria-label="Remove form" onClick={() => setQualifications((list) => list.filter((x) => x.id !== q.id))}>
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="afadd-grid-3">
                    <Field label="Highest Qualification">
                      <select className="feham-field" value={q.highest} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, highest: e.target.value } : row)))}>
                        <option>PhD</option>
                        <option>MS / MPhil</option>
                        <option>BS / Bachelors</option>
                      </select>
                    </Field>
                    <Field label="Degree Title">
                      <input className="feham-field" value={q.degreeTitle} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, degreeTitle: e.target.value } : row)))} placeholder="e.g. MS Computer Science" />
                    </Field>
                    <Field label="Specialization / Major">
                      <input className="feham-field" value={q.specialization} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, specialization: e.target.value } : row)))} />
                    </Field>
                    <Field label="University / Institution">
                      <input className="feham-field" value={q.university} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, university: e.target.value } : row)))} />
                    </Field>
                    <Field label="Country">
                      <select className="feham-field" value={q.country} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, country: e.target.value } : row)))}>
                        <option>Pakistan</option>
                        <option>Other</option>
                      </select>
                    </Field>
                    <Field label="Passing / Graduation Year">
                      <input className="feham-field" value={q.year} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, year: e.target.value } : row)))} />
                    </Field>
                    <Field label="Thesis Title" className="afadd-span-2">
                      <input className="feham-field" value={q.thesis} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, thesis: e.target.value } : row)))} />
                    </Field>
                    <Field label="CGPA / Grade">
                      <input className="feham-field" value={q.cgpa} onChange={(e) => setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, cgpa: e.target.value } : row)))} placeholder="3.85 / 4.00" />
                    </Field>
                  </div>
                  <Field label="Degree Certificate">
                    <div className="afadd-upload-box">
                      <p>Upload PDF or Image (Max 5MB)</p>
                      <label className="tdash-btn-ghost">
                        Browse File
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setQualifications((list) => list.map((row) => (row.id === q.id ? { ...row, certificateName: file.name } : row)));
                          }}
                        />
                      </label>
                      {q.certificateName && <span className="tdash-muted text-xs">{q.certificateName}</span>}
                    </div>
                  </Field>
                </div>
              ))}
            </>
          )}

          {step === 3 && (
            <>
              <header className="afadd-card-head">
                <div>
                  <h2>Step 4: Academic Assignment &amp; Course Load</h2>
                  <p>Choose from faculties, departments, programs, and catalog courses already saved in admin.</p>
                </div>
              </header>

              {lookupsError && (
                <p className="afac-modal-error" role="alert">{lookupsError}</p>
              )}
              {!lookupsError && lookups.faculties.length === 0 && (
                <p className="tdash-muted text-sm mb-3">
                  No active faculties found. Add them under University Structure first, then return here.
                </p>
              )}

              <div className="afadd-grid-3">
                <Field label="Assigned Faculty">
                  <select
                    className="feham-field"
                    value={academic.facultyId}
                    onChange={(e) => setAcademicFaculty(e.target.value)}
                  >
                    <option value="">Select faculty</option>
                    {(lookups.faculties || []).map((f) => (
                      <option key={f._id} value={f._id}>{f.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Department">
                  <select
                    className="feham-field"
                    value={academic.departmentId}
                    onChange={(e) => setAcademicDepartment(e.target.value)}
                    disabled={!academic.facultyId}
                  >
                    <option value="">{academic.facultyId ? 'Select department' : 'Select faculty first'}</option>
                    {acadDepartments.map((d) => (
                      <option key={d._id} value={d._id}>{d.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Academic Session">
                  <select
                    className="feham-field"
                    value={academic.sessionId}
                    onChange={(e) => {
                      const sessionId = e.target.value;
                      setAcademic((a) => ({
                        ...a,
                        sessionId,
                        session: labelById(lookups.sessions, sessionId),
                        semesterIds: [],
                        semesters: [],
                        sectionIds: [],
                        sections: [],
                      }));
                    }}
                  >
                    <option value="">Select session</option>
                    {(lookups.sessions || []).map((s) => (
                      <option key={s._id} value={s._id}>{s.name}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="afadd-grid-3">
                <div className="afadd-chips-block">
                  <p className="afadd-label">Assigned Programs</p>
                  <div className="afadd-chips">
                    {acadPrograms.length === 0 && (
                      <span className="tdash-muted text-xs">No programs for this department yet.</span>
                    )}
                    {acadPrograms.map((p) => {
                      const active = academic.programIds.map(String).includes(String(p._id));
                      return (
                        <button
                          key={p._id}
                          type="button"
                          className={active ? 'afadd-chip' : 'afadd-chip-add'}
                          onClick={() => toggleLookupChip('programIds', 'programs', p._id, p.name || p.code)}
                        >
                          {p.code || p.name}{active ? ' ×' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="afadd-chips-block">
                  <p className="afadd-label">Semester</p>
                  <div className="afadd-chips">
                    {acadSemesters.length === 0 && (
                      <span className="tdash-muted text-xs">{academic.sessionId ? 'No semesters for this session.' : 'Select a session first.'}</span>
                    )}
                    {acadSemesters.map((s) => {
                      const active = academic.semesterIds.map(String).includes(String(s._id));
                      return (
                        <button
                          key={s._id}
                          type="button"
                          className={active ? 'afadd-chip' : 'afadd-chip-add'}
                          onClick={() => toggleLookupChip('semesterIds', 'semesters', s._id, s.name)}
                        >
                          {s.name}{active ? ' ×' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="afadd-chips-block">
                  <p className="afadd-label">Assigned Sections</p>
                  <div className="afadd-chips">
                    {acadSections.length === 0 && (
                      <span className="tdash-muted text-xs">No matching sections. Create them under Class Sections.</span>
                    )}
                    {acadSections.map((s) => {
                      const active = academic.sectionIds.map(String).includes(String(s._id));
                      return (
                        <button
                          key={s._id}
                          type="button"
                          className={active ? 'afadd-chip' : 'afadd-chip-add'}
                          onClick={() => toggleLookupChip('sectionIds', 'sections', s._id, s.name)}
                        >
                          {s.name}{active ? ' ×' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="afadd-course-block">
                <div className="afadd-course-head">
                  <h3>Course Assignment &amp; Course Load</h3>
                  <button type="button" className="tdash-btn-ghost" onClick={() => setAcademic((a) => ({ ...a, courses: [...a.courses, emptyCourse()] }))}>
                    <Plus className="w-4 h-4" /> Assign Course
                  </button>
                </div>
                <div className="afac-table-wrap">
                  <table className="afac-table afadd-course-table">
                    <thead>
                      <tr>
                        <th>Catalog Course</th>
                        <th>Type</th>
                        <th>Credit Hours</th>
                        <th>Section</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {academic.courses.length === 0 && (
                        <tr>
                          <td colSpan={5} className="tdash-muted text-sm">
                            No courses assigned yet. Click Assign Course and pick from the catalog.
                          </td>
                        </tr>
                      )}
                      {academic.courses.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <select
                              className="feham-field"
                              value={c.catalogCourseId}
                              onChange={(e) => assignCatalogCourse(c.id, e.target.value)}
                            >
                              <option value="">Select catalog course</option>
                              {catalogCourses.map((course) => (
                                <option key={course._id} value={course._id}>
                                  {course.code} — {course.title}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <select className="feham-field" value={c.type} onChange={(e) => setAcademic((a) => ({ ...a, courses: a.courses.map((row) => (row.id === c.id ? { ...row, type: e.target.value } : row)) }))}>
                              <option>Theory</option>
                              <option>Lab</option>
                            </select>
                          </td>
                          <td>
                            <input className="feham-field" type="number" min="1" max="6" value={c.credits} onChange={(e) => setAcademic((a) => ({ ...a, courses: a.courses.map((row) => (row.id === c.id ? { ...row, credits: e.target.value } : row)) }))} />
                          </td>
                          <td>
                            <select
                              className="feham-field"
                              value={c.section}
                              onChange={(e) => setAcademic((a) => ({ ...a, courses: a.courses.map((row) => (row.id === c.id ? { ...row, section: e.target.value } : row)) }))}
                            >
                              <option value="">Select section</option>
                              {(academic.sections.length ? academic.sections : acadSections.map((s) => s.name)).map((name) => (
                                <option key={name} value={name}>{name}</option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <button type="button" className="tdash-icon-btn sm" aria-label="Remove course" onClick={() => setAcademic((a) => ({ ...a, courses: a.courses.filter((row) => row.id !== c.id) }))}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="tdash-muted text-sm mt-2">Total Assigned Workload: <strong>{totalCredits} Credit Hours</strong> (Target: 9–12 Cr Hrs)</p>
              </div>

              <div className="afadd-grid-3">
                <div>
                  <p className="afadd-label">Teaching Type</p>
                  <div className="afadd-seg">
                    {['Theory', 'Lab', 'Theory + Lab'].map((t) => (
                      <button key={t} type="button" className={academic.teachingType === t ? 'is-active' : ''} onClick={() => setAcademic((a) => ({ ...a, teachingType: t }))}>{t}</button>
                    ))}
                  </div>
                </div>
                <Field label="Academic Advisor">
                  <button type="button" className={`afadd-toggle ${academic.academicAdvisor ? 'is-on' : ''}`} onClick={() => setAcademic((a) => ({ ...a, academicAdvisor: !a.academicAdvisor }))}>
                    <span className="afadd-toggle-knob" />
                    {academic.academicAdvisor ? 'Yes' : 'No'}
                  </button>
                </Field>
                <Field label="Research Supervisor">
                  <button type="button" className={`afadd-toggle ${academic.researchSupervisor ? 'is-on' : ''}`} onClick={() => setAcademic((a) => ({ ...a, researchSupervisor: !a.researchSupervisor }))}>
                    <span className="afadd-toggle-knob" />
                    {academic.researchSupervisor ? 'Yes' : 'No'}
                  </button>
                </Field>
              </div>

              <div className="afadd-chips-block">
                <p className="afadd-label">Office Hours Schedule</p>
                <div className="afadd-chips">
                  {academic.officeHours.map((p) => (
                    <button key={p} type="button" className="afadd-chip" onClick={() => setAcademic((a) => ({ ...a, officeHours: a.officeHours.filter((x) => x !== p) }))}>{p} ×</button>
                  ))}
                  <button type="button" className="afadd-chip-add" onClick={() => addChip('officeHours', window.prompt('Office hours slot?', 'Fri 10:00 AM – 12:00 PM') || '')}>+ Add Slot</button>
                </div>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <header className="afadd-card-head">
                <div>
                  <h2>Step 5: Research &amp; Publications</h2>
                  <p>Capture research profile, identifiers, and recent work.</p>
                </div>
              </header>
              <div className="afadd-grid-3">
                <Field label="ORCID ID">
                  <input className="feham-field" value={research.orcid} onChange={(e) => setRes('orcid', e.target.value)} placeholder="0000-0002-1825-0097" />
                </Field>
                <Field label="Google Scholar">
                  <input className="feham-field" value={research.googleScholar} onChange={(e) => setRes('googleScholar', e.target.value)} placeholder="Profile URL" />
                </Field>
                <Field label="ResearchGate">
                  <input className="feham-field" value={research.researchGate} onChange={(e) => setRes('researchGate', e.target.value)} placeholder="Profile URL" />
                </Field>
                <Field label="Specialization" className="afadd-span-2">
                  <input className="feham-field" value={research.specialization} onChange={(e) => setRes('specialization', e.target.value)} placeholder="Machine Learning & NLP" />
                </Field>
                <Field label="h-index">
                  <input className="feham-field" type="number" min="0" value={research.hIndex} onChange={(e) => setRes('hIndex', e.target.value)} />
                </Field>
                <Field label="Journal Papers">
                  <input className="feham-field" type="number" min="0" value={research.journalCount} onChange={(e) => setRes('journalCount', e.target.value)} />
                </Field>
                <Field label="Conference Papers">
                  <input className="feham-field" type="number" min="0" value={research.conferenceCount} onChange={(e) => setRes('conferenceCount', e.target.value)} />
                </Field>
                <Field label="Research Interests" className="afadd-span-all">
                  <textarea className="feham-field afadd-textarea" rows={3} value={research.interests} onChange={(e) => setRes('interests', e.target.value)} placeholder="Key themes and domains…" />
                </Field>
                <Field label="Most Recent Paper" className="afadd-span-all">
                  <input className="feham-field" value={research.recentPaper} onChange={(e) => setRes('recentPaper', e.target.value)} placeholder="Paper title (Year)" />
                </Field>
              </div>
            </>
          )}

          <footer className="afadd-footer">
            {step === 0 ? (
              <Link to="/admin/teachers" className="tdash-btn-ghost">Cancel</Link>
            ) : (
              <button type="button" className="tdash-btn-ghost" onClick={back}>
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
            )}
            <div className="afadd-footer-right">
              <button type="button" className="tdash-btn-ghost afadd-draft" onClick={() => saveDraft(true)}>Save Draft</button>
              {step < STEPS.length - 1 ? (
                <button type="button" className="tdash-btn-primary" onClick={next}>{nextLabel}</button>
              ) : (
                <button type="button" className="tdash-btn-primary" onClick={finish} disabled={saving}>
                  {saving ? 'Saving to database…' : <>Register Faculty Member <ArrowRight className="w-4 h-4" /></>}
                </button>
              )}
            </div>
          </footer>
        </section>
      </div>
      {creds && (
        <Modal title="Faculty saved — teacher login" subtitle="Shown only once. Share it securely with the teacher." onClose={() => navigate('/admin/teachers')}>
          <div className="space-y-3 text-sm">
            <p><span className="tdash-muted">Login email:</span> <strong>{creds.email}</strong></p>
            <p className="flex items-center gap-3 flex-wrap">
              <span className="tdash-muted">One-time password:</span>
              <code className="px-2 py-1 rounded bg-[#eef5f4] font-bold tracking-wide">{creds.password}</code>
              <CopyButton text={creds.password} />
            </p>
            <p className="tdash-muted text-xs">The teacher must choose their own password at first login.</p>
          </div>
          <footer className="afac-modal-foot">
            <button type="button" className="tdash-btn-primary" onClick={() => navigate('/admin/teachers')}>Done</button>
          </footer>
        </Modal>
      )}
    </AdminDashLayout>
  );
}
