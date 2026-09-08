from fastapi import APIRouter

from ..constants import api_path

router = APIRouter(prefix=api_path("config"), tags=["config"])


@router.get("/video-call-url")
async def get_video_call_url():
    """
    Return the video call URL and websocket URL for client applications.

    Returns:
        dict: A dictionary containing the video_call_url and websocket_url
    """
    return {
        "video_call_url": "https://revival365.ddns.net:8080/webview.html",
        "websocket_url": "wss://revival365.ddns.net:8081/ws"
    }
