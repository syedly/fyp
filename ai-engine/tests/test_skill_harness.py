import asyncio

import httpx
import pytest

from app.core.errors import AIError
from app.services import skill_harness


def test_create_quiz_skill_is_registered_with_required_slots():
    quiz_tool = next(tool for tool in skill_harness.tools() if tool["name"] == "create_quiz")

    assert quiz_tool["parameters"]["required"] == ["topic", "numQuestions"]
    assert "question count" in skill_harness.instructions().lower()


@pytest.mark.parametrize("mode, path", [
    ("teacher-led", "/quiz/507f1f77bcf86cd799439011/manage"),
    ("peer-to-peer", "/quiz/507f1f77bcf86cd799439011/take"),
])
def test_create_quiz_skill_forwards_user_token_and_returns_quiz_card(monkeypatch, mode, path):
    observed = {}

    class FakeResponse:
        status_code = 201
        is_success = True

        def json(self):
            return {"quiz": {
                "_id": "507f1f77bcf86cd799439011",
                "title": "Photosynthesis",
                "questions": [{}, {}],
                "mode": mode,
                "accessCode": "123456" if mode == "teacher-led" else None,
            }}

    class FakeClient:
        def __init__(self, timeout):
            observed["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, json, headers):
            observed.update(url=url, body=json, headers=headers)
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    result = asyncio.run(skill_harness.execute(
        "create_quiz",
        {"topic": "Photosynthesis", "numQuestions": 2},
        "Bearer user-token",
    ))

    assert result["type"] == "quiz_created"
    assert result["mode"] == mode
    assert result["path"] == path
    assert result["questionCount"] == 2
    assert observed["url"].endswith("/quizzes/assistant")
    assert observed["body"] == {
        "topic": "Photosynthesis",
        "numQuestions": 2,
        "difficulty": "medium",
    }
    assert observed["headers"] == {"Authorization": "Bearer user-token"}


@pytest.mark.parametrize("arguments", [
    {"topic": "Biology"},
    {"topic": "Biology", "numQuestions": 0},
    {"topic": "Biology", "numQuestions": True},
    {"topic": "Biology", "numQuestions": 3, "difficulty": "extreme"},
])
def test_create_quiz_skill_rejects_invalid_details_before_api_call(arguments):
    with pytest.raises(AIError) as error:
        asyncio.run(skill_harness.execute("create_quiz", arguments, "Bearer user-token"))

    assert error.value.code == "SKILL_INVALID_ARGUMENTS"
