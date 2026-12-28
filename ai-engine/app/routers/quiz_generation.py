import asyncio
from typing import Literal

from fastapi import APIRouter, Depends, UploadFile, File, Form
from pydantic import BaseModel, Field

from ..core.auth import require_ai
from ..core.errors import AIError
from ..core.provider_credentials import AIProviderCredentials, get_ai_credentials
from ..services.pdf_parser import extract_text_from_pdf
from ..services.url_scraper import extract_text_from_url
from ..services.youtube_transcript import extract_text_from_youtube
from ..services.gemini_client import generate_quiz
from ..schemas.quiz import GeneratedQuiz

router = APIRouter(prefix="/generate", tags=["quiz-generation"])
# The server calls these with a short-lived "ai" token for the quiz feature (teachers) or practice (students),
# issued after the Super Admin's AI settings allow it (server/src/services/aiPolicy.js). An ordinary access token
# was required here before, so every AI quiz (Generate page, practice quiz, chat create_quiz) failed with 401.
_QUIZ_AI = require_ai("quiz", "practice")

Difficulty = Literal["easy", "medium", "hard"]


class _Options(BaseModel):
    difficulty: Difficulty = "medium"
    num_questions: int = Field(10, ge=1, le=20)


class URLRequest(_Options):
    url: str


class YouTubeRequest(_Options):
    youtube_url: str


class PromptRequest(_Options):
    prompt: str = Field(min_length=1)


def _require_text(text: str, what: str) -> str:
    if not text.strip():
        raise AIError(422, "NO_TEXT", f"Could not find any text in that {what}.")
    return text


@router.post("/pdf", response_model=GeneratedQuiz)
async def generate_from_pdf(
    pdfFile: UploadFile = File(...),
    difficulty: Difficulty = Form("medium"),
    num_questions: int = Form(10, ge=1, le=20),
    user=Depends(_QUIZ_AI),
    credentials: AIProviderCredentials = Depends(get_ai_credentials),
):
    file_bytes = await pdfFile.read()
    text = _require_text(await asyncio.to_thread(extract_text_from_pdf, file_bytes), "PDF")
    return await generate_quiz(text, difficulty, num_questions, credentials)


@router.post("/url", response_model=GeneratedQuiz)
async def generate_from_url(
    body: URLRequest,
    user=Depends(_QUIZ_AI),
    credentials: AIProviderCredentials = Depends(get_ai_credentials),
):
    text = _require_text(await asyncio.to_thread(extract_text_from_url, body.url), "web page")
    return await generate_quiz(text, body.difficulty, body.num_questions, credentials)


@router.post("/youtube", response_model=GeneratedQuiz)
async def generate_from_youtube(
    body: YouTubeRequest,
    user=Depends(_QUIZ_AI),
    credentials: AIProviderCredentials = Depends(get_ai_credentials),
):
    text = _require_text(await asyncio.to_thread(extract_text_from_youtube, body.youtube_url), "video transcript")
    return await generate_quiz(text, body.difficulty, body.num_questions, credentials)


@router.post("/prompt", response_model=GeneratedQuiz)
async def generate_from_prompt(
    body: PromptRequest,
    user=Depends(_QUIZ_AI),
    credentials: AIProviderCredentials = Depends(get_ai_credentials),
):
    return await generate_quiz(body.prompt.strip(), body.difficulty, body.num_questions, credentials, is_topic=True)
