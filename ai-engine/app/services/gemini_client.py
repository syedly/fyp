import asyncio
import json
import logging

from google.genai import types

from ..core.config import settings
from ..core.errors import AIError
from ..schemas.quiz import GeneratedQuiz
from .chunker import needs_chunking, chunk_text, count_tokens
from .gemini import ai

log = logging.getLogger("edupulse.ai")

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "quizTitle": {"type": "string"},
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "questionText": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}, "minItems": 4, "maxItems": 4},
                    "correctOptionIndex": {"type": "integer", "minimum": 0, "maximum": 3},
                    "explanation": {"type": "string"},
                },
                "required": ["questionText", "options", "correctOptionIndex", "explanation"],
            },
        },
    },
    "required": ["quizTitle", "questions"],
}

QUIZ_CONFIG = types.GenerateContentConfig(response_mime_type="application/json", response_schema=RESPONSE_SCHEMA)


def build_prompt(source_text: str, difficulty: str, num_questions: int) -> str:
    """For pdf / url / youtube: questions must come only from the given material."""
    return (
        f"You are an expert quiz-question writer. Generate exactly {num_questions} multiple-choice questions "
        f"at {difficulty} difficulty, based only on the material below. Do not introduce facts not present "
        f"in the material. Each question must have exactly 4 options, exactly one of which is correct. "
        f"Write a one-sentence explanation for why the correct answer is correct.\n\nMaterial:\n{source_text}"
    )


def build_topic_prompt(topic: str, difficulty: str, num_questions: int) -> str:
    """For sourceType "prompt": the input is a topic, not source material."""
    return (
        f"You are an expert quiz-question writer for students. Write exactly {num_questions} multiple-choice "
        f"questions that test knowledge and understanding of this topic, at {difficulty} difficulty:\n\n"
        f"Topic: {topic}\n\n"
        f"Ask about the subject itself (facts, concepts, worked examples). Do not refer to 'the text', "
        f"'the material' or 'the topic description'. Each question must have exactly 4 options, exactly one "
        f"of which is correct. Write a one-sentence explanation for why the correct answer is correct."
    )


async def _summarize_chunk(chunk: str, sem: asyncio.Semaphore, deadline: float) -> str:
    async with sem:  # limits how many requests run at once (free-tier requests-per-minute)
        response, _ = await ai.generate(
            "Summarize the key concepts, facts, and topics in this text that would be useful for generating "
            f"quiz questions. Be dense, not narrative.\n\n{chunk}",
            purpose="summary",
            deadline=deadline,
        )
        return response.text or ""


async def generate_quiz(source_text: str, difficulty: str, num_questions: int, *, is_topic: bool = False) -> GeneratedQuiz:
    deadline = ai.new_deadline()

    if not is_topic and needs_chunking(source_text):
        chunks = chunk_text(source_text, settings.CHUNK_SIZE_TOKENS, settings.CHUNK_OVERLAP_TOKENS)
        log.info("chunking: %d tokens -> chunks=%d", count_tokens(source_text), len(chunks))
        sem = asyncio.Semaphore(settings.GEMINI_MAX_CONCURRENCY)
        summaries = await asyncio.gather(*(_summarize_chunk(c, sem, deadline) for c in chunks))
        source_text = "\n\n".join(summaries)

    if is_topic:
        prompt = build_topic_prompt(source_text, difficulty, num_questions)
    else:
        prompt = build_prompt(source_text, difficulty, num_questions)

    for attempt in range(2):
        response, model = await ai.generate(prompt, config=QUIZ_CONFIG, purpose="quiz", deadline=deadline)
        try:
            quiz = GeneratedQuiz(**json.loads(response.text))
            if len(quiz.questions) != num_questions:
                raise ValueError(f"expected exactly {num_questions} questions, got {len(quiz.questions)}")
            quiz.model = model
            return quiz
        except Exception as e:
            log.warning("model=%s returned an invalid quiz (attempt %d): %s", model, attempt + 1, e)
            if attempt == 0:
                prompt += f"\n\nIMPORTANT: Fix this schema violation and return valid JSON: {e}"
    raise AIError(503, "AI_BAD_OUTPUT", "The AI returned an invalid quiz, please try again.")
