from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException
from ..core.auth import verify_token
from ..services.pdf_parser import extract_text_from_pdf
from ..services.url_scraper import extract_text_from_url
from ..services.youtube_transcript import extract_text_from_youtube
from ..services.gemini_client import generate_quiz_from_text
from ..schemas.quiz import GeneratedQuiz
from pydantic import BaseModel

router = APIRouter(prefix="/generate", tags=["quiz-generation"])

class URLRequest(BaseModel):
    url: str
    difficulty: str = "medium"
    num_questions: int = 10

class YouTubeRequest(BaseModel):
    youtube_url: str
    difficulty: str = "medium"
    num_questions: int = 10

class PromptRequest(BaseModel):
    prompt: str
    difficulty: str = "medium"
    num_questions: int = 10

@router.post("/pdf", response_model=GeneratedQuiz)
async def generate_from_pdf(
    pdfFile: UploadFile = File(...),
    difficulty: str = Form("medium"),
    num_questions: int = Form(10),
    user=Depends(verify_token),
):
    try:
        file_bytes = await pdfFile.read()
        text = extract_text_from_pdf(file_bytes)
        if not text.strip():
            raise HTTPException(status_code=422, detail="Could not extract text from PDF")
        return generate_quiz_from_text(text, difficulty, num_questions)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=503, detail="AI generation temporarily unavailable")

@router.post("/url", response_model=GeneratedQuiz)
async def generate_from_url(body: URLRequest, user=Depends(verify_token)):
    try:
        text = extract_text_from_url(body.url)
        if not text.strip():
            raise HTTPException(status_code=422, detail="Could not extract text from URL")
        return generate_quiz_from_text(text, body.difficulty, body.num_questions)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="AI generation temporarily unavailable")

@router.post("/youtube", response_model=GeneratedQuiz)
async def generate_from_youtube(body: YouTubeRequest, user=Depends(verify_token)):
    try:
        text = extract_text_from_youtube(body.youtube_url)
        if not text.strip():
            raise HTTPException(status_code=422, detail="Could not extract YouTube transcript")
        return generate_quiz_from_text(text, body.difficulty, body.num_questions)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="AI generation temporarily unavailable")

@router.post("/prompt", response_model=GeneratedQuiz)
async def generate_from_prompt(body: PromptRequest, user=Depends(verify_token)):
    try:
        return generate_quiz_from_text(body.prompt, body.difficulty, body.num_questions)
    except Exception:
        raise HTTPException(status_code=503, detail="AI generation temporarily unavailable")
