import asyncio
import time
from pathlib import Path
from types import SimpleNamespace

import jwt
import pytest
from fastapi.testclient import TestClient
from google.genai import types

from app.core.config import settings
from app.main import app
from app.routers import chatbot
from app.routers.chatbot import _function_declarations
from app.services import image_skill

PNG_BYTES = bytes([137, 80, 78, 71, 13, 10, 26, 10]) + b"png-body"
WEBP_BYTES = b"RIFF\x10\x00\x00\x00WEBPVP8 webp-body"
IMAGE_URL = "/uploads/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.png"

EXPLICIT_VISUAL_REQUESTS = [
    "Draw mitosis",
    "Show me a flowchart of photosynthesis",
    "Generate a binary tree diagram",
    "Can you draw a labeled diagram of the human heart?",
    "Please create an infographic about the water cycle",
    "Make a mind map of the French Revolution",
    "Sketch the structure of an atom",
    "Explain the Krebs cycle with a diagram",
    "Give me a picture of a plant cell with labels",
    "I need a diagram of the nitrogen cycle",
    "Visualize how bubble sort works",
    "Design a flowchart for the login process",
    "Illustrate the layers of the earth in a diagram",
    "Create 2 diagrams comparing mitosis and meiosis",
    "Show the TCP handshake as a flowchart",
    "Turn these steps into a flowchart",
    "Explain recursion in Python with a diagram",
    "Could you generate an image of a neuron for my notes?",
]

NOT_VISUAL_REQUESTS = [
    # Text and quiz requests.
    "Generate a quiz about mitosis",
    "Generate a quiz about diagrams",
    "Create a quiz with 10 questions on figures of speech",
    "Write a summary of photosynthesis",
    "Can you illustrate this concept with an example?",
    # Questions about an attached or existing image.
    "What does this image show?",
    "Create 5 MCQs from this image",
    "Generate flashcards from this diagram",
    "Explain the diagram in my notes and show how it works",
    "Make sure the chart I attached is explained step by step",
    "Show me the image I uploaded",
    "What information is in a pie chart?",
    "Can I send my homework as an image?",
    # Idioms and negations.
    "Draw a conclusion from this article",
    "Draw on your knowledge of history to explain the war",
    "Sketch out a study plan for my exams",
    "Draw parallels between the French and Russian revolutions",
    "Don't draw anything, just explain osmosis",
    "No need to make a diagram, a short answer is fine",
    "I can't visualize how electrons move, explain it simply",
    # Charts the user wants written as code.
    "Make a bar chart in Python",
    "Create a pie chart of my data using matplotlib",
    "Write code to draw a house with turtle",
    "Create an image processing pipeline",
]


@pytest.mark.parametrize("message", EXPLICIT_VISUAL_REQUESTS)
def test_explicit_visual_requests_trigger_the_image_skill(message):
    assert image_skill.image_request_is_explicit(message)


@pytest.mark.parametrize("message", NOT_VISUAL_REQUESTS)
def test_text_quiz_and_attachment_prompts_do_not_trigger_the_image_skill(message):
    assert not image_skill.image_request_is_explicit(message)


def test_extracts_image_paths_from_common_gradio_result_shapes():
    assert image_skill.extract_image_path(
        ([{"image": "/tmp/generated.png", "caption": None}], 42)
    ) == "/tmp/generated.png"
    assert image_skill.extract_image_path(
        [{"path": "/tmp/first.jpg"}, {"image": "/tmp/second.png"}]
    ) == "/tmp/first.jpg"
    assert image_skill.extract_image_path(
        {"data": {"image": {"path": "/tmp/generated.webp"}}}
    ) == "/tmp/generated.webp"


def test_image_skill_binds_as_a_valid_gemini_function_declaration():
    declaration, = _function_declarations([image_skill.TOOL])

    assert declaration.name == "generate_educational_diagram"
    assert declaration.parameters_json_schema["required"] == ["prompt", "caption_context"]


def test_image_format_is_detected_from_file_signatures():
    assert image_skill.image_format(PNG_BYTES) == ("png", "image/png")
    assert image_skill.image_format(b"\xff\xd8\xff\xe0jpeg") == ("jpg", "image/jpeg")
    assert image_skill.image_format(WEBP_BYTES) == ("webp", "image/webp")
    assert image_skill.image_format(b"<svg></svg>") is None


class FakeGradioJob:
    def __init__(self, observed, outcome):
        self.observed = observed
        self.outcome = outcome

    def result(self, timeout):
        self.observed["timeout"] = timeout
        return self.outcome(self.observed["download_files"])

    def cancel(self):
        self.observed["cancelled"] = True
        return True


def fake_gradio_client(observed, outcome):
    class FakeGradioClient:
        def __init__(self, src, verbose, download_files):
            observed.update(src=src, verbose=verbose, download_files=download_files, closed=False)

        def submit(self, *args, api_name):
            observed.update(args=args, api_name=api_name)
            return FakeGradioJob(observed, outcome)

        def close(self):
            observed["closed"] = True

    return FakeGradioClient


def test_space_gallery_image_is_read_from_its_download_folder_and_the_client_is_closed(monkeypatch):
    observed = {}

    def gallery_result(download_dir):
        image_path = Path(download_dir) / "f3a1" / "image.webp"
        image_path.parent.mkdir()
        image_path.write_bytes(WEBP_BYTES)
        return [{"image": str(image_path), "caption": None}], 42.0

    monkeypatch.setattr(image_skill, "Client", fake_gradio_client(observed, gallery_result))

    assert image_skill._predict_image("A labeled diagram of mitosis.") == WEBP_BYTES
    assert observed["src"] == "hassanshah9153/nova-img-gen"
    assert observed["args"] == ("A labeled diagram of mitosis.",)
    assert observed["api_name"] == "/generate_image"
    assert observed["timeout"] == image_skill.IMAGE_TIMEOUT_SECONDS
    assert observed["closed"] is True
    assert not Path(observed["download_files"]).exists()


def test_timed_out_space_job_is_cancelled_and_the_client_is_closed(monkeypatch):
    observed = {}

    def times_out(_download_dir):
        raise TimeoutError

    monkeypatch.setattr(image_skill, "Client", fake_gradio_client(observed, times_out))

    with pytest.raises(TimeoutError):
        image_skill._predict_image("A labeled diagram of mitosis.")
    assert observed["cancelled"] is True
    assert observed["closed"] is True


def test_space_output_outside_its_download_folder_is_never_read(monkeypatch, tmp_path):
    outside = tmp_path / "secret.png"
    outside.write_bytes(PNG_BYTES)
    monkeypatch.setattr(
        image_skill,
        "Client",
        fake_gradio_client({}, lambda _download_dir: [{"image": str(outside)}]),
    )

    assert image_skill._predict_image("A labeled diagram of mitosis.") is None


def test_unsafe_prompt_returns_a_graceful_error_without_calling_gradio(monkeypatch):
    def should_not_run(_prompt):
        raise AssertionError("Gradio should not be called for a blocked prompt.")

    monkeypatch.setattr(image_skill, "_predict_image", should_not_run)
    result = asyncio.run(image_skill.execute({
        "prompt": "Make an explicit sexual image.",
        "caption_context": "An educational illustration.",
    }, "Bearer token"))

    assert result["status"] == "error"
    assert "safe educational" in result["error"]


def test_generation_timeout_returns_a_graceful_error(monkeypatch):
    monkeypatch.setattr(image_skill, "IMAGE_TIMEOUT_SECONDS", 0.001)
    monkeypatch.setattr(image_skill, "_predict_image", lambda _prompt: time.sleep(0.05))

    result = asyncio.run(image_skill.execute({
        "prompt": "Draw a diagram of mitosis.",
        "caption_context": "The stages of cell division.",
    }, "Bearer token"))

    assert result["status"] == "error"
    assert "timed out" in result["error"]


def fake_upload_client(observed, response_body, is_success=True):
    class FakeResponse:
        def __init__(self):
            self.is_success = is_success

        def json(self):
            return response_body

    class FakeClient:
        def __init__(self, timeout):
            observed["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, headers, files):
            observed.update(url=url, headers=headers, files=files)
            return FakeResponse()

    return FakeClient


@pytest.mark.parametrize(
    ("image_bytes", "expected_file"),
    [
        (PNG_BYTES, ("educational-visual.png", PNG_BYTES, "image/png")),
        # The Space returns a WebP gallery image; the type must come from the bytes because
        # mimetypes does not know .webp on every platform.
        (WEBP_BYTES, ("educational-visual.webp", WEBP_BYTES, "image/webp")),
    ],
)
def test_generated_image_upload_returns_the_stable_server_url(monkeypatch, image_bytes, expected_file):
    observed = {}
    monkeypatch.setattr(image_skill, "_predict_image", lambda _prompt: image_bytes)
    monkeypatch.setattr(image_skill.httpx, "AsyncClient", fake_upload_client(observed, {"imageUrl": IMAGE_URL}))

    result = asyncio.run(image_skill.execute({
        "prompt": "Draw a diagram of mitosis.",
        "caption_context": "  The stages of\ncell division. ",
    }, "Bearer user-token"))

    assert result == {
        "status": "success",
        "imageUrl": IMAGE_URL,
        "caption": "The stages of cell division.",
    }
    assert observed["url"].endswith("/media/upload")
    assert observed["headers"] == {"Authorization": "Bearer user-token"}
    assert observed["files"]["imageFile"] == expected_file


def test_non_image_output_is_rejected_before_upload(monkeypatch):
    def should_not_upload(*_args, **_kwargs):
        raise AssertionError("A non-image file must not be uploaded.")

    monkeypatch.setattr(image_skill, "_predict_image", lambda _prompt: b"<svg></svg>")
    monkeypatch.setattr(image_skill.httpx, "AsyncClient", should_not_upload)

    result = asyncio.run(image_skill.execute({
        "prompt": "Draw a diagram of mitosis.",
        "caption_context": "The stages of cell division.",
    }, "Bearer user-token"))

    assert result["status"] == "error"
    assert "unsupported image format" in result["error"]


def test_server_upload_rejection_is_reported_without_an_image_url(monkeypatch):
    observed = {}
    monkeypatch.setattr(image_skill, "_predict_image", lambda _prompt: PNG_BYTES)
    monkeypatch.setattr(
        image_skill.httpx,
        "AsyncClient",
        fake_upload_client(observed, {"error": "Invalid or expired token"}, is_success=False),
    )

    result = asyncio.run(image_skill.execute({
        "prompt": "Draw a diagram of mitosis.",
        "caption_context": "The stages of cell division.",
    }, "Bearer expired-token"))

    assert result == {"status": "error", "error": "Invalid or expired token"}


async def _empty_stream():
    if False:
        yield None


def _run_gemini_image_turn(monkeypatch, execute_result):
    call = types.FunctionCall(
        name="generate_educational_diagram",
        args={"prompt": "A labeled diagram of mitosis.", "caption_context": "The stages of mitosis."},
        id="image-call",
    )
    tool_response = SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(
        role="model",
        parts=[types.Part(function_call=call)],
    ))])
    answer_response = SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(
        role="model",
        parts=[types.Part(text="The diagram shows prophase through telophase.")],
    ))])
    responses = iter([
        ("gemini-test", tool_response, _empty_stream()),
        ("gemini-test", answer_response, _empty_stream()),
    ])
    events = []

    async def fake_stream(*_args, **_kwargs):
        return next(responses)

    async def fake_execute(arguments, authorization):
        assert arguments["prompt"] == "A labeled diagram of mitosis."
        assert authorization == "Bearer user-token"
        return execute_result

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    monkeypatch.setattr(image_skill, "execute", fake_execute)
    answer = asyncio.run(chatbot._answer_with_tools(
        [], "system", None, [image_skill.TOOL], "low", "gemini-test", False,
        "api-key", "Bearer user-token", event_sink=emit,
    ))
    return answer, events


def test_gemini_image_tool_streams_generating_then_the_ready_image(monkeypatch):
    answer, events = _run_gemini_image_turn(monkeypatch, {
        "status": "success",
        "imageUrl": IMAGE_URL,
        "caption": "The stages of mitosis.",
    })

    assert answer[0] == "The diagram shows prophase through telophase."
    image_events = [event for event in events if "imageStatus" in event]
    assert image_events == [
        {"imageStatus": "generating"},
        {"imageUrl": IMAGE_URL, "imageCaption": "The stages of mitosis.", "imageStatus": "ready"},
    ]
    assert {"status": "Generating your educational visual…"} in events


def test_gemini_image_tool_failure_streams_a_failed_status_without_a_url(monkeypatch):
    answer, events = _run_gemini_image_turn(monkeypatch, {
        "status": "error",
        "error": "The image service timed out. Please try again.",
    })

    assert answer[0] == "The diagram shows prophase through telophase."
    assert [event for event in events if "imageStatus" in event] == [
        {"imageStatus": "generating"},
        {"imageStatus": "failed"},
    ]
    assert not any("imageUrl" in event for event in events)


@pytest.fixture
def chat_route(monkeypatch):
    """Calls the real /chat route with lookups stubbed; records which tools reached the model."""
    attached = []
    plain_replies = []

    async def no_skills(_authorization):
        return {"enabledBuiltIns": [], "customSkills": []}

    async def nothing(*_args, **_kwargs):
        return []

    async def answer_with_tools(_contents, system, _session_id, tools, *_args, **_kwargs):
        attached.append({"tools": [tool["name"] for tool in tools], "system": system})
        return "Here is your visual.", True, [], ""

    async def plain_stream(*_args, **_kwargs):
        plain_replies.append(True)
        return "gemini-test", None, _empty_stream()

    monkeypatch.setattr(chatbot, "get_active_user_skills", no_skills)
    monkeypatch.setattr(chatbot, "search_knowledge", nothing)
    monkeypatch.setattr(chatbot, "search_memories", nothing)
    monkeypatch.setattr(chatbot, "get_user_memories", nothing)
    monkeypatch.setattr(chatbot, "remember_conversation", nothing)
    monkeypatch.setattr(chatbot, "_schedule_automatic_memory", lambda *_args: None)
    monkeypatch.setattr(chatbot, "_answer_with_tools", answer_with_tools)
    monkeypatch.setattr(chatbot.ai, "stream", plain_stream)
    token = jwt.encode({"sub": "image-skill-route-user", "type": "access"}, settings.JWT_SECRET, algorithm="HS256")

    def send(message, *, active_test=False, context_type="general"):
        attached.clear()
        plain_replies.clear()
        with TestClient(app) as client:
            response = client.post(
                "/chat",
                json={
                    "message": message,
                    "contextView": {"type": context_type, "id": "test-context"},
                    "isActiveTest": active_test,
                },
                headers={
                    "Authorization": f"Bearer {token}",
                    "X-AI-Provider": "gemini",
                    "X-AI-API-Key": "test-key",
                    "X-AI-Model": "gemini-test",
                },
            )
        assert response.status_code == 200
        return attached[0] if attached else None, bool(plain_replies)

    return send


def test_chat_attaches_the_image_skill_for_an_explicit_request(chat_route):
    tool_call, used_plain_reply = chat_route("Draw a labeled diagram of mitosis")

    assert tool_call["tools"] == ["generate_educational_diagram"]
    assert image_skill.INSTRUCTIONS in tool_call["system"]
    assert not used_plain_reply


def test_chat_does_not_attach_the_image_skill_to_quiz_or_text_prompts(chat_route):
    for message in ("Generate a quiz about mitosis", "Write a summary of photosynthesis"):
        tool_call, used_plain_reply = chat_route(message)

        assert tool_call is None
        assert used_plain_reply


def test_chat_never_attaches_the_image_skill_during_an_active_quiz(chat_route):
    tool_call, used_plain_reply = chat_route("Draw a labeled diagram of mitosis", active_test=True)

    assert tool_call is None
    assert used_plain_reply


def test_scheduled_runs_can_generate_an_image_without_schedule_management_tools(chat_route):
    tool_call, _ = chat_route(
        "Scheduled run: Biology\n\nDraw a labeled diagram of the water cycle every day",
        context_type="schedule",
    )

    assert tool_call["tools"] == ["generate_educational_diagram"]
