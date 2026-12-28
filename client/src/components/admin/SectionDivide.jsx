/**
 * Divide a section in two, join one back into another, or rename one (server: services/sectionSplit).
 * A cohort starts as one section ("BSCS Sem 1") with every course; dividing it, and naming the parts, is the
 * office's decision.
 */
import { useEffect, useMemo, useState } from 'react';
import { Scissors, Combine, ArrowRight, Users, Pencil, Wand2 } from 'lucide-react';
import { Modal, ErrorState } from './AcademicUI';
import { LoadingState } from '../ui';
import * as api from '../../lib/academicStore';
import '../../timetable-sheet.css';

/** "BSCS Sem 1": the name of a program semester's single section. */
export const defaultSectionName = (code, semNo) => (code ? `${code} Sem ${Number(semNo) || 1}` : '');

/** Divides `section` ({ _id, name }): names both parts, picks how many students move and in which order, then whether teachers are copied. */
export function DivideSectionModal({ section, canAllocate, onClose, onDone }) {
  const [order, setOrder] = useState('roll');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const [keepTeachers, setKeepTeachers] = useState(!!canAllocate);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [keepName, setKeepName] = useState(section.name);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    let live = true;
    setError('');
    api.sectionSplitPreview(section._id, order)
      .then((d) => { if (live) { setData(d); setCount((c) => c || d.suggested); } })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [section._id, order]);

  const split = useMemo(() => {
    if (!data) return null;
    const n = Math.min(Math.max(1, Number(count) || 1), Math.max(1, data.students - 1));
    return { stay: data.roster.slice(0, data.students - n), move: data.roster.slice(data.students - n), n };
  }, [data, count]);

  async function divide() {
    setSaving(true);
    setError('');
    try {
      const r = await api.splitSection(section._id, { moveCount: split.n, order, keepTeachers: keepTeachers && !!canAllocate, keepName: keepName.trim(), newName: newName.trim() });
      setResult(r);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  const keepLabel = keepName.trim() || section.name;
  const newLabel = newName.trim() || 'New section';
  const sameName = !!newName.trim() && newName.trim().toLowerCase() === keepLabel.toLowerCase();
  const range = (list) => (list.length ? `${list[0].rollNumber || list[0].name} … ${list[list.length - 1].rollNumber || list[list.length - 1].name}` : '—');

  if (result) {
    return (
      <Modal title={`${result.section.name} divided`} subtitle={`${result.section.name}: ${result.section.students} students · ${result.newSection.name}: ${result.newSection.students} students`} onClose={() => onDone(result)}>
        <div className="sdv-done">
          <p><strong>{result.newSection.name}</strong> was created with its own copy of all {result.courses} course(s); {result.enrollmentsMoved} enrollment(s) moved with the students.</p>
          {result.kept.length > 0 && <p className="text-sm mt-2">Same teacher kept on {result.kept.length} course(s).</p>}
          {result.unassigned.length > 0 && (
            <>
              <p className="text-sm mt-2 text-amber-800">Without a teacher ({result.unassigned.length}): assign them on the timetable sheet.</p>
              <ul className="sdv-list">{result.unassigned.map((u) => <li key={u.offeringId}><strong>{u.code}</strong> {u.title} — {u.reason}</li>)}</ul>
            </>
          )}
          <p className="text-sm mt-3 tdash-muted">The new section's classes have no slot yet: run <strong>Auto-generate</strong>, check, then <strong>Publish</strong>.</p>
          <div className="mt-4 text-right"><button type="button" className="tdash-btn-primary" onClick={() => onDone(result)}>Done</button></div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Divide ${section.name} into two sections`} subtitle="Some students move to a new section, which gets its own copy of every course. Nothing is deleted." onClose={onClose} wide>
      {error && <ErrorState message={error} />}
      {!data && !error && <LoadingState />}
      {data && split && (
        <div className="sdv">
          {data.students < 2 ? (
            <p className="text-sm">{data.section.name} has {data.students} student(s): there is nothing to divide yet.</p>
          ) : (
            <>
              <div className="sdv-names">
                <label className="sdv-field">
                  <span>Name of the part that stays</span>
                  <input className="feham-field" value={keepName} maxLength={60} onChange={(e) => setKeepName(e.target.value)} placeholder={section.name} />
                </label>
                <ArrowRight className="sdv-arrow" size={18} aria-hidden="true" />
                <label className="sdv-field">
                  <span>Name of the new section <em>*</em></span>
                  <input className="feham-field" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} placeholder={`e.g. ${data.suggestedNames?.newName || `${section.name} B`}`} autoFocus />
                </label>
                {data.suggestedNames && (
                  <button type="button" className="sdv-suggest" onClick={() => { setKeepName(data.suggestedNames.keepName); setNewName(data.suggestedNames.newName); }} title="Fill in both names">
                    <Wand2 size={13} /> {data.suggestedNames.keepName} + {data.suggestedNames.newName}
                  </button>
                )}
                {sameName && <small className="sdv-warn">Give the two parts different names.</small>}
              </div>
              <div className="sdv-controls">
                <label className="sdv-field">
                  <span>Students moving to <strong>{newLabel}</strong></span>
                  <div className="sdv-count">
                    <input type="range" min="1" max={data.students - 1} value={split.n} onChange={(e) => setCount(Number(e.target.value))} aria-label="Students moving" />
                    <input type="number" className="feham-field" min="1" max={data.students - 1} value={split.n} onChange={(e) => setCount(Number(e.target.value))} />
                    <button type="button" className="tdash-btn-ghost" onClick={() => setCount(data.suggested)}>Half</button>
                  </div>
                </label>
                <fieldset className="sdv-field">
                  <legend>Who moves</legend>
                  <label><input type="radio" name="sdv-order" checked={order === 'roll'} onChange={() => setOrder('roll')} /> Second half by roll number</label>
                  <label><input type="radio" name="sdv-order" checked={order === 'name'} onChange={() => setOrder('name')} /> Second half by name (A–Z)</label>
                </fieldset>
                <fieldset className="sdv-field">
                  <legend>Teachers of {newLabel}</legend>
                  <label className={canAllocate ? '' : 'is-off'}><input type="radio" name="sdv-teach" checked={keepTeachers && !!canAllocate} disabled={!canAllocate} onChange={() => setKeepTeachers(true)} /> Same teachers as {keepLabel}</label>
                  <label><input type="radio" name="sdv-teach" checked={!keepTeachers || !canAllocate} onChange={() => setKeepTeachers(false)} /> No teacher yet (I will assign)</label>
                  {!canAllocate && <small className="tdash-muted">Copying teachers needs the allocation right.</small>}
                </fieldset>
              </div>

              <div className="sdv-split">
                <div className="sdv-col">
                  <h4><Users size={14} /> {keepLabel} <span>{split.stay.length} students</span></h4>
                  <p className="sdv-range">{range(split.stay)}</p>
                  <ol>{split.stay.map((s) => <li key={s._id}><span>{s.rollNumber}</span>{s.name}</li>)}</ol>
                </div>
                <ArrowRight className="sdv-arrow" size={22} aria-hidden="true" />
                <div className="sdv-col is-new">
                  <h4><Users size={14} /> {newLabel} <span>{split.move.length} students</span></h4>
                  <p className="sdv-range">{range(split.move)}</p>
                  <ol start={split.stay.length + 1}>{split.move.map((s) => <li key={s._id}><span>{s.rollNumber}</span>{s.name}</li>)}</ol>
                </div>
              </div>

              <p className="text-xs tdash-muted mt-3">
                {newLabel} gets {data.courses.length} course(s): {data.courses.map((c) => c.code).join(', ') || 'none yet'}.
                {' '}Moved students keep their roll numbers; their enrollments move to the new section's courses. You can still move one student at a time from their record.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button>
                <button type="button" className="tdash-btn-primary" onClick={divide} disabled={saving || !newName.trim() || sameName} title={newName.trim() ? '' : 'Name the new section first'}><Scissors size={15} /> {saving ? 'Dividing…' : `Divide: ${split.stay.length} + ${split.move.length}`}</button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * Joins `section` into one of `others` (same program semester): its students move, shared courses are taught once.
 * suggestedName: the name offered for the section that stays when it becomes the only one again ("BSCS Sem 1").
 */
export function JoinSectionModal({ section, others, suggestedName = '', onClose, onDone }) {
  const [into, setInto] = useState(others[0]?._id || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const target = others.find((s) => s._id === into);
  const alone = others.length === 1; // after joining, this program semester has one section again
  const [name, setName] = useState(alone && suggestedName ? suggestedName : (others[0]?.name || ''));
  const [touched, setTouched] = useState(false);

  async function join() {
    setSaving(true);
    setError('');
    try { onDone(await api.joinSection(section._id, into, name.trim() && name.trim() !== target?.name ? name.trim() : undefined)); } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  return (
    <Modal title={`Join ${section.name} into another section`} subtitle="Makes one section again." onClose={onClose}>
      {error && <ErrorState message={error} />}
      <label className="sdv-field">
        <span>Join into</span>
        <select className="feham-field" value={into} onChange={(e) => { setInto(e.target.value); if (!touched && !alone) setName(others.find((s) => s._id === e.target.value)?.name || ''); }}>
          {others.map((s) => <option key={s._id} value={s._id}>{s.name}{s.students != null ? ` · ${s.students} students` : ''}</option>)}
        </select>
      </label>
      <label className="sdv-field mt-3">
        <span>Name of the joined section</span>
        <input className="feham-field" value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setTouched(true); }} placeholder={target?.name || ''} />
        {alone && suggestedName && name !== suggestedName && (
          <button type="button" className="sdv-suggest" onClick={() => setName(suggestedName)}><Wand2 size={13} /> {suggestedName}</button>
        )}
      </label>
      {target && (
        <ul className="sdv-list mt-3">
          <li>All {section.students ?? ''} students of <strong>{section.name}</strong> move to <strong>{name.trim() || target.name}</strong>{section.students != null && target.students != null ? ` (${section.students + target.students} together)` : ''}.</li>
          <li>A course both sections take is taught once, by {target.name}'s teacher. {section.name}'s copy is closed; its lectures, quizzes and marks are kept as history.</li>
          <li>{section.name}'s timetable slots are removed and {section.name} itself is removed.</li>
        </ul>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="tdash-btn-primary" onClick={join} disabled={saving || !into}><Combine size={15} /> {saving ? 'Joining…' : `Join into ${name.trim() || target?.name || ''}`}</button>
      </div>
    </Modal>
  );
}

/** Renames a section (any name the office likes; unique within its program and term). */
export function RenameSectionModal({ section, suggestedName = '', onClose, onDone }) {
  const [name, setName] = useState(section.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const r = await api.updateSection(section._id, { name: name.trim() });
      onDone({ from: section.name, to: r.item?.name || name.trim() });
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  return (
    <Modal title={`Rename ${section.name}`} subtitle="Students, courses and the timetable keep working; only the name changes." onClose={onClose}>
      {error && <ErrorState message={error} />}
      <form onSubmit={save}>
        <label className="sdv-field">
          <span>Section name</span>
          <input className="feham-field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required autoFocus />
          {suggestedName && name !== suggestedName && (
            <button type="button" className="sdv-suggest" onClick={() => setName(suggestedName)}><Wand2 size={13} /> {suggestedName}</button>
          )}
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="tdash-btn-primary" disabled={saving || !name.trim() || name.trim() === section.name}><Pencil size={14} /> {saving ? 'Saving…' : 'Rename'}</button>
        </div>
      </form>
    </Modal>
  );
}
