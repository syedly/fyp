"""Regression tests for "gmail pr share kr dow gmail sa atach kr dow is file ko": email requests in any
wording reach draft_email with the chat's file attached, in-app sharing stays separate, and a Gmail
lookup that returns plain text no longer cuts the answer off."""
import pytest
from google.genai import types

from app.core.errors import AIError
from app.routers import chatbot
from app.services import artifact_tools, email_skill, share_tools
from test_artifact_tools import THREAD_ID, FakeWorkspace, _empty_stream, _model_turn, chat_route, run  # noqa: F401

FILE_ID = "6800a1b2c3d4e5f6a7b8c9d0"
REPORTED_REQUEST = "gmail pr share kr dow gmail sa atach kr dow is file ko"


def made_in_this_chat():
    return {
        "_id": FILE_ID, "title": "OS Deadlocks Summary", "type": "file", "source": "ai", "version": 1,
        "threadId": THREAD_ID, "fileUrl": "/uploads/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf",
        "originalFilename": "os-deadlocks-summary.pdf", "mimeType": "application/pdf", "fileSize": 3100,
        "content": "# OS Deadlocks",
    }


@pytest.mark.parametrize("message", [
    REPORTED_REQUEST,
    "send via gmail to hassan@valery.ca",
    "is file ko hassan@valery.ca pr email kr do",
    "mail bhej do sir ko",
    "attach this PDF and send it to hassan@valery.ca",
    "email this file to hassan@valery.ca",
])
def test_email_requests_in_any_wording_reach_the_draft_tool(message):
    assert email_skill.email_request_is_explicit(message)


def test_follow_ups_to_an_email_request_keep_the_draft_tool():
    asked = [
        chatbot.ChatTurn(role="user", text=REPORTED_REQUEST),
        chatbot.ChatTurn(role="assistant", text="I can't access Gmail right now."),
    ]
    offered = [
        chatbot.ChatTurn(role="user", text="share this file you made right now with hassan@valery.ca"),
        chatbot.ChatTurn(role="assistant", text="hassan@valery.ca has no EduPulse account. Want me to send it through Gmail instead?"),
    ]

    assert email_skill.email_request_is_explicit("ab check kro k kr skty hoo", asked)
    assert email_skill.email_request_is_explicit("haan", offered)
    assert email_skill.email_request_is_explicit("yes please", offered)
    assert not email_skill.email_request_is_explicit("Explain recursion", [])


def test_the_reported_request_gets_the_draft_tool_and_the_chats_file_ids(monkeypatch, chat_route):
    FakeWorkspace(made_in_this_chat()).install(monkeypatch)
    history = [
        {"role": "user", "text": "Spawn a sub-agent to research OS deadlocks and save a PDF summary"},
        {"role": "assistant", "text": "Done.\n[Artifact: OS Deadlocks Summary (v1, file)]"},
    ]

    response, call = chat_route(REPORTED_REQUEST, threadId=THREAD_ID, history=history)

    assert response.status_code == 200
    assert call["tools"][:2] == ["draft_email", "create_file"]
    assert "list_artifacts" in call["tools"]
    system = call["system"]
    assert email_skill.INSTRUCTIONS in system
    assert "Workspace items made in this chat" in system
    assert f'id {FILE_ID}: "OS Deadlocks Summary" (file, os-deadlocks-summary.pdf; v1; has a file that can be attached)' in system
    # The wording that made the assistant refuse to send because Gmail lookups are read-only is gone.
    assert "Never send, edit, delete, share" not in system
    assert "unless read-only\ntools are provided" not in system
    assert "Read-only connected-app tools never stop you from using these." in system
    assert "Recipients do not need an EduPulse account" in system


def test_in_app_sharing_and_gmail_have_separate_instructions():
    assert "needs an EduPulse account" in share_tools.INSTRUCTIONS
    assert "use draft_email with the file attached instead of share_artifact" in share_tools.INSTRUCTIONS
    assert "offer to send the file through Gmail instead" in share_tools.INSTRUCTIONS
    assert "Recipients do not need an EduPulse account" in email_skill.INSTRUCTIONS
    assert "Never say you cannot send or attach because of read-only access" in email_skill.INSTRUCTIONS
    assert "Never paste Workspace or /uploads links into the email" in email_skill.INSTRUCTIONS


def test_sharing_with_an_unregistered_email_offers_gmail_instead(monkeypatch):
    async def no_account(*_args, **_kwargs):
        raise AIError(404, "SHARE_USER_NOT_FOUND", "No EduPulse account uses hassan@valery.ca.")

    monkeypatch.setattr(artifact_tools, "api_request", no_account)

    result = run(share_tools.execute(
        "share_artifact", {"artifact_id": FILE_ID, "email": "hassan@valery.ca"}, "Bearer t",
        user_text="share this file you made right now with hassan@valery.ca",
    ))

    assert result["status"] == "no_account"
    assert "offer to send the file through Gmail instead" in result["note"]


def test_the_draft_attaches_the_real_file_for_any_recipient(monkeypatch):
    FakeWorkspace(made_in_this_chat()).install(monkeypatch)

    result = run(email_skill.draft({
        "to": ["hassan@valery.ca"], "subject": "OS Deadlocks summary", "body": "Hi,\n\nAttached.\n\nThanks",
        "attachment_ids": [FILE_ID],
    }, "Bearer user-token"))

    assert result["status"] == "drafted"
    assert result["draft"]["attachments"] == [{
        "id": FILE_ID, "title": "OS Deadlocks Summary", "filename": "os-deadlocks-summary.pdf",
        "mimeType": "application/pdf", "size": 3100,
    }]


def connected_app_tool(name):
    return {"name": name, "description": "Read the user's Gmail profile.", "parameters": {"type": "object", "properties": {}}}


@pytest.mark.parametrize("composio_result", [
    {"result_type": "completed", "data": "Email address: hassanshah9153@gmail.com"},
    {"result_type": "completed", "data": ["label-1", "label-2"]},
    {"result_type": "completed", "data": None},
])
def test_a_gmail_lookup_that_returns_text_or_a_list_does_not_cut_off_the_answer(monkeypatch, composio_result):
    async def execute_tool(_session_id, _name, _arguments):
        return composio_result

    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="GMAIL_GET_PROFILE", args={})),
        _model_turn(text="Your Gmail is connected; here is the draft."),
    ])
    seen = []

    async def fake_stream(contents, **_kwargs):
        seen.append(list(contents))
        return "gemini-test", next(turns), _empty_stream()

    async def emit(_event):
        return None

    monkeypatch.setattr(chatbot.composio, "execute_tool", execute_tool)
    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)

    answer = run(chatbot._answer_with_tools(
        [], "system", "session-1", [connected_app_tool("GMAIL_GET_PROFILE")], "low", "gemini-test", False,
        "api-key", "Bearer user-token", event_sink=emit, tool_context={"threadId": THREAD_ID},
    ))

    assert answer[0] == "Your Gmail is connected; here is the draft."
    assert "'data'" in str(seen[-1]) or '"data"' in str(seen[-1])


def test_a_tool_that_crashes_is_reported_to_the_model_instead_of_ending_the_reply(monkeypatch):
    async def broken(*_args, **_kwargs):
        raise RuntimeError("unexpected")

    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="GMAIL_GET_PROFILE", args={})),
        _model_turn(text="That lookup failed, but here is what I can do."),
    ])

    async def fake_stream(_contents, **_kwargs):
        return "gemini-test", next(turns), _empty_stream()

    async def emit(_event):
        return None

    monkeypatch.setattr(chatbot, "_execute_tool", broken)
    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)

    answer = run(chatbot._answer_with_tools(
        [], "system", "session-1", [connected_app_tool("GMAIL_GET_PROFILE")], "low", "gemini-test", False,
        "api-key", "Bearer user-token", event_sink=emit,
    ))

    assert answer[0] == "That lookup failed, but here is what I can do."
