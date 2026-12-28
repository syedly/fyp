import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  Mail,
  MoreHorizontal,
  Plus,
  Search,
  Star,
  Users,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import TeacherDashLayout, { MiniCalendar, useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'S';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function letterGrade(score) {
  if (score == null) return null;
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  return 'D/F';
}

function riskStatus(row) {
  const att = row.attendancePercent;
  const avg = row.averageScore;
  // Official classes: the same early-warning level as the At-Risk Students tab.
  if (row.risk?.level === 'High') return 'high';
  if (row.risk?.level === 'Watch') return 'attention';
  if (row.risk) return avg != null && avg >= 85 && (att == null || att >= 85) ? 'top' : 'ok';
  // No measured attendance/grades yet — treat as on track, not at risk.
  if (att == null && avg == null) return 'ok';
  if (avg != null && avg >= 85 && (att == null || att >= 85)) return 'top';
  if ((att != null && att < 75) || (avg != null && avg < 55)) return 'high';
  if ((att != null && att < 85) || (avg != null && avg < 70)) return 'attention';
  return 'ok';
}

function statusMeta(status) {
  if (status === 'top') return { label: 'Top Performer', className: 'is-top' };
  if (status === 'high') return { label: 'High Risk', className: 'is-high' };
  if (status === 'attention') return { label: 'Needs Attention', className: 'is-attention' };
  return { label: 'On Track', className: 'is-ok' };
}

function attTone(pct) {
  if (pct == null) return 'muted';
  if (pct >= 90) return 'good';
  if (pct >= 75) return 'mid';
  return 'bad';
}

function PerformanceDonut({ top, average, risk }) {
  const total = Math.max(1, top + average + risk);
  const t = (top / total) * 100;
  const a = (average / total) * 100;
  const r = (risk / total) * 100;
  return (
    <div className="tstud-donut-wrap">
      <div
        className="tstud-donut"
        style={{
          background: `conic-gradient(#0d8f84 0 ${t}%, #f59e0b ${t}% ${t + a}%, #ef4444 ${t + a}% 100%)`,
        }}
        role="img"
        aria-label="Student performance breakdown"
      >
        <span>{top + average + risk}</span>
      </div>
      <ul>
        <li><i className="top" /> Top <strong>{Math.round(t)}%</strong></li>
        <li><i className="avg" /> Average <strong>{Math.round(a)}%</strong></li>
        <li><i className="risk" /> At Risk <strong>{Math.round(r)}%</strong></li>
      </ul>
    </div>
  );
}

function exportCsv(rows) {
  const header = ['Name', 'Roll Number', 'Email', 'Course', 'Attendance %', 'Class Average %', 'Status'];
  const lines = rows.map((r) => {
    const status = statusMeta(r.status).label;
    return [
      r.name,
      r.rollNumber || '',
      r.email,
      r.courseTitle,
      r.attendancePercent ?? '',
      r.averageScore ?? '',
      status,
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
  });
  const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `feham-roster-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function TeacherStudentsDashboard() {
  const { courses, loading, error } = useTeacherCourses();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [courseFilter, setCourseFilter] = useState('all');
  const [levelFilter, setLevelFilter] = useState('all');
  const [tab, setTab] = useState('all');
  const [tableQuery, setTableQuery] = useState('');
  const [attFilter, setAttFilter] = useState('all');
  const [selected, setSelected] = useState(() => new Set());
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const [showAdd, setShowAdd] = useState(false);
  const [addCourseId, setAddCourseId] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [addOk, setAddOk] = useState('');
  const [menuId, setMenuId] = useState(null);

  useEffect(() => {
    if (!courses.length) {
      setRows([]);
      return undefined;
    }
    let alive = true;
    setBusy(true);
    Promise.all(
      courses.map(async (c) => {
        try {
          const data = await apiJSON(`/courses/${c._id}/roster`);
          return (data.students || []).map((s) => {
            const row = {
              ...s,
              averageScore: s.courseAverage ?? s.averageScore,
              courseTitle: c.title,
              courseId: c._id,
            };
            row.status = riskStatus(row);
            return row;
          });
        } catch {
          return [];
        }
      }),
    )
      .then((lists) => {
        if (alive) setRows(lists.flat());
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [courses, reloadKey]);

  useEffect(() => {
    if (courses[0] && !addCourseId) setAddCourseId(courses[0]._id);
  }, [courses, addCourseId]);

  useEffect(() => setPage(1), [courseFilter, levelFilter, tab, tableQuery, attFilter, perPage]);

  const metrics = useMemo(() => {
    const uniqueIds = new Set(rows.map((r) => String(r._id)));
    const att = rows.map((r) => r.attendancePercent).filter((v) => v != null);
    const scores = rows.map((r) => r.averageScore).filter((v) => v != null);
    const avgAtt = att.length ? Math.round((att.reduce((n, v) => n + v, 0) / att.length) * 10) / 10 : null;
    const avgGrade = scores.length ? Math.round((scores.reduce((n, v) => n + v, 0) / scores.length) * 10) / 10 : null;
    const risk = rows.filter((r) => r.status === 'high').length;
    return {
      total: uniqueIds.size || rows.length,
      avgAtt,
      avgGrade,
      gradeLetter: letterGrade(avgGrade),
      risk,
    };
  }, [rows]);

  const courseTabs = useMemo(
    () => courses.map((c) => ({
      key: c._id,
      label: c.title,
      count: rows.filter((r) => r.courseId === c._id).length,
    })),
    [courses, rows],
  );

  const filtered = useMemo(() => {
    let list = rows;
    if (courseFilter !== 'all') list = list.filter((r) => r.courseId === courseFilter);
    if (levelFilter === 'top') list = list.filter((r) => r.status === 'top');
    if (levelFilter === 'risk') list = list.filter((r) => r.status === 'high' || r.status === 'attention');
    if (levelFilter === 'ok') list = list.filter((r) => r.status === 'ok');

    if (tab === 'risk') list = list.filter((r) => r.status === 'high' || r.status === 'attention');
    else if (tab === 'top') list = list.filter((r) => r.status === 'top');
    else if (tab !== 'all') list = list.filter((r) => r.courseId === tab);

    if (attFilter === 'high') list = list.filter((r) => (r.attendancePercent ?? -1) >= 90);
    if (attFilter === 'mid') list = list.filter((r) => {
      const v = r.attendancePercent;
      return v != null && v >= 75 && v < 90;
    });
    if (attFilter === 'low') list = list.filter((r) => (r.attendancePercent ?? 101) < 75);

    const q = tableQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((r) =>
        String(r.name || '').toLowerCase().includes(q)
        || String(r.email || '').toLowerCase().includes(q)
        || String(r.courseTitle || '').toLowerCase().includes(q)
        || String(r.rollNumber || '').toLowerCase().includes(q));
    }
    return list;
  }, [rows, courseFilter, levelFilter, tab, attFilter, tableQuery]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / perPage));
  const pageSafe = Math.min(page, pageCount);
  const pageRows = filtered.slice((pageSafe - 1) * perPage, pageSafe * perPage);

  const allPageSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(`${r.courseId}-${r._id}`));

  function toggleAllPage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pageRows.forEach((r) => next.delete(`${r.courseId}-${r._id}`));
      } else {
        pageRows.forEach((r) => next.add(`${r.courseId}-${r._id}`));
      }
      return next;
    });
  }

  function toggleOne(key) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function sendAnnouncement() {
    const emails = rows
      .filter((r) => selected.has(`${r.courseId}-${r._id}`))
      .map((r) => r.email)
      .filter(Boolean);
    const unique = [...new Set(emails)];
    if (!unique.length) {
      window.alert('Select one or more students first.');
      return;
    }
    window.location.href = `mailto:${encodeURIComponent(unique.join(','))}?subject=${encodeURIComponent('Feham class announcement')}`;
  }

  async function addStudent(e) {
    e.preventDefault();
    setAddError('');
    setAddOk('');
    if (!addCourseId) {
      setAddError('Choose a course');
      return;
    }
    setAdding(true);
    try {
      const res = await apiJSON(`/courses/${addCourseId}/enroll-student`, {
        method: 'POST',
        body: JSON.stringify({ email: addEmail.trim() }),
      });
      setAddOk(res.alreadyEnrolled ? 'Student was already enrolled.' : 'Student enrolled successfully.');
      setAddEmail('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      setAddError(err.message || 'Could not enroll student');
    } finally {
      setAdding(false);
    }
  }

  const breakdown = useMemo(() => {
    const top = filtered.filter((r) => r.status === 'top').length;
    const risk = filtered.filter((r) => r.status === 'high' || r.status === 'attention').length;
    const average = Math.max(0, filtered.length - top - risk);
    return { top, average, risk };
  }, [filtered]);

  const activities = useMemo(() => {
    const list = [];
    rows
      .filter((r) => r.status === 'high' || r.status === 'attention')
      .slice(0, 3)
      .forEach((r) => {
        list.push({
          id: `risk-${r.courseId}-${r._id}`,
          name: r.name,
          detail: r.risk?.reasons?.length
            ? `${r.risk.reasons[0]} in ${r.courseTitle}`
            : r.attendancePercent != null && r.attendancePercent < 75
              ? `attendance below 75% in ${r.courseTitle}`
              : `needs attention in ${r.courseTitle}`,
          tone: 'risk',
        });
      });
    rows
      .filter((r) => r.status === 'top')
      .slice(0, 2)
      .forEach((r) => {
        list.push({
          id: `top-${r.courseId}-${r._id}`,
          name: r.name,
          detail: `top performer · ${r.averageScore}% in ${r.courseTitle}`,
          tone: 'top',
        });
      });
    rows
      .filter((r) => (r.gradedQuizzes || 0) > 0)
      .slice(0, 2)
      .forEach((r) => {
        list.push({
          id: `quiz-${r.courseId}-${r._id}`,
          name: r.name,
          detail: `${r.gradedQuizzes} graded quiz${r.gradedQuizzes === 1 ? '' : 'zes'} · ${r.courseTitle}`,
          tone: 'ok',
        });
      });
    return list.slice(0, 5);
  }, [rows]);

  const riskCount = rows.filter((r) => r.status === 'high' || r.status === 'attention').length;
  const topCount = rows.filter((r) => r.status === 'top').length;

  const rightPanel = (
    <>
      <MiniCalendar />
      <section className="tdash-card">
        <div className="tdash-card-head">
          <h3>Student Performance Breakdown</h3>
        </div>
        <PerformanceDonut top={breakdown.top} average={breakdown.average} risk={breakdown.risk} />
      </section>
      <section className="tdash-card">
        <div className="tdash-card-head">
          <h3>Recent Student Activities</h3>
        </div>
        {activities.length === 0 ? (
          <p className="tdash-muted text-sm">No recent activity signals yet.</p>
        ) : (
          <ul className="tstud-activity">
            {activities.map((a) => (
              <li key={a.id}>
                <span className={`tstud-activity-av tone-${a.tone}`}>{initials(a.name)}</span>
                <div>
                  <p><strong>{a.name}</strong> {a.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );

  function openAdd() {
    setShowAdd(true);
    setAddError('');
    setAddOk('');
  }

  return (
    <TeacherDashLayout
      courses={courses}
      rightPanel={rightPanel}
      bodyClassName="is-students"
      headerActions={(
        <button type="button" className="tdash-btn-top" onClick={openAdd}>
          <Plus className="w-4 h-4" /> Add Student
        </button>
      )}
    >
      <div className="tstud">
        <div className="tcourse-crumbs">
          <Link to="/dashboard">Dashboard</Link>
          <span>/</span>
          <span>Students & Roster</span>
        </div>

        <div className="tstud-head">
          <div className="tstud-head-copy">
            <h1 className="tdash-page-title">Students & Roster</h1>
            <p className="tdash-lead">
              Review every enrolled learner, spot risk early, and act on attendance and grades in one place.
            </p>
          </div>
          <div className="tstud-head-actions">
            <label className="tstud-select">
              <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} aria-label="Filter courses">
                <option value="all">All Courses</option>
                {courses.map((c) => (
                  <option key={c._id} value={c._id}>{c.title}</option>
                ))}
              </select>
            </label>
            <label className="tstud-select">
              <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} aria-label="Performance level">
                <option value="all">All Performance Levels</option>
                <option value="top">Top performers</option>
                <option value="ok">On track</option>
                <option value="risk">At risk</option>
              </select>
            </label>
            <button type="button" className="tdash-btn-ghost" onClick={() => exportCsv(filtered)} disabled={!filtered.length}>
              <Download className="w-4 h-4" /> Export CSV/Excel
            </button>
            <button type="button" className="tdash-btn-primary" onClick={openAdd}>
              <Plus className="w-4 h-4" /> Add New Student
            </button>
          </div>
        </div>

        {showAdd && (
          <form className="tdash-create-bar tstud-add" onSubmit={addStudent}>
            <label className="tstud-select">
              <select value={addCourseId} onChange={(e) => setAddCourseId(e.target.value)} required aria-label="Course">
                {courses.map((c) => (
                  <option key={c._id} value={c._id}>{c.title}</option>
                ))}
              </select>
            </label>
            <input
              className="feham-field flex-1"
              type="email"
              required
              placeholder="Student email (must already have a Feham account)"
              value={addEmail}
              onChange={(e) => setAddEmail(e.target.value)}
            />
            <button type="submit" className="tdash-btn-primary" disabled={adding || !courses.length}>
              {adding ? 'Adding…' : 'Enrol'}
            </button>
            <button type="button" className="tdash-btn-ghost" onClick={() => setShowAdd(false)}>Cancel</button>
            {addError && <p className="tstud-form-msg is-err">{addError}</p>}
            {addOk && <p className="tstud-form-msg is-ok">{addOk}</p>}
          </form>
        )}

        <section className="tstud-metrics" aria-label="Roster metrics">
          <article>
            <div className="tstud-metric-icon"><Users className="w-4 h-4" /></div>
            <div className="tstud-metric-body">
              <p className="label">Total Students</p>
              <p className="value">{metrics.total} <em>Enrolled</em></p>
              <p className="hint">{rows.length === 1 ? '1 seat across your courses' : `${rows.length} seats across your courses`}</p>
            </div>
          </article>
          <article>
            <div className="tstud-metric-icon"><ClipboardList className="w-4 h-4" /></div>
            <div className="tstud-metric-body">
              <p className="label">Class Attendance Avg</p>
              <p className="value">{metrics.avgAtt == null ? '—' : `${metrics.avgAtt}%`}</p>
              <p className="hint">
                {metrics.avgAtt == null ? 'No sessions yet' : (
                  metrics.avgAtt < 75 ? <span className="tstud-pill is-attention">Below 75%</span> : <span className="tstud-pill is-ok">On Track</span>
                )}
              </p>
            </div>
          </article>
          <article>
            <div className="tstud-metric-icon"><BarChart3 className="w-4 h-4" /></div>
            <div className="tstud-metric-body">
              <p className="label">Class Grade Avg</p>
              <p className="value">{metrics.avgGrade == null ? '—' : `${metrics.avgGrade}%`}</p>
              <p className="hint">
                {metrics.gradeLetter ? `${metrics.gradeLetter} average across courses` : 'No graded work yet'}
              </p>
            </div>
          </article>
          <article>
            <div className="tstud-metric-icon is-warn"><AlertTriangle className="w-4 h-4" /></div>
            <div className="tstud-metric-body">
              <p className="label">Risk Alerts</p>
              <p className="value">{metrics.risk} <em>{metrics.risk === 1 ? 'Student High Risk' : 'Students High Risk'}</em></p>
              <p className="hint">
                {metrics.risk > 0 ? (
                  <span className="tstud-pill is-attention">Requires attention</span>
                ) : 'No high-risk students'}
              </p>
            </div>
          </article>
        </section>

        <nav className="tstud-tabs" aria-label="Student groups">
          <button type="button" className={`tstud-tab ${tab === 'all' ? 'is-active' : ''}`} onClick={() => setTab('all')}>
            All Students <span>({rows.length})</span>
          </button>
          {courseTabs.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`tstud-tab ${tab === c.key ? 'is-active' : ''}`}
              onClick={() => setTab(c.key)}
              title={c.label}
            >
              <em>{c.label}</em> <span>({c.count})</span>
            </button>
          ))}
          <button type="button" className={`tstud-tab ${tab === 'risk' ? 'is-active' : ''}`} onClick={() => setTab('risk')}>
            At Risk <span>({riskCount})</span>
          </button>
          <button type="button" className={`tstud-tab ${tab === 'top' ? 'is-active' : ''}`} onClick={() => setTab('top')}>
            Top Performers <span>({topCount})</span>
          </button>
        </nav>

        {error && <ErrorState message={error} />}

        <section className="tstud-table-card">
          <div className="tstud-table-toolbar">
            <label className="tstud-search">
              <Search className="w-4 h-4" />
              <input
                value={tableQuery}
                onChange={(e) => setTableQuery(e.target.value)}
                placeholder="Search within table"
                aria-label="Search within table"
              />
            </label>
            <div className="tstud-toolbar-actions">
              <button
                type="button"
                className="tdash-btn-ghost"
                disabled={!selected.size}
                onClick={() => exportCsv(rows.filter((r) => selected.has(`${r.courseId}-${r._id}`)))}
              >
                Bulk Actions
              </button>
              <label className="tstud-select">
                <select value={attFilter} onChange={(e) => setAttFilter(e.target.value)} aria-label="Filter by attendance">
                  <option value="all">Filter by Attendance</option>
                  <option value="high">90%+</option>
                  <option value="mid">75–89%</option>
                  <option value="low">Below 75%</option>
                </select>
              </label>
              <button type="button" className="tdash-btn-ghost" onClick={sendAnnouncement}>
                <Mail className="w-4 h-4" /> Send Announcement
              </button>
            </div>
          </div>

          {loading || busy ? (
            <LoadingState text="Loading roster…" />
          ) : courses.length === 0 ? (
            <EmptyState title="No courses yet">Create a class first, then enrol students.</EmptyState>
          ) : filtered.length === 0 ? (
            <EmptyState title="No students match">Try another filter or enrol a student by email.</EmptyState>
          ) : (
            <>
              <div className="tstud-table-wrap">
                <table className="tstud-table">
                  <thead>
                    <tr>
                      <th className="tstud-check">
                        <input type="checkbox" checked={allPageSelected} onChange={toggleAllPage} aria-label="Select all on page" />
                      </th>
                      <th>Student</th>
                      <th>Roll Number</th>
                      <th>Email</th>
                      <th>Enrolled Course</th>
                      <th>Attendance</th>
                      <th>Class Average</th>
                      <th>Status / Risk</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r) => {
                      const key = `${r.courseId}-${r._id}`;
                      const status = statusMeta(r.status);
                      const lg = letterGrade(r.averageScore);
                      const tone = attTone(r.attendancePercent);
                      return (
                        <tr key={key}>
                          <td className="tstud-check">
                            <input
                              type="checkbox"
                              checked={selected.has(key)}
                              onChange={() => toggleOne(key)}
                              aria-label={`Select ${r.name}`}
                            />
                          </td>
                          <td>
                            <div className="tstud-person">
                              <span className="tstud-av" aria-hidden="true">{initials(r.name)}</span>
                              <div>
                                <strong>{r.name}</strong>
                                <em>Student</em>
                              </div>
                            </div>
                          </td>
                          <td className="tstud-mono">{r.rollNumber || '—'}</td>
                          <td className="tstud-email">{r.email}</td>
                          <td>
                            <div className="tstud-course-cell">
                              <Link to={`/courses/${r.courseId}`} className="tstud-course-link">{r.courseTitle}</Link>
                              <span>Active roster</span>
                            </div>
                          </td>
                          <td>
                            <div className={`tstud-att tone-${tone}`}>
                              <span>{r.attendancePercent == null ? '—' : `${r.attendancePercent}%`}</span>
                              <i><b style={{ width: `${Math.max(0, Math.min(100, r.attendancePercent || 0))}%` }} /></i>
                            </div>
                          </td>
                          <td>
                            <strong className="tstud-avg">
                              {r.averageScore == null ? '—' : `${r.averageScore}%`}
                              {lg ? <em>({lg})</em> : null}
                            </strong>
                          </td>
                          <td>
                            <span className={`tstud-status ${status.className}`} title={r.risk?.reasons?.join('. ') || undefined}>
                              {r.status === 'top' && <Star className="w-3 h-3" />}
                              {status.label}
                            </span>
                          </td>
                          <td>
                            <div className="tstud-actions">
                              <Link to={`/gradebook/${r.courseId}`} className="tdash-icon-btn sm" title="View in gradebook" aria-label="View in gradebook">
                                <Eye className="w-4 h-4" />
                              </Link>
                              <a
                                href={`mailto:${encodeURIComponent(r.email)}`}
                                className="tdash-icon-btn sm"
                                title="Message"
                                aria-label={`Email ${r.name}`}
                              >
                                <Mail className="w-4 h-4" />
                              </a>
                              <div className="tstud-more">
                                <button
                                  type="button"
                                  className="tdash-icon-btn sm"
                                  aria-label="More actions"
                                  onClick={() => setMenuId(menuId === key ? null : key)}
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                                {menuId === key && (
                                  <div className="tstud-menu">
                                    <Link to={`/courses/${r.courseId}?tab=roster`} onClick={() => setMenuId(null)}>Open roster</Link>
                                    <Link to={`/courses/${r.courseId}/attendance`} onClick={() => setMenuId(null)}>Attendance</Link>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="tstud-pager">
                <p>
                  Showing {(pageSafe - 1) * perPage + 1}-{Math.min(pageSafe * perPage, filtered.length)} of {filtered.length} students
                </p>
                <div className="tstud-pager-controls">
                  <button type="button" className="tdash-icon-btn sm" disabled={pageSafe <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span>{pageSafe} / {pageCount}</span>
                  <button type="button" className="tdash-icon-btn sm" disabled={pageSafe >= pageCount} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <label className="tstud-select compact">
                    <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} aria-label="Rows per page">
                      <option value={5}>5 per page</option>
                      <option value={10}>10 per page</option>
                      <option value={20}>20 per page</option>
                    </select>
                  </label>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </TeacherDashLayout>
  );
}
