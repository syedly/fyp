/** A course outline to read: description, objectives, weekly plan, topics by chapter, books and assessment criteria. */
const PARTS = [
  ['Description', (c) => c.description], ['Objectives', (c) => c.objectives], ['Learning outcomes', (c) => c.learningOutcomes?.length],
  ['Topics', (c) => c.syllabus?.chapters?.length], ['Weekly plan', (c) => c.syllabus?.weeklyPlan], ['Recommended textbooks', (c) => c.recommendedBooks], ['Assessment criteria', (c) => c.assessmentCriteria],
];

/** The parts of the outline that nobody has written yet. */
export const missingParts = (course) => PARTS.filter(([, has]) => !has(course)).map(([label]) => label);
export const PART_COUNT = PARTS.length;

function Part({ title, children, empty }) {
  return (
    <section>
      <h3>{title}</h3>
      {children || <p className="tdash-muted">{empty || 'Not written yet.'}</p>}
    </section>
  );
}
const Text = (v) => (v ? <p className="whitespace-pre-line">{v}</p> : null);

export default function CourseOutline({ course: c }) {
  const chapters = c.syllabus?.chapters || [];
  return (
    <div className="outline-view">
      <dl className="struct-facts">
        <div><dt>Course</dt><dd>{c.code}</dd></div>
        <div><dt>Credit hours</dt><dd>{c.creditHours ?? '—'}{c.labCreditHours ? ` (${c.theoryCreditHours} theory + ${c.labCreditHours} lab)` : ''}</dd></div>
        <div><dt>Type</dt><dd>{c.courseType || '—'}</dd></div>
        <div><dt>Department</dt><dd>{c.departmentId?.name || '—'}</dd></div>
        {c.programIds?.length > 0 && <div><dt>Degree programs</dt><dd>{c.programIds.map((p) => p.code || p.name).join(', ')}</dd></div>}
        {c.prerequisites?.length > 0 && <div><dt>Prerequisites</dt><dd>{c.prerequisites.map((p) => p.code).join(', ')}</dd></div>}
      </dl>
      <Part title="Course description">{Text(c.description)}</Part>
      <Part title="Objectives">{Text(c.objectives)}</Part>
      <Part title="Learning outcomes">{c.learningOutcomes?.length > 0 && <ul className="list-disc pl-5">{c.learningOutcomes.map((x) => <li key={x}>{x}</li>)}</ul>}</Part>
      <Part title="Weekly teaching plan">{Text(c.syllabus?.weeklyPlan)}</Part>
      <Part title="Topics">
        {chapters.length > 0 && (
          <ol className="outline-chapters">
            {chapters.map((ch) => (
              <li key={ch._id}><strong>{ch.title}</strong><ul>{ch.topics.map((tp) => <li key={tp._id}>{tp.title}{tp.week && <span className="tdash-muted"> · week {tp.week}</span>}</li>)}</ul></li>
            ))}
          </ol>
        )}
      </Part>
      <Part title="Assignments and practical work">{Text(c.syllabus?.practicalWork)}</Part>
      <Part title="Recommended textbooks">{Text(c.recommendedBooks)}</Part>
      {c.referenceMaterials && <Part title="Reference material">{Text(c.referenceMaterials)}</Part>}
      <Part title="Assessment criteria">{Text(c.assessmentCriteria)}</Part>
    </div>
  );
}
