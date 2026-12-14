"""Fine-tunes a transformer encoder for booking-intent classification and exports it for the AI service.

Train: ml/intent-train.tsv (template-generated, see generate_dataset.py)
Test:  ml/intent-testset.tsv (hand-written, never seen in training)
Out:   ml/artifacts/intent-classifier/  (HF checkpoint + onnx/model.onnx + onnx/model_quantized.onnx)
       ml/intent-finetune-eval.md       (metrics, confusion matrix, errors)

Default base model: FacebookAI/xlm-roberta-base (open, MIT). PhoBERT (vinai/phobert-base-v2) is
gated on the Hub: accept its terms, run `hf auth login`, then pass --base-model vinai/phobert-base-v2.

Usage: ml/.venv/bin/python ml/train_intent_classifier.py [--base-model ...] [--epochs 4]
"""

from __future__ import annotations

import argparse
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from torch.utils.data import DataLoader
from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "artifacts" / "intent-classifier"
DEFAULT_BASE_MODEL = "FacebookAI/xlm-roberta-base"
LABELS = ["book_room", "find_room", "cancel_booking", "view_bookings", "other"]
MAX_LENGTH = 64
SEED = 20261214


def read_tsv(path: Path) -> list[tuple[str, str]]:
    lines = path.read_text(encoding="utf-8").strip().splitlines()[1:]
    return [(text, label) for text, label in (line.split("\t") for line in lines)]


def device() -> torch.device:
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def batches(tokenizer, rows, batch_size, shuffle):
    def collate(chunk):
        encoded = tokenizer([t for t, _ in chunk], padding=True, truncation=True, max_length=MAX_LENGTH, return_tensors="pt")
        encoded["labels"] = torch.tensor([LABELS.index(label) for _, label in chunk])
        return encoded

    return DataLoader(rows, batch_size=batch_size, shuffle=shuffle, collate_fn=collate)


@torch.no_grad()
def predict(model, tokenizer, texts, dev) -> tuple[list[str], list[float]]:
    model.eval()
    labels, confidences = [], []
    for start in range(0, len(texts), 64):
        encoded = tokenizer(texts[start : start + 64], padding=True, truncation=True, max_length=MAX_LENGTH, return_tensors="pt").to(dev)
        probs = torch.softmax(model(**encoded).logits, dim=-1).cpu()
        best = probs.argmax(dim=-1)
        labels += [LABELS[i] for i in best.tolist()]
        confidences += probs.max(dim=-1).values.tolist()
    return labels, confidences


def export_onnx(model, tokenizer) -> None:
    """ONNX graph for transformers.js (text-classification), plus a dynamic-int8 copy (~4x smaller)."""
    onnx_dir = OUT / "onnx"
    onnx_dir.mkdir(parents=True, exist_ok=True)
    model = model.to("cpu").eval()
    sample = tokenizer(["đặt phòng ngày mai"], return_tensors="pt")
    torch.onnx.export(
        model,
        (sample["input_ids"], sample["attention_mask"]),
        onnx_dir / "model.onnx",
        input_names=["input_ids", "attention_mask"],
        output_names=["logits"],
        dynamic_axes={"input_ids": {0: "batch", 1: "sequence"}, "attention_mask": {0: "batch", 1: "sequence"}, "logits": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )
    from onnxruntime.quantization import QuantType, quantize_dynamic

    quantize_dynamic(onnx_dir / "model.onnx", onnx_dir / "model_quantized.onnx", weight_type=QuantType.QInt8)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-model", default=DEFAULT_BASE_MODEL)
    parser.add_argument("--epochs", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=3e-5)
    args = parser.parse_args()

    random.seed(SEED)
    np.random.seed(SEED)
    torch.manual_seed(SEED)
    dev = device()

    train = read_tsv(ROOT / "intent-train.tsv")
    test = read_tsv(ROOT / "intent-testset.tsv")
    random.shuffle(train)
    split = int(len(train) * 0.9)
    train, valid = train[:split], train[split:]

    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    model = AutoModelForSequenceClassification.from_pretrained(
        args.base_model,
        num_labels=len(LABELS),
        id2label=dict(enumerate(LABELS)),
        label2id={label: i for i, label in enumerate(LABELS)},
    ).to(dev)

    loader = batches(tokenizer, train, args.batch_size, shuffle=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    steps = len(loader) * args.epochs
    scheduler = get_linear_schedule_with_warmup(optimizer, int(0.1 * steps), steps)

    started = time.time()
    for epoch in range(args.epochs):
        model.train()
        total = 0.0
        for batch in loader:
            batch = batch.to(dev)
            loss = model(**batch).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            scheduler.step()
            optimizer.zero_grad()
            total += loss.item()
        valid_pred, _ = predict(model, tokenizer, [t for t, _ in valid], dev)
        valid_acc = np.mean([p == g for p, (_, g) in zip(valid_pred, valid)])
        print(f"epoch {epoch + 1}: train loss {total / len(loader):.4f}, synthetic valid acc {valid_acc:.3f}", flush=True)
    train_seconds = time.time() - started

    texts, gold = [t for t, _ in test], [g for _, g in test]
    predicted, confidence = predict(model, tokenizer, texts, dev)
    accuracy = float(np.mean([p == g for p, g in zip(predicted, gold)]))
    macro_f1 = float(f1_score(gold, predicted, labels=LABELS, average="macro"))

    OUT.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(OUT)
    tokenizer.save_pretrained(OUT)
    export_onnx(model, tokenizer)
    (ROOT / "intent-finetune-predictions.json").write_text(
        json.dumps([{"text": t, "gold": g, "pred": p, "confidence": round(c, 3)} for t, g, p, c in zip(texts, gold, predicted, confidence)], ensure_ascii=False, indent=1),
        encoding="utf-8",
    )

    matrix = confusion_matrix(gold, predicted, labels=LABELS)
    errors = [(t, g, p, c) for t, g, p, c in zip(texts, gold, predicted, confidence) if p != g]
    report = "\n".join(
        [
            "# Intent classifier fine-tuning",
            "",
            f"Base model `{args.base_model}`, {args.epochs} epochs, lr {args.lr}, batch {args.batch_size}, max length {MAX_LENGTH}, seed {SEED}, device `{dev}`.",
            f"Train {len(train)} / synthetic validation {len(valid)} sentences (`intent-train.tsv`), training time {train_seconds:.0f} s.",
            f"Test: {len(test)} hand-written sentences (`intent-testset.tsv`), none generated from the templates.",
            "",
            f"**Accuracy {accuracy:.1%}, macro F1 {macro_f1:.1%}**",
            "",
            "```",
            classification_report(gold, predicted, labels=LABELS, digits=3, zero_division=0),
            "```",
            "",
            "Confusion matrix (rows gold, columns predicted): " + ", ".join(LABELS),
            "",
            "```",
            "\n".join(" ".join(f"{v:4d}" for v in row) for row in matrix),
            "```",
            "",
            "## Errors",
            "",
            "| Text | Gold | Predicted | Confidence |",
            "|---|---|---|---|",
            *[f"| {t} | {g} | {p} | {c:.2f} |" for t, g, p, c in errors],
            "",
        ]
    )
    (ROOT / "intent-finetune-eval.md").write_text(report, encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
