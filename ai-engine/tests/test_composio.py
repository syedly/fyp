import jwt
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.routers.chatbot import MAX_TOOL_RESULT_CHARS, _bounded_result, _function_declarations
from app.services.composio import composio, integrations_status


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
    ]
    assert providers[0]["connectedAccountId"] == "ca_gmail"
    assert providers[1]["connectedAccountId"] == "ca_drive"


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
