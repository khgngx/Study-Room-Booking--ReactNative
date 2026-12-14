# Intent evaluation

Test set: `ml/intent-testset.tsv`, 104 hand-written sentences (Vietnamese and English), 5 intents.
Zero-shot: `Xenova/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7` (q8). Fine-tuned: `models/intent-classifier` (q8, see intent-finetune-eval.md).
Hybrid = app rules combined with the fine-tuned model (the one the service serves).

| Strategy | Accuracy | Macro F1 | Mean latency (CPU) |
|---|---|---|---|
| rules | 76.9% | 77.1% | < 1 ms |
| zero-shot | 73.1% | 73.3% | 199 ms |
| fine-tuned | 92.3% | 92.3% | 20 ms |
| hybrid | 94.2% | 94.1% | 20 ms |

## Hybrid errors

| Text | Gold | Rules | Model | Hybrid |
|---|---|---|---|---|
| làm ơn chốt cho mình phòng lab mạng sáng thứ 7 | book_room | book_room | cancel_booking (0.979) | cancel_booking |
| tim phong trong co bang trang | find_room | find_room | view_bookings (0.976) | view_bookings |
| tối nay chỗ nào học được nhỉ | find_room | book_room | other (0.863) | other |
| release my room for tomorrow afternoon | cancel_booking | book_room | book_room (0.96) | book_room |
| cho mình hỏi số điện thoại phòng đào tạo | other | other | find_room (0.898) | find_room |
| thời tiết ngày mai thế nào | other | book_room | view_bookings (0.96) | view_bookings |
