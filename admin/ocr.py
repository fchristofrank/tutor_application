"""Image -> structured reviews. Two providers behind one function: extract(image_bytes)."""
import base64
import io
import json
import os
import re

import requests
from PIL import Image, ImageOps

PROMPT = """This is a photo of a tutor's weekly feedback sheet. It contains feedback for one or more students.
Return ONLY a JSON object of this exact shape:
{"reviews": [{"username": "<student account username>", "class": "<class or grade, e.g. 8 or 12>", "review": "<the feedback text, transcribed faithfully>"}]}
Rules: read the student's username exactly as written; one entry per student; keep the original wording and language;
do not invent or summarise; if a word is unreadable write [illegible]; if username or class is missing use an empty string."""


class OcrError(Exception):
    pass


def prepare_image(data: bytes) -> bytes:
    """Fix phone rotation and shrink, so the model gets a sane size."""
    max_side = int(os.environ.get("OCR_MAX_SIDE", "1600"))
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    img.thumbnail((max_side, max_side))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=88)
    return out.getvalue()


def _parse(raw: str) -> list[dict]:
    text = raw.strip()
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.MULTILINE).strip()
    try:
        obj = json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}|\[.*\]", text, re.DOTALL)
        if not m:
            raise OcrError("Model did not return JSON")
        try:
            obj = json.loads(m.group(0))
        except json.JSONDecodeError as e:
            raise OcrError(f"Model returned invalid JSON: {e}")
    items = obj.get("reviews", []) if isinstance(obj, dict) else obj
    out = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        review = str(it.get("review", "")).strip()
        if review:
            out.append(
                {
                    "username": str(
                        it.get("username", it.get("user_name", it.get("student_username", it.get("student", ""))))
                    ).strip(),
                    "class": str(it.get("class", "")).strip(),
                    "review": review,
                }
            )
    if not out:
        raise OcrError("No reviews found in the model output")
    return out


def _gemini(jpeg: bytes) -> str:
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise OcrError("GEMINI_API_KEY is not set")
    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "contents": [
            {
                "parts": [
                    {"text": PROMPT},
                    {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(jpeg).decode()}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    r = requests.post(
        url, json=body, headers={"x-goog-api-key": key}, timeout=int(os.environ.get("OCR_TIMEOUT_SECONDS", "600"))
    )
    if r.status_code != 200:
        raise OcrError(f"Gemini HTTP {r.status_code}: {r.text[:300]}")
    try:
        return r.json()["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError):
        raise OcrError(f"Unexpected Gemini response: {r.text[:300]}")


def _ollama(jpeg: bytes) -> str:
    base = os.environ.get("OLLAMA_URL", "http://localhost:11434").rstrip("/")
    body = {
        "model": os.environ.get("OLLAMA_MODEL", "qwen2.5vl:7b"),
        "stream": False,
        "format": "json",
        "options": {"temperature": 0},
        "messages": [{"role": "user", "content": PROMPT, "images": [base64.b64encode(jpeg).decode()]}],
    }
    try:
        r = requests.post(f"{base}/api/chat", json=body, timeout=int(os.environ.get("OCR_TIMEOUT_SECONDS", "600")))
    except requests.ConnectionError:
        raise OcrError(f"Cannot reach Ollama at {base}. Is it running? (ollama serve)")
    if r.status_code != 200:
        raise OcrError(f"Ollama HTTP {r.status_code}: {r.text[:300]}")
    return r.json()["message"]["content"]


def extract(image_bytes: bytes) -> tuple[str, list[dict], str]:
    """Returns (raw model text, parsed reviews, provider name)."""
    provider = os.environ.get("OCR_PROVIDER", "ollama").lower()
    fn = {"gemini": _gemini, "ollama": _ollama}.get(provider)
    if not fn:
        raise OcrError("OCR_PROVIDER must be 'gemini' or 'ollama'")
    raw = fn(prepare_image(image_bytes))
    return raw, _parse(raw), provider
