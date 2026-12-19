# 05 — AI Engine (FastAPI + user-selected providers)

## Routes

| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| POST | `/generate/pdf` | JWT (verified independently, see doc 03) | multipart file upload + `{ difficulty, numQuestions }` | `{ quizTitle, questions[] }` |
| POST | `/generate/url` | JWT | `{ url, difficulty, numQuestions }` | `{ quizTitle, questions[] }` |
| POST | `/generate/youtube` | JWT | `{ youtubeUrl, difficulty, numQuestions }` | `{ quizTitle, questions[] }` |
| POST | `/generate/prompt` | JWT | `{ prompt, difficulty, numQuestions }` | `{ quizTitle, questions[] }` |
| POST | `/assignments/review` | JWT + server-forwarded provider credentials | `{ title, instructions, content }` | cautious writing review |
| POST | `/chat` | JWT + server-forwarded provider credentials | `{ message, contextView: { type, id }, isActiveTest: bool }` | streaming text response |

The authenticated Node server proxies all generative AI requests and forwards the selected provider, model, effort, and decrypted user key in request headers. Keys are encrypted at rest in the server's MongoDB profile and are never sent back to the browser. The AI engine supports Gemini, OpenAI, Anthropic, OpenRouter, and public HTTPS OpenAI-compatible endpoints.

## Pipeline (shared across all four generate routes)

```
raw input → extract plain text → chunk if large → build provider-neutral prompt → call selected provider → validate against Pydantic schema → return JSON
```

### Step 1 — Text extraction per source type

- **PDF:** `pdfplumber` for text + table-aware extraction (falls back to `pypdf` if a page has no extractable text layer — flag those pages as image-only and skip, don't attempt OCR for the MVP).
- **URL:** fetch with a standard HTTP client, parse with `BeautifulSoup`, strip nav/footer/ads via tag-based heuristics (`<nav>`, `<footer>`, `<script>`, `<style>` removed), keep `<article>` or main content body, convert to clean markdown.
- **YouTube:** extract video ID from the URL, fetch captions via `youtube-transcript-api` (or equivalent), concatenate caption segments into a single text block with timestamps stripped.
- **Prompt:** used as-is, no extraction needed — goes straight to chunking step (which will usually be a no-op for a short prompt).

### Step 2 — Chunking (only triggered above a token threshold, e.g. ~6000 tokens)

Use `tiktoken` (or Gemini's own tokenizer if available) to count tokens. If the extracted text exceeds the threshold:

1. Split into chunks of ~4000 tokens with a ~200 token overlap (so a concept split across a chunk boundary isn't lost).
2. For each chunk, call the user's selected provider with a **summarization** prompt: "Summarize the key concepts, facts, and topics in this text that would be useful for generating quiz questions. Be dense, not narrative."
3. Concatenate the chunk summaries into a single condensed document.
4. Run the quiz-generation prompt (step 3 below) against the condensed document instead of the raw text.

This is a basic map-reduce pattern. It keeps the final quiz-generation call well under context limits regardless of source document size, and keeps Gemini API costs predictable since the summarization passes are cheap relative to one giant raw-context call.

### Step 3 — Provider call with structured output

Gemini uses the `google-genai` SDK's structured-output mode. OpenAI-compatible providers use JSON response mode, while Anthropic receives an explicit JSON schema in the prompt. All outputs are validated by the same Pydantic model. Example Gemini call:

```python
from google import genai
from google.genai import types

response_schema = {
    "type": "object",
    "properties": {
        "quizTitle": {"type": "string"},
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "questionText": {"type": "string"},
                    "options": {
                        "type": "array",
                        "items": {"type": "string"},
                        "minItems": 4,
                        "maxItems": 4
                    },
                    "correctOptionIndex": {"type": "integer", "minimum": 0, "maximum": 3},
                    "explanation": {"type": "string"}
                },
                "required": ["questionText", "options", "correctOptionIndex", "explanation"]
            }
        }
    },
    "required": ["quizTitle", "questions"]
}

client = genai.Client(api_key=user_api_key)

result = client.models.generate_content(
    model="gemini-2.5-flash",
    contents=build_prompt(source_text, difficulty, num_questions),
    config=types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema=response_schema,
    ),
)
```

### Prompt template (`build_prompt`)

```
You are an expert quiz-question writer. Generate exactly {num_questions} multiple-choice questions
at {difficulty} difficulty, based only on the material below. Do not introduce facts not present
in the material. Each question must have exactly 4 options, exactly one of which is correct.
Write a one-sentence explanation for why the correct answer is correct.

Material:
{source_text}
```

### Step 4 — Validation

Even with structured output enforced by Gemini, validate the response against the Pydantic model below before returning it. Treat structured-output mode as a strong guarantee, not an absolute one.

```python
# ai-engine/app/schemas/quiz.py
from pydantic import BaseModel, Field, field_validator

class QuizQuestion(BaseModel):
    questionText: str
    options: list[str] = Field(min_length=4, max_length=4)
    correctOptionIndex: int = Field(ge=0, le=3)
    explanation: str

class GeneratedQuiz(BaseModel):
    quizTitle: str
    questions: list[QuizQuestion]
```

If validation fails, retry the selected provider once with an appended instruction reiterating the schema violation found, before surfacing an error to `server`.

## Chatbot companion (`/chat`)

System prompt (fixed, prepended to every chat request):

```
You are EduPulse's study companion. You help students understand course material through
guided, step-by-step explanations — you never simply hand over a final answer to a problem
they are actively working through. If `isActiveTest` is true, you must not reveal or imply
the correct answer to any question on that test, even if asked directly or asked to "just
confirm" an answer; redirect to a conceptual explanation instead. You are aware the student
is currently viewing: {contextView.type} ({contextView.id}) — tailor examples to that context
when relevant.
```

`isActiveTest` is passed by the client based on whichever route the student is currently on (true while inside an active `QuizSubmission` flow, false everywhere else). Treat this as a hard constraint enforced in the system prompt, not an optional nicety — test this behavior explicitly during QA by asking the bot for an answer mid-quiz and confirming it declines.

Response streaming: use Gemini's streaming generation mode and pipe chunks back to the client over a standard `text/event-stream` (SSE) response, so the chat UI can render tokens as they arrive rather than waiting for the full response.

## Error handling

If Gemini is unreachable, rate-limited, or returns an empty response, `ai-engine` returns a `503` with `{ "error": "AI generation temporarily unavailable" }` rather than a generic `500` — this lets `server` (and the client) distinguish "try again shortly" from "something is broken."
