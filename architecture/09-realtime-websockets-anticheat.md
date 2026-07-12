# 09 — Realtime (Socket.io) & Anti-Cheat

## Socket.io server setup

```js
// server/src/sockets/index.js
const { Server } = require('socket.io');

function initSockets(httpServer) {
  const io = new Server(httpServer, { cors: { origin: process.env.CLIENT_URL, credentials: true } });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      socket.user = jwt.verify(token, process.env.JWT_SECRET); // reuse the same verification as REST
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('join-quiz-room', (quizId) => {
      socket.join(`quiz:${quizId}`);
    });
    socket.on('join-attendance-room', (attendanceId) => {
      socket.join(`attendance:${attendanceId}`);
    });
  });

  return io;
}

module.exports = initSockets;
```

Attach `io` to the Express app (or a module-level export) so route handlers (e.g. the quiz submit controller) can emit into rooms after a database write completes.

## Events

| Event | Direction | Room | Payload | Triggered by |
|---|---|---|---|---|
| `join-quiz-room` | client → server | — | `quizId` | Teacher opening live monitor, student starting a live quiz |
| `submission-update` | server → client | `quiz:<quizId>` | `{ totalSubmissions, latestStudentId }` | After every `QuizSubmission` write |
| `student-flagged` | server → client | `quiz:<quizId>` | `{ studentId, blurEventCount }` | After a submission with `flaggedForCheating: true` |
| `join-attendance-room` | client → server | — | `attendanceId` | Teacher opening the attendance tracker |
| `checkin-update` | server → client | `attendance:<attendanceId>` | `{ totalCheckedIn, latestStudentId }` | After every successful check-in |

Emit from inside the relevant controller right after the Mongo write succeeds, e.g.:

```js
// inside the quiz submit controller, after creating the QuizSubmission
io.to(`quiz:${quizId}`).emit('submission-update', {
  totalSubmissions: await QuizSubmission.countDocuments({ quizId }),
  latestStudentId: studentId,
});
if (submission.flaggedForCheating) {
  io.to(`quiz:${quizId}`).emit('student-flagged', { studentId, blurEventCount: submission.blurEventCount });
}
```

## Anti-cheat: `useBlurDetection` hook

```jsx
// client/src/hooks/useBlurDetection.js
import { useEffect, useRef, useState } from 'react';

const WARNING_THRESHOLD = 1;   // show toast from this count
const AUTO_SUBMIT_THRESHOLD = 3;

export function useBlurDetection({ onWarning, onAutoSubmitTrigger, active }) {
  const [blurCount, setBlurCount] = useState(0);
  const countRef = useRef(0);

  useEffect(() => {
    if (!active) return;

    function handleVisibilityChange() {
      if (document.hidden) {
        countRef.current += 1;
        setBlurCount(countRef.current);
        if (countRef.current >= AUTO_SUBMIT_THRESHOLD) {
          onAutoSubmitTrigger();
        } else if (countRef.current >= WARNING_THRESHOLD) {
          onWarning(countRef.current);
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleVisibilityChange); // catches window-level focus loss too

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleVisibilityChange);
    };
  }, [active]);

  return blurCount;
}
```

Use `visibilitychange` as the primary signal (fires reliably on tab switch, minimize, and most mobile app-switch scenarios) and the plain `blur` event as a secondary catch for window-level focus loss that `visibilitychange` sometimes misses (e.g. clicking into a separate application window on the same desktop without switching tabs). `active` should be `true` only while the student is actually inside an unsubmitted quiz attempt — disable the listener immediately on submit so a student isn't flagged for switching tabs after they're done.

## Server-side independence from the client signal

The client sends `blurEventCount` with the final submission, and the server independently sets `flaggedForCheating: blurEventCount >= AUTO_SUBMIT_THRESHOLD` rather than trusting a client-sent boolean flag — a tampered client could falsify a boolean but the raw count is still a meaningful signal even if partially manipulated, and keeping the threshold logic server-side means changing the threshold later doesn't require a client redeploy.
