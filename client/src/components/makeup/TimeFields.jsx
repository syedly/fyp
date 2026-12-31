import { useEffect, useState } from 'react';
import * as tt from '../../lib/timetableStore';

/** Slot definitions of both shifts, loaded once per dialog. */
export function useShifts() {
  const [shifts, setShifts] = useState(null);
  useEffect(() => { tt.slots().then((d) => setShifts(d.shifts)).catch(() => {}); }, []);
  return shifts;
}

/** Why a date, time or room cannot be used: one line per clash. */
export function Conflicts({ list }) {
  if (!list?.length) return null;
  return <ul className="tt-problems">{list.map((c, i) => <li key={i}>{c.message}</li>)}</ul>;
}

/** The whole slots of one date, or "Own time" with a start and an end chosen by the admin (the server checks the room). */
export function SlotSelect({ shifts, shift, date, start, end, onChange }) {
  const list = tt.slotsOn(shifts, shift, date);
  const slot = list.find((s) => tt.toHHMM(s.start) === start && tt.toHHMM(s.end) === end);
  const [own, setOwn] = useState(false);
  const custom = own || (!!start && !!list.length && !slot);
  return (
    <>
    <select className="feham-field" value={custom ? 'OWN' : slot?.key || ''} aria-label="Time slot" required onChange={(e) => { const s = list.find((x) => x.key === e.target.value); setOwn(!s); if (s) onChange({ start: tt.toHHMM(s.start), end: tt.toHHMM(s.end) }); }}>
      <option value="" disabled>Choose a slot</option>
      {list.map((s) => <option key={s.key} value={s.key}>{s.time}</option>)}
      <option value="OWN">Own time…</option>
    </select>
    {custom && (
      <span className="flex gap-2 mt-1">
        <input type="time" className="feham-field" aria-label="Starts at" min="08:00" max="20:00" value={start} onChange={(e) => onChange({ start: e.target.value, end })} required />
        <input type="time" className="feham-field" aria-label="Ends at" min="09:00" max="21:00" value={end} onChange={(e) => onChange({ start, end: e.target.value })} required />
      </span>
    )}
    </>
  );
}
