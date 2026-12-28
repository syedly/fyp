const DEFAULT_ENABLED_SKILLS = ['create_quiz', 'get_my_learning_data'];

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
    audience: ['Teacher', 'Student'],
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
];

const BUILT_IN_SKILL_IDS = BUILT_IN_SKILLS.map((skill) => skill.id);

module.exports = {
  BUILT_IN_SKILLS,
  BUILT_IN_SKILL_IDS,
  CUSTOM_SKILL_ACTIONS,
  DEFAULT_ENABLED_SKILLS,
};
