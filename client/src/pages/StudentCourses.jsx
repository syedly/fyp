import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, Combine, UserRound, Video, Clock3, CalendarClock, DoorOpen } from 'lucide-react';
import StudentDashLayout from '../components/StudentDashLayout';
import { useAuth } from '../context/AuthContext';
import { studentDashboard, DAYS } from '../lib/dashboardStore';
import { courseLook, usePreferences } from '../lib/preferencesStore';
import ClassProgress from '../components/timetable/ClassProgress';

/**
 * My Courses: every course of the student's section this session (enrolled automatically from the curriculum).
 * Each course opens its own page with every detail; lectures and assignments start once a teacher is assigned.
 */
export default function StudentCoursesPage() {
  const { user } = useAuth();
  const { hash } = useLocation();
  const { preferences } = usePreferences();
  const [dash, setDash] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user?._id) return undefined;
    let alive = true;
    studentDashboard(user._id, { fresh: true }).then((d) => alive && setDash(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [user?._id]);

  // Old links (#offeringId) scroll to that course.
  useEffect(() => {
    if (!dash || !hash) return;
    document.getElementById(`course-${hash.slice(1)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [dash, hash]);

  const courses = dash?.courses || [];
  const p = dash?.profile || {};
  const credits = courses.reduce((n, c) => n + (Number(c.creditHours) || 0), 0);
  const waiting = courses.filter((c) => !c.courseId).length;

  return (
    <StudentDashLayout
      title="My Courses"
      subtitle={p.program ? `${p.program}${p.section ? ` · Section ${p.section}` : ''}${p.currentSemester ? ` · Semester ${p.currentSemester}` : ''}${p.semester ? ` · ${p.semester}` : ''}` : 'The courses of your class section this session.'}
    >
      {error && <p className="tdash-card text-red-700 text-sm">{error}</p>}
      {!dash && !error && <p className="tdash-card tdash-muted text-sm">Loading your courses…</p>}
      {dash && (
        <>
          <div className="stu-courses-stats">
            <div className="tdash-card"><span>Courses</span><strong>{courses.length}</strong></div>
            <div className="tdash-card"><span>Credit hours</span><strong>{credits}</strong></div>
            <div className="tdash-card"><span>Teacher assigned</span><strong>{courses.length - waiting}/{courses.length}</strong></div>
          </div>

          {courses.length === 0 ? (
            <div className="tdash-card text-center py-10">
              <BookOpen className="w-8 h-8 mx-auto text-[#0d8f84] mb-2" aria-hidden="true" />
              <p className="font-bold text-[#1e2f4d]">No courses yet</p>
              <p className="tdash-muted text-sm">Your courses appear here once the office places you in a class section.</p>
            </div>
          ) : (
            <div className="stu-courses-grid">
              {courses.map((c) => ({ ...c, look: courseLook(preferences, c.offeringId, c.title) })).map((c) => (
                <article
                  key={c.offeringId || c.courseId}
                  id={`course-${c.offeringId || c.courseId}`}
                  className={`tdash-card stu-course ${c.look.color ? `pc-${c.look.color}` : ''} ${hash === `#${c.offeringId}` ? 'is-target' : ''}`}
                >
                  <div className="stu-course-top">
                    {c.code && <span className="stu-course-code">{c.code}</span>}
                    {c.creditHours != null && <span className="tdash-muted text-xs font-bold">{c.creditHours} credit hour{c.creditHours === 1 ? '' : 's'}</span>}
                  </div>
                  <h2 className="stu-course-title">
                    <Link to={c.offeringId ? `/student/courses/${c.offeringId}` : `/courses/${c.courseId}`} className="stu-course-link">{c.look.name}</Link>
                  </h2>
                  {c.look.renamed && <p className="tdash-muted text-xs">{c.title}</p>}
                  {c.combined && <span className="mrg-badge" title={`Taught together with ${c.combined.label}`}><Combine className="w-3 h-3" aria-hidden="true" /> Combined · {c.combined.label}</span>}
                  <p className="tdash-muted text-sm flex items-center gap-1">
                    <UserRound className="w-3.5 h-3.5" aria-hidden="true" /> {c.teacher ? c.teacher.name : 'Teacher not assigned yet'}
                  </p>
                  {c.offeringId && (c.slot ? (
                    <p className="stu-course-when">
                      <span><CalendarClock className="w-3.5 h-3.5" aria-hidden="true" /> {DAYS[c.slot.day]} · {c.slot.time}</span>
                      {c.slot.room && <span className="sdash-room"><DoorOpen className="w-3.5 h-3.5" aria-hidden="true" /> Room {c.slot.room}</span>}
                    </p>
                  ) : <p className="tdash-muted text-xs">Class time and room not published yet</p>)}
                  {c.slot && <ClassProgress summary={c.progress} />}
                  {c.scheduleNote && <p className="tdash-muted text-xs">{c.scheduleNote}</p>}
                  <div className="stu-course-actions">
                    <Link to={c.offeringId ? `/student/courses/${c.offeringId}` : `/courses/${c.courseId}`} className="tdash-btn-primary">Open course</Link>
                    {!c.courseId && (
                      <span className="stu-course-wait"><Clock3 className="w-3.5 h-3.5" aria-hidden="true" /> Lectures &amp; assignments start when a teacher is assigned</span>
                    )}
                    {c.onlineClassUrl && (
                      <a href={c.onlineClassUrl} target="_blank" rel="noopener noreferrer" className="tdash-pill green inline-flex items-center gap-1">
                        <Video className="w-3.5 h-3.5" aria-hidden="true" /> Online class
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </StudentDashLayout>
  );
}
