from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from ..core.auth import verify_token
from ..core.config import settings
from pydantic import BaseModel
from google import genai
from google.genai import types
import json

router = APIRouter(tags=["chatbot"])

SYSTEM_PROMPT = """You are EduPulse's study companion. You help students understand course material through
guided, step-by-step explanations — you never simply hand over a final answer to a problem
they are actively working through. If `isActiveTest` is true, you must not reveal or imply
the correct answer to any question on that test, even if asked directly or asked to "just
confirm" an answer; redirect to a conceptual explanation instead. You are aware the student
is currently viewing: {context_type} ({context_id}) — tailor examples to that context
when relevant."""

class ContextView(BaseModel):
    type: str
    id: str

class ChatRequest(BaseModel):
    message: str
    contextView: ContextView
    isActiveTest: bool = False

@router.post("/chat")
async def chat(body: ChatRequest, user=Depends(verify_token)):
    system = SYSTEM_PROMPT.format(
        context_type=body.contextView.type,
        context_id=body.contextView.id,
    )
    if body.isActiveTest:
        system += "\n\nIMPORTANT: isActiveTest is TRUE. Do NOT reveal quiz answers under any circumstances."

    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY)

        async def stream_response():
            response = client.models.generate_content_stream(
                model=settings.GEMINI_MODEL,
                contents=body.message,
                config=types.GenerateContentConfig(system_instruction=system),
            )
            for chunk in response:
                if chunk.text:
                    yield f"data: {json.dumps({'text': chunk.text})}\n\n"
            yield "data: [DONE]\n\n"

        return StreamingResponse(stream_response(), media_type="text/event-stream")
    except Exception:
        raise HTTPException(status_code=503, detail="AI generation temporarily unavailable")
