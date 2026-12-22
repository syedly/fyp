/** A transcript (from /api/exams/.../transcript): semesters with courses, GPA, CGPA. */
import { Fragment } from 'react';
import { EmptyState } from '../ui';
import { fmtNum } from '../../lib/examStore';

export default function TranscriptView({ transcript }) {
  if (!transcript) return null;
  return (
    <div>
      <div className="flex flex-wrap gap-6 mb-4">
        <div><p className="text-xs text-gray-500">CGPA</p><p className="text-2xl font-bold text-[#1e2f4d]">{fmtNum(transcript.cgpa)}</p></div>
        <div><p className="text-xs text-gray-500">Credits earned</p><p className="text-2xl font-bold text-[#1e2f4d]">{transcript.creditsEarned}</p></div>
      </div>
      {transcript.semesters.length === 0 && <EmptyState title="No published results yet" />}
      {transcript.semesters.map((s) => (
        <div key={s.semesterId} className="mb-5">
          <h3 className="font-semibold text-[#1e2f4d] mb-1">{s.name}</h3>
          <table className="w-full text-sm border rounded">
            <thead className="bg-gray-50"><tr className="text-left"><th className="p-2">Code</th><th className="p-2">Course</th><th className="p-2 text-right">Cr</th><th className="p-2 text-right">%</th><th className="p-2 text-center">Grade</th><th className="p-2 text-right">GP</th></tr></thead>
            <tbody>
              {s.courses.map((c) => (
                <Fragment key={c.offeringId}>
                <tr className="border-t">
                  <td className="p-2">{c.code}</td><td className="p-2">{c.title}{c.attempts && <span className="ml-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">{c.countedAttempt > 0 ? 'Improved' : 'Improvement tried'}</span>}</td><td className="p-2 text-right">{c.creditHours}</td>
                  <td className="p-2 text-right">{fmtNum(c.percentage, 1)}</td><td className={`p-2 text-center font-semibold ${c.passed ? '' : 'text-red-600'}`}>{c.grade}</td><td className="p-2 text-right">{fmtNum(c.gradePoints)}</td>
                </tr>
                {c.attempts && (
                  <tr className="bg-gray-50 text-xs text-gray-600"><td className="p-2" /><td className="p-2" colSpan={5}>
                    Attempts: {c.attempts.map((a) => `${a.kind === 'Original' ? 'Original' : `Improvement ${a.attempt}`} ${a.grade} (${fmtNum(a.percentage, 1)}%)${a.attempt === c.countedAttempt ? ' ✓ counted' : ''}`).join(' · ')}
                  </td></tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-gray-600 text-right mt-1">Credits {s.creditsEarned}/{s.creditsAttempted} · GPA <strong>{fmtNum(s.gpa)}</strong> · CGPA to date <strong>{fmtNum(s.cgpaToDate)}</strong></p>
        </div>
      ))}
    </div>
  );
}

