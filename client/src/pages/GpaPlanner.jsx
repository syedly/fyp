/**
 * Student: GPA planner (what-if). Pick an expected grade for each current course and see the semester GPA and the
 * CGPA it gives; or enter a target CGPA to see the average needed. The server does every calculation with the
 * same rules as the transcript (a repeated course replaces its earlier result) and stores nothing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Calculator, ScrollText, ShieldAlert, Wand2 } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import { useLatest } from '../lib/attendanceStore';
import * as ins from '../lib/insightStore';

const LINKS = [
  { to: '/student/gpa-planner', label: 'GPA Planner', icon: <Calculator className="w-4 h-4" /> },
  { to: '/student/records', label: 'Transcript', icon: <ScrollText className="w-4 h-4" /> },
  { to: '/student/standing', label: 'Academic Standing', icon: <ShieldAlert className="w-4 h-4" /> },
];
const fmt = (v) => (v === null || v === undefined ? '—' : Number(v).toFixed(2));

function Change({ from, to }) {
  if (from === null || to === null || from === undefined || to === undefined || from === to) return null;
  const up = to > from;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`text-xs font-semibold ${up ? 'gpa-up' : 'gpa-down'}`}><Icon className="w-3.5 h-3.5 inline" />{Math.abs(to - from).toFixed(2)}</span>;
}

export function StudentGpaPlannerPage() {
  const [base, setBase] = useState(null);
  const [err, setErr] = useState('');
  const [grades, setGrades] = useState({});
  const [target, setTarget] = useState('');
  const [result, setResult] = useState(null);
  const [calcErr, setCalcErr] = useState('');
  const latestBase = useLatest();
  const latestCalc = useLatest();

  const load = useCallback(() => {
    setErr('');
    latestBase(ins.gpaPlanner()).then((d) => {
      setBase(d);
      setGrades(Object.fromEntries(d.courses.filter((c) => c.suggestedGrade).map((c) => [c.offeringId, c.suggestedGrade])));
    }).catch((e) => setErr(friendlyError(e)));
  }, [latestBase]);
  useEffect(() => { load(); }, [load]);

  const planned = useMemo(() => Object.entries(grades).filter(([, g]) => g).map(([offeringId, grade]) => ({ offeringId, grade })), [grades]);
  const targetValue = target === '' ? null : Number(target);
  const targetBad = targetValue !== null && (Number.isNaN(targetValue) || targetValue < 0 || targetValue > 4);

  useEffect(() => {
    if (!base || targetBad) return undefined;
    const id = window.setTimeout(() => {
      setCalcErr('');
      latestCalc(ins.gpaWhatIf({ grades: planned, targetCgpa: targetValue })).then(setResult).catch((e) => setCalcErr(friendlyError(e)));
    }, 250);
    return () => window.clearTimeout(id);
  }, [base, planned, targetValue, targetBad, latestCalc]);

  const fillFromScores = () => setGrades(Object.fromEntries(base.courses.filter((c) => c.suggestedGrade).map((c) => [c.offeringId, c.suggestedGrade])));
  const setAll = (g) => setGrades(Object.fromEntries(base.courses.map((c) => [c.offeringId, g])));

  return (
    <AppShell kicker="Student" title="GPA Planner" subtitle="Try expected grades for this semester and see what they do to your GPA and CGPA. Nothing is saved." links={LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!base ? !err && <LoadingState /> : (
        <>
          <div className="gpa-hero mb-3">
            <div className="gpa-figure"><p>Current CGPA</p><p className="gpa-big">{fmt(base.currentCgpa)}</p><p className="text-xs text-gray-500">{base.creditsEarned} credits earned</p></div>
            <div className="gpa-figure is-new"><p>This semester's GPA</p><p className="gpa-big">{fmt(result?.semesterGpa)}</p><p className="text-xs text-gray-500">{result ? `${result.credits.planned} credits planned` : 'Pick grades below'}</p></div>
            <div className="gpa-figure is-new"><p>CGPA after this semester</p><p className="gpa-big">{fmt(result?.cgpa)} <Change from={base.currentCgpa} to={result?.cgpa} /></p><p className="text-xs text-gray-500">{result ? `${result.credits.after} credits counted` : ''}</p></div>
          </div>
          {calcErr && <p className="feham-alert feham-alert-error mb-3" role="alert">{calcErr}</p>}

          {base.courses.length === 0 ? <EmptyState title="No current courses">Your current courses appear here once you are enrolled.</EmptyState> : (
            <div className="feham-card p-3 mb-3">
              <div className="flex flex-wrap gap-2 items-center mb-2">
                <p className="font-semibold text-sm mr-auto">Expected grades</p>
                <button type="button" className="tdash-btn-ghost" onClick={fillFromScores}><Wand2 className="w-4 h-4" /> Use my current scores</button>
                <select className="feham-field !w-auto" aria-label="Set every course to" value="" onChange={(e) => e.target.value && setAll(e.target.value)}>
                  <option value="">Set all to…</option>
                  {base.scale.map((g) => <option key={g.grade} value={g.grade}>{g.grade}</option>)}
                </select>
              </div>
              <ul className="gpa-list">
                {base.courses.map((c) => (
                  <li key={c.offeringId} className="gpa-item">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm">{c.code} {c.title}</p>
                      <p className="text-xs text-gray-500">{c.creditHours} credit hours · score so far {c.average === null ? '—' : `${c.average}% (${c.suggestedGrade})`}</p>
                      {c.previous && <p className="text-xs text-amber-700">Repeat: replaces your earlier {c.previous.grade}</p>}
                    </div>
                    <select className="feham-field !w-auto" aria-label={`Expected grade for ${c.code}`} value={grades[c.offeringId] || ''} onChange={(e) => setGrades((g) => ({ ...g, [c.offeringId]: e.target.value }))}>
                      <option value="">Not counted</option>
                      {base.scale.map((g) => <option key={g.grade} value={g.grade}>{g.grade} ({g.gradePoints.toFixed(2)})</option>)}
                    </select>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-gray-500 mt-2">"Score so far" is the average of your graded assignments, quizzes and published exam marks. It is a guide, not your final result.</p>
            </div>
          )}

          <div className="feham-card p-3 mb-3">
            <p className="font-semibold text-sm mb-1">Target CGPA</p>
            <div className="flex flex-wrap gap-2 items-center">
              <input type="number" min="0" max="4" step="0.01" className="feham-field !w-32" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 3.50" aria-label="Target CGPA" aria-invalid={targetBad} />
              {targetBad && <span className="text-sm text-red-700">Enter a CGPA between 0 and 4.</span>}
              {!targetBad && result?.target && (
                <p className={`text-sm ${result.target.reachable ? 'text-gray-700' : 'text-red-700'}`}>{result.target.reason}</p>
              )}
            </div>
          </div>

          <details className="feham-card p-3">
            <summary className="font-semibold text-sm cursor-pointer">Grading scale</summary>
            <div className="overflow-x-auto mt-2">
              <table className="att-table">
                <thead><tr><th>Grade</th><th>From</th><th>Points</th></tr></thead>
                <tbody>{base.scale.map((g) => <tr key={g.grade}><td>{g.grade}</td><td>{g.minPercent}%</td><td>{g.gradePoints.toFixed(2)}</td></tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </AppShell>
  );
}
