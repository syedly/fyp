import asyncio

import httpx
import pytest

from app.core.errors import AIError
from app.routers.chatbot import (
    ChatTurn,
    _custom_skill_creation_is_needed,
    _quiz_creation_is_needed,
)
from app.services import skill_harness
from app.services.user_skills import get_active_user_skills


def test_quiz_creation_skill_is_not_offered_for_account_questions():
    assert not _quiz_creation_is_needed("How many quizzes have I created?", [])
    assert _quiz_creation_is_needed("Create a quiz about cells", [])
    assert _quiz_creation_is_needed("10", [
        ChatTurn(role="user", text="Create a quiz about cells"),
        ChatTurn(role="assistant", text="How many questions should it have?"),
    ])


def test_custom_skill_creation_only_triggers_for_an_explicit_create_request():
    assert _custom_skill_creation_is_needed("Create a study-guide skill for me", [])
    assert not _custom_skill_creation_is_needed("What are custom skills?", [])
    assert _custom_skill_creation_is_needed("Make it focused on weekly vocabulary practice", [
        ChatTurn(role="user", text="Create a custom skill for me"),
        ChatTurn(role="assistant", text="What should the skill do?"),
    ])


def test_create_quiz_skill_is_registered_with_required_slots():
    quiz_tool = next(tool for tool in skill_harness.tools() if tool["name"] == "create_quiz")

    assert quiz_tool["parameters"]["required"] == ["topic", "numQuestions"]
    assert "question count" in skill_harness.instructions().lower()


def test_education_skills_are_loaded_as_bounded_tools():
    names = {tool["name"] for tool in skill_harness.tools()}

    assert {"build_study_plan", "create_lesson_plan", "create_custom_skill"} <= names
    assert "never include executable code" in skill_harness.instructions(["create_custom_skill"]).lower()


def test_study_plan_tool_returns_one_entry_per_requested_day():
    result = asyncio.run(skill_harness.execute(
        "build_study_plan",
        {"goal": "Prepare for biology", "days": 3, "minutesPerDay": 45},
        "Bearer user-token",
    ))

    assert result["type"] == "study_plan"
    assert len(result["days"]) == 3
    assert all(item["minutes"] == 45 for item in result["days"])


def test_lesson_plan_outline_respects_total_duration():
    result = asyncio.run(skill_harness.execute(
        "create_lesson_plan",
        {"topic": "Fractions", "gradeLevel": "Grade 5", "durationMinutes": 40},
        "Bearer user-token",
    ))

    assert result["type"] == "lesson_plan_outline"
    assert sum(item["minutes"] for item in result["segments"]) == 40


def test_custom_skill_creation_saves_through_authenticated_api(monkeypatch):
    observed = {}

    class FakeResponse:
        is_success = True

        def json(self):
            return {"skill": {
                "id": "507f1f77bcf86cd799439011",
                "name": "Revision Coach",
                "description": "Guide short revision sessions.",
                "action": "none",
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
        "create_custom_skill",
        {
            "name": "Revision Coach",
            "description": "Guide short revision sessions.",
            "instructions": "Ask what topic the learner wants to revise, then guide a short review.",
            "action": "none",
        },
        "Bearer user-token",
    ))

    assert result["type"] == "custom_skill_created"
    assert observed["url"].endswith("/skills/custom")
    assert observed["headers"] == {"Authorization": "Bearer user-token"}


def test_active_user_skills_use_the_signed_in_users_token(monkeypatch):
    observed = {}

    class FakeResponse:
        status_code = 200
        is_success = True

        def json(self):
            return {
                "enabledBuiltIns": ["create_quiz"],
                "customSkills": [{
                    "name": "Revision Coach",
                    "description": "Guide short revisions.",
                    "instructions": "Ask the learner what topic they want to review.",
                    "action": "none",
                }],
            }

    class FakeClient:
        def __init__(self, timeout):
            assert timeout == 10

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, headers):
            observed.update(url=url, headers=headers)
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    result = asyncio.run(get_active_user_skills("Bearer user-token"))

    assert result["enabledBuiltIns"] == ["create_quiz"]
    assert result["customSkills"][0]["name"] == "Revision Coach"
    assert observed["url"].endswith("/skills/active")
    assert observed["headers"] == {"Authorization": "Bearer user-token"}


def test_learning_data_skill_is_selectable_without_exposing_quiz_creation():
    tools = skill_harness.tools(["get_my_learning_data"])

    assert [tool["name"] for tool in tools] == ["get_my_learning_data"]
    assert "signed-in user" in tools[0]["description"]
    assert "create_quiz" not in skill_harness.instructions(["get_my_learning_data"])


def test_learning_data_skill_reads_only_authenticated_account_and_sanitizes_results(monkeypatch):
    observed = []

    class FakeResponse:
        status_code = 200
        is_success = True

        def __init__(self, payload):
            self.payload = payload

        def json(self):
            return self.payload

    class FakeClient:
        def __init__(self, timeout):
            assert timeout == 20

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, headers):
            observed.append((url, headers))
            if url.endswith("/courses"):
                return FakeResponse({"courses": [{
                    "title": "Biology",
                    "description": "Cell structure",
                    "lectures": ["lecture-id"],
                }]})
            if url.endswith("/quizzes/mine"):
                return FakeResponse({"quizzes": [{
                    "title": "Cells",
                    "mode": "teacher-led",
                    "accessCode": "secret-code",
                    "questionCount": 4,
                    "submissionCount": 2,
                }]})
            return FakeResponse({
                "user": {"role": "Student", "email": "private@example.test"},
                "stats": {"quizzesTaken": 3, "streak": 2, "totalStudyMinutes": 45},
            })

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    result = asyncio.run(skill_harness.execute(
        "get_my_learning_data",
        {"category": "overview"},
        "Bearer user-token",
    ))

    assert result["courses"]["relationship"] == "enrolled"
    assert result["courses"]["count"] == 1
    assert result["courses"]["items"][0]["lectureCount"] == 1
    assert result["quizzesCreated"]["createdCount"] == 1
    assert result["quizzesCreated"]["items"][0]["questionCount"] == 4
    assert result["progress"]["quizzesTaken"] == 3
    assert "secret-code" not in repr(result)
    assert "private@example.test" not in repr(result)
    assert len(observed) == 3
    assert all(headers == {"Authorization": "Bearer user-token"} for _, headers in observed)


@pytest.mark.parametrize("arguments", [
    {},
    {"category": "other-user"},
])
def test_learning_data_skill_rejects_invalid_categories(arguments):
    with pytest.raises(AIError) as error:
        asyncio.run(skill_harness.execute("get_my_learning_data", arguments, "Bearer user-token"))

    assert error.value.code == "SKILL_INVALID_ARGUMENTS"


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
