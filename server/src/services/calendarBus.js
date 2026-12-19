/**
 * Live calendar refresh: every connected dashboard gets 'calendar:changed' and reloads its calendar, so an event the
 * office adds, moves or deletes (or a semester date change) shows up everywhere without a page reload.
 */
function calendarChanged(req, payload = {}) {
  try {
    const io = req?.app?.get('io');
    if (io) io.emit('calendar:changed', { at: Date.now(), ...payload });
  } catch (err) {
    console.error('calendar broadcast failed:', err.message);
  }
}

module.exports = { calendarChanged };
