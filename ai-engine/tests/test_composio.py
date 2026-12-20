import asyncio

import jwt
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.routers.chatbot import MAX_TOOL_RESULT_CHARS, _bounded_result, _function_declarations
from app.services.composio import TOOLKITS, composio, integrations_status


def test_integration_status_only_reports_supported_toolkits():
    providers = integrations_status([
        {"id": "ca_gmail", "status": "ACTIVE", "toolkit": {"slug": "gmail"}},
        {"id": "ca_drive", "status": "INITIATED", "toolkit": {"slug": "googledrive"}},
        {"id": "ca_other", "status": "ACTIVE", "toolkit": {"slug": "slack"}},
    ])

    assert [(p["slug"], p["status"]) for p in providers] == [
        ("gmail", "connected"),
        ("googledrive", "pending"),
        ("googlesheets", "disconnected"),
        ("notion", "disconnected"),
    ]
    assert providers[0]["connectedAccountId"] == "ca_gmail"
    assert providers[1]["connectedAccountId"] == "ca_drive"
    assert TOOLKITS["notion"] == "Notion"


def test_composio_json_schema_is_accepted_by_gemini_tool_declarations():
    declarations = _function_declarations([{
        "name": "GMAIL_SEARCH_EMAILS",
        "description": "Search the connected user's inbox.",
        "parameters": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
    }])

    assert declarations[0].name == "GMAIL_SEARCH_EMAILS"
    assert declarations[0].parameters_json_schema["required"] == ["query"]


def test_search_tools_resolves_referenced_schemas(monkeypatch):
    calls = []

    async def request(method, path, *, params=None, body=None):
        calls.append((method, path, body))
        if path.endswith("/search"):
            return {
                "success": True,
                "results": [{
                    "primary_tool_slugs": ["GMAIL_FETCH_EMAILS"],
                    "related_tool_slugs": [],
                }],
                "tool_schemas": {
                    "GMAIL_FETCH_EMAILS": {
                        "hasFullSchema": False,
                        "schemaRef": {
                            "tool": "COMPOSIO_GET_TOOL_SCHEMAS",
                            "args": {"tool_slugs": ["GMAIL_FETCH_EMAILS"]},
                        },
                    },
                },
            }
        return {
            "result_type": "completed",
            "data": {
                "tool_schemas": {
                    "GMAIL_FETCH_EMAILS": {
                        "hasFullSchema": True,
                        "description": "Fetch emails from Gmail.",
                        "input_schema": {
                            "type": "object",
                            "properties": {"query": {"type": "string"}},
                        },
                    },
                },
            },
        }

    monkeypatch.setattr(composio, "request", request)
    tools = asyncio.run(composio.search_tools("session-id", "Search Gmail for recent email"))

    assert [tool["name"] for tool in tools] == ["GMAIL_FETCH_EMAILS"]
    assert tools[0]["parameters"]["properties"]["query"]["type"] == "string"
    assert calls[1][1].endswith("/execute")
    assert calls[1][2] == {
        "tool_slug": "COMPOSIO_GET_TOOL_SCHEMAS",
        "arguments": {"tool_slugs": ["GMAIL_FETCH_EMAILS"]},
    }


def test_large_tool_results_are_bounded_before_going_to_gemini():
    result = _bounded_result({"body": "x" * (MAX_TOOL_RESULT_CHARS + 1)})

    assert result["truncated"] is True
    assert len(result["preview"]) == MAX_TOOL_RESULT_CHARS


def test_disconnect_cannot_revoke_another_users_connection(monkeypatch):
    monkeypatch.setattr(settings, "COMPOSIO_API_KEY", "test-key")
    revoked = []

    async def list_accounts(user_id):
        assert user_id == "signed-in-user"
        return []

    async def disconnect_account(account_id):
        revoked.append(account_id)

    monkeypatch.setattr(composio, "list_accounts", list_accounts)
    monkeypatch.setattr(composio, "disconnect_account", disconnect_account)
    token = jwt.encode(
        {"sub": "signed-in-user", "type": "access"},
        settings.JWT_SECRET,
        algorithm="HS256",
    )

    with TestClient(app) as client:
        response = client.request(
            "DELETE",
            "/integrations/gmail",
            headers={"Authorization": f"Bearer {token}"},
            json={"connectedAccountId": "ca-another-users-account"},
        )

    assert response.status_code == 404
    assert revoked == []


def test_notion_uses_the_existing_user_scoped_composio_connect_flow(monkeypatch):
    monkeypatch.setattr(settings, "COMPOSIO_API_KEY", "test-key")
    calls = []

    async def list_accounts(user_id):
        assert user_id == "signed-in-user"
        return []

    async def create_session(user_id, toolkits):
        calls.append(("session", user_id, toolkits))
        return "session-id"

    async def create_link(session_id, toolkit, callback_url):
        calls.append(("link", session_id, toolkit, callback_url))
        return "https://connect.composio.dev/notion"

    async def delete_session(session_id):
        calls.append(("cleanup", session_id))

    monkeypatch.setattr(composio, "list_accounts", list_accounts)
    monkeypatch.setattr(composio, "create_session", create_session)
    monkeypatch.setattr(composio, "create_link", create_link)
    monkeypatch.setattr(composio, "delete_session", delete_session)
    token = jwt.encode(
        {"sub": "signed-in-user", "type": "access"},
        settings.JWT_SECRET,
        algorithm="HS256",
    )

    with TestClient(app) as client:
        response = client.post(
            "/integrations/notion/connect",
            headers={"Authorization": f"Bearer {token}"},
        )

    assert response.status_code == 200
    assert response.json()["redirectUrl"] == "https://connect.composio.dev/notion"
    assert calls[0] == ("session", "signed-in-user", ["notion"])
    assert calls[1][2] == "notion"
    assert calls[2] == ("cleanup", "session-id")
