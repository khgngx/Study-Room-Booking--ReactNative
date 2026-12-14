# Intent classifier fine-tuning

Base model `FacebookAI/xlm-roberta-base`, 5 epochs, lr 3e-05, batch 32, max length 64, seed 20261214, device `mps`.
Train 1530 / synthetic validation 170 sentences (`intent-train.tsv`), training time 180 s.
Test: 104 hand-written sentences (`intent-testset.tsv`), none generated from the templates.

**Accuracy 92.3%, macro F1 92.5%**

```
                precision    recall  f1-score   support

     book_room      0.913     0.875     0.894        24
     find_room      0.909     0.909     0.909        22
cancel_booking      0.950     0.950     0.950        20
 view_bookings      0.870     1.000     0.930        20
         other      1.000     0.889     0.941        18

      accuracy                          0.923       104
     macro avg      0.928     0.925     0.925       104
  weighted avg      0.926     0.923     0.923       104

```

Confusion matrix (rows gold, columns predicted): book_room, find_room, cancel_booking, view_bookings, other

```
  21    1    1    1    0
   1   20    0    1    0
   1    0   19    0    0
   0    0    0   20    0
   0    1    0    1   16
```

## Errors

| Text | Gold | Predicted | Confidence |
|---|---|---|---|
| show me available labs tomorrow | find_room | book_room | 0.73 |
| mai 8h có ai đặt A-305 chưa, nếu chưa thì cho mình lấy | book_room | view_bookings | 0.65 |
| làm ơn chốt cho mình phòng lab mạng sáng thứ 7 | book_room | cancel_booking | 0.98 |
| toi can phong co may chieu luc 9h sang mai | book_room | find_room | 0.97 |
| tim phong trong co bang trang | find_room | view_bookings | 0.97 |
| release my room for tomorrow afternoon | cancel_booking | book_room | 0.99 |
| cho mình hỏi số điện thoại phòng đào tạo | other | find_room | 0.96 |
| thời tiết ngày mai thế nào | other | view_bookings | 0.91 |
