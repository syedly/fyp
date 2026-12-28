const DEFAULT_ENABLED_SKILLS = ['create_quiz', 'get_my_learning_data', 'student_report'];
// Skills added after accounts already existed: on for everyone in their audience unless the user turns them off.
const LATER_DEFAULT_SKILLS = ['student_report'];

const CUSTOM_SKILL_ACTIONS = [
  'none',
  'create_quiz',
  'get_my_learning_data',
  'build_study_plan',
  'create_lesson_plan',
];

const BUILT_IN_SKILLS = [
  {
    id: 'create_quiz',
    name: 'Quiz Builder',
    description: 'Create a quiz from a topic or course material, with a chosen question count and difficulty.',
    category: 'Teaching & assessment',
    audience: ['Teacher', 'Student'],
  },
  {
    id: 'get_my_learning_data',
    name: 'My EduPulse Data',
    description: 'Answer questions about you and your account using your live data: courses, quizzes, calendar, notifications, announcements, deadlines, timetable, exams and results, attendance, schedules, Workspace, and what the assistant remembers.',
    category: 'Personal learning',
    audience: ['Teacher', 'Student', 'Admin'],
  },
  {
    id: 'build_study_plan',
    name: 'Study Plan Builder',
    description: 'Turn a subject, deadline, and available study time into a practical day-by-day plan.',
    category: 'Study support',
    audience: ['Student'],
  },
  {
    id: 'create_lesson_plan',
    name: 'Lesson Plan Maker',
    description: 'Draft a structured classroom lesson from a topic, grade level, and lesson duration.',
    category: 'Teaching & assessment',
    audience: ['Teacher'],
  },
  {
    id: 'student_report',
    name: 'Student Report',
    description: 'Make a full, downloadable PDF progress report of any student from live data: profile, quiz results and trend, courses and grades, attendance, assignments and exams, activity, and strengths and concerns.',
    category: 'Administration',
    audience: ['Admin'],
  },
];

const BUILT_IN_SKILL_IDS = BUILT_IN_SKILLS.map((skill) => skill.id);

module.exports = {
  BUILT_IN_SKILLS,
  BUILT_IN_SKILL_IDS,
  CUSTOM_SKILL_ACTIONS,
  DEFAULT_ENABLED_SKILLS,
  LATER_DEFAULT_SKILLS,
};
