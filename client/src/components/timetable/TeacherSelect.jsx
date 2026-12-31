/**
 * Assigns a teacher to a course: lists only active teachers of the course's department, the ones the server accepts.
 * It shows "Assign…" again after every choice, so a refused teacher never looks assigned.
 */
export default function TeacherSelect({ teachers = [], course, label, className = '', disabled, onPick }) {
  const fits = teachers.filter((x) => x.status !== 'Inactive' && (x.departmentIds || []).includes(String(course.departmentId)));
  return (
    <select className={`feham-field ${className}`} aria-label={label} value="" disabled={disabled} onChange={(e) => onPick(e.target.value)}>
      <option value="">{fits.length ? 'Assign…' : 'No teacher in this department'}</option>
      {fits.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
    </select>
  );
}
