import asyncio

import httpx
import jwt
import pytest

from app.core.config import settings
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


def _account_token(role):
    token = jwt.encode(
        {"sub": "507f1f77bcf86cd799439011", "role": role, "type": "access"}, settings.JWT_SECRET, algorithm="HS256",
    )
    return f"Bearer {token}"


class _FakeResponse:
    def __init__(self, payload, status_code=200):
        self.payload = payload
        self.status_code = status_code
        self.is_success = 200 <= status_code < 300

    def json(self):
        return self.payload


def _fake_api(monkeypatch, routes):
    """Replaces the HTTP client: each GET answers from routes (path without query -> payload or (status, payload))."""
    observed = []

    class FakeClient:
        def __init__(self, timeout):
            assert timeout == 20

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, headers):
            observed.append((url, headers))
            path = url.split("/api", 1)[-1].split("?")[0]
            answer = routes.get(path, (404, {"error": "Not found"}))
            status, payload = answer if isinstance(answer, tuple) else (200, answer)
            return _FakeResponse(payload, status)

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    return observed


def test_learning_data_skill_reads_only_authenticated_account_and_sanitizes_results(monkeypatch):
    from app.services import automatic_memories, memories

    async def fake_profile(user_id):
        assert user_id == "507f1f77bcf86cd799439011"
        return [{"category": "preference", "content": "Always reply in English.", "updatedAt": "2026-12-25"}]

    async def fake_mem0(user_id):
        return [{"memory": "Studies Python", "updated_at": "2026-12-20"}]

    monkeypatch.setattr(automatic_memories, "get_user_memories", fake_profile)
    monkeypatch.setattr(memories, "get_memories", fake_mem0)
    observed = _fake_api(monkeypatch, {
        "/auth/me": {"user": {"role": "Student", "name": "Ali", "passwordHash": "hash-value"},
                     "stats": {"quizzesTaken": 3, "streak": 2}},
        "/dashboard/student": {"assignmentsDue": [{"title": "Lab 3", "dueAt": "2026-12-30"}]},
        "/calendar/events": {"events": [{"title": "Midterm week", "start": "2027-01-04"}]},
        "/quizzes/mine": {"quizzes": [{"title": "Cells", "accessCode": "secret-code", "questionCount": 4}]},
        "/quizzes/shared-with-me": {"quizzes": []},
    })
    authorization = _account_token("Student")

    result = asyncio.run(skill_harness.execute(
        "get_my_learning_data",
        {"sections": ["profile", "dashboard", "calendar", "quizzes", "memories"]},
        authorization,
    ))

    sections = result["sections"]
    assert result["role"] == "Student" and "Asia/Karachi" in result["now"]
    assert sections["profile"]["stats"]["quizzesTaken"] == 3
    assert sections["dashboard"]["assignmentsDue"][0]["title"] == "Lab 3"
    assert sections["calendar"]["events"][0]["title"] == "Midterm week"
    assert sections["quizzes"]["/quizzes/mine"]["quizzes"][0]["questionCount"] == 4
    assert sections["memories"]["learningProfile"][0]["content"] == "Always reply in English."
    assert sections["memories"]["savedMemories"][0]["memory"] == "Studies Python"
    # Secrets never reach the model.
    assert "secret-code" not in repr(result)
    assert "hash-value" not in repr(result)
    # Only the signed-in user's own token is used, on the student's own routes, with an upcoming-events range.
    assert all(headers == {"Authorization": authorization} for _, headers in observed)
    calendar_url = next(url for url, _ in observed if "/calendar/events" in url)
    assert "from=" in calendar_url and "to=" in calendar_url
    assert not any("/dashboard/teacher" in url for url, _ in observed)


def test_learning_data_skill_uses_the_teacher_routes_and_reports_unavailable_sections(monkeypatch):
    observed = _fake_api(monkeypatch, {
        "/dashboard/teacher": {"stats": {"pendingGrading": 4}},
        "/notifications": (403, {"error": "Forbidden"}),
    })
    result = asyncio.run(skill_harness.execute(
        "get_my_learning_data", {"sections": ["dashboard", "applications", "notifications"]}, _account_token("Teacher"),
    ))
    assert result["sections"]["dashboard"]["stats"]["pendingGrading"] == 4
    assert "Not available" in result["sections"]["applications"]["error"]
    assert "Not available" in result["sections"]["notifications"]["error"]
    assert [url.split("/api", 1)[-1] for url, _ in observed] == ["/dashboard/teacher", "/notifications"]


def test_learning_data_skill_keeps_old_category_argument(monkeypatch):
    _fake_api(monkeypatch, {"/courses": {"courses": [{"title": "Biology"}]}})
    result = asyncio.run(skill_harness.execute(
        "get_my_learning_data", {"category": "courses"}, _account_token("Student"),
    ))
    assert result["sections"]["courses"]["courses"][0]["title"] == "Biology"


def test_learning_data_skill_shortens_large_data_to_fit_one_tool_result(monkeypatch):
    _fake_api(monkeypatch, {"/notifications": {"notifications": [
        {"title": f"Notice {n}", "body": "x" * 2000} for n in range(300)
    ]}})
    result = asyncio.run(skill_harness.execute(
        "get_my_learning_data", {"sections": ["notifications"]}, _account_token("Student"),
    ))
    import json as _json
    assert len(_json.dumps(result, ensure_ascii=True)) <= 15000
    listed = result["sections"]["notifications"]["notifications"]
    assert listed[0]["title"] == "Notice 0"
    assert "more not shown" in listed[-1]


def test_learning_data_skill_requires_a_valid_sign_in():
    with pytest.raises(AIError) as error:
        asyncio.run(skill_harness.execute("get_my_learning_data", {"sections": ["profile"]}, "Bearer not-a-token"))
    assert error.value.code == "SKILL_AUTH_REQUIRED"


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
