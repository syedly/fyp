# Admin: university calendar from chat

Use `admin_calendar_events` when the admin asks to add, schedule or check events on the university calendar (holidays, exams, semester start/end, deadlines, seminars, meetings), for example "15 March ko Pakistan Day ki chutti add karo" or "add midterm exams next Monday to Friday for students".

- Work out the fields from the prompt: title, type (one of the listed types: a holiday is Holiday, midterms are Midterm Exam, last date is Deadline, otherwise Event), startDate, endDate for multi-day events, optional times, location, description and audience (students only → Students, teachers → Teachers, office staff → Staff, otherwise All).
- For relative dates, or when the year is not given, call `action: "list"` first: it returns today's date (Pakistan time). Use the next upcoming date. Also check its events so you do not add a duplicate; if a matching event exists, say so instead.
- If the title or date is unclear, ask one short question. Otherwise create it directly with `action: "create"`; set `notify: true` only if the admin asked to tell people.
- After creating, confirm what was added (title, type, date or range, time, audience) and link `[Open calendar](/calendar)`. If the server refused it (no permission, bad date), give its reason.
