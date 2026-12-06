# OCR setup: reading handwritten feedback sheets

The weekly script (`process_week.py`) sends each photo to an image-to-text model chosen by `OCR_PROVIDER` in `admin/.env`:

| `OCR_PROVIDER` | Where it runs | Cost | Best for |
|---|---|---|---|
| `ollama` | Your computer | Free | Privacy, no internet needed after install |
| `gemini` | Google's servers | Free tier / pay-per-use (check current pricing) | Best handwriting accuracy, no GPU needed |

## Recommendation

**Primary local model: `qwen2.5vl:7b` through Ollama.**

Why: it is a general vision-language model (not a classic OCR engine), so it can follow the instruction "return JSON with one entry per student". That is what this project needs. A classic OCR engine would return a flat block of text and you would have to split the students apart yourself. The 7B size is the best balance: it fits on a mid-range gaming GPU or runs (slowly) on a CPU.

### Comparison (my assessment, not a benchmark I ran)

| Model | Size on disk | Hardware (rough) | Handwriting | Notes |
|---|---|---|---|---|
| **qwen2.5vl:7b** (recommended) | ~6 GB | 8 GB VRAM GPU, or 16 GB RAM on CPU (about 1-3 min per page) | Fair to good on neat print and tidy cursive; weaker on rushed or very slanted writing | Follows JSON instructions well; Apache-2.0 licence for the 7B |
| qwen2.5vl:3b | ~3.2 GB | 4-6 GB VRAM, or 8 GB RAM | Noticeably worse | Use only if the 7B does not fit |
| llama3.2-vision:11b | ~8 GB | 12 GB VRAM or 24 GB RAM | Mixed; often drops or paraphrases words | Stricter licence terms; heavier |
| minicpm-v:8b | ~5.5 GB | 8 GB VRAM | Good OCR for its size | A reasonable second opinion if Qwen struggles |
| Tesseract | ~50 MB | Any CPU | **Poor on handwriting** (fine on print) | Not a fit for this project |
| Gemini (`gemini-2.5-flash`) | none (cloud) | none | Best of the options here | Photos leave your computer; needs an API key |

### Be honest about accuracy

- **Handwriting is hard for every small local model.** Expect it to be useful as a *first draft*, not a final text. That is why the app makes the tutor review and correct every review before publishing.
- Student usernames are the key matching field. The script auto-links a review when the username written on the sheet matches a student login username (case-insensitive); otherwise the tutor picks the student in the app. The class/grade (for example `8` or `12`) is stored on the review.
- Accuracy depends more on photo quality than on the model: flat page, good light, no shadows, the whole sheet in frame, one sheet per photo.
- I have not run this model on your sheets. Before relying on it, test 5-10 real sheets with `--dry-run` and compare with Gemini on the same photos. If local quality is not acceptable, switch to `gemini` with one line in `.env`.

## Install Ollama and the model (Windows)

1. Download the installer from <https://ollama.com/download> and run it. It starts a background service on `http://localhost:11434`.
2. In PowerShell:
   ```powershell
   ollama --version
   ollama pull qwen2.5vl:7b
   ollama run qwen2.5vl:7b "say hello"
   ```
   The first command prints a version. The pull downloads about 6 GB once. The last command should answer with a greeting (type `/bye` to exit).
3. Check the API is up:
   ```powershell
   curl http://localhost:11434/api/tags
   ```
   You should see JSON that lists `qwen2.5vl:7b`.
4. In `admin/.env`:
   ```
   OCR_PROVIDER=ollama
   OLLAMA_URL=http://localhost:11434
   OLLAMA_MODEL=qwen2.5vl:7b
   OCR_MAX_SIDE=1600
   OCR_TIMEOUT_SECONDS=600
   ```
5. Try it: `python process_week.py --dry-run`. Nothing is saved or deleted in a dry run.

**Tuning tips**
- Out of memory or very slow: lower `OCR_MAX_SIDE` to `1280` (or `1024`), or switch to `qwen2.5vl:3b`.
- Small handwriting getting missed: raise `OCR_MAX_SIDE` to `2000` (needs more memory).
- The first photo after starting Ollama is slow because the model loads into memory; the rest are faster.

## Gemini setup

1. Create a key at <https://aistudio.google.com/apikey>.
2. In `admin/.env`:
   ```
   OCR_PROVIDER=gemini
   GEMINI_API_KEY=your-key
   GEMINI_MODEL=gemini-2.5-flash
   ```
3. Run `python process_week.py --dry-run`.

Privacy: photos of children's feedback sheets are sent to Google. Check that this is acceptable to the families and review Google's current terms for the API tier you use (free tiers may allow Google to use submitted content to improve products; paid tiers generally do not, but verify). Local Ollama avoids this question.

## How the script integrates the model

`ocr.py` has one function, `extract(image_bytes)`. It rotates the photo upright (EXIF), shrinks it to `OCR_MAX_SIDE`, sends it with a fixed prompt asking for `{"reviews":[{"username","class","review"}]}`, and parses the answer. Gemini is called with `responseMimeType: application/json`; Ollama with `format: json`. Raw model text is used only while processing and is not stored. Reviews go into the `student` collection and uploaded photos are read from the `tutor` collection; retry keys prevent duplicate reviews if a run stops before photo cleanup. To add another model, add a `_yourmodel(jpeg) -> str` function and register it in `extract()`.

## Weekly use

```powershell
cd C:\Users\fchri\Desktop\Project\admin
.\.venv\Scripts\Activate.ps1
python process_week.py --dry-run          # look first
python process_week.py                    # real run; deletes each photo after saving its reviews
python process_week.py --week 2026-11-30  # one week only
python process_week.py --keep-images      # save reviews but keep the photos
```

Failed photos stay in the database; run the script again to retry them.
