# NLU data, training and evaluation (Phase 6)

| File | What |
|---|---|
| `intent-testset.tsv` | 104 hand-written commands (Vietnamese with and without accents, English), 5 intents. Never used for training. |
| `generate_dataset.py` | Template generator → `intent-train.tsv` (1,700 sentences, 340 per intent). Rejects any sentence that is in the test set. |
| `train_intent_classifier.py` | Fine-tunes `FacebookAI/xlm-roberta-base`, evaluates on the test set, exports ONNX (fp32 + int8). |
| `intent-finetune-eval.md` | Fine-tuned model alone: per-class report, confusion matrix, errors. |
| `intent-eval.md` | `cd ai-service && npm run eval`: rules vs zero-shot vs fine-tuned vs the hybrid the app ships. |

## Results (104 test sentences)

| Strategy | Accuracy | Macro F1 | Latency (CPU) |
|---|---|---|---|
| Keyword rules (`src/domain/assistant/intentRules.ts`) | 76.9% | 77.1% | < 1 ms |
| Zero-shot mDeBERTa (no training) | 73.1% | 73.3% | ~170 ms |
| Fine-tuned XLM-R (int8 ONNX) | 92.3% | 92.3% | ~20 ms |
| Hybrid: rules + fine-tuned (what the app uses) | **94.2%** | **94.1%** | ~20 ms |

Training: 5 epochs, lr 3e-5, batch 32, about 3 minutes on an Apple Silicon GPU (MPS).

Error analysis (see the two reports): most remaining errors are sentences unlike the templates.
- Unaccented Vietnamese ("tim phong trong co bang trang").
- Domain words used in other senses ("chốt" read as cancel, "release my room" read as book).
- Off-topic questions that mention dates or rooms ("thời tiết ngày mai", "số điện thoại phòng đào tạo").

The hybrid recovers some of them because keyword matches win unless the model is ≥ 0.9 confident.

Caveats:
- The first 44 test sentences were written while the keyword rules were developed, so they favour the rules. The other 60 were not.
- A held-out set written by other people would be a fairer test.
- The model is confidently wrong on a few out-of-distribution sentences (0.96–0.98). More varied training data would help more than more epochs.

## Reproduce

```bash
uv venv ml/.venv --python 3.12
uv pip install --python ml/.venv/bin/python torch transformers scikit-learn onnx onnxscript onnxruntime
ml/.venv/bin/python ml/generate_dataset.py
ml/.venv/bin/python ml/train_intent_classifier.py   # → ml/artifacts/intent-classifier (gitignored)
```

Then copy the ONNX export into `ai-service/models/` (see `ai-service/README.md`) and run `npm run eval`.

PhoBERT (`vinai/phobert-base-v2`), the plan's first choice, is gated on the Hub. To use it:
1. Accept its terms on the Hub.
2. Run `hf auth login`.
3. Pass `--base-model vinai/phobert-base-v2`. PhoBERT expects word-segmented input (VnCoreNLP), which this script does not do.
