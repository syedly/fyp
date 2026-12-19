import httpx

from app.core.config import settings
from app.core.errors import AIError

TOOL = {
    "name": "create_quiz",
    "description": "Create and save an EduPulse quiz from a topic after the user has specified the topic and question count.",
    "parameters": {
        "type": "object",
        "properties": {
            "topic": {
                "type": "string",
                "description": "The quiz topic and any specific coverage or constraints requested by the user.",
                "minLength": 3,
                "maxLength": 2000,
            },
            "numQuestions": {
                "type": "integer",
                "description": "Number of questions requested by the user.",
                "minimum": 1,
                "maximum": 20,
            },
            "difficulty": {
                "type": "string",
                "enum": ["easy", "medium", "hard"],
                "description": "Requested difficulty; use medium when the user does not specify one.",
            },
        },
        "required": ["topic", "numQuestions"],
        "additionalProperties": False,
    },
}


async def execute(arguments, authorization):
    if not isinstance(arguments, dict):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Quiz details must be provided as an object.")

    topic = arguments.get("topic")
    num_questions = arguments.get("numQuestions")
    difficulty = arguments.get("difficulty", "medium")
    if not isinstance(topic, str) or not 3 <= len(topic.strip()) <= 2000:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide a quiz topic between 3 and 2000 characters.")
    if isinstance(num_questions, bool) or not isinstance(num_questions, int) or not 1 <= num_questions <= 20:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose between 1 and 20 questions.")
    if difficulty not in ("easy", "medium", "hard"):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Difficulty must be easy, medium, or hard.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before creating a quiz.")

    api_url = f"{settings.EDUPULSE_API_URL.rstrip('/')}/quizzes/assistant"
    try:
        async with httpx.AsyncClient(timeout=270) as client:
            response = await client.post(
                api_url,
                json={
                    "topic": topic.strip(),
                    "numQuestions": num_questions,
                    "difficulty": difficulty,
                },
                headers={"Authorization": authorization},
            )
    except httpx.TimeoutException as exc:
        raise AIError(504, "SKILL_CREATE_QUIZ_TIMEOUT", "Quiz creation took too long. Please try again.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "SKILL_CREATE_QUIZ_UNAVAILABLE", "The EduPulse quiz service is unavailable.") from exc

    if not response.is_success:
        try:
            error_body = response.json()
        except ValueError:
            error_body = {}
        if not isinstance(error_body, dict):
            error_body = {}
        message = error_body.get("error") or error_body.get("message") or "Quiz creation failed."
        raise AIError(
            response.status_code if 400 <= response.status_code < 600 else 502,
            error_body.get("code") or "SKILL_CREATE_QUIZ_FAILED",
            str(message),
        )

    try:
        quiz = response.json()["quiz"]
        quiz_id = str(quiz["_id"])
        title = quiz["title"]
        question_count = len(quiz["questions"])
        mode = quiz["mode"]
    except (KeyError, TypeError, ValueError) as exc:
        raise AIError(502, "SKILL_CREATE_QUIZ_BAD_RESPONSE", "The quiz service returned an invalid quiz.") from exc

    path = f"/quiz/{quiz_id}/manage" if mode == "teacher-led" else f"/quiz/{quiz_id}/take"
    return {
        "type": "quiz_created",
        "id": quiz_id,
        "title": title,
        "questionCount": question_count,
        "mode": mode,
        "path": path,
        "accessCode": quiz.get("accessCode"),
    }
