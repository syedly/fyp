class AIError(Exception):
    """An error with an HTTP status and a machine-readable code, returned as {"detail": {"error", "code"}}."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
