import asyncio
from types import SimpleNamespace

from app.routers import chatbot
from app.routers.chatbot import (
    ChatRequest,
    CompactRequest,
    _automatic_memory_context,
    _context_parts,
)
from app.services import automatic_memories
from app.services.chat_compaction import (
    MAX_CONTEXT_TOKENS,
    RECENT_WINDOW,
    context_usage_parts,
    estimate_tokens,
    finalize_context_usage,
    summarize_messages,
)


def test_context_usage_scales_components_to_provider_prompt_count():
    parts = context_usage_parts(
        "system prompt",
        "summary",
        [{"role": "user", "text": "Question"}],
        summarized_up_to=4,
    )
    usage = finalize_context_usage(parts, prompt_token_count=1000, compacting=True)

    assert usage["usedTokens"] == 1000
    assert usage["maxTokens"] == MAX_CONTEXT_TOKENS
    assert sum(usage[key] for key in (
        "systemAndMemoryTokens", "summaryTokens", "recentMessagesTokens",
    )) == 1000
    assert usage["compacting"] is True
    assert usage["summarizedUpTo"] == 4


def test_context_fallback_counts_current_message_and_summary():
    request = ChatRequest(
        message="Current question",
        contextView={"type": "page", "id": "/"},
        history=[{"role": "assistant", "text": "Previous answer"}],
        summary="Earlier decisions",
    )
    parts = _context_parts("Base system", request, [])

    assert parts["recentMessageCount"] == 2
    assert parts["summaryTokens"] == estimate_tokens("Earlier decisions")
    assert parts["recentMessagesTokens"] > estimate_tokens("Current question")
    assert parts["summarizedUpTo"] == -1


def test_summary_generation_merges_existing_summary_and_older_messages(monkeypatch):
    observed = {}

    async def fake_generate(prompt, *, config, **kwargs):
        observed["prompt"] = prompt
        observed["system"] = config.system_instruction
        return SimpleNamespace(text="Merged summary"), "gemini-test"

    monkeypatch.setattr("app.services.chat_compaction.ai.generate", fake_generate)
    summary, model = asyncio.run(summarize_messages(
        "Earlier context",
        [SimpleNamespace(role="user", text="First message")],
        "gemini-key",
    ))

    assert summary == "Merged summary"
    assert model == "gemini-test"
    assert "Earlier context" in observed["prompt"]
    assert "First message" in observed["prompt"]
    assert "Do not invent facts" in observed["system"]


def test_user_memory_profile_is_rendered_as_private_context():
    context = _automatic_memory_context([
        {"category": "weak_topic", "content": "Needs more practice with algebra."},
    ])

    assert "Private, user-specific learning profile" in context
    assert "[weak_topic] Needs more practice with algebra." in context
    assert _automatic_memory_context([]) == ""


def test_automatic_memory_extraction_updates_stable_keys(monkeypatch):
    observed = {}

    async def fake_get_memories(_user_id):
        return [{"key": "preference:explanation-style", "category": "preference", "content": "Brief"}]

    async def fake_generate(prompt, *, config, **kwargs):
        observed["prompt"] = prompt
        return SimpleNamespace(text=(
            '{"memories":[{"operation":"upsert","key":"preference:explanation-style",'
            '"category":"preference","content":"Prefers step-by-step explanations."}]}'
        )), "gemini-test"

    def fake_apply(user_id, changes):
        observed["user_id"] = user_id
        observed["changes"] = changes
        return 1

    monkeypatch.setattr(automatic_memories, "get_user_memories", fake_get_memories)
    monkeypatch.setattr(automatic_memories.ai, "generate", fake_generate)
    monkeypatch.setattr(automatic_memories, "_apply_changes", fake_apply)

    saved = asyncio.run(automatic_memories.extract_and_store_chat_memories(
        "507f1f77bcf86cd799439011",
        "Please explain algebra step by step.",
        "Sure, I will use clear steps.",
        "gemini-key",
    ))

    assert saved == 1
    assert "preference:explanation-style" in observed["prompt"]
    assert observed["changes"][0]["content"] == "Prefers step-by-step explanations."


def test_recent_window_is_ten_raw_messages():
    assert RECENT_WINDOW == 10
    assert chatbot.MAX_HISTORY == 10


def test_compaction_accepts_full_saved_assistant_message_size():
    request = CompactRequest(
        messages=[{"role": "assistant", "text": "x" * 30000}],
        summarizedUpTo=0,
    )

    assert len(request.messages[0].text) == 30000
