# EduPulse — Build Specification Index

This folder is the complete build specification for **EduPulse**, an LMS + AI-powered quiz platform. It is written for an AI coding agent (Claude Code) to read and implement directly, end to end, with no architectural guesswork required.

## How to use this folder

Read the files in this order. Each one is self-contained but builds on the decisions made in the ones before it. Do not skip `02-database-schemas.md` or `03-auth-and-rbac.md` — almost every other file assumes those structures already exist.

| # | File | Covers |
|---|------|--------|
| 01 | `01-architecture.md` | Repo layout, the three services, how they talk to each other |
| 02 | `02-database-schemas.md` | Every Mongoose schema, fields, indexes, relationships |
| 03 | `03-auth-and-rbac.md` | JWT auth flow, refresh tokens, role middleware, cross-service token verification |
| 04 | `04-node-backend-api.md` | Full REST API surface for the Express service |
| 05 | `05-ai-engine-fastapi.md` | FastAPI service, Gemini integration, the quiz-generation pipeline |
| 06 | `06-quiz-engine-flows.md` | Teacher-led and peer-to-peer quiz flows, step by step |
| 07 | `07-payments-stripe.md` | Stripe test-mode integration, webhook handling, purchase ledger |
| 08 | `08-frontend-react.md` | React app structure, routing, key components |
| 09 | `09-realtime-websockets-anticheat.md` | Socket.io live monitor, blur-detection anti-cheat hook |
| 10 | `10-environment-config.md` | Every env var, per service, with placeholder values |
| 11 | `11-implementation-roadmap.md` | **The actual build order.** Phases, in sequence, with checklists |

If you (the agent) are picking this up fresh, start at `11-implementation-roadmap.md` for the task list, and pull in the other files as reference whenever a phase needs schema, route, or flow detail.

## Locked decisions (do not re-litigate these)

- **Auth:** JWT (short-lived access token + httpOnly-cookie refresh token), not sessions, not a third-party provider. See `03-auth-and-rbac.md`.
- **Gemini:** Real `google-genai` SDK integration, wired with an env-var key. A placeholder key is used during scaffolding; the real key will be supplied later by the project owner. The code must work correctly the moment a real key is dropped in — no mock-only shortcuts that need rewiring.
- **Stripe:** Real Stripe **test-mode** integration, same pattern — placeholder keys now, real test keys supplied later. Build against the real Stripe SDK and real webhook signature verification, not a fake checkout.
- **Database:** MongoDB via Mongoose, one shared database, accessed only by the Node service (FastAPI never touches MongoDB directly — it returns JSON to Node, which persists it).
- **Stack:** React + Tailwind + shadcn/ui (client), Node.js + Express (core backend), Python FastAPI (AI engine), MongoDB (single source of truth).

## High-level project summary

EduPulse is a hybrid LMS and gamified quiz platform. Teachers run courses, track attendance, and manage gradebooks. Students join courses, take quizzes, and track their progress on a leaderboard. The standout feature is the AI Assessment Engine: a separate Python service that takes a PDF, a URL, a YouTube link, or a plain-language prompt, and turns it into a structured quiz via Gemini — output validated against a strict JSON schema so it drops straight into the Quizzes collection with zero manual reformatting.

Two quiz modes exist side by side: formal teacher-led quizzes gated by a 6-digit access code with live gradebook sync, and casual peer-to-peer quizzes that students generate and share by email. A floating chatbot companion is available site-wide, context-aware of what the student is currently looking at, and explicitly forbidden from revealing answers during an active test. Anti-cheat is enforced client-side via a tab-blur detection hook, and teachers get a real-time WebSocket feed of submission counts during a live quiz session.
