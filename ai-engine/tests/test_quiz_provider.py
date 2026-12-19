import asyncio
import json

from app.core.provider_credentials import AIProviderCredentials
from app.services import gemini_client


def test_quiz_generation_uses_the_selected_provider_credentials(monkeypatch):
    calls = []

    async def fake_generate(prompt, **kwargs):
        calls.append((prompt, kwargs))
        return json.dumps({
            "quizTitle": "Photosynthesis",
            "questions": [{
                "questionText": "What do plants use to make sugar?",
                "options": ["Light", "Sound", "Stone", "Salt"],
                "correctOptionIndex": 0,
                "explanation": "Plants use light energy during photosynthesis.",
            }],
        }), "custom-model"

    monkeypatch.setattr(gemini_client, "generate_text", fake_generate)
    credentials = AIProviderCredentials(
        provider="custom",
        api_key="user-owned-key",
        model="custom-model",
        effort="high",
        base_url="https://api.example.com/v1",
    )
    quiz = asyncio.run(gemini_client.generate_quiz(
        "photosynthesis",
        "easy",
        1,
        credentials,
        is_topic=True,
    ))

    assert quiz.model == "custom-model"
    assert quiz.quizTitle == "Photosynthesis"
    assert calls[0][1]["provider"] == "custom"
    assert calls[0][1]["api_key"] == "user-owned-key"
    assert calls[0][1]["base_url"] == "https://api.example.com/v1"
