// Extra demo data so dashboards, roster, results, gradebook and leaderboard look realistic in a presentation.
// Run `npm run seed` first. Safe to run repeatedly: inserts only what is missing, never overwrites or deletes.
const bcrypt = require('bcryptjs');
const { PASSWORD, summary, upsert, uniqueAccessCode, runSeed } = require('./seedUtils');
const { scoreSubmission } = require('../services/scoring');

const User = require('../models/User');
const Course = require('../models/Course');
const Quiz = require('../models/Quiz');
const QuizSubmission = require('../models/QuizSubmission');
const GradebookEntry = require('../models/GradebookEntry');
const Attendance = require('../models/Attendance');

const DAY = 24 * 60 * 60 * 1000;

// streak/minutes are only set when the student is first created.
const STUDENTS = [
  { n: 3, name: 'Ayesha Khan', streak: 6, minutes: 240 },
  { n: 4, name: 'Bilal Ahmed', streak: 2, minutes: 95 },
  { n: 5, name: 'Fatima Noor', streak: 9, minutes: 310 },
  { n: 6, name: 'Hamza Ali', streak: 1, minutes: 40 },
  { n: 7, name: 'Sara Malik', streak: 4, minutes: 180 },
  { n: 8, name: 'Usman Tariq', streak: 0, minutes: 25 },
].map((s) => ({ ...s, email: `demo.student${s.n}@edupulse.test` }));

// Fixed dates so re-runs find the same sessions and quizzes.
const SESSIONS = [
  { date: new Date('2026-11-24T04:30:00Z'), present: [3, 4, 5, 7, 8, 1, 2], geoFence: { enabled: false } },
  { date: new Date('2026-12-01T04:30:00Z'), present: [3, 5, 6, 7, 1],
    geoFence: { enabled: true, centerLat: 24.8607, centerLng: 67.0011, radiusMeters: 100 } },
];

const QUIZZES = [
  {
    title: 'Number Systems Review',
    endedAt: new Date('2026-11-24T05:10:00Z'),
    questions: [
      { questionText: 'What is the decimal value of binary 1010?', options: ['8', '10', '12', '5'], correctOptionIndex: 1, explanation: '8 + 2 = 10.' },
      { questionText: 'How many different values can one byte hold?', options: ['8', '128', '255', '256'], correctOptionIndex: 3, explanation: '2^8 = 256 values (0–255).' },
      { questionText: 'Which base does hexadecimal use?', options: ['2', '8', '16', '10'], correctOptionIndex: 2, explanation: 'Hex uses digits 0–9 and A–F.' },
      { questionText: 'What is 7 in binary?', options: ['111', '101', '110', '011'], correctOptionIndex: 0, explanation: '4 + 2 + 1 = 7.' },
      { questionText: 'A single binary digit is called a...', options: ['byte', 'nibble', 'bit', 'word'], correctOptionIndex: 2, explanation: 'Bit = binary digit.' },
    ],
    // student number -> how many questions they answer correctly, plus anti-cheat data
    results: { 3: { correct: 5, minutes: 6 }, 4: { correct: 3, minutes: 9 }, 5: { correct: 4, minutes: 7 },
      6: { correct: 2, minutes: 11 }, 7: { correct: 5, minutes: 5, blur: 3, flagged: true }, 8: { correct: 1, minutes: 4 } },
  },
  {
    title: 'Algorithms & Data Structures Basics',
    endedAt: new Date('2026-12-01T05:15:00Z'),
    questions: [
      { questionText: 'Which data structure is Last In, First Out?', options: ['Queue', 'Stack', 'Array', 'Tree'], correctOptionIndex: 1, explanation: 'A stack removes the newest item first.' },
      { questionText: 'Binary search needs the list to be...', options: ['sorted', 'short', 'unique', 'numeric'], correctOptionIndex: 0, explanation: 'It halves a sorted range each step.' },
      { questionText: 'What is the worst-case time of linear search?', options: ['O(1)', 'O(log n)', 'O(n)', 'O(n²)'], correctOptionIndex: 2, explanation: 'It may check every item.' },
      { questionText: 'An algorithm is best described as...', options: ['a programming language', 'a step-by-step procedure', 'a computer part', 'a database'], correctOptionIndex: 1, explanation: 'A finite sequence of well-defined steps.' },
      { questionText: 'Which structure connects nodes with parent/child links?', options: ['Stack', 'Queue', 'Tree', 'Hash table'], correctOptionIndex: 2, explanation: 'Trees are hierarchical.' },
    ],
    results: { 3: { correct: 4, minutes: 8 }, 4: { correct: 4, minutes: 10 }, 5: { correct: 5, minutes: 6 },
      6: { correct: 3, minutes: 12 }, 7: { correct: 3, minutes: 9 }, 8: { correct: 2, minutes: 5, blur: 1 } },
  },
];

// Answers that get exactly `correct` questions right (the rest pick the next option).
const answersFor = (questions, correct) => questions.map((q, i) => ({
  questionIndex: i,
  selectedOptionIndex: i < correct ? q.correctOptionIndex : (q.correctOptionIndex + 1) % q.options.length,
}));

async function seedDemo() {
  const teacher = await User.findOne({ email: 'teacher@edupulse.test' });
  const course = teacher && await Course.findOne({ title: 'Introduction to Computer Science', teacherId: teacher._id });
  const s1 = await User.findOne({ email: 'student1@edupulse.test' });
  const s2 = await User.findOne({ email: 'student2@edupulse.test' });
  if (!course || !s1 || !s2) throw new Error('Run "npm run seed" first: the demo teacher, students and Intro course are missing.');

  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const byNumber = { 1: s1, 2: s2 };
  for (const s of STUDENTS) {
    byNumber[s.n] = await upsert(`Student ${s.email}`, User, { email: s.email }, {
      name: s.name, email: s.email, passwordHash, role: 'Student',
      streak: s.streak, totalStudyMinutes: s.minutes,
      lastActivityDate: s.streak > 0 ? new Date(Date.now() - (s.n % 2) * DAY) : new Date(Date.now() - 5 * DAY),
    });
  }
  const demoIds = STUDENTS.map((s) => byNumber[s.n]._id);
  await Course.updateOne({ _id: course._id }, { $addToSet: { enrolledStudents: { $each: demoIds } } });
  await User.updateMany({ _id: { $in: demoIds } }, { $addToSet: { enrolledCourses: course._id } });

  for (const [i, s] of SESSIONS.entries()) {
    await upsert(`Attendance session ${s.date.toISOString().slice(0, 10)}`, Attendance, { courseId: course._id, date: s.date }, {
      courseId: course._id,
      date: s.date,
      sessionCode: String(4000 + i * 1111),
      sessionOpenedAt: s.date,
      sessionExpiresAt: new Date(s.date.getTime() + 15 * 60 * 1000),
      geoFence: s.geoFence,
      presentStudents: s.present.map((n, k) => ({ studentId: byNumber[n]._id, checkedInAt: new Date(s.date.getTime() + (k + 1) * 47 * 1000) })),
    });
  }

  for (const def of QUIZZES) {
    const exists = await Quiz.exists({ title: def.title, courseId: course._id });
    const quiz = await upsert(`Quiz "${def.title}" (ended)`, Quiz, { title: def.title, courseId: course._id }, {
      title: def.title,
      accessCode: exists ? undefined : await uniqueAccessCode(Quiz),
      creatorId: teacher._id,
      creatorRole: 'Teacher',
      mode: 'teacher-led',
      courseId: course._id,
      sourceType: 'manual',
      questions: def.questions,
      isLive: false,
      endedAt: def.endedAt,
    });
    for (const [n, r] of Object.entries(def.results)) {
      const student = byNumber[n];
      const answers = answersFor(def.questions, r.correct);
      const score = scoreSubmission(quiz, answers);
      const submittedAt = new Date(def.endedAt.getTime() - (20 - r.minutes) * 60 * 1000);
      await upsert(`Submission ${def.title} / ${student.email}`, QuizSubmission, { quizId: quiz._id, studentId: student._id }, {
        quizId: quiz._id, studentId: student._id, answers, score,
        blurEventCount: r.blur || 0, flaggedForCheating: !!r.flagged, autoSubmitted: !!r.flagged, submittedAt,
      });
      await upsert(`Grade ${def.title} / ${student.email}`, GradebookEntry, { quizId: quiz._id, studentId: student._id }, {
        courseId: course._id, studentId: student._id, quizId: quiz._id, score, source: 'auto', updatedAt: submittedAt,
      });
    }
  }

  // One row per kind of item instead of ~40 lines.
  const groups = new Map();
  for (const { item, status } of summary) {
    const kind = item.split(' ')[0]; // Student / Attendance / Quiz / Submission / Grade
    const g = groups.get(kind) || { item: kind, created: 0, 'already existed': 0 };
    g[status] += 1;
    groups.set(kind, g);
  }
  console.table([...groups.values()]);
  console.log(`Demo students: demo.student3@edupulse.test ... demo.student8@edupulse.test (password ${PASSWORD})`);
}

runSeed('seed:demo', seedDemo);
