from pydantic import BaseModel, Field

class QuizQuestion(BaseModel):
    questionText: str
    options: list[str] = Field(min_length=4, max_length=4)
    correctOptionIndex: int = Field(ge=0, le=3)
    explanation: str

class GeneratedQuiz(BaseModel):
    quizTitle: str
    questions: list[QuizQuestion]
    model: str | None = None  # the Gemini model that wrote the quiz
