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
│   └── requirements.txt
│
└── docs/                     # this folder
```

## Service responsibilities

**client (React)**
Owns all UI. Talks to `server` for everything that touches the database (auth, courses, attendance, gradebook, quizzes, marketplace, payments). Talks to `ai-engine` **directly** only for two things: the floating chatbot's streaming responses, and showing live progress while a quiz is being generated. Everything that needs to be persisted still goes through `server`, even if `ai-engine` produced it — `ai-engine` never writes to MongoDB itself.

**server (Node/Express)**
Owns the database, owns auth (issues and verifies JWTs), owns Stripe, owns the WebSocket layer (Socket.io) for live quiz monitoring and attendance. When a quiz needs to be AI-generated, `server` is the one that calls `ai-engine` (server-to-server), receives back validated quiz JSON, and persists it as a `Quiz` document. This keeps a single source of truth and avoids `ai-engine` needing its own Mongo connection.

**ai-engine (FastAPI)**
Stateless. No database connection at all. Receives raw input (a PDF file, a URL, a YouTube link, or a text prompt), normalizes it to text, chunks it if large, sends it to Gemini with a strict structured-output constraint, validates the result against a Pydantic schema, and returns clean JSON. Also serves the chatbot's streaming chat endpoint, which `server` does not proxy — the client hits it directly (see auth doc for why this is still safe: `ai-engine` independently verifies the same JWT).

## Communication patterns

| From | To | Protocol | Used for |
|------|----|---------|---------|
| client | server | REST (HTTPS) | All CRUD: auth, courses, attendance, gradebook, marketplace, payments |
| client | server | WebSocket (Socket.io) | Live attendance check-ins, live quiz submission counts, anti-cheat flags |
| client | ai-engine | REST (HTTPS), streaming | Chatbot companion only |
| server | ai-engine | REST (HTTPS) | Quiz generation requests (PDF/URL/YouTube/prompt → quiz JSON) |

## Why server calls ai-engine for quiz generation, but client calls ai-engine directly for chat

Quiz generation results must be persisted and tied to a `creatorId`, an `accessCode`, and validated business rules (e.g., only a Teacher can create a teacher-led quiz) — that belongs in `server`, the one place with database access and authorization logic. Chat is read-only, stateless, and benefits from a direct streaming connection without an extra hop through `server` — `ai-engine` independently validates the JWT it receives from the client so this doesn't bypass auth.

## Why Mongo is only accessed by `server`

A single source of truth avoids two services racing to write the same collection, avoids `ai-engine` needing database credentials at all (smaller attack surface), and keeps `ai-engine` horizontally scalable as a pure stateless function — it can be scaled, redeployed, or swapped to a different LLM provider later without touching persistence logic.
