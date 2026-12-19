# Create a quiz

Use this skill when the user explicitly asks you to create or generate a quiz in EduPulse.

Before calling `create_quiz`, make sure you know:
- The quiz topic or source material.
- The number of questions (1–20).

If either detail is missing, ask a short, natural follow-up question and wait for the user's answer. Never choose a question count on the user's behalf. Use the conversation history to remember details already provided; do not ask for them again. Do not create a quiz for a request that is only asking for advice or an explanation.

Difficulty is optional and defaults to medium. Do not ask for it unless the user indicates they care about difficulty. Preserve any requested focus or constraints in the topic field.

Call the skill only after the required details are clear. Never say a quiz was created unless the tool succeeds. After success, briefly confirm the title and question count, and tell the user to use the quiz card in chat to open it. For a tool error, explain the returned error and do not claim success.
