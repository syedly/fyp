"""Email drafts (sent only after the user clicks Send) and files the assistant creates."""
import io
import json
import zipfile
from types import SimpleNamespace
from xml.etree import ElementTree

import jwt
import pytest
from fastapi.testclient import TestClient
from google.genai import types

from app.core.config import settings
from app.core.errors import AIError
from app.core.rate_limit import RateLimiter
from app.main import app
from app.routers import chatbot, integrations
from app.services import document_files, email_skill, file_skill
from app.services.chat_attachments import document_text
from test_artifact_tools import THREAD_ID, _empty_stream, _model_turn, chat_route, run  # noqa: F401

USER_ID = "64b7f0c2a1d3e4f5a6b7c8aa"
ARTIFACT_ID = "6600a1b2c3d4e5f6a7b8c9e0"


def bearer(user_id=USER_ID):
    token = jwt.encode({"sub": user_id, "type": "access"}, settings.JWT_SECRET, algorithm="HS256")
    return f"Bearer {token}"


# --- When the tools are offered -------------------------------------------------------------------


@pytest.mark.parametrize("message", [
    "Send an email to ali@example.com about tomorrow's quiz",
    "Email my teacher that I will be late to class",
    "Write a mail to sara@school.edu asking for the lecture notes",
    "Can you draft an email to my professor asking for an extension?",
    "please email ahmed@example.com the summary",
    "send this to ali@example.com",
    "Compose a short e-mail to the class about the project deadline",
])
def test_email_drafting_is_offered_for_requests_to_email_someone(message):
    assert email_skill.email_request_is_explicit(message)


@pytest.mark.parametrize("message", [
    "What is an email address?",
    "Summarize my latest emails",
    "How many emails did I get today?",
    "Check my mail for anything from my teacher",
    "Explain recursion with an example",
])
def test_email_drafting_stays_off_for_other_requests(message):
    assert not email_skill.email_request_is_explicit(message)


def test_a_follow_up_about_the_last_draft_offers_drafting_again():
    drafted = [
        chatbot.ChatTurn(role="user", text="Email ali@example.com about the quiz"),
        chatbot.ChatTurn(role="assistant", text='Draft ready.\n[Email draft (draft) to: ali@example.com; subject: "Quiz"]'),
    ]
    plain = [
        chatbot.ChatTurn(role="user", text="Explain recursion"),
        chatbot.ChatTurn(role="assistant", text="Sure, here is some advice."),
    ]

    assert email_skill.email_request_is_explicit("Make it more formal", drafted)
    assert email_skill.email_request_is_explicit("send it", drafted)
    assert not email_skill.email_request_is_explicit("Make it more formal", plain)


@pytest.mark.parametrize("message", [
    "Make a PDF of my recursion notes",
    "create a md file with the summary",
    "Export this as a CSV",
    "Give me a Word document of the lesson plan",
    "convert it to docx",
    "Save these notes as a text file",
    "generate a json file of the quiz questions",
    "Create a file with these notes",
    "I need a PDF version of this answer",
])
def test_file_creation_is_offered_for_requests_for_a_file(message):
    assert file_skill.file_request_is_explicit(message)


@pytest.mark.parametrize("message", [
    "What is a PDF?",
    "Explain the CSV format",
    "How do I read a CSV in pandas?",
    "Summarize the attached document",
    "Explain recursion with an example",
])
def test_file_creation_stays_off_for_other_requests(message):
    assert not file_skill.file_request_is_explicit(message)


# --- Drafting -------------------------------------------------------------------------------------


def test_a_draft_is_checked_and_cleaned_but_never_sent():
    result = run(email_skill.draft({
        "to": ["Ali@Example.com", "ali@example.com, sara@school.edu"],
        "cc": "teacher@school.edu",
        "subject": "  Quiz   tomorrow ",
        "body": "Hi Ali,\r\n\r\nSee you at the quiz.\r\n\r\nThanks",
    }))

    assert result["status"] == "drafted"
    assert result["draft"] == {
        "to": ["Ali@Example.com", "sara@school.edu"],
        "cc": ["teacher@school.edu"],
        "bcc": [],
        "subject": "Quiz tomorrow",
        "body": "Hi Ali,\n\nSee you at the quiz.\n\nThanks",
        "attachments": [],
    }
    assert "NOT been sent" in result["note"]


@pytest.mark.parametrize(("fields", "code"), [
    ({"to": [], "subject": "Hi", "body": "Hello"}, "EMAIL_RECIPIENT_REQUIRED"),
    ({"to": ["not-an-address"], "subject": "Hi", "body": "Hello"}, "EMAIL_INVALID_ADDRESS"),
    ({"to": ["a@example.com"], "subject": "Hi", "body": "  "}, "EMAIL_BODY_REQUIRED"),
    ({"to": [f"user{n}@example.com" for n in range(11)], "subject": "Hi", "body": "Hello"}, "EMAIL_TOO_MANY_RECIPIENTS"),
    ({"to": ["a@example.com"], "subject": "x" * 251, "body": "Hello"}, "EMAIL_SUBJECT_TOO_LONG"),
])
def test_invalid_drafts_are_explained_to_the_model(fields, code):
    result = run(email_skill.draft(fields))

    assert result["status"] == "error"
    assert result["code"] == code


def test_gmail_arguments_put_the_first_recipient_in_to_and_the_rest_alongside():
    draft = email_skill.validate_draft({
        "to": ["a@example.com", "b@example.com"], "bcc": ["c@example.com"], "subject": "Hi", "body": "Hello",
    })

    assert email_skill.gmail_arguments(draft) == {
        "recipient_email": "a@example.com",
        "extra_recipients": ["b@example.com"],
        "bcc": ["c@example.com"],
        "subject": "Hi",
        "body": "Hello",
        "is_html": False,
    }


def test_gemini_drafting_shows_the_draft_and_cannot_draft_twice_in_one_reply(monkeypatch):
    sent = []
    monkeypatch.setattr(integrations.composio, "execute_action", lambda *args, **kwargs: sent.append(args))
    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="draft_email", args={
            "to": ["ali@example.com"], "subject": "Quiz", "body": "Hi Ali,\n\nThe quiz is tomorrow.\n\nSara",
        })),
        _model_turn(call=types.FunctionCall(id="c2", name="draft_email", args={
            "to": ["ali@example.com"], "subject": "Quiz again", "body": "Hi",
        })),
        _model_turn(text="Your draft is ready. Review it and click Send."),
    ])
    events = []

    async def fake_stream(*_args, **_kwargs):
        return "gemini-test", next(turns), _empty_stream()

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    answer = run(chatbot._answer_with_tools(
        [], "system", None, [email_skill.TOOL], "low", "gemini-test", False, "api-key",
        "Bearer user-token", event_sink=emit, tool_context={"threadId": THREAD_ID},
    ))

    assert answer[0] == "Your draft is ready. Review it and click Send."
    assert [event["emailDraft"]["subject"] for event in events if "emailDraft" in event] == ["Quiz"]
    assert "Drafting your email…" in [event.get("status") for event in events]
    assert sent == [], "drafting never sends"


def test_chat_offers_drafting_with_its_instructions(chat_route):
    response, call = chat_route("Send an email to ali@example.com about the quiz")

    assert response.status_code == 200
    # create_file (to attach a note as a PDF) and the Workspace tools (to find files) come along.
    assert call["tools"] == [
        "draft_email", "create_file", "list_artifacts", "get_artifact", "create_artifact", "update_artifact",
    ]
    assert email_skill.INSTRUCTIONS in call["system"]


def test_chat_never_offers_drafting_during_an_active_quiz(chat_route):
    _, call = chat_route("Send an email to ali@example.com about the quiz", isActiveTest=True)

    assert call is None


# --- Sending a reviewed draft ---------------------------------------------------------------------


@pytest.fixture
def gmail(monkeypatch):
    """A connected Gmail account in Composio; records what is sent."""
    state = {"accounts": [
        {"id": "ca_drive", "toolkit": {"slug": "googledrive"}, "status": "ACTIVE"},
        {"id": "ca_gmail", "toolkit": {"slug": "gmail"}, "status": "ACTIVE"},
    ], "result": {"successful": True, "error": None, "data": {"id": "msg-123"}}, "calls": []}
    monkeypatch.setattr(settings, "COMPOSIO_API_KEY", "test-composio-key")
    monkeypatch.setattr(integrations, "email_limiter", RateLimiter(window_seconds=3600))

    async def list_accounts(user_id):
        state["listed_for"] = user_id
        return state["accounts"]

    async def request(method, path, *, params=None, body=None):
        state["calls"].append({"method": method, "path": path, "body": body})
        return state["result"]

    monkeypatch.setattr(integrations.composio, "list_accounts", list_accounts)
    monkeypatch.setattr(integrations.composio, "request", request)
    return state


def send(body, authorization=None):
    with TestClient(app) as client:
        return client.post(
            "/integrations/gmail/send",
            json=body,
            headers={"Authorization": authorization or bearer()},
        )


def test_a_confirmed_draft_is_sent_from_the_users_own_gmail(gmail):
    response = send({
        "to": ["ali@example.com", "sara@example.com"], "cc": [], "bcc": [], "subject": "Quiz",
        "body": "Hi both,\n\nThe quiz is tomorrow.",
    })

    assert response.status_code == 200
    assert response.json() == {"status": "sent", "messageId": "msg-123"}
    assert gmail["listed_for"] == USER_ID
    assert gmail["calls"] == [{
        "method": "POST",
        "path": "/tools/execute/GMAIL_SEND_EMAIL",
        "body": {
            "connected_account_id": "ca_gmail",
            "user_id": USER_ID,
            "arguments": {
                "recipient_email": "ali@example.com",
                "extra_recipients": ["sara@example.com"],
                "subject": "Quiz",
                "body": "Hi both,\n\nThe quiz is tomorrow.",
                "is_html": False,
            },
        },
    }]


def test_sending_needs_a_connected_gmail(gmail):
    gmail["accounts"] = [{"id": "ca_gmail", "toolkit": {"slug": "gmail"}, "status": "EXPIRED"}]

    response = send({"to": ["ali@example.com"], "subject": "Quiz", "body": "Hi"})

    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "GMAIL_NOT_CONNECTED"
    assert gmail["calls"] == []


def test_a_gmail_refusal_is_reported(gmail):
    gmail["result"] = {"successful": False, "error": "Request had insufficient authentication scopes.", "data": {}}

    response = send({"to": ["ali@example.com"], "subject": "Quiz", "body": "Hi"})

    assert response.status_code == 502
    assert response.json()["detail"] == {
        "error": "Gmail did not send the email: Request had insufficient authentication scopes.",
        "code": "GMAIL_SEND_FAILED",
    }


def test_invalid_addresses_are_refused_before_gmail_is_called(gmail):
    response = send({"to": ["not-an-address"], "subject": "Quiz", "body": "Hi"})

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "EMAIL_INVALID_ADDRESS"
    assert gmail["calls"] == []


def test_sending_is_limited_per_user_per_hour(gmail, monkeypatch):
    monkeypatch.setattr(settings, "EMAIL_SENDS_PER_HOUR", 1)
    body = {"to": ["ali@example.com"], "subject": "Quiz", "body": "Hi"}

    assert send(body).status_code == 200
    limited = send(body)

    assert limited.status_code == 429
    assert limited.json()["detail"]["code"] == "EMAIL_RATE_LIMITED"
    assert len(gmail["calls"]) == 1


def test_sending_requires_a_signed_in_user(gmail):
    with TestClient(app) as client:
        response = client.post("/integrations/gmail/send", json={"to": ["a@example.com"], "subject": "x", "body": "y"})

    assert response.status_code in (401, 403, 422), "a request without a login is refused"
    assert gmail["calls"] == []


# --- Files ----------------------------------------------------------------------------------------

NOTES = """# Recursion notes

A function that **calls itself** – with a *base case*.

## Steps
1. Define the base case
2. Reduce the problem

- Factorial: n × (n − 1)!

```python
def fact(n):
    return 1 if n <= 1 else n * fact(n - 1)
```

| n | fact(n) |
|---|---|
| 5 | 120 |
"""


def test_markdown_becomes_a_readable_multi_part_pdf():
    pdf = document_files.pdf_bytes("Recursion notes", NOTES)
    text = document_text(pdf, ".pdf")

    assert pdf.startswith(b"%PDF-")
    assert text.count("Recursion notes") == 1, "a note that starts with its title does not repeat it"
    for expected in ("calls itself - with a base case", "1. Define the base case", "Factorial: n", "def fact(n):", "120", "Page 1 of 1"):
        assert expected in text


def test_markdown_becomes_a_word_document_that_keeps_any_script():
    docx = document_files.docx_bytes("Notes", NOTES + "\nاردو نوٹس\n")

    with zipfile.ZipFile(io.BytesIO(docx)) as archive:
        assert archive.namelist()[0] == "[Content_Types].xml"
        for name in archive.namelist():
            ElementTree.fromstring(archive.read(name))
    text = document_text(docx, ".docx")
    assert "n × (n − 1)!" in text and "اردو نوٹس" in text and "fact(n)" in text


def test_markdown_structure_and_inline_styles_are_recognised():
    blocks = document_files.markdown_blocks(NOTES)

    assert [block["kind"] for block in blocks] == ["heading", "paragraph", "heading", "numbered", "bullets", "code", "table"]
    assert document_files.inline_runs("**bold** and *it* and `code` and snake_case_name") == [
        ("bold", True, False, False), (" and ", False, False, False), ("it", False, True, False),
        (" and ", False, False, False), ("code", False, False, True), (" and snake_case_name", False, False, False),
    ]


@pytest.mark.parametrize(("title", "extension", "expected"), [
    ("Recursion Notes: Part 1!", "pdf", "recursion-notes-part-1.pdf"),
    ("اردو نوٹس", "docx", "document.docx"),
    ("  Café menu  ", "csv", "cafe-menu.csv"),
])
def test_file_names_are_safe(title, extension, expected):
    assert file_skill._filename(title, extension) == expected


@pytest.fixture
def workspace_upload(monkeypatch):
    """Stands in for POST /api/artifacts/upload and records what was uploaded."""
    uploads = []

    class Client:
        def __init__(self, timeout):
            assert timeout > 0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, headers=None, data=None, files=None):
            filename, content, mime = files["file"]
            uploads.append({"url": url, "headers": headers, "data": data, "filename": filename, "bytes": content, "mime": mime})
            artifact = {"_id": ARTIFACT_ID, "title": data["title"], "type": "file", "version": 1, "source": "ai"}
            return SimpleNamespace(status_code=201, is_success=True, json=lambda: {"artifact": artifact})

    monkeypatch.setattr(file_skill.httpx, "AsyncClient", Client)
    return uploads


def test_a_pdf_is_rendered_and_saved_to_the_users_workspace(workspace_upload):
    result = run(file_skill.execute(
        {"title": "Recursion notes", "format": "pdf", "content": NOTES}, "Bearer user-token", thread_id=THREAD_ID,
    ))

    assert result["status"] == "created"
    assert result["artifact"] == {"id": ARTIFACT_ID, "title": "Recursion notes", "type": "file", "version": 1}
    [upload] = workspace_upload
    assert upload["url"] == f"{settings.EDUPULSE_API_URL.rstrip('/')}/artifacts/upload"
    assert upload["headers"] == {"Authorization": "Bearer user-token"}
    assert upload["data"] == {"title": "Recursion notes", "source": "ai", "threadId": THREAD_ID, "content": NOTES}
    assert upload["filename"] == "recursion-notes.pdf" and upload["mime"] == "application/pdf"
    assert upload["bytes"].startswith(b"%PDF-")


def test_text_formats_are_saved_as_is_and_json_is_checked(workspace_upload):
    run(file_skill.execute({"title": "Marks", "format": "csv", "content": "name,mark\nAli,9"}, "Bearer t"))
    run(file_skill.execute({"title": "Quiz", "format": "json", "content": '{"q": 1}'}, "Bearer t"))

    assert workspace_upload[0]["bytes"] == b"name,mark\nAli,9\n"
    assert "content" not in workspace_upload[0]["data"], "the server reads text files' text itself"
    assert json.loads(workspace_upload[1]["bytes"]) == {"q": 1}
    with pytest.raises(AIError) as invalid:
        run(file_skill.execute({"title": "Quiz", "format": "json", "content": "{nope"}, "Bearer t"))
    assert invalid.value.code == "FILE_INVALID_JSON"


def test_a_pdf_in_a_script_the_pdf_fonts_cannot_show_is_refused_before_saving(workspace_upload):
    with pytest.raises(AIError) as refused:
        run(file_skill.execute(
            {"title": "Notes", "format": "pdf", "content": "یہ اردو میں لکھے گئے نوٹس ہیں جو بہت مفید ہیں"}, "Bearer t",
        ))

    assert refused.value.code == "PDF_SCRIPT_UNSUPPORTED"
    assert workspace_upload == []


@pytest.mark.parametrize(("arguments", "code"), [
    ({"title": "", "format": "pdf", "content": "x"}, "FILE_TITLE_REQUIRED"),
    ({"title": "T", "format": "exe", "content": "x"}, "FILE_FORMAT_UNSUPPORTED"),
    ({"title": "T", "format": "md", "content": " "}, "FILE_CONTENT_REQUIRED"),
    ({"title": "T", "format": "csv", "content": ",\n1"}, "FILE_INVALID_CSV"),
])
def test_invalid_file_requests_are_refused(workspace_upload, arguments, code):
    with pytest.raises(AIError) as refused:
        run(file_skill.execute(arguments, "Bearer t"))

    assert refused.value.code == code
    assert workspace_upload == []


def test_gemini_creates_a_file_and_the_reply_links_to_it(monkeypatch, workspace_upload):
    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="create_file", args={
            "title": "Recursion notes", "format": "md", "content": NOTES,
        })),
        _model_turn(text="Created recursion-notes.md in your Workspace."),
    ])
    events = []

    async def fake_stream(*_args, **_kwargs):
        return "gemini-test", next(turns), _empty_stream()

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    run(chatbot._answer_with_tools(
        [], "system", None, [file_skill.TOOL], "low", "gemini-test", False, "api-key",
        "Bearer user-token", event_sink=emit, tool_context={"threadId": THREAD_ID},
    ))

    assert [event["artifact"] for event in events if "artifact" in event] == [{
        "id": ARTIFACT_ID, "title": "Recursion notes", "type": "file", "version": 1, "action": "created",
    }]
    assert workspace_upload[0]["data"]["threadId"] == THREAD_ID


def test_chat_offers_file_creation_with_its_instructions(chat_route):
    _, plain = chat_route("Make a PDF about the water cycle")
    _, from_workspace = chat_route("Make a PDF of my recursion notes")

    assert plain["tools"] == ["create_file"]
    assert file_skill.INSTRUCTIONS in plain["system"]
    # "my recursion notes" may be in the Workspace, so the tools to find it come too.
    assert from_workspace["tools"] == ["create_file", "list_artifacts", "get_artifact", "create_artifact", "update_artifact"]
