from youtube_transcript_api import YouTubeTranscriptApi
import re

def extract_video_id(url: str) -> str:
    patterns = [
        r"(?:v=|youtu\.be/)([A-Za-z0-9_-]{11})",
        r"(?:embed/)([A-Za-z0-9_-]{11})",
    ]
    for p in patterns:
        m = re.search(p, url)
        if m:
            return m.group(1)
    raise ValueError("Could not extract YouTube video ID")

def extract_text_from_youtube(url: str) -> str:
    video_id = extract_video_id(url)
    # youtube-transcript-api 1.x: get_transcript returns FetchedTranscript (iterable of snippets)
    transcript = YouTubeTranscriptApi.get_transcript(video_id)
    # Each snippet has a .text attribute in 1.x, or is a dict with 'text' in older versions
    parts = []
    for snippet in transcript:
        if hasattr(snippet, 'text'):
            parts.append(snippet.text)
        elif isinstance(snippet, dict):
            parts.append(snippet.get('text', ''))
    return " ".join(parts)
