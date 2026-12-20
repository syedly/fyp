import asyncio

import httpx
import pytest

from app.core.errors import AIError
from app.routers.chatbot import _schedule_management_is_needed
from app.services import schedule_tools


def test_schedule_tools_are_registered_with_expected_names_and_fields():
    tools = {tool["name"]: tool for tool in schedule_tools.tools()}

    assert set(tools) == {
        "create_schedule",
        "list_schedules",
        "update_schedule",
        "delete_schedule",
    }
    assert tools["create_schedule"]["parameters"]["required"] == [
        "title",
        "prompt",
        "cron_expression",
    ]
    assert "Asia/Karachi" in schedule_tools.instructions()


@pytest.mark.parametrize("message", [
    "Set a daily reminder at 9 PM for Python loops revision",
    "Pause my Python schedule",
    "Show me all my schedules",
    "Every Wednesday at 6 PM, quiz me on biology",
])
def test_schedule_intent_enables_schedule_tools(message):
    assert _schedule_management_is_needed(message, [])


def test_schedule_follow_up_keeps_tools_available():
    from app.routers.chatbot import ChatTurn

    assert _schedule_management_is_needed("9 PM in Karachi", [
        ChatTurn(role="user", text="Set a daily reminder for Python loops"),
        ChatTurn(role="assistant", text="What time and timezone should I use?"),
    ])
    assert _schedule_management_is_needed("Pause the second one", [
        ChatTurn(role="user", text="Show me all my schedules"),
        ChatTurn(role="assistant", text="I found two schedules."),
    ])


def test_create_schedule_calls_authenticated_server_api(monkeypatch):
    observed = {}

    class FakeResponse:
        is_success = True

        def json(self):
            return {"schedule": {"_id": "schedule-1", "title": "Python revision"}}

    class FakeClient:
        def __init__(self, timeout):
            observed["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def request(self, method, url, json, headers):
            observed.update(method=method, url=url, body=json, headers=headers)
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    result = asyncio.run(schedule_tools.execute(
        "create_schedule",
        {
            "title": "Python revision",
            "prompt": "Review Python loops.",
            "cron_expression": "0 21 * * *",
            "timezone": "Asia/Karachi",
        },
        "Bearer user-access-token",
    ))

    assert result["schedule"]["_id"] == "schedule-1"
    assert observed["method"] == "POST"
    assert observed["url"].endswith("/schedules")
    assert observed["headers"] == {"Authorization": "Bearer user-access-token"}
    assert observed["body"]["createdBy"] == "ai_tool"
    assert observed["body"]["cronExpression"] == "0 21 * * *"


@pytest.mark.parametrize(
    ("name", "arguments", "expected_method", "expected_path", "expected_body"),
    [
        ("list_schedules", {}, "GET", "/schedules", None),
        (
            "update_schedule",
            {"schedule_id": "schedule-1", "title": "New title", "status": "paused"},
            "PATCH",
            "/schedules/schedule-1",
            {"title": "New title", "status": "paused"},
        ),
        ("delete_schedule", {"schedule_id": "schedule-1"}, "DELETE", "/schedules/schedule-1", None),
    ],
)
def test_schedule_tools_call_authenticated_management_endpoints(
    monkeypatch, name, arguments, expected_method, expected_path, expected_body
):
    observed = {}

    class FakeResponse:
        is_success = True

        def json(self):
            return {"success": True}

    class FakeClient:
        def __init__(self, timeout):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def request(self, method, url, json, headers):
            observed.update(method=method, url=url, body=json, headers=headers)
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    asyncio.run(schedule_tools.execute(name, arguments, "Bearer user-access-token"))

    assert observed["method"] == expected_method
    assert observed["url"].endswith(expected_path)
    assert observed["body"] == expected_body
    assert observed["headers"] == {"Authorization": "Bearer user-access-token"}


def test_schedule_tool_surfaces_server_validation_errors(monkeypatch):
    class FakeResponse:
        is_success = False
        status_code = 400

        def json(self):
            return {"error": "cronExpression: must be a valid cron expression", "code": "VALIDATION_ERROR"}

    class FakeClient:
        def __init__(self, timeout):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def request(self, *args, **kwargs):
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    with pytest.raises(AIError) as error:
        asyncio.run(schedule_tools.execute(
            "create_schedule",
            {"title": "Test", "prompt": "Do work.", "cron_expression": "not-cron"},
            "Bearer user-access-token",
        ))

    assert error.value.code == "VALIDATION_ERROR"
    assert "valid cron" in error.value.message
