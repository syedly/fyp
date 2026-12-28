"""Regression tests for the chat agent's tool triggers and memory: quiz requests (typos, Roman Urdu, retries),
image retries after a timeout, saved preferences such as the reply language, and learning from a turn that
used a tool."""
import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.routers import chatbot
from app.routers.chatbot import (
    TOOL_REPLY_PLACEHOLDER,
    ChatTurn,
    _automatic_memory_context,
    _memory_context,
    _quiz_creation_is_needed,
    _standing_preferences_context,
)
from app.core.provider_credentials import AIProviderCredentials
from app.routers import quiz_generation
from app.services import memories
from app.services.image_skill import image_follow_up_is_needed
from app.services.subagent_skill import INSTRUCTIONS as SUBAGENT_INSTRUCTIONS
from app.services.subagent_skill import subagent_request_is_explicit


def turns(*pairs):
    return [ChatTurn(role=role, text=text) for role, text in pairs]


@pytest.mark.parametrize("message", [
    "can you crate a quiz on pyton for me",
    "creata a quiz about loops",
    "python ka quiz bana do",
    "quiz me on photosynthesis",
    "use the quiz creating tool and create the quiz using it",
    "I want a 5 question quiz on python",
    "create a quiz on python",
])
def test_quiz_requests_attach_the_skill(message):
    assert _quiz_creation_is_needed(message, [])


@pytest.mark.parametrize("message", ["what is a quiz?", "how did I do on my last quiz", "explain recursion"])
def test_questions_about_quizzes_do_not_attach_the_skill(message):
    assert not _quiz_creation_is_needed(message, [])


def test_quiz_follow_ups_keep_the_skill():
    history = turns(
        ("user", "hi can you make a quiz for me"),
        ("assistant", "What topic would you like the quiz to cover, and how many questions?"),
        ("user", "python"),
        ("assistant", "I ran into an issue while trying to create the Python quiz. Would you like me to try again?"),
    )
    assert _quiz_creation_is_needed("5", history[:2])
    assert _quiz_creation_is_needed("yes try again", history)
    # The assistant mentioning quizzes is not enough: the user must have asked for one.
    assert not _quiz_creation_is_needed("yes", turns(
        ("user", "explain loops"), ("assistant", "Sure. Later we can do a quiz on it."),
    ))


TIMED_OUT = turns(
    ("user", "try again create the image"),
    ("assistant", "The image service timed out while trying to generate your Python diagram. Would you like me to try generating it again?"),
)


@pytest.mark.parametrize("message", ["yes", "plz try again", "ok do it", "retry", "Yes please"])
def test_image_retry_after_a_timeout_keeps_the_image_tool(message):
    assert image_follow_up_is_needed(message, TIMED_OUT)


@pytest.mark.parametrize("message", ["no", "no thanks", "don't try again", "explain loops instead"])
def test_declining_an_image_retry_does_not_attach_the_tool(message):
    assert not image_follow_up_is_needed(message, TIMED_OUT)


def test_yes_to_an_offered_diagram_attaches_the_tool_but_not_without_an_offer():
    offered = turns(("user", "explain loops"), ("assistant", "Want me to draw a diagram of it?"))
    no_offer = turns(("user", "explain loops"), ("assistant", "That diagram in your notes shows a for loop."))
    assert image_follow_up_is_needed("yes", offered)
    assert not image_follow_up_is_needed("yes", no_offer)
    assert not image_follow_up_is_needed("yes", [])


PROFILE = [
    {"category": "preference", "content": "Always reply in English."},
    {"category": "preference", "content": "Likes step-by-step examples."},
    {"category": "weak_topic", "content": "Struggles with recursion."},
]


def test_saved_preferences_are_standing_instructions_newest_first():
    context = _standing_preferences_context(PROFILE)
    assert "standing preferences" in context
    assert "including the language you reply in" in context
    assert "override any memory" in context
    assert context.index("Always reply in English.") < context.index("Likes step-by-step examples.")
    assert "Struggles with recursion" not in context
    assert _standing_preferences_context([{"category": "fact", "content": "Studies CS"}]) == ""


def test_learning_profile_keeps_the_other_observations():
    context = _automatic_memory_context(PROFILE)
    assert "[weak_topic] Struggles with recursion." in context
    assert "Always reply in English." not in context


def test_mem0_memories_show_when_they_were_saved():
    context = _memory_context([
        {"memory": "Prefers explanations in Roman Urdu", "updated_at": "2026-12-20T10:00:00+00:00"},
        {"memory": "Prefers English from now on", "updated_at": "2026-12-25T09:17:48+00:00"},
    ])
    assert "(saved 2026-12-25) Prefers English from now on" in context
    assert "more recently saved one is correct" in context


def test_language_rule_is_in_the_system_prompt():
    assert "Reply language:" in chatbot.SYSTEM_PROMPT


@pytest.mark.parametrize("message", [
    "make notes for each of the 5 chapters of my OS course",
    "make study notes for each of these 3 chapters: arrays, linked lists and stacks",
    "write notes on 4 topics: sorting, searching, hashing, graphs",
    "create 3 quizzes on python loops, lists and functions",
    "creata a image of a python and a docuemtn in which add this quiz",
    "Please do these:\n1. write a summary of chapter 1\n2. make flashcards for it\n3. draw a diagram of the CPU",
    "prepare a study guide, a worksheet and a cheat sheet for the midterm",
])
def test_large_amounts_of_work_offer_sub_agents_without_being_asked(message):
    assert subagent_request_is_explicit(message)


@pytest.mark.parametrize("message", [
    "explain recursion",
    "make a quiz on python",
    "write a long essay about the industrial revolution",
    "what are my notes about?",
])
def test_single_tasks_and_questions_do_not_offer_sub_agents(message):
    assert not subagent_request_is_explicit(message)


def test_sub_agent_instructions_tell_the_model_to_decide_itself():
    assert "the user does not have to ask" in SUBAGENT_INSTRUCTIONS


def _quiz_token(token_type, feature):
    return jwt.encode({"sub": "quiz-user", "role": "Student", "type": token_type, "ai": feature},
                      settings.JWT_SECRET, algorithm="HS256")


def test_quiz_generation_accepts_the_servers_ai_token(monkeypatch):
    async def fake_generate_quiz(text, difficulty, num_questions, credentials, is_topic=False):
        return {"quizTitle": f"Quiz: {text}", "questions": [], "model": "gemini-test"}

    monkeypatch.setattr(quiz_generation, "generate_quiz", fake_generate_quiz)
    body = {"prompt": "python basics", "num_questions": 3}
    headers = {"X-AI-Provider": "gemini", "X-AI-API-Key": "test-key", "X-AI-Model": "gemini-test"}
    with TestClient(app) as client:
        ok = client.post("/generate/prompt", json=body,
                         headers={**headers, "Authorization": f"Bearer {_quiz_token('ai', 'practice')}"})
        plain = client.post("/generate/prompt", json=body,
                            headers={**headers, "Authorization": f"Bearer {_quiz_token('access', None)}"})
        other_feature = client.post("/generate/prompt", json=body,
                                    headers={**headers, "Authorization": f"Bearer {_quiz_token('ai', 'chat')}"})
    assert ok.status_code == 200 and ok.json()["quizTitle"] == "Quiz: python basics"
    # Only the server's per-feature token works, so the Super Admin's AI settings cannot be bypassed.
    assert plain.status_code == 401
    assert other_feature.status_code == 403


def test_mem0_tries_the_next_gemini_model_when_one_is_busy(monkeypatch):
    tried = []

    def fake_remember_with(_user_id, _message, _answer, credentials):
        tried.append(credentials.model)
        if len(tried) == 1:
            raise RuntimeError("503 UNAVAILABLE: high demand")
        return [{"memory": "Always reply in English", "event": "ADD"}]

    monkeypatch.setattr(memories, "_remember_with", fake_remember_with)
    monkeypatch.setattr(memories.settings, "GEMINI_MODELS", "model-a,model-b")
    credentials = AIProviderCredentials(provider="gemini", api_key="k", model="default")
    result = memories._remember("user", "From now on reply in English", "Okay!", credentials)
    assert tried == ["model-a", "model-b"]
    assert result[0]["memory"] == "Always reply in English"


@pytest.fixture
def tool_chat(monkeypatch):
    """The real /chat route with lookups stubbed and a model that answers using a tool."""
    learned = []
    prompts = []

    async def no_skills(_authorization):
        return {"enabledBuiltIns": [], "customSkills": []}

    async def nothing(*_args, **_kwargs):
        return []

    async def answer_with_tools(_contents, system, *_args, **_kwargs):
        prompts.append(system)
        return "Here is your visual of mitosis.", True, [], ""

    monkeypatch.setattr(chatbot, "get_active_user_skills", no_skills)
    monkeypatch.setattr(chatbot, "search_knowledge", nothing)
    monkeypatch.setattr(chatbot, "search_memories", nothing)
    monkeypatch.setattr(chatbot, "get_user_memories", nothing)
    monkeypatch.setattr(chatbot, "remember_conversation", nothing)
    monkeypatch.setattr(chatbot, "_schedule_automatic_memory", lambda *args: learned.append(args))
    monkeypatch.setattr(chatbot, "_answer_with_tools", answer_with_tools)
    token = jwt.encode({"sub": "agent-trigger-user", "type": "access"}, settings.JWT_SECRET, algorithm="HS256")

    def send(message):
        with TestClient(app) as client:
            response = client.post(
                "/chat",
                json={"message": message, "contextView": {"type": "general", "id": "test"}},
                headers={
                    "Authorization": f"Bearer {token}",
                    "X-AI-Provider": "gemini",
                    "X-AI-API-Key": "test-key",
                    "X-AI-Model": "gemini-test",
                },
            )
        assert response.status_code == 200
        return learned

    send.prompts = prompts
    return send


def test_every_chat_knows_the_current_date(tool_chat):
    tool_chat("draw a diagram of mitosis")
    assert "Current date and time:" in tool_chat.prompts[-1]
    assert "(Asia/Karachi)" in tool_chat.prompts[-1]


def test_a_turn_that_used_a_tool_still_learns_from_the_user_message(tool_chat):
    learned = tool_chat("From now on reply in English, and draw a diagram of mitosis")
    assert len(learned) == 1
    user_id, user_message, _key, reply = learned[0]
    assert user_id == "agent-trigger-user"
    assert user_message.startswith("From now on reply in English")
    # The tool-built reply itself is never sent to the memory extractor.
    assert reply == TOOL_REPLY_PLACEHOLDER
