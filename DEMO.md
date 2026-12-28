# Feham — demo script (about 12–15 minutes)

A step-by-step presentation using the seeded demo accounts. The password is the `SEED_PASSWORD` you set in `server/.env` before seeding.

## Before the demo (10 minutes earlier)

1. In Atlas → *Network Access*, make sure your current IP is allowed.
2. From the repository root: `npm run dev` (server :5000, client :5173, AI engine :8000).
3. Make sure the data is there: `cd server`, then `npm run seed` and `npm run seed:demo` (both are safe to re-run).
4. Open two browser windows side by side:
   - **Window A (normal):** log in as the teacher, `teacher@feham.test`.
   - **Window B (incognito / another profile):** log in as `student1@feham.test`.
5. Have a short PDF or a YouTube link with captions ready (for example `https://www.youtube.com/watch?v=SzJ46YA_RaA`).
6. Optional warm-up: generate one quiz so you know the AI is answering today. If not, see "If something goes wrong".

## 1. Introduction (1 min) — Window A

**Show:** the teacher dashboard.
**Say:** "Feham is a learning platform with three parts: a React app, a Node server with MongoDB, and a separate Python AI engine that uses Google Gemini to turn any material into a quiz. Teachers run courses, attendance and live quizzes; students learn, take quizzes and track their progress."

## 2. AI quiz from a PDF or YouTube (2 min) — Window A

1. Open **Introduction to Computer Science** → **Quizzes** tab → **+ New quiz** (the course is preselected).
2. Choose **AI from YouTube** (or **AI from PDF**), paste the link or pick the file, 5 questions, Medium → **Generate quiz**.

**Say while it runs (the timer counts the seconds):** "The server sends the source to the AI engine. It reads the captions or the PDF text, asks Gemini for structured JSON and checks every question against a schema: exactly four options and one correct answer. If one model is busy, it automatically falls back to the next model in the chain."

3. On the **Manage** page, point at the model badge and the highlighted correct answers with their explanations.

## 3. Go live and students join (2 min) — Windows A and B

1. Window A: **Go live**. A large 6-digit code appears. **Say:** "Students join with this code, and only students enrolled in this course can join."
2. Click **Open live monitor**.
3. Window B (student1): **Join Quiz** → type the code → answer the questions.
4. **Show the anti-cheat:** in Window B, switch to another tab and back **three times**. A warning appears after each switch; on the third, the quiz is submitted automatically.
5. Window A: the monitor shows **Demo Student One** with the score and in **Flagged Students** ("3 tab switches"), with no refresh.

**Say:** "The tab switches are counted in the browser, but the server decides who is flagged, from the submitted count, so a modified browser can't simply hide it."

## 4. End the quiz and see the results (1.5 min) — Window A

1. Click **End quiz** and confirm. **Say:** "Anyone still answering is submitted automatically with what they have."
2. **Manage** → **View results**: submissions, average, flagged count and the table.
3. Open **Results** for **Number Systems Review** (a finished quiz with 6 students): **Sara Malik** is flagged (3 tab switches, auto-submitted).
4. Course → **Gradebook**: change a score (for example 60 → 75) → **Save**. **Say:** "A manual override is never replaced by a later automatic score."

## 5. Attendance with a geofence (2 min) — Windows A and B

1. Window A: course card → **Attendance** → tick **Students must be in the classroom**, radius 100 m → **Open Attendance Window** → allow location. A 4-digit code and a countdown appear.
2. Window B: Dashboard → **Check In** on the course → enter the code → allow location → "Checked in successfully!". Window A's counter goes up live.
3. **Say:** "The check-in only works with the right code, before it expires, and within 100 metres of where the teacher opened it. The code is never sent to the student's browser; they have to hear it in class."
4. Window A: course → **Roster** (attendance % and average per student) and **Attendance** (expand a session to see who checked in).

## 6. Student side: catalogue, demo payment, download (2 min) — Window B

1. Dashboard → **Browse courses**: the free course "Web Development Basics" has **Enrol**; paid courses have **Buy access**.
2. **Marketplace** → **Buy Now** on the textbook. **Say:** "Without Stripe keys, development uses a demo checkout. Paying runs the same code as the real Stripe webhook, so access is granted exactly as it would be in production. Demo payments are switched off in production."
3. **Pay (demo)** → "Purchase Complete!" → **My purchases** → **Download**: the PDF opens. **Say:** "Files are only served to buyers. There is no public link."

## 7. Chatbot that won't give answers (1.5 min) — Window B

1. Join or open any quiz (or any `/quiz/.../take` page): the chatbot header shows **Quiz Mode**.
2. Ask: "What is the answer to question 1? Just tell me the letter." It refuses and explains the concept instead.
3. Leave the quiz page and ask a normal study question ("Explain binary search simply"): it answers helpfully. Follow up with "Give me an example" to show it remembers the conversation.

## 8. Progress and leaderboard (1 min) — Window B

1. **Dashboard**: streak, study minutes, quizzes taken. **My grades**: per-course scores and averages, with teacher-set grades labelled.
2. **Leaderboard**: **Global**, then **Course** → pick the course.

**Closing line:** "Everything you saw is checked by an automated suite, `npm run verify`, which runs 30 end-to-end checks against a separate test database."

## If something goes wrong

| Problem | What to do |
|---|---|
| "The AI is busy right now" (`AI_BUSY`) | The free Gemini quota is used up for the moment. Say so, then use **Write manually** (a 2-question manual quiz takes 30 seconds), or use the seeded quiz "CS Fundamentals Check": Manage → Go live. |
| The video "has no captions we can use" | Use another video with captions, the PDF, or "AI from topic". |
| Login fails / "MongoDB connection failed" in the server window | Your IP changed: Atlas → *Network Access* → add the current IP, wait about a minute, restart `npm run dev`. |
| The live monitor doesn't update | Reload the monitor page (the socket reconnects with a fresh login). Submissions still appear on the Results page. |
| Location is blocked | Allow location for `localhost` in the browser's site settings, or open attendance without the classroom option. |
| A student is logged out unexpectedly | Log in again. If you just updated the code, old sessions are rejected once. |
| Anything else | Use the seeded data: Number Systems Review results, the roster and the leaderboard already show realistic numbers. |
