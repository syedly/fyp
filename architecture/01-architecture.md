# 01 — Architecture

## Repo layout (monorepo)

```
edupulse/
├── client/                 # React + Tailwind + shadcn/ui
│   ├── src/
│   │   ├── pages/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── context/
│   │   ├── lib/             # api client, socket client, jwt helpers
│   │   └── App.jsx
│   └── package.json
│
├── server/                  # Node.js + Express (core backend)
│   ├── src/
│   │   ├── models/           # Mongoose schemas
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── middleware/        # auth, rbac, error handling
│   │   ├── sockets/           # socket.io handlers
│   │   ├── services/          # stripe.js, aiEngineClient.js, email.js
│   │   ├── config/            # db.js, env.js
│   │   └── app.js
│   └── package.json
│
├── ai-engine/                # Python FastAPI
│   ├── app/
│   │   ├── main.py
│   │   ├── routers/           # quiz_generation.py, chatbot.py
│   │   ├── services/          # gemini_client.py, pdf_parser.py, url_scraper.py, youtube_transcript.py, chunker.py
│   │   ├── schemas/           # pydantic models matching the Mongoose Quiz schema
│   │   └── core/              # config.py, auth.py (JWT verification)
│   ├── skills/                # task instructions (SKILL.md) and implementations (skill.py)
│   └── requirements.txt
│
└── docs/                     # this folder
```

## Service responsibilities

**client (React)**
Owns all UI. Talks to `server` for everything that touches the database (auth, courses, attendance, gradebook, quizzes, marketplace, payments, and chatbot requests). Everything that needs to be persisted goes through `server`, even if `ai-engine` produced it — `ai-engine` never writes to MongoDB itself.

**server (Node/Express)**
Owns LMS data, private chat threads, auth (issues and verifies JWTs), Stripe, and the WebSocket layer (Socket.io) for live quiz monitoring and attendance. When a quiz needs to be AI-generated, `server` calls `ai-engine`, receives validated quiz JSON, and persists it as a `Quiz` document. Mem0 memories use an AI-engine MongoDB configuration and do not write LMS collections.

**ai-engine (FastAPI)**
No LMS database connection. Receives quiz-generation input, normalizes it, validates generated JSON, and returns it to `server` for persistence. The chatbot uses provider-neutral tool calls and task skills loaded from `skills/<name>/`; a skill may call an authenticated server action using the user's JWT. For example, `create_quiz` invokes the server's quiz-generation and persistence flow. Memories remain in MongoDB through Mem0.

## Communication patterns

| From | To | Protocol | Used for |
|------|----|---------|---------|
| client | server | REST (HTTPS) | All CRUD: auth, courses, attendance, gradebook, marketplace, payments |
| client | server | WebSocket (Socket.io) | Live attendance check-ins, live quiz submission counts, anti-cheat flags |
| client | server | REST (HTTPS), streaming | Chatbot companion and authenticated LMS actions |
| server | ai-engine | REST (HTTPS) | Quiz generation requests (PDF/URL/YouTube/prompt → quiz JSON) |
| ai-engine | server | REST (HTTPS) | Authenticated task-skill actions, such as creating and saving a quiz |

## Why quiz skills call the server

Quiz generation results must be persisted and tied to a `creatorId`, an `accessCode`, and validated business rules (e.g., a Teacher's quiz is teacher-led). Those operations belong in `server`, the one place with database access and authorization logic. The AI engine can decide when to call a skill, but it does not write quiz documents directly.

## Why LMS data is only accessed by `server`

Keeping LMS collections server-owned avoids two services racing to write the same data and centralizes authorization. The AI engine uses its separate MongoDB configuration only for Mem0 memories; quiz creation and other LMS writes go through authenticated server actions.
