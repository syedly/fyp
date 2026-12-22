/**
 * Official academic part of a teacher profile: faculties (one or many) → their departments, specialties,
 * and an optional personal workload limit. Used by the Add Teacher form and the Academic profile editor.
 * value = { assignments: [{ facultyId, departmentIds }], specialties: [], maxCreditHours: '' }
 */
import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import MultiSelect from './MultiSelect';
import { addSpecialty } from '../../lib/teacherAssignmentStore';

export const emptyAcademics = () => ({ assignments: [], specialties: [], maxCreditHours: '' });

/** Server shape → form shape. */
export function academicsFromProfile(p = {}) {
  return {
    assignments: (p.facultyDepartmentAssignments || []).map((a) => ({
      facultyId: String(a.facultyId?._id || a.facultyId),
      departmentIds: (a.departmentIds || []).map((d) => String(d?._id || d)),
    })),
    specialties: p.specialties || [],
    maxCreditHours: p.maxCreditHours ?? '',
  };
}

/** Form shape → request body fields. */
export function academicsPayload(v) {
  return {
    facultyDepartmentAssignments: v.assignments.map((a) => ({ facultyId: a.facultyId, departmentIds: a.departmentIds })),
    specialties: v.specialties,
    maxCreditHours: v.maxCreditHours === '' || v.maxCreditHours == null ? null : Number(v.maxCreditHours),
  };
}

/** First problem with the associations, or ''. */
export function academicsProblem(v, faculties = []) {
  if (!v.assignments.length) return 'Choose at least one faculty';
  const missing = v.assignments.find((a) => !a.departmentIds.length);
  if (missing) {
    const name = faculties.find((f) => String(f._id) === String(missing.facultyId))?.name || 'each selected faculty';
    return `Choose at least one department of ${name}`;
  }
  const n = Number(v.maxCreditHours);
  if (v.maxCreditHours !== '' && v.maxCreditHours != null && (!Number.isInteger(n) || n < 1 || n > 60)) {
    return 'Workload limit must be a whole number from 1 to 60';
  }
  return '';
}

export default function TeacherAcademicFields({
  faculties = [], departments = [], value, onChange, specialtyOptions = [], canAddSpecialty = false, defaultLimit = 12, onSpecialtyAdded,
}) {
  const facultyIds = value.assignments.map((a) => a.facultyId);
  const departmentIds = value.assignments.flatMap((a) => a.departmentIds);
  const facultyName = useMemo(() => new Map(faculties.map((f) => [String(f._id), f.name])), [faculties]);
  const deptById = useMemo(() => new Map(departments.map((d) => [String(d._id), d])), [departments]);

  const facultyOptions = faculties.map((f) => ({ value: String(f._id), label: f.name, hint: f.code }));
  const departmentOptions = departments
    .filter((d) => facultyIds.includes(String(d.facultyId)))
    .sort((a, b) => (facultyIds.indexOf(String(a.facultyId)) - facultyIds.indexOf(String(b.facultyId))) || a.name.localeCompare(b.name))
    .map((d) => ({ value: String(d._id), label: d.name, group: facultyName.get(String(d.facultyId)), hint: d.code }));
  const specialtyList = [...new Set([...specialtyOptions, ...value.specialties])].sort((a, b) => a.localeCompare(b));

  function set(patch) { onChange({ ...value, ...patch }); }

  function setFaculties(ids) {
    const keep = ids.map((id) => value.assignments.find((a) => a.facultyId === String(id)) || { facultyId: String(id), departmentIds: [] });
    set({ assignments: keep });
  }

  // Removing a faculty also removes its departments: ask first when some are selected.
  function confirmFacultyRemoval(id) {
    const row = value.assignments.find((a) => a.facultyId === String(id));
    if (!row?.departmentIds.length) return true;
    const names = row.departmentIds.map((d) => deptById.get(d)?.name).filter(Boolean).join(', ');
    // eslint-disable-next-line no-alert
    return window.confirm(`Remove ${facultyName.get(String(id)) || 'this faculty'}?\n\nIts selected department(s) will be removed too: ${names}.`);
  }

  function setDepartments(ids) {
    const chosen = [...new Set(ids.map(String))];
    set({
      assignments: value.assignments.map((a) => ({
        ...a,
        departmentIds: chosen.filter((d) => String(deptById.get(d)?.facultyId) === a.facultyId),
      })),
    });
  }

  async function createSpecialty(name) {
    if (!canAddSpecialty) return name; // kept on this teacher; it joins the shared list once saved
    try {
      const res = await addSpecialty(name);
      onSpecialtyAdded?.(res.items || []);
      return res.item || name;
    } catch {
      return name;
    }
  }

  const empty = value.assignments.filter((a) => !a.departmentIds.length);

  return (
    <div className="tacad">
      <div className="tacad-field">
        <span className="afadd-label">Faculties <em aria-hidden="true">*</em></span>
        <MultiSelect
          label="Faculties"
          options={facultyOptions}
          value={facultyIds}
          onChange={setFaculties}
          onRemove={confirmFacultyRemoval}
          placeholder="Select one or more faculties"
          searchPlaceholder="Search faculties"
          emptyText="No faculties yet — add them under University Structure"
        />
      </div>

      <div className="tacad-field">
        <span className="afadd-label">Departments <em aria-hidden="true">*</em></span>
        <MultiSelect
          label="Departments"
          options={departmentOptions}
          value={departmentIds}
          onChange={setDepartments}
          placeholder={facultyIds.length ? 'Select departments of the chosen faculties' : 'Choose a faculty first'}
          searchPlaceholder="Search departments"
          emptyText="The chosen faculties have no departments"
          disabled={!facultyIds.length}
        />
        {empty.length > 0 && (
          <p className="tacad-warn" role="alert">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            Choose at least one department of {empty.map((a) => facultyName.get(a.facultyId)).join(', ')}.
          </p>
        )}
      </div>

      {value.assignments.some((a) => a.departmentIds.length) && (
        <ul className="tacad-summary" aria-label="Faculty and department associations">
          {value.assignments.filter((a) => a.departmentIds.length).map((a) => (
            <li key={a.facultyId}>
              <strong>{facultyName.get(a.facultyId)}</strong>
              <span>{a.departmentIds.map((d) => deptById.get(d)?.name).filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="tacad-field">
        <span className="afadd-label">Specialties / areas of expertise</span>
        <MultiSelect
          label="Specialties"
          options={specialtyList.map((s) => ({ value: s, label: s }))}
          value={value.specialties}
          onChange={(list) => set({ specialties: list })}
          placeholder="e.g. Python, Databases, Mathematics"
          searchPlaceholder="Search or type a new specialty"
          creatable
          onCreate={createSpecialty}
        />
        <p className="tdash-muted text-xs">Used to recommend this teacher for matching courses. Type a new one and press Enter to add it.</p>
      </div>

      <label className="tacad-field tacad-limit">
        <span className="afadd-label">Teaching workload limit (credit hours)</span>
        <input
          className="feham-field"
          type="number"
          min="1"
          max="60"
          step="1"
          value={value.maxCreditHours}
          placeholder={`University default (${defaultLimit})`}
          onChange={(e) => set({ maxCreditHours: e.target.value })}
        />
      </label>
    </div>
  );
}
