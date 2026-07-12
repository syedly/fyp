from google import genai
from google.genai import types
from ..core.config import settings
from ..schemas.quiz import GeneratedQuiz
from .chunker import needs_chunking, chunk_text
import json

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

def build_prompt(source_text: str, difficulty: str, num_questions: int) -> str:
    return (
        f"You are an expert quiz-question writer. Generate exactly {num_questions} multiple-choice questions "
        f"at {difficulty} difficulty, based only on the material below. Do not introduce facts not present "
        f"in the material. Each question must have exactly 4 options, exactly one of which is correct. "
        f"Write a one-sentence explanation for why the correct answer is correct.\n\nMaterial:\n{source_text}"
    )

def summarize_chunk(client: genai.Client, chunk: str) -> str:
    result = client.models.generate_content(
        model=settings.GEMINI_MODEL,
        contents=f"Summarize the key concepts, facts, and topics in this text that would be useful for generating quiz questions. Be dense, not narrative.\n\n{chunk}",
    )
    return result.text

def generate_quiz_from_text(source_text: str, difficulty: str, num_questions: int) -> GeneratedQuiz:
    client = genai.Client(api_key=settings.GEMINI_API_KEY)

    # Chunking if needed
    if needs_chunking(source_text):
        from ..core.config import settings as s
        chunks = chunk_text(source_text, s.CHUNK_SIZE_TOKENS, s.CHUNK_OVERLAP_TOKENS)
        summaries = [summarize_chunk(client, chunk) for chunk in chunks]
        source_text = "\n\n".join(summaries)

    prompt = build_prompt(source_text, difficulty, num_questions)

    for attempt in range(2):
        result = client.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=RESPONSE_SCHEMA,
            ),
        )
        try:
            raw = json.loads(result.text)
            quiz = GeneratedQuiz(**raw)
            return quiz
        except Exception as e:
            if attempt == 0:
                prompt += f"\n\nIMPORTANT: Fix this schema violation and return valid JSON: {str(e)}"
            else:
                raise ValueError(f"Gemini returned invalid quiz JSON after retry: {e}")
