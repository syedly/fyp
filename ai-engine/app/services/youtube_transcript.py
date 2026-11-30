import re

from youtube_transcript_api import (
    YouTubeTranscriptApi,
    CouldNotRetrieveTranscript,
    InvalidVideoId,
    IpBlocked,
    NoTranscriptFound,
    RequestBlocked,
)

from ..core.errors import AIError

PREFERRED_LANGUAGES = ["en", "en-US", "en-GB"]


def extract_video_id(url: str) -> str:
    patterns = [
        r"(?:v=|youtu\.be/|shorts/|embed/|live/)([A-Za-z0-9_-]{11})",
    ]
    for p in patterns:
        m = re.search(p, url or "")
        if m:
            return m.group(1)
    raise AIError(422, "INVALID_YOUTUBE_URL", "That doesn't look like a YouTube video link.")


def extract_text_from_youtube(url: str) -> str:
    """Synchronous (network); call it with asyncio.to_thread."""
    video_id = extract_video_id(url)
    api = YouTubeTranscriptApi()  # youtube-transcript-api 1.x: instance methods fetch() / list()
    try:
        try:
            transcript = api.fetch(video_id, languages=PREFERRED_LANGUAGES)
        except NoTranscriptFound:
            # No English transcript: use whatever language the video has.
            transcript = next(iter(api.list(video_id))).fetch()
    except InvalidVideoId:
        raise AIError(422, "INVALID_YOUTUBE_URL", "That doesn't look like a valid YouTube video.")
    except (RequestBlocked, IpBlocked):
        raise AIError(503, "YOUTUBE_BLOCKED", "YouTube is blocking transcript requests right now, please try later.")
    except (CouldNotRetrieveTranscript, StopIteration):
        # TranscriptsDisabled, NoTranscriptFound, VideoUnavailable, ...
        raise AIError(422, "NO_TRANSCRIPT", "This video has no transcript we can use. Try a video with captions.")
    return " ".join(snippet.text for snippet in transcript)
