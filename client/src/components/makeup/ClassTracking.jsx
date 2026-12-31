/** Every course of the term: regular classes completed out of 14, cancelled, pending and makeups. The office cancels a class here. */
import { useCallback, useState } from 'react';
import { DataTable, EmptyState, ErrorState, Field, Modal, Pager } from '../admin/AcademicUI';
import ClassPlan from '../timetable/ClassPlan';
import ClassProgress from '../timetable/ClassProgress';
import UserAvatar from '../UserAvatar';
import { usePagedList } from '../../hooks/useCrudList';
import { useAuth } from '../../context/AuthContext';
import * as tt from '../../lib/timetableStore';
import { ClassFilters, useClassFilters } from './MissedFilters';

export default function ClassTracking({ flash }) {
  const state = useClassFilters();
  const { filters } = state;
  const [open, setOpen] = useState(null);
  const { items, loading, error, load, pager } = usePagedList(useCallback((page) => tt.progress({ ...filters, ...page }), [filters]));
  return (
    <>
      <ClassFilters state={state} placeholder="Course, teacher or section…" />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rowKey="offeringId"
        rows={items}
        filtered={state.filtered}
        empty={<EmptyState title="No courses in this term">Course offerings of the running terms appear here.</EmptyState>}
        columns={[
          { key: 'course', label: 'Course', render: (r) => <><strong>{r.course.code}</strong> {r.course.title}<div className="text-xs tdash-muted">{[r.section || r.program, r.term, r.combined && `Combined: ${r.combined}`].filter(Boolean).join(' · ')}</div></> },
          { key: 'teacher', label: 'Teacher', render: (r) => (r.teacher ? <span className="with-av"><UserAvatar id={r.teacher._id} name={r.teacher.name} />{r.teacher.name}</span> : <span className="tdash-muted">Not assigned</span>) },
          { key: 'slot', label: 'Weekly class', render: (r) => (r.slot ? <>{r.slot.dayName}<div className="text-xs tdash-muted">{r.slot.time}{r.slot.room && ` · room ${r.slot.room}`}{!r.slot.published && ' · draft'}</div></> : <span className="tdash-muted">Not on the timetable</span>) },
          { key: 'progress', label: 'Regular classes', render: (r) => (r.slot ? <ClassProgress summary={r.summary} compact /> : <span className="tdash-muted">0 of {r.summary.total}</span>) },
          { key: 'next', label: 'Next class', render: (r) => (r.next ? <span className="whitespace-nowrap">{tt.fmtDate(r.next.date)}<span className="block text-xs tdash-muted">class {r.next.number}</span></span> : '—') },
          { key: 'a', label: '', render: (r) => r.slot && <button type="button" className="afac-view" onClick={() => setOpen(r)}>All classes</button> },
        ]}
      />
      <Pager {...pager} />
      {open && <PlanModal row={open} flash={flash} onClose={() => setOpen(null)} onChanged={load} />}
    </>
  );
}

function PlanModal({ row, flash, onClose, onChanged }) {
  const { can } = useAuth();
  const [version, setVersion] = useState(0);
  const [picked, setPicked] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const canCancel = can('admin.makeup.schedule', 'admin.timetable.manage') && row.slot?.published;
  async function cancel(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await tt.cancelClass({ offeringId: row.offeringId, date: picked.date, reason: reason.trim() });
      flash(`Class ${picked.number} cancelled; teacher and students notified. It now waits for a makeup class`);
      setPicked(null); setReason(''); setVersion(version + 1);
      onChanged();
    } catch (err) { flash(err.message, 'error'); } finally { setBusy(false); }
  }
  return (
    <Modal title={`${row.course.code} ${row.course.title}`} subtitle={[row.section, row.teacher?.name, row.term].filter(Boolean).join(' · ')} onClose={onClose} wide>
      <ClassPlan
        offeringId={row.offeringId}
        version={version}
        action={canCancel ? (c) => c.state === 'Scheduled' && (picked?.number === c.number ? (
          <form className="cplan-cancel" onSubmit={cancel}>
            <Field label="Why is this class cancelled?" required><input className="feham-field" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} placeholder="e.g. Teacher on leave" required autoFocus /></Field>
            <button type="submit" className="tdash-btn-primary" disabled={busy}>{busy ? 'Cancelling…' : 'Cancel this class'}</button>
            <button type="button" className="tdash-btn-ghost" onClick={() => setPicked(null)}>Keep it</button>
          </form>
        ) : <button type="button" className="cplan-act" onClick={() => { setPicked(c); setReason(''); }} aria-label={`Cancel class ${c.number}`}>Cancel class</button>) : undefined}
      />
    </Modal>
  );
}
