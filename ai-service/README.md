---
title: Study Room AI Service
emoji: 🎙️
colorFrom: red
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---

# Study Room AI service

HTTP API around three open Hugging Face models plus one fine-tuned here, run on CPU with
[transformers.js](https://huggingface.co/docs/transformers.js) (ONNX Runtime). No Hugging Face
token is needed: the Hub weights are public and downloaded once, then cached.

| Endpoint | Model | Task |
|---|---|---|
| `POST /v1/transcribe` | [`onnx-community/whisper-small`](https://huggingface.co/onnx-community/whisper-small) | Vietnamese speech → text |
| `POST /v1/intent` | `models/intent-classifier`: [`FacebookAI/xlm-roberta-base`](https://huggingface.co/FacebookAI/xlm-roberta-base) fine-tuned in [`ml/`](../ml/) (falls back to zero-shot [`Xenova/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7`](https://huggingface.co/Xenova/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7) when that folder is empty) | Intent (book / find / cancel / view / other) |
| `POST /v1/rank` | [`Xenova/paraphrase-multilingual-MiniLM-L12-v2`](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) | Semantic similarity of a request to room descriptions |
| `GET /health` | — | Liveness and the model ids in use |

The app chains them into one pipeline (`src/application/useCases/runAssistant.ts`):

```
voice ─► Whisper ─► text ─┬─► XLM-R intent ─────┐
                          └─► rule slot filling ┴─► hard filters ─► MiniLM ranking ─► availability ─► user confirms ─► CreateBooking
```

Every model step has a rule-based fallback in the app, so the assistant keeps working (without
voice) when this service is down or not configured.

## Run locally

Node 22.18+ (runs TypeScript directly, no build step).

```bash
cd ai-service
npm ci --ignore-scripts      # CPU ONNX binaries ship in the package; the scripts only fetch CUDA
npm start                    # :7860, models load in the background (~700 MB first time)
npm test                     # unit + HTTP tests with fake models (fast, offline)
npm run eval                 # rules / zero-shot / fine-tuned / hybrid on ml/intent-testset.tsv -> ml/intent-eval.md
```

The fine-tuned intent model is not in git (279 MB). Train it, then copy the export in:

```bash
ml/.venv/bin/python ml/train_intent_classifier.py      # see ml/README.md
D=ai-service/models/intent-classifier; mkdir -p $D/onnx
cp ml/artifacts/intent-classifier/{config.json,tokenizer.json,tokenizer_config.json} $D/
cp ml/artifacts/intent-classifier/onnx/model_quantized.onnx $D/onnx/
```

Without it the service logs `intent: <mDeBERTa id>` in `/health` and uses zero-shot.

Then point the app at it: `EXPO_PUBLIC_AI_SERVICE_URL=http://127.0.0.1:7860` in `.env.local`.
On a phone, use the computer's LAN IP instead of 127.0.0.1.

```bash
curl -s localhost:7860/v1/intent -H 'Content-Type: application/json' -d '{"text":"giữ giúp mình phòng lab thứ 6 lúc 9h"}'
curl -s localhost:7860/v1/transcribe?language=vi -H 'Content-Type: audio/wav' --data-binary @command.wav
```

`/v1/transcribe` accepts at most 30 s of:

- `audio/wav` (16-bit PCM or 32-bit float, any rate/channels; resampled to 16 kHz mono), decoded in
  process. The web app converts its MediaRecorder output to WAV in the browser; iOS records WAV.
- `audio/mp4` (AAC, what Android records) and other compressed types, decoded with `ffmpeg`. The
  Docker image includes it; locally, without ffmpeg on the PATH, these get 415.

Whisper invents text for silence, often one phrase on repeat. So a clip whose loudest 30 ms frame is
below ~-50 dBFS (a muted microphone) is answered `{"text": ""}` without running the model, and a
phrase repeated 3+ times back to back in a transcript is collapsed to one copy. The app shows
"no speech heard" for an empty transcript.

## Deploy to Hugging Face Spaces

1. Create a Space with SDK **Docker** (CPU basic is enough).
2. Push the contents of this folder to it (this README's front matter configures the Space).
3. Set `EXPO_PUBLIC_AI_SERVICE_URL=https://<user>-<space>.hf.space` for the app build, and
   `AI_ALLOWED_ORIGIN` on the Space to your web app's origin instead of `*`.

The Dockerfile downloads the Hub weights at build time (`src/warmup.ts`) and copies
`models/`, so the container fetches nothing on its first request. The image is about 4 GB.

Measured with `docker build` + `docker run` locally (Docker Desktop, arm64, 12 CPUs): `/health`
reports the fine-tuned intent model, and a 4.3 s Vietnamese command transcribes the same from WAV
and from AAC/M4A. Whisper is much slower in the Linux container than natively on macOS (~13 s
versus ~1–3 s for that clip), so expect several seconds per voice command on a 2-vCPU Space;
`AI_ASR_MODEL=onnx-community/whisper-base` is ~2× faster but much weaker in Vietnamese.

## Configuration

| Variable | Default |
|---|---|
| `PORT` | `7860` |
| `AI_ALLOWED_ORIGIN` | `*` (CORS) |
| `AI_ASR_MODEL` | `onnx-community/whisper-small` |
| `AI_INTENT_BACKEND` | `finetuned` if `models/intent-classifier/onnx/model_quantized.onnx` exists, else `zeroshot` |
| `AI_FINETUNED_INTENT_MODEL` / `AI_LOCAL_MODELS_DIR` | `intent-classifier` / `ai-service/models/` |
| `AI_INTENT_MODEL` (zero-shot) | `Xenova/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7` |
| `AI_FFMPEG_PATH` | `ffmpeg` |
| `AI_EMBEDDING_MODEL` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| `AI_MODEL_CACHE_DIR` | library default (inside `node_modules`) |
| `AI_MAX_AUDIO_BYTES` / `AI_MAX_JSON_BYTES` | 4 MiB / 256 KiB |

## Model choice (measured on an Apple Silicon CPU)

- **ASR**: `whisper-base` mis-heard a test command ("Đặt cho *miệng* phòng *sáng* người chiều *máy*…");
  `whisper-small` transcribed it exactly, in ~0.9 s for 5.5 s of audio. Small is the default.
- **Intent**: on the 104 hand-written test sentences, zero-shot mDeBERTa reaches 73.1% (~170 ms per
  sentence) and the fine-tuned XLM-R 92.3% (~20 ms); combined with the app's rules, 94.2%. See
  [`ml/intent-eval.md`](../ml/intent-eval.md). PhoBERT was the plan's choice, but `vinai/phobert-*`
  are gated on the Hub; XLM-R is open (MIT) and covers Vietnamese.
- **Ranking**: for "cần chỗ yên tĩnh để tự học", the quiet self-study room scored 0.73 against
  0.25 for a seminar hall and 0.16 for a GPU lab.

The service does no authentication; it holds no secrets and only runs inference, but put it behind
a rate limit (or a private Space) before sharing the URL widely.
