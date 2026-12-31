import { DAY_NAMES, clock } from '../../lib/timetableStore';

/** Coloured status pill for makeup requests/sessions. */
export function MakeupBadge({ children = 'MAKEUP CLASS' }) {
  return <span className="tt-badge tt-badge-makeup">{children}</span>;
}

export function StatusTag({ status }) {
  const tone = {
    Pending: 'amber', 'Under Review': 'blue', Approved: 'teal', Scheduled: 'teal', Completed: 'green', Rejected: 'red', Cancelled: 'gray',
    'Not Started': 'gray', 'In Progress': 'amber', Present: 'green', Late: 'amber', Absent: 'red', 'Approved Leave': 'blue',
    Holiday: 'red', 'Makeup Required': 'amber', 'Makeup Scheduled': 'blue', 'Makeup Completed': 'green', Today: 'teal', 'Not marked': 'amber',
  }[status] || 'gray';
  return <span className={`tt-tag tt-${tone}`}>{status}</span>;
}

/** Syllabus completion bar with "15 of 20 topics". */
export function ProgressBar({ stats }) {
  if (!stats) return null;
  return (
    <div className="tt-progress" title={`${stats.completed} of ${stats.total} topics completed`}>
      <div className="tt-progress-track"><div className="tt-progress-fill" style={{ width: `${stats.percent || 0}%` }} /></div>
      <span className="text-xs whitespace-nowrap">{stats.total ? `${stats.percent}% · ${stats.completed}/${stats.total}` : 'No syllabus'}</span>
    </div>
  );
}

/**
 * Weekly timetable: one column per day, classes in time order. `items` are regular classes ({ day, startMin, endMin })
 * and optionally makeup sessions of the shown week ({ kind: 'makeup', day, ... }).
 */
export default function WeekGrid({ items = [], days = [1, 2, 3, 4, 5, 6], onItem, emptyText = 'No classes', highlightDay = null }) {
  return (
    <div className="tt-week" style={{ '--tt-cols': days.length }}>
      {days.map((d) => {
        const list = items.filter((x) => x.day === d).sort((a, b) => a.startMin - b.startMin);
        return (
          <div key={d} className={`tt-day ${highlightDay === d ? 'is-today' : ''}`}>
            <div className="tt-day-head">{DAY_NAMES[d]}</div>
            {list.length === 0 && <p className="tt-empty">{emptyText}</p>}
            {list.map((x) => (
              <button
                key={`${x.kind || 'regular'}-${x._id}-${x.date || ''}`}
                type="button"
                className={`tt-class ${x.kind === 'makeup' ? 'is-makeup' : ''} ${x.status === 'Cancelled' ? 'is-cancelled' : ''} ${x.published === false ? 'is-draft' : ''} ${x.color ? `pc-${x.color}` : ''}`}
                onClick={onItem ? () => onItem(x) : undefined}
                disabled={!onItem}
              >
                <span className="tt-time">{x.time || `${clock(x.startMin)}–${clock(x.endMin)}`}</span>
                <strong className="tt-course">{x.course?.code || ''} {x.course?.title || ''}</strong>
                <span className="tt-meta">
                  {x.room?.roomNumber ? `Room ${x.room.roomNumber}` : ''}{x.teacher?.name ? ` · ${x.teacher.name}` : ''}{x.sections?.length ? ` · ${x.sections.join(' + ')}` : ''}
                </span>
                {x.kind === 'makeup' && <MakeupBadge>{x.date ? `MAKEUP · ${x.date}` : 'MAKEUP CLASS'}</MakeupBadge>}
                {x.room?.status === 'Inactive' && <span className="tt-tag tt-red">Room inactive — reassign</span>}
                {x.published === false && <span className="tt-tag tt-draft">Draft · not published yet</span>}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
