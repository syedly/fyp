// Demo data for local development. Safe to run repeatedly: it only inserts
// what is missing (matched by email / title) and never overwrites or deletes.
const bcrypt = require('bcryptjs');
const { PASSWORD, summary, upsert, uniqueAccessCode: newAccessCode, runSeed } = require('./seedUtils');

const User = require('../models/User');
const Course = require('../models/Course');
const Lecture = require('../models/Lecture');
const Quiz = require('../models/Quiz');
const Product = require('../models/Product');

const uniqueAccessCode = () => newAccessCode(Quiz);

const QUESTIONS = [
  {
    questionText: 'What does CPU stand for?',
    options: ['Central Processing Unit', 'Computer Personal Unit', 'Central Program Utility', 'Control Processing Unit'],
    correctOptionIndex: 0,
    explanation: 'The CPU (Central Processing Unit) executes program instructions.',
  },
  {
    questionText: 'Which number system do computers use internally?',
    options: ['Decimal', 'Binary', 'Hexadecimal', 'Octal'],
    correctOptionIndex: 1,
    explanation: 'Hardware stores and processes data as bits: 0s and 1s.',
  },
  {
    questionText: 'Which data structure follows First In, First Out (FIFO)?',
    options: ['Stack', 'Tree', 'Queue', 'Graph'],
    correctOptionIndex: 2,
    explanation: 'A queue removes items in the same order they were added.',
  },
  {
    questionText: 'What is the time complexity of binary search on a sorted array?',
    options: ['O(n)', 'O(n log n)', 'O(1)', 'O(log n)'],
    correctOptionIndex: 3,
    explanation: 'Each step halves the remaining search range.',
  },
  {
    questionText: 'Which of these is a high-level programming language?',
    options: ['Python', 'Machine code', 'Assembly', 'Microcode'],
    correctOptionIndex: 0,
    explanation: 'Python is abstracted away from hardware details; the others are low-level.',
  },
];

async function seed() {
  const passwordHash = await bcrypt.hash(PASSWORD, 12); // same cost as authController

  const teacher = await upsert('User teacher@edupulse.test', User, { email: 'teacher@edupulse.test' },
    { name: 'Demo Teacher', email: 'teacher@edupulse.test', passwordHash, role: 'Teacher' });
  const students = [];
  for (const [email, name] of [
    ['student1@edupulse.test', 'Demo Student One'],
    ['student2@edupulse.test', 'Demo Student Two'],
  ]) {
    students.push(await upsert(`User ${email}`, User, { email }, { name, email, passwordHash, role: 'Student' }));
  }
  const studentIds = students.map((s) => s._id);

  const courseTitle = 'Introduction to Computer Science';
  const course = await upsert(`Course "${courseTitle}"`, Course, { title: courseTitle, teacherId: teacher._id }, {
    title: courseTitle,
    description: 'Foundations of computing: hardware, number systems, algorithms and data structures.',
    teacherId: teacher._id,
  });

  const lectureDefs = [
    {
      title: 'Welcome and Course Overview', type: 'richtext', order: 1,
      // plain text: CourseDetail.jsx renders richTextBody with whitespace-pre-wrap, not as HTML
      richTextBody: 'Welcome!\n\nThis course covers how computers work, binary numbers, algorithms and basic data structures.',
    },
    {
      title: 'What Is Computer Science?', type: 'youtube', order: 2,
      contentUrl: 'https://www.youtube.com/watch?v=SzJ46YA_RaA',
    },
    {
      title: 'Lecture Slides: Binary and Data Representation', type: 'file', order: 3,
      contentUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
    },
  ];
  const lectures = [];
  for (const def of lectureDefs) {
    lectures.push(await upsert(`Lecture "${def.title}" (${def.type})`, Lecture,
      { courseId: course._id, title: def.title }, { ...def, courseId: course._id }));
  }

  // Keep both sides of every relationship in sync.
  await Course.updateOne({ _id: course._id }, {
    $addToSet: { enrolledStudents: { $each: studentIds }, lectures: { $each: lectures.map((l) => l._id) } },
  });
  await User.updateMany({ _id: { $in: studentIds } }, { $addToSet: { enrolledCourses: course._id } });
  await User.updateOne({ _id: teacher._id }, { $addToSet: { teachingCourses: course._id } });

  // A second, FREE course (no marketplace product, nobody enrolled) so students can try direct enrolment.
  const freeTitle = 'Web Development Basics';
  const freeCourse = await upsert(`Course "${freeTitle}" (free)`, Course, { title: freeTitle, teacherId: teacher._id }, {
    title: freeTitle,
    description: 'How web pages are built: HTML for structure and CSS for style. Free to join.',
    teacherId: teacher._id,
  });
  const freeLectures = [];
  for (const def of [
    {
      title: 'HTML: The Structure of a Page', type: 'richtext', order: 1,
      richTextBody: 'Every web page is an HTML document.\n\nTags such as <h1>, <p> and <a> describe headings, paragraphs and links. The browser reads them and builds the page.',
    },
    {
      title: 'CSS: Styling the Page', type: 'richtext', order: 2,
      richTextBody: 'CSS controls how HTML looks: colours, fonts, spacing and layout.\n\nA rule has a selector and declarations, for example: p { color: navy; }',
    },
  ]) {
    freeLectures.push(await upsert(`Lecture "${def.title}" (${def.type})`, Lecture,
      { courseId: freeCourse._id, title: def.title }, { ...def, courseId: freeCourse._id }));
  }
  await Course.updateOne({ _id: freeCourse._id }, { $addToSet: { lectures: { $each: freeLectures.map((l) => l._id) } } });
  await User.updateOne({ _id: teacher._id }, { $addToSet: { teachingCourses: freeCourse._id } });

  const quizTitle = 'CS Fundamentals Check';
  const existingQuiz = await Quiz.exists({ title: quizTitle, courseId: course._id });
  const quiz = await upsert(`Quiz "${quizTitle}"`, Quiz, { title: quizTitle, courseId: course._id }, {
    title: quizTitle,
    // only generated when the quiz is new, so a re-run keeps the original code
    accessCode: existingQuiz ? undefined : await uniqueAccessCode(),
    creatorId: teacher._id,
    creatorRole: 'Teacher',
    mode: 'teacher-led',
    courseId: course._id,
    sourceType: 'manual',
    questions: QUESTIONS,
    isLive: false,
  });

  const productDefs = [
    {
      title: 'Computer Science Illustrated (Textbook)', type: 'textbook', priceCents: 2999,
      description: 'A beginner-friendly textbook covering every topic in the intro course.',
      downloadFile: 'cs-illustrated-sample.pdf', // in server/storage/products/ (not publicly served)
    },
    {
      title: 'Binary & Algorithms Study Guide', type: 'digital-guide', priceCents: 999,
      description: 'A downloadable guide with worked examples and practice problems.',
      downloadFile: 'binary-algorithms-guide-sample.pdf',
    },
    {
      title: 'Full Access: Introduction to Computer Science', type: 'course-access', priceCents: 4999,
      description: 'Enrol in the Introduction to Computer Science course.', courseAccessGranted: course._id,
    },
  ];
  for (const def of productDefs) {
    const product = await upsert(`Product "${def.title}" (${def.type})`, Product, { title: def.title }, { ...def, currency: 'usd' });
    // Products seeded before files existed: attach the sample file once, only if none is set (never overwrites).
    if (def.downloadFile) {
      const res = await Product.updateOne({ _id: product._id, downloadFile: null }, { $set: { downloadFile: def.downloadFile } });
      if (res.modifiedCount === 1) summary[summary.length - 1].status += ' (sample file attached)';
    }
  }

  console.table(summary);
  console.log(`Quiz access code: ${quiz.accessCode}`);
  console.log(`Demo login password for all accounts: ${PASSWORD}`);
}

runSeed('seed', seed);
