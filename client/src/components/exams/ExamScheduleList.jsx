import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import * as es from '../../lib/examScheduleStore';
import { friendlyError } from '../../lib/api';

const day = (v) => new Date(v).toISOString().slice(0, 10);
const scopeText = (s) => {
  const sc = s.scope || {};
  const base = { university: 'Whole university', faculty: sc.facultyId?.name, department: sc.departmentId?.name, program: sc.programId && `${sc.programId.code} · ${sc.programId.name}`, class: sc.sectionId?.name && `Class ${sc.sectionId.name}` }[sc.level || 'university'] || '';
  return [base, s.shift && s.shift !== 'All' ? `${s.shift} classes` : ''].filter(Boolean).join(' · ');
};

/** Read-only exam schedules for a student or teacher: only the ones that apply to them (the server filters). */
export default function ExamScheduleList({ title = 'Exam schedule' }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { es.listSchedules().then((r) => setItems(r.items)).catch((e) => setErr(friendlyError(e))); }, []);
  if (err) return <p className="text-sm text-red-700">{err}</p>;
  if (!items) return <p className="tdash-muted text-sm">Loading…</p>;
  const live = items.filter((s) => s.phase !== 'Cancelled');
  const order = { Ongoing: 0, Upcoming: 1, Completed: 2 };
  live.sort((a, b) => (order[a.phase] - order[b.phase]) || (new Date(a.startDate) - new Date(b.startDate)));
  return (
    <section className="feham-card p-4 mb-6">
      <h3 className="font-semibold mb-2 flex items-center gap-2"><CalendarDays className="w-4 h-4" />{title}</h3>
      {!live.length && <p className="tdash-muted text-sm">No exam schedule has been announced for you yet.</p>}
      <ul className="divide-y divide-gray-100">
        {live.map((s) => (
          <li key={s._id} className="py-2 flex flex-wrap justify-between gap-2">
            <div>
              <p className="font-medium text-sm">{s.title} <span className="tdash-muted text-xs">· {s.type} · {s.sessionId?.name}</span></p>
              <p className="tdash-muted text-xs">{day(s.startDate)}{s.endDate !== s.startDate ? ` → ${day(s.endDate)}` : ''} · {scopeText(s)}</p>
              {s.instructions && <p className="text-xs mt-0.5">{s.instructions}</p>}
            </div>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full h-fit ${s.phase === 'Ongoing' ? 'bg-emerald-100 text-emerald-800' : s.phase === 'Upcoming' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>{s.phase}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
