import json
from typing import Any, Dict, List, Optional
import httpx

from app.core.config import get_settings

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"


async def generate_groq_completion(
    system_prompt: str,
    user_prompt: str,
    history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """Backend-only Groq Cloud API client with timeout, rate-limit, and offline fallback handling."""
    settings = get_settings()
    if not settings.GROQ_API_KEY.strip():
        return {
            "used_groq": False,
            "model": "deterministic-fallback",
            "content": (
                "Groq API key is not configured in backend/.env. Returning deterministic analysis "
                "based strictly on verified SentinelAI database and model records."
            ),
        }

    messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    if history:
        messages.extend(history[-8:])
    messages.append({"role": "user", "content": user_prompt})

    headers = {
        "Authorization": f"Bearer {settings.GROQ_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": settings.GROQ_MODEL,
        "messages": messages,
        "temperature": 0.2,
        "max_tokens": 700,
    }

    try:
        async with httpx.AsyncClient(timeout=settings.GROQ_TIMEOUT_SECONDS) as client:
            response = await client.post(GROQ_API_URL, headers=headers, json=payload)
            if response.status_code == 429:
                return {
                    "used_groq": False,
                    "model": "rate-limit-fallback",
                    "content": "Groq Cloud rate limit reached. Please retry shortly; core ML predictions remain unaffected.",
                }
            response.raise_for_status()
            data = response.json()
            text = data["choices"][0]["message"]["content"]
            return {
                "used_groq": True,
                "model": settings.GROQ_MODEL,
                "content": text,
            }
    except Exception as exc:
        return {
            "used_groq": False,
            "model": "error-fallback",
            "content": f"Groq service temporarily unreachable ({type(exc).__name__}). Core ML workflow completed normally.",
        }


def build_grounded_context_summary(context_records: Dict[str, Any]) -> str:
    """Serialize verified SentinelAI records for grounded LLM interpretation."""
    return json.dumps(context_records, indent=2, default=str)
