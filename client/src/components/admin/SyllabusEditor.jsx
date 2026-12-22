import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ErrorState, LoadingState } from '../ui';
import * as tt from '../../lib/timetableStore';

/**
 * Course syllabus editor (chapters -> topics with a teaching week, weekly plan, practical work).
 * Topic ids are sent back unchanged, so teachers' progress on existing topics is kept.
 */
export default function SyllabusEditor({ courseId }) {
  const { can } = useAuth();
  const canEdit = can('admin.syllabus.manage') || can('admin.courses.edit') || can('dept.courses.manage');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    tt.courseSyllabus(courseId).then((d) => setData({
      chapters: d.course.syllabus?.chapters || [], weeklyPlan: d.course.syllabus?.weeklyPlan || '', practicalWork: d.course.syllabus?.practicalWork || '',
      objectives: d.course.objectives || '', recommendedBooks: d.course.recommendedBooks || '', learningOutcomes: (d.course.learningOutcomes || []).join('\n'),
    })).catch((e) => setErr(e.message));
  }, [courseId]);

  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState text="Loading syllabus…" />;
  const total = data.chapters.reduce((n, c) => n + c.topics.length, 0);
  const setChapter = (i, patch) => setData({ ...data, chapters: data.chapters.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setTopic = (i, k, patch) => setChapter(i, { topics: data.chapters[i].topics.map((tp, j) => (j === k ? { ...tp, ...patch } : tp)) });

  async function save() {
    setBusy(true);
    setMsg('');
    try {
      const res = await tt.saveCourseSyllabus(courseId, {
        chapters: data.chapters.map((c) => ({ _id: c._id, title: c.title, topics: c.topics.map((tp) => ({ _id: tp._id, title: tp.title, week: tp.week ? Number(tp.week) : null })) })),
        weeklyPlan: data.weeklyPlan, practicalWork: data.practicalWork, objectives: data.objectives, recommendedBooks: data.recommendedBooks,
        learningOutcomes: data.learningOutcomes.split('\n').map((x) => x.trim()).filter(Boolean),
      });
      setData({ ...data, chapters: res.course.syllabus.chapters });
      setMsg(`Saved · ${res.totalTopics} topics`);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="tdash-card mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div><h2 className="font-bold">Course syllabus</h2><p className="text-xs tdash-muted">{data.chapters.length} chapters · {total} topics. Teachers mark each topic Not Started / In Progress / Completed for their class.</p></div>
        {canEdit && <button type="button" className="tdash-btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save syllabus'}</button>}
      </div>
      {msg && <p className="text-sm mb-2" role="status">{msg}</p>}
      <div className="grid md:grid-cols-2 gap-3 mb-3">
        <label className="text-xs">Course objectives<textarea className="feham-field" rows={3} value={data.objectives} disabled={!canEdit} onChange={(e) => setData({ ...data, objectives: e.target.value })} /></label>
        <label className="text-xs">Learning outcomes (one per line)<textarea className="feham-field" rows={3} value={data.learningOutcomes} disabled={!canEdit} onChange={(e) => setData({ ...data, learningOutcomes: e.target.value })} /></label>
        <label className="text-xs">Recommended books<textarea className="feham-field" rows={2} value={data.recommendedBooks} disabled={!canEdit} onChange={(e) => setData({ ...data, recommendedBooks: e.target.value })} /></label>
        <label className="text-xs">Assignments and practical work<textarea className="feham-field" rows={2} value={data.practicalWork} disabled={!canEdit} onChange={(e) => setData({ ...data, practicalWork: e.target.value })} /></label>
        <label className="text-xs md:col-span-2">Weekly teaching plan<textarea className="feham-field" rows={3} value={data.weeklyPlan} disabled={!canEdit} onChange={(e) => setData({ ...data, weeklyPlan: e.target.value })} placeholder="Week 1: … (weeks 1–7 midterm period, 8–14 final term)" /></label>
      </div>
      {data.chapters.map((c, i) => (
        <div key={c._id || `new-${i}`} className="border rounded-xl p-3 mb-2">
          <div className="flex gap-2 items-center mb-2">
            <span className="text-xs font-bold whitespace-nowrap">Chapter {i + 1}</span>
            <input className="feham-field flex-1" value={c.title} disabled={!canEdit} onChange={(e) => setChapter(i, { title: e.target.value })} placeholder="Chapter title" maxLength={200} />
            {canEdit && <button type="button" className="tdash-icon-btn sm" aria-label="Remove chapter" onClick={() => setData({ ...data, chapters: data.chapters.filter((_, j) => j !== i) })}><Trash2 className="w-4 h-4" /></button>}
          </div>
          {c.topics.map((tp, k) => (
            <div key={tp._id || `t-${k}`} className="flex gap-2 items-center mb-1 pl-4">
              <input className="feham-field flex-1" value={tp.title} disabled={!canEdit} onChange={(e) => setTopic(i, k, { title: e.target.value })} placeholder="Topic" maxLength={300} />
              <input className="feham-field w-20" type="number" min="1" max="30" value={tp.week || ''} disabled={!canEdit} onChange={(e) => setTopic(i, k, { week: e.target.value })} placeholder="Week" aria-label="Week" />
              {canEdit && <button type="button" className="tdash-icon-btn sm" aria-label="Remove topic" onClick={() => setChapter(i, { topics: c.topics.filter((_, j) => j !== k) })}><Trash2 className="w-4 h-4" /></button>}
            </div>
          ))}
          {canEdit && <button type="button" className="tdash-btn-ghost text-xs ml-4" onClick={() => setChapter(i, { topics: [...c.topics, { title: '', week: '' }] })}><Plus className="w-3 h-3" /> Topic</button>}
        </div>
      ))}
      {canEdit && <button type="button" className="tdash-btn-ghost" onClick={() => setData({ ...data, chapters: [...data.chapters, { title: '', topics: [{ title: '', week: '' }] }] })}><Plus className="w-4 h-4" /> Chapter</button>}
    </div>
  );
}
