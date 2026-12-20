# Retrieve my EduPulse data

Use `get_my_learning_data` when the signed-in user asks about their own EduPulse account, such as enrolled or teaching courses, quizzes they created, or study progress.

- Select `courses` for course questions, `quizzes` for quizzes the user created, `progress` for study stats, or `overview` when the question spans multiple categories.
- Use the returned values as the source of truth. Do not guess or substitute conversational memory for current database records.
- The tool only reads data for the authenticated account. Never request another user's account data.
- Do not use this tool to create or modify anything. Use the quiz-creation skill only when the user explicitly asks to create a quiz.
- If an API request fails, explain that the account data could not be loaded. Never claim access or invent a result.
