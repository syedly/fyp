/**
 * One-time move of the old System Settings event list (SystemSetting.academicCalendar) into the University Calendar
 * (CalendarEvent), so every dashboard reads events from one place. Runs on start-up after the database connects.
 * Safe to run again: it stops once `academicCalendarImportedAt` is set, and skips an event that already exists with
 * the same title and start date. The old field is left as it is (nothing is deleted).
 */
const SystemSetting = require('../models/SystemSetting');
const CalendarEvent = require('../models/CalendarEvent');

// Old settings types -> calendar types.
const TYPE_OF = { Semester: 'Semester Start', Holiday: 'Holiday', Event: 'Event', Deadline: 'Deadline' };
const typeOf = (e) => (e.type === 'Exam' ? (/final/i.test(e.title) ? 'Final Exam' : 'Midterm Exam') : TYPE_OF[e.type] || 'Event');
const dayUTC = (d) => { const x = new Date(d); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate())); };

async function importSettingsCalendar() {
  const settings = await SystemSetting.findOne({ key: 'global' }).select('academicCalendar academicCalendarImportedAt').lean();
  if (!settings || settings.academicCalendarImportedAt) return 0;
  let created = 0;
  for (const e of settings.academicCalendar || []) {
    if (!e.title || !e.startDate) continue;
    const startDate = dayUTC(e.startDate);
    const endDate = e.endDate && new Date(e.endDate) >= startDate ? dayUTC(e.endDate) : startDate;
    const exists = await CalendarEvent.exists({ title: e.title.slice(0, 150), startDate });
    if (exists) continue;
    await CalendarEvent.create({ title: e.title.slice(0, 150), type: typeOf(e), startDate, endDate, audience: 'All' });
    created += 1;
  }
  await SystemSetting.updateOne({ key: 'global' }, { $set: { academicCalendarImportedAt: new Date() } });
  if (created) console.log(`Calendar: moved ${created} event(s) from System Settings to the University Calendar.`);
  return created;
}

module.exports = { importSettingsCalendar };
