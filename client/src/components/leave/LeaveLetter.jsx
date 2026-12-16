/**
 * A4 preview of a leave application letter (spec v2 Phase 11). Mirrors the PDF the server produces: logo and
 * university at the top, date, letter, the student's details, supporting documents and the office box.
 * The page is laid out at A4 size (595 × 842 pt) and scaled to fit its container.
 */
import { useEffect, useRef, useState } from 'react';

const PAGE_W = 595;
export const fmtLetterDate = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '…');
export const longDate = (iso) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const daysBetween = (a, b) => (a && b ? Math.round((new Date(b) - new Date(a)) / 86400000) + 1 : 0);
const STATUS = { Submitted: 'PENDING', InReview: 'UNDER REVIEW', Approved: 'APPROVED', Rejected: 'REJECTED', Withdrawn: 'WITHDRAWN', Draft: 'DRAFT' };

export default function LeaveLetter({ university, student, date, subject, body, leaveType, reason, fromDate, toDate, files = [], status = 'Draft', applicationNo, remarks }) {
  const wrap = useRef(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setScale(Math.min(1.25, el.clientWidth / PAGE_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const days = daysBetween(fromDate, toDate);
  const rows = [
    ['Student name', student?.name], ['Registration No.', student?.registrationNo], ['Program', student?.program], ['Department', student?.department],
    ['Semester', student?.semester], ['Section', student?.section], ['Leave type', leaveType], ['Reason', reason],
    ['From', fmtLetterDate(fromDate)], ['To', fmtLetterDate(toDate)], ['Total days', days > 0 ? days : '—'],
  ];
  return (
    <div ref={wrap} className="leave-a4-wrap" style={{ height: 842 * scale }}>
      <article className="leave-a4" style={{ transform: `scale(${scale})` }} aria-label="Leave application preview">
        <header className="leave-a4-head">
          <img src="/feham-logo.png" alt="" className="leave-a4-logo" />
          <div className="leave-a4-uni">
            <strong>{university?.name || 'Feham University'}</strong>
            <span className="leave-a4-office">Office of Student Affairs</span>
            {university?.address && <span className="leave-a4-addr">{university.address}</span>}
          </div>
          <div className="leave-a4-no">
            <span>Application No.</span>
            <strong>{applicationNo || 'Assigned on submit'}</strong>
            <em className={`leave-a4-stamp is-${status}`}>{STATUS[status] || status}</em>
          </div>
        </header>
        <h2 className="leave-a4-title">LEAVE APPLICATION</h2>
        <p className="leave-a4-date">Date: {date ? longDate(date) : ''}</p>
        <p className="leave-a4-to">To,<br />The Head,<br />Office of Student Affairs,<br />{university?.name || 'Feham University'}.</p>
        <p className="leave-a4-subject">Subject: {subject}</p>
        <p>Respected Sir / Madam,</p>
        {String(body || '').split(/\n\s*\n/).map((para, i) => <p key={i} className="leave-a4-para">{para}</p>)}
        <p className="leave-a4-close">Yours obediently,</p>
        <p className="leave-a4-sign"><strong>{student?.name}</strong><span>{[student?.registrationNo, student?.program].filter(Boolean).join(' · ')}</span></p>
        <dl className="leave-a4-details">
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
        </dl>
        <p className="leave-a4-files"><strong>Supporting documents</strong><br />{files.length ? files.map((f, i) => <span key={i}>{i + 1}. {f}<br /></span>) : 'None attached.'}</p>
        <div className="leave-a4-office-box">
          <span>FOR OFFICE USE ONLY</span>
          <strong className={`is-${status}`}>{STATUS[status] || status}</strong>
          <small>{remarks ? `Remarks: ${remarks}` : status === 'Draft' ? 'Not submitted yet.' : 'Awaiting a decision from the Student Affairs office.'}</small>
        </div>
      </article>
    </div>
  );
}
