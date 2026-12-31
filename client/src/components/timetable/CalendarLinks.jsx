import { useEffect, useState } from 'react';
import { Calendar, Check, Copy, ExternalLink, Loader2, Mail, Smartphone } from 'lucide-react';
import { friendlyError } from '../../lib/api';
import * as tt from '../../lib/timetableStore';
import { Modal } from '../admin/AcademicUI';

/** "Add to calendar": opens the student's calendar app with the whole timetable. The app keeps it up to date itself. */
export default function CalendarLinks({ onClose }) {
  const [link, setLink] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { tt.myCalendarLink().then(setLink).catch((e) => setErr(friendlyError(e))); }, []);

  async function copy() {
    setErr('');
    try { await navigator.clipboard.writeText(link.url); setNote('Link copied'); } catch { setErr('The browser did not allow copying. Select the link and copy it.'); }
  }
  async function renew() {
    if (!window.confirm('Make a new link? Calendars that use the old link stop updating.')) return;
    setBusy(true); setErr(''); setNote('');
    try { setLink(await tt.myCalendarLink(true)); setNote('New link ready. Add it to your calendar again.'); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  async function file() {
    setBusy(true); setErr('');
    try { await tt.downloadMyCalendar(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  return (
    <Modal title="Add to calendar" subtitle="Your classes, makeup classes and exams. Changes to the timetable reach your calendar by themselves." onClose={onClose}>
      <div className="cal-links">
        {err && <p className="afac-modal-error" role="alert">{err}</p>}
        {!link ? !err && <p className="tdash-muted text-sm" role="status"><Loader2 className="w-4 h-4 animate-spin inline" aria-hidden="true" /> Loading…</p> : (
          <>
            {!link.reachable && <p className="text-sm text-[#92400e]">Google and Outlook cannot reach this test copy of Feham. Use the live website for them.</p>}
            <a className="cal-link" href={link.google} target="_blank" rel="noopener noreferrer"><Calendar aria-hidden="true" /><span><strong>Google Calendar</strong><small>Opens Google. Choose “Add”.</small></span><ExternalLink aria-hidden="true" /></a>
            <a className="cal-link" href={link.app}><Smartphone aria-hidden="true" /><span><strong>iPhone, iPad or Mac</strong><small>Opens the Calendar app. Choose “Subscribe”.</small></span><ExternalLink aria-hidden="true" /></a>
            <a className="cal-link" href={link.outlook} target="_blank" rel="noopener noreferrer"><Mail aria-hidden="true" /><span><strong>Outlook.com</strong><small>Opens Outlook. Choose “Import”.</small></span><ExternalLink aria-hidden="true" /></a>
            <label className="cal-url"><span>Link for any other calendar app</span>
              <span className="cal-url-row"><input readOnly value={link.url} onFocus={(e) => e.target.select()} /><button type="button" className="tdash-btn-ghost" onClick={copy}>{note === 'Link copied' ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />} Copy</button></span>
            </label>
            <p className="text-xs text-[#0d8f84] font-semibold" role="status">{note}</p>
            <p className="tdash-muted text-xs">Anybody with this link can see your timetable, so keep it private. <button type="button" className="cal-text-btn" disabled={busy} onClick={renew}>Make a new link</button> · <button type="button" className="cal-text-btn" disabled={busy} onClick={file}>Download as a file</button></p>
          </>
        )}
      </div>
    </Modal>
  );
}
