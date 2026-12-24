"""
Teacher AI assistant and student academic report (spec v2 Phase 13).

Both are called by the server only, with a short-lived "ai" token for the feature (see core/auth.require_ai).
- POST /assistant/generate: questions, assignments, lecture outlines, lesson plans and question papers as
  structured items the teacher reviews and edits before anything is published.
- POST /reports/student: an analysis of the student's real records, which the server sends. The model is told to
  use only those figures; the server checks the answer against the data again before showing it.
"""
import json
import logging
from typing import Literal, Optional

from fastapi import APIRouter, Depends
from google.genai import types
from pydantic import BaseModel, Field

from ..core.auth import require_ai
from ..core.config import settings
from ..core.errors import AIError
from ..services.gemini import ai

router = APIRouter(tags=["academic"])
log = logging.getLogger("feham.ai")

Kind = Literal["mcq", "short", "long", "assignment", "outline", "lesson-plan", "paper", "custom"]
Difficulty = Literal["easy", "medium", "hard", "mixed"]

KIND_TEXT = {
    "mcq": "multiple-choice questions (type mcq, exactly 4 options, answerIndex 0-3, a one-line explanation in answer)",
    "short": "short-answer questions (type short, a model answer of 1-3 sentences in answer)",
    "long": "long / essay questions (type long, the key points of a model answer in answer)",
    "assignment": "a student assignment: one section item with the task overview, then the tasks as type long items, "
                  "each with marks and the marking criteria in answer",
    "outline": "a lecture outline: section items for each part of the lecture, point items for the content under each, "
               "with the minutes for each section in marks",
    "lesson-plan": "a lesson plan: sections for objectives, materials, activities (with minutes in marks), "
                   "assessment and homework, with point items under each",
    "paper": "a question paper: sections (e.g. Section A MCQs, Section B short questions, Section C long questions) "
             "with mcq / short / long items, marks for every question, and instructions in a section item first",
    "custom": "whatever the teacher's instructions ask for, using section / point / mcq / short / long items",
}

ITEM_SCHEMA = {
    "type": "object",
    "properties": {
        "type": {"type": "string", "enum": ["section", "point", "mcq", "short", "long"]},
        "text": {"type": "string"},
        "options": {"type": "array", "items": {"type": "string"}},
        "answerIndex": {"type": "integer"},
        "answer": {"type": "string"},
        "marks": {"type": "number"},
        "difficulty": {"type": "string", "enum": ["easy", "medium", "hard"]},
    },
    "required": ["type", "text"],
}
ASSISTANT_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "summary": {"type": "string"},
        "difficultyAdvice": {"type": "string"},
        "items": {"type": "array", "items": ITEM_SCHEMA},
    },
    "required": ["title", "items", "difficultyAdvice"],
}


class AssistantRequest(BaseModel):
    kind: Kind
    topic: str = Field(min_length=2, max_length=300)
    subject: Optional[str] = Field(default=None, max_length=200)
    level: Optional[str] = Field(default=None, max_length=120)
    instructions: Optional[str] = Field(default=None, max_length=2000)
    difficulty: Difficulty = "medium"
    count: int = Field(10, ge=1, le=40)
    totalMarks: Optional[int] = Field(default=None, ge=1, le=300)
    minutes: Optional[int] = Field(default=None, ge=10, le=300)


class AssistantItem(BaseModel):
    type: Literal["section", "point", "mcq", "short", "long"]
    text: str
    options: list[str] = Field(default_factory=list)
    answerIndex: Optional[int] = None
    answer: str = ""
    marks: Optional[float] = None
    difficulty: Optional[Literal["easy", "medium", "hard"]] = None


class AssistantResult(BaseModel):
    title: str
    summary: str = ""
    difficultyAdvice: str = ""
    items: list[AssistantItem]
    model: Optional[str] = None


def assistant_prompt(b: AssistantRequest) -> str:
    parts = [
        "You are an experienced university teacher's assistant at Feham University. Write "
        f"{KIND_TEXT[b.kind]}.",
        f"Topic: {b.topic}",
    ]
    if b.subject:
        parts.append(f"Subject / course: {b.subject}")
    if b.level:
        parts.append(f"Students: {b.level}")
    if b.kind in ("mcq", "short", "long"):
        parts.append(f"Write exactly {b.count} questions.")
    elif b.kind == "paper":
        parts.append(f"Use about {b.count} questions in total.")
    if b.totalMarks:
        parts.append(f"Total marks: {b.totalMarks}. The marks of the questions must add up to this.")
    if b.minutes:
        parts.append(f"Time available: {b.minutes} minutes.")
    parts.append(
        f"Difficulty: {b.difficulty}." + (" Mix easy, medium and hard and set difficulty on each question." if b.difficulty == "mixed" else
                                          " Set difficulty on each question.")
    )
    if b.instructions:
        parts.append(f"The teacher's instructions (follow them): {b.instructions}")
    parts.append(
        "In difficultyAdvice, suggest in 2-3 sentences how to make this easier or harder for weaker or stronger "
        "students. Keep the content accurate; if unsure of a fact, leave it out. Plain text only, no markdown."
    )
    return "\n".join(parts)


def _clean_items(result: AssistantResult, kind: str) -> AssistantResult:
    items = []
    for it in result.items:
        if it.type == "mcq":
            opts = [o for o in it.options if o.strip()][:4]
            if len(opts) != 4 or it.answerIndex is None or not 0 <= it.answerIndex <= 3:
                continue  # an unusable MCQ is dropped, not guessed
            it.options = opts
        else:
            it.options = []
            it.answerIndex = None
        items.append(it)
    if not items:
        raise ValueError("no usable items")
    result.items = items
    return result


@router.post("/assistant/generate", response_model=AssistantResult)
async def assistant_generate(body: AssistantRequest, user=Depends(require_ai("assistant"))):
    prompt = assistant_prompt(body)
    config = types.GenerateContentConfig(response_mime_type="application/json", response_schema=ASSISTANT_SCHEMA)
    deadline = ai.new_deadline()
    for attempt in range(2):
        response, model = await ai.generate(prompt, config=config, purpose="assistant", deadline=deadline, api_key=settings.GEMINI_API_KEY)
        try:
            result = _clean_items(AssistantResult(**json.loads(response.text)), body.kind)
            result.model = model
            return result
        except Exception as e:
            log.warning("model=%s returned unusable assistant output (attempt %d): %s", model, attempt + 1, e)
            if attempt == 0:
                prompt += f"\n\nIMPORTANT: your last answer was not valid ({e}). Return valid JSON that follows the schema."
    raise AIError(503, "AI_BAD_OUTPUT", "The AI returned something unusable, please try again.")


# ---------------------------------------------------------------------------- student report

class SubjectRecord(BaseModel):
    subject: str = Field(max_length=200)
    attendance: Optional[float] = None
    quizAverage: Optional[float] = None
    assignmentAverage: Optional[float] = None
    examPercent: Optional[float] = None
    grade: Optional[str] = None


class ReportRequest(BaseModel):
    studentName: str = Field(max_length=120)
    program: Optional[str] = Field(default=None, max_length=200)
    semester: Optional[str] = Field(default=None, max_length=80)
    cgpa: Optional[float] = None
    gpa: Optional[float] = None
    attendancePercent: Optional[float] = None
    attendanceThreshold: Optional[float] = None
    quizAverage: Optional[float] = None
    assignmentAverage: Optional[float] = None
    subjects: list[SubjectRecord] = Field(default_factory=list, max_length=40)
    semesters: list[dict] = Field(default_factory=list, max_length=20)


REPORT_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "strengths": {"type": "array", "items": {"type": "object", "properties": {"subject": {"type": "string"}, "reason": {"type": "string"}}, "required": ["subject", "reason"]}},
        "improvements": {"type": "array", "items": {"type": "object", "properties": {
            "subject": {"type": "string"}, "reason": {"type": "string"}, "actions": {"type": "array", "items": {"type": "string"}}}, "required": ["subject", "reason", "actions"]}},
        "attendance": {"type": "string"},
        "progress": {"type": "string"},
        "suggestions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["summary", "strengths", "improvements", "attendance", "progress", "suggestions"],
}


class ReportResult(BaseModel):
    summary: str
    strengths: list[dict]
    improvements: list[dict]
    attendance: str
    progress: str
    suggestions: list[str]
    model: Optional[str] = None


def report_prompt(b: ReportRequest) -> str:
    data = b.model_dump(exclude_none=True)
    return (
        "You are an academic advisor at Feham University writing a short, encouraging report for a student, "
        "addressed to them as 'you'. Use ONLY the records below (JSON). Never invent subjects, marks, grades, "
        "attendance or any other figure; if something is missing say it is not recorded yet. Percentages are out of "
        "100. A subject is a strength when its figures are clearly good (around 75 or more) and needs improvement "
        "when they are weak (below about 60) or its attendance is below the threshold. A subject with no marks or "
        "attendance recorded yet is neither a strength nor a weakness: leave it out of both lists. Only name subjects that "
        "appear in the records, spelled exactly as given. Give 2-4 concrete actions for each subject that needs "
        "improvement and 3-5 general suggestions. Plain text only, no markdown.\n\n"
        f"Records:\n{json.dumps(data, ensure_ascii=False)}"
    )


@router.post("/reports/student", response_model=ReportResult)
async def student_report(body: ReportRequest, user=Depends(require_ai("reports"))):
    config = types.GenerateContentConfig(response_mime_type="application/json", response_schema=REPORT_SCHEMA)
    response, model = await ai.generate(report_prompt(body), config=config, purpose="report", deadline=ai.new_deadline(), api_key=settings.GEMINI_API_KEY)
    try:
        result = ReportResult(**json.loads(response.text))
    except Exception as e:
        log.warning("model=%s returned an invalid report: %s", model, e)
        raise AIError(503, "AI_BAD_OUTPUT", "The AI returned an invalid report, please try again.")
    result.model = model
    return result
