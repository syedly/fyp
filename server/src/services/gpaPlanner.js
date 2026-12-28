/**
 * GPA planner (what-if): a student picks an expected grade for each current course and sees the semester GPA and
 * the CGPA it would give, or asks what average grade they need for a target CGPA.
 *
 * Same rules as the transcript (services/results): GPA = Σ(gradePoints × creditHours) / Σ creditHours, and in the
 * CGPA a repeated course counts once — a planned grade replaces the earlier result of the same course.
 * Nothing is stored.
 */
const round2 = (n) => Math.round(n * 100) / 100;

/** The transcript's counted results: latest result per course code, in semester order. */
function countedResults(transcript) {
  const latest = new Map();
  for (const sem of transcript?.semesters || []) for (const c of sem.courses) latest.set(c.code, { code: c.code, creditHours: c.creditHours || 0, gradePoints: c.gradePoints || 0 });
  return [...latest.values()];
}

const totals = (rows) => ({
  credits: rows.reduce((n, r) => n + r.creditHours, 0),
  points: rows.reduce((n, r) => n + r.gradePoints * r.creditHours, 0),
});

/** The lowest grade whose points reach `needed` (null if none does). */
function lowestGradeFor(needed, scale) {
  const up = [...scale].sort((a, b) => a.gradePoints - b.gradePoints);
  return up.find((g) => g.gradePoints >= needed - 1e-9) || null;
}

/**
 * planned: [{ code, creditHours, grade }] (grades from the scale); scale: grading scale rows; target: CGPA or null.
 * Returns { semesterGpa, cgpa, currentCgpa, credits: { counted, planned }, target }.
 */
function whatIf(transcript, planned, scale, target = null) {
  const byGrade = new Map(scale.map((g) => [g.grade, g]));
  const counted = countedResults(transcript);
  const plannedRows = planned.filter((p) => byGrade.has(p.grade)).map((p) => ({ code: p.code, creditHours: p.creditHours || 0, gradePoints: byGrade.get(p.grade).gradePoints }));
  const plannedCodes = new Set(planned.map((p) => p.code));
  const kept = counted.filter((r) => !plannedCodes.has(r.code));

  const now = totals(counted);
  const sem = totals(plannedRows);
  const after = totals([...kept, ...plannedRows]);
  const out = {
    currentCgpa: now.credits ? round2(now.points / now.credits) : null,
    semesterGpa: sem.credits ? round2(sem.points / sem.credits) : null,
    cgpa: after.credits ? round2(after.points / after.credits) : null,
    credits: { counted: now.credits, planned: sem.credits, after: after.credits },
    target: null,
  };

  if (target !== null && target !== undefined) {
    // Needed average points over ALL current courses (their planned grades ignored) to reach the target.
    const allCredits = planned.reduce((n, p) => n + (p.creditHours || 0), 0);
    const base = totals(kept);
    const maxPoints = Math.max(...scale.map((g) => g.gradePoints));
    if (!allCredits) out.target = { cgpa: target, reachable: false, reason: 'You have no current courses with credit hours.' };
    else {
      const needed = round2((target * (base.credits + allCredits) - base.points) / allCredits);
      const reachable = needed <= maxPoints + 1e-9;
      const grade = needed <= 0 ? lowestGradeFor(0, scale) : lowestGradeFor(needed, scale);
      out.target = {
        cgpa: target, neededGpa: Math.max(0, needed), reachable,
        grade: reachable ? grade?.grade || null : null,
        reason: reachable
          ? needed <= 0 ? 'You are already above this target; just pass your courses.' : `You need about ${Math.max(0, needed).toFixed(2)} GPA this semester (around ${grade?.grade} in every course).`
          : `Not reachable this semester: it would need ${needed.toFixed(2)} GPA, above the maximum ${maxPoints.toFixed(2)}.`,
      };
    }
  }
  return out;
}

module.exports = { whatIf, countedResults, lowestGradeFor };
