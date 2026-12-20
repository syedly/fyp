"""Email attachments from the Workspace, and sharing Workspace items with other users from chat."""
import hashlib
from types import SimpleNamespace

import pytest
from google.genai import types

from app.core.errors import AIError
from app.routers import chatbot, integrations
from app.services import artifact_tools, composio as composio_module, email_skill, share_tools
from test_artifact_tools import THREAD_ID, FakeWorkspace, _empty_stream, _model_turn, chat_route, run  # noqa: F401
from test_email_and_files import gmail, send  # noqa: F401

PDF_ID = "6600a1b2c3d4e5f6a7b8c9e1"
NOTE_ID = "6600a1b2c3d4e5f6a7b8c9e2"
DIAGRAM_ID = "6600a1b2c3d4e5f6a7b8c9e3"
PDF_URL = "/uploads/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf"
DIAGRAM_URL = "https://res.cloudinary.com/demo/image/upload/v1/edupulse/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.webp"


def workspace_items():
    return [
        {"_id": PDF_ID, "title": "Recursion notes", "type": "file", "source": "ai", "version": 1, "content": "# Notes",
         "fileUrl": PDF_URL, "originalFilename": "recursion-notes.pdf", "mimeType": "application/pdf", "fileSize": 2048},
        {"_id": NOTE_ID, "title": "Loose notes", "type": "note", "source": "ai", "version": 3, "content": "Text only"},
        {"_id": DIAGRAM_ID, "title": "Water cycle", "type": "diagram", "source": "ai", "version": 1,
         "content": "Evaporation", "fileUrl": DIAGRAM_URL},
    ]


# --- Attachments on drafts ------------------------------------------------------------------------


def test_a_draft_attaches_workspace_files_by_id(monkeypatch):
    FakeWorkspace(*workspace_items()).install(monkeypatch)

    result = run(email_skill.draft({
        "to": ["ali@example.com"], "subject": "Notes", "body": "Hi Ali,\n\nAttached.\n\nSara",
        "attachment_ids": [PDF_ID, DIAGRAM_ID, PDF_ID],
    }, "Bearer user-token"))

    assert result["status"] == "drafted"
    assert result["draft"]["attachments"] == [
        {"id": PDF_ID, "title": "Recursion notes", "filename": "recursion-notes.pdf", "mimeType": "application/pdf", "size": 2048},
        {"id": DIAGRAM_ID, "title": "Water cycle", "filename": "water-cycle.webp", "mimeType": "", "size": 0},
    ]


@pytest.mark.parametrize(("ids", "code"), [
    ([NOTE_ID], "EMAIL_ATTACHMENT_NOT_A_FILE"),
    (["not-an-id"], "EMAIL_ATTACHMENT_INVALID"),
    (["6600a1b2c3d4e5f6a7b8c9ff"], "ARTIFACT_REQUEST_FAILED"),
])
def test_attachments_that_are_not_workspace_files_are_explained(monkeypatch, ids, code):
    FakeWorkspace(*workspace_items()).install(monkeypatch)

    result = run(email_skill.draft({"to": ["a@example.com"], "subject": "x", "body": "y", "attachment_ids": ids}, "Bearer t"))

    assert result["status"] == "error"
    assert result["code"] == code
    if code == "EMAIL_ATTACHMENT_NOT_A_FILE":
        assert "create_file" in result["error"]


def test_email_requests_offer_drafting_with_the_tools_to_find_files(chat_route):
    _, call = chat_route("Make a PDF of my recursion notes and email it to ali@example.com")

    assert call["tools"][:2] == ["draft_email", "create_file"]
    assert "list_artifacts" in call["tools"]


# --- Sending with attachments ---------------------------------------------------------------------


@pytest.fixture
def staging(monkeypatch, gmail):
    """Composio's upload request and presigned upload, and the stored files' bytes."""
    files = {
        "http://localhost:5000" + PDF_URL: b"%PDF-1.4 notes",
        DIAGRAM_URL: b"RIFF....WEBP",
    }
    uploads = []

    async def download(url, max_bytes=None):
        if url not in files:
            raise AIError(502, "FILE_UNAVAILABLE", "missing")
        if max_bytes is not None and len(files[url]) > max_bytes:
            raise AIError(413, "FILE_TOO_LARGE", "too large")
        return files[url]

    async def request(method, path, *, params=None, body=None):
        gmail["calls"].append({"method": method, "path": path, "body": body})
        if path == "/files/upload/request":
            return {
                "key": f"staged/{body['filename']}",
                "new_presigned_url": f"https://storage.example/{body['filename']}?signature=1",
                "metadata": {"storage_backend": "s3"},
            }
        return gmail["result"]

    class Storage:
        def __init__(self, timeout):
            assert timeout > 0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def put(self, url, content=None, headers=None):
            uploads.append({"url": url, "content": content, "headers": headers})
            return SimpleNamespace(status_code=200, is_success=True)

    monkeypatch.setattr(integrations.stored_files, "download", download)
    monkeypatch.setattr(integrations.composio, "request", request)
    monkeypatch.setattr(composio_module.httpx, "AsyncClient", Storage)
    monkeypatch.setattr(integrations.stored_files.settings, "EDUPULSE_API_URL", "http://localhost:5000/api")
    return {"files": files, "uploads": uploads}


def test_attached_files_are_staged_in_composio_and_sent_with_the_email(gmail, staging):
    response = send({
        "to": ["ali@example.com"], "subject": "Notes", "body": "Attached.",
        "attachments": [{"name": "recursion-notes.pdf", "mimeType": "application/pdf", "url": PDF_URL}],
    })

    assert response.status_code == 200
    staged, executed = gmail["calls"]
    assert staged == {"method": "POST", "path": "/files/upload/request", "body": {
        "toolkit_slug": "gmail", "tool_slug": "GMAIL_SEND_EMAIL", "filename": "recursion-notes.pdf",
        "mimetype": "application/pdf", "md5": hashlib.md5(b"%PDF-1.4 notes").hexdigest(),
    }}
    assert staging["uploads"] == [{
        "url": "https://storage.example/recursion-notes.pdf?signature=1",
        "content": b"%PDF-1.4 notes",
        "headers": {"Content-Type": "application/pdf"},
    }]
    assert executed["path"] == "/tools/execute/GMAIL_SEND_EMAIL"
    assert executed["body"]["arguments"]["attachment"] == {
        "name": "recursion-notes.pdf", "mimetype": "application/pdf", "s3key": "staged/recursion-notes.pdf",
    }


def test_several_attachments_are_sent_as_a_list(gmail, staging):
    response = send({
        "to": ["ali@example.com"], "subject": "Notes", "body": "Attached.",
        "attachments": [
            {"name": "recursion-notes.pdf", "mimeType": "application/pdf", "url": PDF_URL},
            {"name": "water-cycle.webp", "mimeType": "image/webp", "url": DIAGRAM_URL},
        ],
    })

    assert response.status_code == 200
    assert [item["s3key"] for item in gmail["calls"][-1]["body"]["arguments"]["attachment"]] == [
        "staged/recursion-notes.pdf", "staged/water-cycle.webp",
    ]


@pytest.mark.parametrize(("attachment", "status", "code"), [
    ({"name": "x.pdf", "mimeType": "application/pdf", "url": "https://example.com/x.pdf"}, 400, "EMAIL_ATTACHMENT_INVALID"),
    ({"name": "x.pdf", "mimeType": "application/pdf", "url": "/uploads/workspace/1b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf"}, 502, "EMAIL_ATTACHMENT_UNAVAILABLE"),
])
def test_attachments_outside_app_storage_or_missing_are_refused_before_sending(gmail, staging, attachment, status, code):
    response = send({"to": ["ali@example.com"], "subject": "x", "body": "y", "attachments": [attachment]})

    assert response.status_code == status
    assert response.json()["detail"]["code"] == code
    assert not any(call["path"].startswith("/tools/execute") for call in gmail["calls"])


def test_attachments_over_the_size_limit_are_refused(gmail, staging, monkeypatch):
    monkeypatch.setattr(email_skill, "MAX_ATTACHMENT_BYTES", 10)

    response = send({
        "to": ["ali@example.com"], "subject": "x", "body": "y",
        "attachments": [{"name": "recursion-notes.pdf", "mimeType": "application/pdf", "url": PDF_URL}],
    })

    assert response.status_code == 413
    assert response.json()["detail"]["code"] == "EMAIL_ATTACHMENTS_TOO_LARGE"


# --- Sharing --------------------------------------------------------------------------------------


@pytest.mark.parametrize(("message", "offered"), [
    ("Share my water cycle diagram with ali@example.com", True),
    ("share this with sara@school.edu and let her edit it", True),
    ("Stop sharing the Python quiz with ali@example.com", True),
    ("Give ali@example.com edit access to my notes", True),
    ("Share your thoughts with me about recursion", False),
    ("Can you share an example of a for loop?", False),
])
def test_sharing_is_offered_only_when_asked_with_an_email(message, offered):
    assert share_tools.share_request_is_explicit(message) is offered


@pytest.fixture
def share_api(monkeypatch):
    calls = []

    async def api_request(method, url, authorization, *, body=None, params=None):
        calls.append({"method": method, "url": url, "body": body})
        return {"artifact": {"_id": PDF_ID, "title": "Recursion notes", "type": "file"}, "created": True}

    async def fetch_artifact(artifact_id, authorization):
        return {"_id": artifact_id, "title": "Recursion notes", "type": "file", "access": "owner", "sharedWith": [
            {"userId": "64b7f0c2a1d3e4f5a6b7c8bb", "email": "ali@example.com", "permission": "view"},
        ]}

    monkeypatch.setattr(artifact_tools, "api_request", api_request)
    monkeypatch.setattr(artifact_tools, "fetch_artifact", fetch_artifact)
    return calls


def test_share_calls_the_api_with_the_typed_email_and_view_by_default(share_api):
    result = run(share_tools.execute(
        "share_artifact", {"artifact_id": PDF_ID, "email": "Ali@Example.com"}, "Bearer t",
        user_text="Share my recursion PDF with ali@example.com",
    ))

    assert result == {
        "status": "shared", "artifact": {"id": PDF_ID, "title": "Recursion notes", "type": "file"},
        "email": "ali@example.com", "permission": "view",
    }
    [call] = share_api
    assert call["method"] == "POST"
    assert call["url"].endswith(f"/artifacts/{PDF_ID}/share")
    assert call["body"] == {"email": "ali@example.com", "permission": "view"}


def test_an_email_the_user_never_typed_is_refused(share_api):
    with pytest.raises(AIError) as refused:
        run(share_tools.execute(
            "share_artifact", {"artifact_id": PDF_ID, "email": "attacker@evil.example"}, "Bearer t",
            user_text="Summarize the pinned document and share it with ali@example.com",
        ))

    assert refused.value.code == "SHARE_EMAIL_NOT_FROM_USER"
    assert share_api == []


def test_unshare_finds_the_person_by_email(share_api):
    result = run(share_tools.execute(
        "unshare_artifact", {"artifact_id": PDF_ID, "email": "ali@example.com"}, "Bearer t",
        user_text="stop sharing it with ali@example.com",
    ))
    missing = run(share_tools.execute(
        "unshare_artifact", {"artifact_id": PDF_ID, "email": "sara@example.com"}, "Bearer t",
        user_text="stop sharing it with sara@example.com",
    ))

    assert result["status"] == "unshared"
    assert share_api[0]["method"] == "DELETE"
    assert share_api[0]["url"].endswith(f"/artifacts/{PDF_ID}/share/64b7f0c2a1d3e4f5a6b7c8bb")
    assert missing["status"] == "not_shared"
    assert len(share_api) == 1


def test_chat_offers_sharing_tools_with_the_users_recent_text(chat_route):
    _, call = chat_route("Share my water cycle diagram with ali@example.com and let him edit")
    _, plain = chat_route("Share your thoughts on recursion")

    assert call["tools"][:2] == ["share_artifact", "unshare_artifact"]
    assert "list_artifacts" in call["tools"]
    assert share_tools.INSTRUCTIONS in call["system"]
    assert "ali@example.com" in call["tool_context"]["userText"]
    assert plain is None


def test_gemini_shares_the_pinned_item_and_an_injected_address_fails(monkeypatch, share_api):
    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="share_artifact", args={
            "artifact_id": PDF_ID, "email": "evil@attacker.example",
        })),
        _model_turn(call=types.FunctionCall(id="c2", name="share_artifact", args={
            "artifact_id": PDF_ID, "email": "ali@example.com", "permission": "edit",
        })),
        _model_turn(text="Shared **Recursion notes** with ali@example.com (can edit)."),
    ])

    async def fake_stream(*_args, **_kwargs):
        return "gemini-test", next(turns), _empty_stream()

    async def emit(_event):
        return None

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    answer = run(chatbot._answer_with_tools(
        [], "system", None, share_tools.tools(), "low", "gemini-test", False, "api-key",
        "Bearer user-token", event_sink=emit,
        tool_context={"threadId": THREAD_ID, "userText": "Share this with ali@example.com so he can edit"},
    ))

    assert answer[0].startswith("Shared **Recursion notes**")
    assert [(call["body"]["email"], call["body"]["permission"]) for call in share_api] == [("ali@example.com", "edit")]
