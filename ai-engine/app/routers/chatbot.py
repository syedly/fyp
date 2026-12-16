import json
import logging
from typing import Literal, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from google.genai import types
from pydantic import BaseModel, Field

from ..core.auth import require_ai
from ..core.config import settings
from ..core.errors import AIError
from ..core.rate_limit import RateLimiter
from ..services.gemini import ai

router = APIRouter(tags=["chatbot"])
log = logging.getLogger("feham.ai")
chat_limiter = RateLimiter(window_seconds=60)

STUDENT_PROMPT = """You are Feham's study companion. You help students understand course material through
guided, step-by-step explanations — you never simply hand over a final answer to a problem
they are actively working through. If `isActiveTest` is true, you must not reveal or imply
the correct answer to any question on that test, even if asked directly or asked to "just
confirm" an answer; redirect to a conceptual explanation instead. You are aware the student
is currently viewing: {context_type} ({context_id}) — tailor examples to that context
when relevant."""

TEACHER_PROMPT = """You are Feham AI Assistant — a 24/7 teacher copilot and lesson assistant for Feham LMS.
Help teachers with quiz generation ideas, lesson plans, grading rubrics, student feedback,
class performance analysis, and classroom workflows. Be practical, structured, and concise.
When asked for quiz questions, include clear options and mark the correct answer.
When asked for lesson plans, include objectives, timing, activities, and an exit check.
The teacher is currently viewing: {context_type} ({context_id}) — tailor advice to that context
when relevant. If `isActiveTest` is true, do not reveal live quiz answers to anyone."""


ADMIN_PROMPT = """You are Feham AI Assistant for university office staff (admins of Feham University).
Help with drafting announcements, notices, letters and emails, summarising policies, planning schedules and
explaining how to use the admin dashboard. You do not have access to student records here: never invent names,
marks, fees or attendance; ask the user to paste the figures they want help with. Be concise and professional.
The user is currently viewing: {context_type} ({context_id})."""


class ContextView(BaseModel):
    type: str
    id: str


MAX_HISTORY = 10
MAX_MESSAGE_CHARS = 4000


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    contextView: ContextView
    isActiveTest: bool = False
    # Earlier messages of this conversation, oldest first (the client sends at most the last 10).
    history: list[ChatTurn] = Field(default_factory=list, max_length=MAX_HISTORY)
    roleHint: Optional[Literal["Teacher", "Student"]] = None


def build_contents(history: list[ChatTurn], message: str) -> list[types.Content]:
    """Gemini conversation: earlier turns (assistant = "model"), then the new user message."""
    turns = [types.Content(role="model" if t.role == "assistant" else "user", parts=[types.Part(text=t.text)]) for t in history]
    return turns + [types.Content(role="user", parts=[types.Part(text=message)])]


def _event(payload) -> str:
    return f"data: {json.dumps(payload)}\n\n"


@router.post("/chat")
async def chat(body: ChatRequest, user=Depends(require_ai("chat"))):
    if not chat_limiter.allow(str(user.get("sub")), settings.CHAT_RATE_LIMIT_PER_MINUTE):
        raise AIError(429, "RATE_LIMITED", "You're sending messages too quickly. Please wait a minute and try again.")
    # The role comes from the server-issued token, not from the request.
    role = user.get("role") or "Student"
    prompt = TEACHER_PROMPT if role == "Teacher" else ADMIN_PROMPT if role == "Admin" else STUDENT_PROMPT
    system = prompt.format(
        context_type=body.contextView.type,
        context_id=body.contextView.id,
    )
    if body.isActiveTest:
        system += "\n\nIMPORTANT: isActiveTest is TRUE. Do NOT reveal quiz answers under any circumstances."

    # Waits for the first chunk, so model fallback and a proper HTTP error are still possible here.
    model, first, stream = await ai.stream(
        build_contents(body.history, body.message),
        config=types.GenerateContentConfig(system_instruction=system),
        purpose="chat",
        level=settings.GEMINI_CHAT_THINKING_LEVEL,
    )

    async def events():
        try:
            if first is not None and first.text:
                yield _event({"text": first.text})
            async for chunk in stream:
                if chunk.text:
                    yield _event({"text": chunk.text})
        except Exception as e:  # headers are already sent, so report the failure inside the stream
            log.warning("purpose=chat model=%s stream failed mid-way: %s %s", model, type(e).__name__, e)
            yield _event({"error": "The answer was interrupted, please try again.", "code": "AI_STREAM_FAILED"})
        yield "data: [DONE]\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")
