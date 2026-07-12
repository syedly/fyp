# 02 — Database Schemas (Mongoose)

All models live in `server/src/models/`. One file per model. All `_id` references use Mongoose `ObjectId` with a `ref` to the target collection so `.populate()` works.

## User

```js
// models/User.js
{
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },          // bcrypt, never store plaintext
  role: { type: String, enum: ['Student', 'Teacher'], required: true },
  purchasedBooks: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
  enrolledCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],     // Student
  teachingCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],     // Teacher
  refreshTokenHash: { type: String, default: null },        // hashed, for refresh-token rotation/revocation
  streak: { type: Number, default: 0 },                     // for leaderboard
  totalStudyMinutes: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
}
```

## Course

```js
// models/Course.js
{
  title: { type: String, required: true },
  description: String,
  teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  enrolledStudents: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  lectures: [{ type: Schema.Types.ObjectId, ref: 'Lecture' }],
  createdAt: { type: Date, default: Date.now },
}
```

## Lecture

```js
// models/Lecture.js
{
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  title: { type: String, required: true },
  type: { type: String, enum: ['video', 'richtext', 'file', 'youtube'], required: true },
  contentUrl: String,         // for video/file/youtube
  richTextBody: String,       // for richtext type
  order: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
}
```

## Attendance

```js
// models/Attendance.js
{
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  date: { type: Date, required: true },
  sessionCode: { type: String, required: true },   // 4-digit, time-sensitive
  sessionOpenedAt: { type: Date, required: true },
  sessionExpiresAt: { type: Date, required: true }, // server enforces window, not just client
  geoFence: {                                        // optional
    enabled: { type: Boolean, default: false },
    centerLat: Number,
    centerLng: Number,
    radiusMeters: Number,
  },
  presentStudents: [{
    studentId: { type: Schema.Types.ObjectId, ref: 'User' },
    checkedInAt: Date,
  }],
}
```

## Quiz

```js
// models/Quiz.js
{
  title: { type: String, required: true },
  accessCode: { type: String, unique: true, sparse: true, index: true }, // 6-digit, teacher-led only
  creatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  creatorRole: { type: String, enum: ['Student', 'Teacher'], required: true },
  mode: { type: String, enum: ['teacher-led', 'peer-to-peer'], required: true },
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null }, // null for peer-to-peer
  sourceType: { type: String, enum: ['pdf', 'url', 'youtube', 'prompt', 'manual'], required: true },
  questions: [{
    questionText: { type: String, required: true },
    options: { type: [String], required: true },        // exactly 4 entries
    correctOptionIndex: { type: Number, required: true }, // 0-3
    explanation: String,
  }],
  sharedWithEmails: [String],   // peer-to-peer only
  isLive: { type: Boolean, default: false },             // for WebSocket live monitor
  createdAt: { type: Date, default: Date.now },
}
```

## QuizSubmission

```js
// models/QuizSubmission.js
{
  quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  answers: [{ questionIndex: Number, selectedOptionIndex: Number }],
  score: { type: Number, required: true },          // computed server-side, never trust client
  flaggedForCheating: { type: Boolean, default: false },
  blurEventCount: { type: Number, default: 0 },
  submittedAt: { type: Date, default: Date.now },
  autoSubmitted: { type: Boolean, default: false },  // true if blur threshold triggered auto-submit
}
```

## GradebookEntry

```js
// models/GradebookEntry.js
{
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
  score: { type: Number, required: true },
  source: { type: String, enum: ['auto', 'manual-override'], default: 'auto' },
  overriddenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  updatedAt: { type: Date, default: Date.now },
}
```

Important: when a `QuizSubmission` is scored, the system writes/updates a `GradebookEntry` with `source: 'auto'`. If a teacher manually edits a grade, set `source: 'manual-override'` and `overriddenBy`. Auto-sync logic must check `source` before overwriting — never silently replace a `manual-override` entry with a fresh auto-score.

## Product (marketplace)

```js
// models/Product.js
{
  title: { type: String, required: true },
  type: { type: String, enum: ['textbook', 'digital-guide', 'course-access'], required: true },
  description: String,
  priceCents: { type: Number, required: true },
  currency: { type: String, default: 'usd' },
  courseAccessGranted: { type: Schema.Types.ObjectId, ref: 'Course', default: null }, // if type is course-access
  createdAt: { type: Date, default: Date.now },
}
```

## PurchaseLedger

```js
// models/PurchaseLedger.js
{
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  stripeCheckoutSessionId: { type: String, required: true, unique: true }, // idempotency key
  stripePaymentIntentId: String,
  amountPaidCents: Number,
  status: { type: String, enum: ['pending', 'completed', 'failed'], default: 'pending' },
  createdAt: { type: Date, default: Date.now },
}
```

## LeaderboardEntry (or compute on the fly — see note)

```js
// models/LeaderboardEntry.js   — optional materialized view, recomputed periodically
{
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  totalScore: { type: Number, default: 0 },
  streak: { type: Number, default: 0 },
  studyMinutes: { type: Number, default: 0 },
  rank: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now },
}
```

Note: leaderboard data can either be a materialized collection updated on every quiz submission, or computed live with an aggregation pipeline over `QuizSubmission` + `User`. Start with live aggregation (`User.totalStudyMinutes`, `User.streak`, and a `$group`/`$sort` over `QuizSubmission.score`) — only introduce the materialized `LeaderboardEntry` collection if the aggregation becomes a measured performance problem.

## Indexes to create explicitly

- `User.email` — unique
- `Quiz.accessCode` — unique, sparse (only teacher-led quizzes have one)
- `Attendance` — compound index on `{ courseId: 1, date: 1 }`
- `PurchaseLedger.stripeCheckoutSessionId` — unique (idempotency on webhook replays)
- `QuizSubmission` — compound index on `{ quizId: 1, studentId: 1 }`, unique (one submission per student per quiz)
