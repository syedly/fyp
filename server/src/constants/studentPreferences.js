/**
 * What a student can choose in the portal's Settings. Shared by the model, the routes and services/notify.
 */

/** Notification groups a student may switch off, with the notification types each one covers. */
const NOTIFICATION_GROUPS = [
  { key: 'announcements', label: 'Announcements', hint: 'University, department and course announcements', types: ['announcement', 'course-announcement'] },
  { key: 'messages', label: 'Messages', hint: 'New messages from teachers and offices', types: ['message'] },
  { key: 'timetable', label: 'Timetable changes', hint: 'Published timetables, room changes and makeup classes', types: ['timetable', 'makeup', 'merged-class'] },
  { key: 'attendance', label: 'Attendance', hint: 'When your attendance is corrected', types: ['attendance'] },
  { key: 'discussions', label: 'Course discussions', hint: 'New topics and replies in course forums', types: ['forum'] },
  { key: 'calendar', label: 'University calendar', hint: 'New or changed calendar events', types: ['calendar'] },
];
/** Always delivered: a student cannot switch these off. */
const ALWAYS_ON = ['Exam schedules and improvement results', 'Academic warnings and standing', 'Decisions on your applications'];
const GROUP_OF_TYPE = Object.fromEntries(NOTIFICATION_GROUPS.flatMap((g) => g.types.map((type) => [type, g.key])));

/** Dashboard sections a student may hide. */
const DASHBOARD_WIDGETS = [
  { key: 'courses', label: 'My courses' },
  { key: 'timetable', label: 'Weekly timetable' },
  { key: 'attendance', label: 'Attendance by course' },
  { key: 'exams', label: 'Upcoming exams' },
  { key: 'assignments', label: 'Assignments to submit' },
  { key: 'results', label: 'Results & GPA' },
  { key: 'applications', label: 'Applications' },
  { key: 'announcements', label: 'Announcements' },
  { key: 'calendar', label: 'Academic calendar' },
  { key: 'streak', label: 'Learning streak' },
  { key: 'shortcuts', label: 'Student shortcuts' },
];

const COURSE_COLORS = ['teal', 'navy', 'blue', 'violet', 'rose', 'amber', 'green', 'slate'];
const TEXT_SIZES = ['normal', 'large', 'larger'];
const CONTRASTS = ['normal', 'high'];
const MOTIONS = ['normal', 'reduced'];
const TIMETABLE_VIEWS = ['sheet', 'week', 'upcoming'];

module.exports = { NOTIFICATION_GROUPS, ALWAYS_ON, GROUP_OF_TYPE, DASHBOARD_WIDGETS, COURSE_COLORS, TEXT_SIZES, CONTRASTS, MOTIONS, TIMETABLE_VIEWS };
