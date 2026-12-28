import {
  BarChart3, BookOpen, CalendarCheck, FolderOpen, GraduationCap, Inbox, MessageSquare, Settings, Sparkles,
} from 'lucide-react';

/**
 * Student and teacher portals, built like the admin portal: one sidebar link per job, and each job is one hub page
 * whose tabs are the existing screens (?tab=key). A tab: [key, label, path, group?, aiFeature?]. `path` is the
 * screen's own URL: opening it sends the user to the hub tab, so old links and notifications keep working.
 * `also`: other URL prefixes (detail pages) that keep the hub highlighted in the sidebar.
 */
export const PORTAL_HUBS = {
  Student: [
    {
      path: '/student/academics', label: 'Academics', icon: GraduationCap,
      title: 'Academics',
      subtitle: 'Your weekly timetable, attendance in every course, course syllabus, exams and results, and the university calendar.',
      tabs: [
        ['timetable', 'Timetable', '/student/timetable', 'Classes'],
        ['attendance', 'Attendance', '/student/attendance', 'Classes'],
        ['syllabus', 'Course Syllabus', '/student/syllabus', 'Classes'],
        ['exams', 'Exams & Results', '/student/exams', 'Exams'],
        ['calendar', 'University Calendar', '/calendar', 'Exams'],
      ],
    },
    {
      path: '/student/learning', label: 'Learning', icon: Sparkles,
      title: 'Learning',
      subtitle: 'Quizzes from your teachers, live quizzes in class, AI practice quizzes and your marks in each course.',
      also: ['/quiz/'],
      tabs: [
        ['quizzes', 'My Quizzes', '/quizzes'],
        ['join', 'Join Live Quiz', '/quiz/join'],
        ['practice', 'AI Practice Quiz', '/quiz/create', undefined, 'practice'],
        ['grades', 'Course Gradebook', '/grades'],
        ['blog', 'My Blog', '/blog'],
      ],
    },
    {
      path: '/student/progress', label: 'Results & Progress', icon: BarChart3,
      title: 'Results & Progress',
      subtitle: 'Your academic standing and early warnings, progress report, transcript, and a what-if GPA planner.',
      tabs: [
        ['standing', 'Academic Standing', '/student/standing'],
        ['report', 'Progress Report', '/student/reports'],
        ['transcript', 'Transcript & Record', '/student/records'],
        ['gpa', 'GPA Planner', '/student/gpa-planner'],
      ],
    },
    {
      path: '/student/requests', label: 'Requests & Feedback', icon: Inbox,
      title: 'Requests & Feedback',
      subtitle: 'Apply for leave, send applications to the office and rate your courses anonymously.',
      tabs: [
        ['leave', 'Leave Application', '/student/leave'],
        ['applications', 'Applications', '/student/applications'],
        ['feedback', 'Course Feedback', '/student/feedback'],
      ],
    },
    {
      path: '/student/communication', label: 'Communication', icon: MessageSquare,
      title: 'Communication',
      subtitle: 'University and course announcements, and messages with your teachers and the office.',
      tabs: [
        ['announcements', 'Announcements', '/announcements'],
        ['messages', 'Messages', '/messages'],
      ],
    },
    {
      path: '/student/ai-tools', label: 'AI Tools', icon: FolderOpen,
      title: 'AI Tools',
      subtitle: 'Files Feham AI made for you, AI skills, connected apps and scheduled AI tasks.',
      tabs: [
        ['workspace', 'Workspace', '/workspace'],
        ['skills', 'AI Skills', '/skills'],
        ['apps', 'Connected Apps', '/integrations'],
        ['schedules', 'Schedules', '/schedules'],
      ],
    },
    {
      path: '/student/settings', label: 'Settings', icon: Settings,
      title: 'Settings',
      subtitle: 'Your contact details, notifications, dashboard, course names and colours, and how the portal looks.',
      tabs: [
        ['profile', 'Profile & Contact', '/student/settings/profile'],
        ['notifications', 'Notifications', '/student/settings/notifications'],
        ['dashboard', 'Dashboard', '/student/settings/dashboard'],
        ['courses', 'My Courses', '/student/settings/courses'],
        ['display', 'Display', '/student/settings/display'],
        ['security', 'Security', '/student/settings/security'],
      ],
    },
  ],
  Teacher: [
    {
      path: '/teacher/teaching', label: 'Teaching', icon: GraduationCap,
      title: 'Teaching',
      subtitle: 'Your classes and combined classes, students and rosters, students at risk, lesson plans and syllabus progress.',
      also: ['/teacher/merged-classes/'],
      tabs: [
        ['classes', 'My Classes', '/teacher/classes', 'Classes'],
        ['merged', 'Combined Classes', '/teacher/merged-classes', 'Classes'],
        ['students', 'Students & Roster', '/teacher/students', 'Students'],
        ['at-risk', 'At-Risk Students', '/teacher/at-risk', 'Students'],
        ['lessons', 'Lesson Plans', '/teacher/lessons', 'Planning'],
        ['syllabus', 'Course Syllabus', '/teacher/syllabus', 'Planning'],
      ],
    },
    {
      path: '/teacher/schedule', label: 'Attendance & Schedule', icon: CalendarCheck,
      title: 'Attendance & Schedule',
      subtitle: 'Mark attendance, see your official timetable, request makeup classes and check the university calendar.',
      also: ['/teacher/attendance/'],
      tabs: [
        ['attendance', 'Attendance', '/teacher/attendance'],
        ['timetable', 'Timetable', '/teacher/timetable'],
        ['makeup', 'Makeup Requests', '/teacher/makeup'],
        ['calendar', 'University Calendar', '/calendar'],
      ],
    },
    {
      path: '/teacher/assessment', label: 'Assessment & Grading', icon: BookOpen,
      title: 'Assessment & Grading',
      subtitle: 'Build live and AI quizzes, enter exam marks, keep course gradebooks, and read class reports and course feedback.',
      also: ['/quiz/', '/gradebook/'],
      tabs: [
        ['quizzes', 'My Quizzes', '/quizzes', 'Quizzes'],
        ['builder', 'Quiz Builder', '/quiz/create', 'Quizzes'],
        ['exams', 'Exams & Marks', '/teacher/exams', 'Grading'],
        ['gradebook', 'Gradebooks', '/teacher/gradebook', 'Grading'],
        ['class-reports', 'Class Reports', '/teacher/class-reports', 'Insights'],
        ['analytics', 'Teaching Analytics', '/teacher/reports', 'Insights'],
        ['feedback', 'Course Feedback', '/teacher/feedback', 'Insights'],
      ],
    },
    {
      path: '/teacher/communication', label: 'Communication', icon: MessageSquare,
      title: 'Communication',
      subtitle: 'Announcements for your classes and the university, and messages with students and the office.',
      tabs: [
        ['announcements', 'Announcements', '/announcements'],
        ['messages', 'Messages', '/messages'],
      ],
    },
    {
      path: '/teacher/ai-tools', label: 'AI Tools', icon: Sparkles,
      title: 'AI Tools',
      subtitle: 'Your AI teaching assistant, files Feham AI made, AI skills, connected apps and scheduled AI tasks.',
      tabs: [
        ['assistant', 'AI Teaching Assistant', '/teacher/ai'],
        ['workspace', 'Workspace', '/workspace'],
        ['skills', 'AI Skills', '/skills'],
        ['apps', 'Connected Apps', '/integrations'],
        ['schedules', 'Schedules', '/schedules'],
      ],
    },
  ],
};

export const hubsFor = (role) => PORTAL_HUBS[role] || [];

/** The hub and tab that show this screen URL for this role (null if the screen is not a hub tab). */
export function hubTabFor(role, path) {
  for (const hub of hubsFor(role)) {
    const tab = hub.tabs.find((t) => t[2] === path);
    if (tab) return { hub, key: tab[0] };
  }
  return null;
}

/** Every URL prefix that belongs to a hub (its own path, its tabs' paths, and `also`), for sidebar highlighting. */
export const hubPrefixes = (hub) => [hub.path, ...hub.tabs.map((t) => t[2]), ...(hub.also || [])];

/** Tabs this user sees: AI tabs follow the AI features the admin switched on. */
export const visibleTabs = (hub, aiFeats) => hub.tabs.filter((t) => !t[4] || !aiFeats || aiFeats.features.includes(t[4]));
