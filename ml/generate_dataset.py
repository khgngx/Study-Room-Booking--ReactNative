"""Builds the intent training set (ml/intent-train.tsv) from templates.

Deterministic (fixed seed). Sentences that also occur in the hand-written test set
(ml/intent-testset.tsv) are dropped, so evaluation stays on unseen text.

Usage: python ml/generate_dataset.py [--per-intent 340]
"""

from __future__ import annotations

import argparse
import random
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SEED = 20261214

# ------------------------------------------------------------------ slot fillers

DAYS_VI = ["hôm nay", "ngày mai", "mai", "ngày kia", "thứ 2", "thứ ba", "thứ 4", "thứ năm", "thứ 6", "thứ bảy",
           "chủ nhật", "thứ 2 tuần sau", "cuối tuần", "15/12", "20/12", "sáng mai", "chiều nay", "tối nay",
           "chiều mai", "sáng thứ 3", "trưa nay", "tuần sau"]
DAYS_EN = ["today", "tomorrow", "on monday", "on tuesday", "on wednesday", "this friday", "next monday",
           "this afternoon", "tonight", "tomorrow morning", "on the weekend", "next week"]
TIMES_VI = ["lúc 9h", "lúc 2 giờ", "từ 13h đến 15h", "9h30", "từ 7 giờ tới 9 giờ", "lúc 3h chiều", "8 giờ sáng",
            "khoảng 14h", "từ 2 đến 4 giờ", "lúc 7h tối", "trong 2 tiếng", "lúc 10 giờ", "15:00", "từ 9h-11h"]
TIMES_EN = ["at 9am", "at 2pm", "from 1 to 3pm", "at 10", "for two hours", "around noon", "at 3 o'clock",
            "from 9 to 11", "at 7pm"]
PEOPLE_VI = ["4 người", "6 người", "2 bạn", "nhóm 5 người", "8 thành viên", "3 người", "cả nhóm", "10 người",
             "một mình", "hai đứa", "nhóm mình"]
PEOPLE_EN = ["4 people", "a group of 6", "two of us", "8 students", "my team", "just me", "5 people"]
ROOMS_VI = ["phòng", "phòng học nhóm", "phòng lab", "phòng hội thảo", "phòng tự học", "phòng máy", "chỗ ngồi",
            "phòng A-203", "phòng B-104", "phòng C-102", "lab AI", "phòng ở toà B", "phòng toà V", "phòng yên tĩnh",
            "phòng có máy chiếu", "phòng có bảng trắng", "phòng có điều hoà", "phòng nhỏ", "phòng rộng"]
ROOMS_EN = ["a room", "a study room", "a lab", "the seminar room", "a quiet room", "room A-203", "a room with a projector",
            "a room in building B", "a computer lab", "a whiteboard room"]
PURPOSE_VI = ["để học nhóm", "để ôn thi", "để làm đồ án", "để họp câu lạc bộ", "để thuyết trình thử", "để tự học",
              "để học bài", "để bảo vệ thử", "", "", ""]
POLITE_VI = ["", "", "giúp mình", "giúp em", "cho mình", "cho em", "với", "nhé", "nha", "ạ", "được không", "dùm mình"]

# ------------------------------------------------------------------ templates per intent

BOOK_VI = [
    "đặt {room} {people} {day} {time} {purpose}", "mình muốn đặt {room} {day} {time} {polite}",
    "book {room} {day} {time} {polite}", "giữ {room} {day} {time} {polite}", "cho {people} mượn {room} {day} {time}",
    "đăng ký {room} {day} {time} {purpose}", "mình cần {room} {time} {day} {purpose}", "xếp {room} cho {people} {day}",
    "em muốn mượn {room} {day} {time} {polite}", "lấy {room} {day} {time} {polite}", "đặt chỗ {day} {time} cho {people}",
    "{day} {time} cho {people} một {room} {polite}", "giữ chỗ {room} {day} {polite}", "đặt luôn {room} {time} {day}",
    "cần đặt {room} cho {people} {purpose} {day}", "reserve giúp mình {room} {day} {time}", "đặt lịch {room} {day} {time}",
    "mình lấy {room} khung {time} {day} nhé", "cho mình 1 {room} {time} {day}", "tạo lịch đặt {room} {day} {time}",
]
BOOK_EN = [
    "book {room} for {people} {day} {time}", "reserve {room} {day} {time}", "i want to book {room} {day}",
    "can you book {room} {time} {day}", "please reserve {room} for {people}", "get me {room} {day} {time}",
    "i need to reserve {room} {day} {time}", "hold {room} for us {day} {time}", "schedule {room} {day} {time}",
]
FIND_VI = [
    "còn {room} nào trống {day} không", "tìm {room} {day} {time}", "có {room} nào cho {people} không",
    "{room} nào đang trống", "gợi ý {room} {purpose}", "kiếm giúp mình {room} {day}", "xem {room} còn trống {time} {day}",
    "{day} còn chỗ nào trống không", "có chỗ nào {purpose} không", "phòng nào phù hợp cho {people}",
    "liệt kê {room} trống {day}", "kiểm tra {room} {day} {time} còn không", "chỗ nào yên tĩnh {purpose}",
    "{room} nào có máy chiếu", "toà nào còn {room} trống", "tìm chỗ cho {people} {purpose}",
    "có {room} nào rảnh {time} không", "phòng nào còn slot {day}", "hiện giờ còn {room} không",
]
FIND_EN = [
    "is there {room} available {day}", "find {room} for {people}", "any free rooms {day} {time}",
    "which rooms are free {day}", "show available rooms {day}", "search for {room} {day}",
    "what rooms can fit {people}", "are there any labs open {day}", "suggest {room} for studying",
]
CANCEL_VI = [
    "huỷ lịch {room} {day} {polite}", "hủy đặt phòng {day} {polite}", "huỷ {room} {day} {time}",
    "bỏ lịch đặt {day} {polite}", "mình không dùng {room} {day} nữa", "xoá lịch đặt {room} {day}",
    "không cần {room} {day} nữa, huỷ {polite}", "huỷ giúp em lịch {time} {day}", "cancel lịch {day} {polite}",
    "nhóm mình bận rồi, huỷ phòng {day}", "thôi khỏi đặt {room} {day}", "huỷ booking {room} {polite}",
    "rút lại lịch đặt {day}", "bỏ giữ chỗ {room} {day}", "huỷ hết lịch {day}",
]
CANCEL_EN = [
    "cancel my booking {day}", "cancel {room} {day} {time}", "please cancel the reservation {day}",
    "i don't need {room} {day} anymore", "remove my booking for {room}", "drop my reservation {day}",
    "we can't make it, cancel {room}", "delete my booking {day}",
]
VIEW_VI = [
    "xem lịch đặt của mình {day}", "mình đã đặt những phòng nào", "lịch của tôi {day}", "cho xem lịch đã đặt",
    "{day} mình có lịch phòng nào không", "kiểm tra lịch đặt phòng của em", "các phòng mình đặt {day}",
    "danh sách lịch đặt của mình", "mình có booking nào sắp tới không", "lịch đặt {day} của em thế nào",
    "em đặt phòng nào {day} nhỉ", "xem giúp mình đã đặt chưa", "tuần này mình đặt bao nhiêu phòng",
    "lịch học nhóm của mình {day}", "mở lịch của tôi",
]
VIEW_EN = [
    "show my bookings", "what did i book {day}", "my schedule {day}", "list my reservations",
    "do i have any bookings {day}", "which rooms did i reserve", "check my bookings", "what's on my calendar {day}",
]
OTHER_VI = [
    "xin chào", "chào bạn", "cảm ơn", "cảm ơn nhiều nhé", "bạn là ai", "bạn làm được gì", "hôm nay trời đẹp quá",
    "mấy giờ rồi", "ăn cơm chưa", "kể chuyện cười đi", "ok", "tạm biệt", "hay quá", "thư viện mở cửa không",
    "wifi mật khẩu là gì", "căn tin ở đâu", "điểm thi có chưa", "giảng viên dạy môn này là ai", "hello",
    "bạn khỏe không", "mình buồn quá", "app này dùng sao", "đổi mật khẩu thế nào", "hôm nay có mưa không",
    "học phí bao nhiêu", "lịch thi cuối kỳ", "gửi xe ở đâu", "đăng xuất", "đổi ngôn ngữ", "thôi",
]
OTHER_EN = [
    "hello", "hi there", "thanks", "thank you", "who are you", "what can you do", "how are you", "good morning",
    "tell me a joke", "bye", "what time is it", "where is the canteen", "how do i change my password", "nice",
    "what's the weather", "help", "ok cool", "never mind",
]

TEMPLATES = {
    "book_room": (BOOK_VI, BOOK_EN),
    "find_room": (FIND_VI, FIND_EN),
    "cancel_booking": (CANCEL_VI, CANCEL_EN),
    "view_bookings": (VIEW_VI, VIEW_EN),
    "other": (OTHER_VI, OTHER_EN),
}


def strip_accents(text: str) -> str:
    folded = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in folded if unicodedata.category(ch) != "Mn").replace("đ", "d").replace("Đ", "D")


def fill(template: str, rng: random.Random, english: bool) -> str:
    values = {
        "room": rng.choice(ROOMS_EN if english else ROOMS_VI),
        "people": rng.choice(PEOPLE_EN if english else PEOPLE_VI),
        "day": rng.choice(DAYS_EN if english else DAYS_VI) if rng.random() < 0.8 else "",
        "time": rng.choice(TIMES_EN if english else TIMES_VI) if rng.random() < 0.6 else "",
        "purpose": rng.choice(PURPOSE_VI),
        "polite": rng.choice(POLITE_VI),
    }
    return " ".join(template.format(**values).split())


def augment(text: str, rng: random.Random) -> str:
    """Typing styles real users send: no accents, capitalised, trailing punctuation."""
    roll = rng.random()
    if roll < 0.2:
        text = strip_accents(text)
    elif roll < 0.3:
        text = text.capitalize()
    if rng.random() < 0.25:
        text += rng.choice(["?", ".", "!", " ạ", " nhé"])
    return text


def generate(per_intent: int, banned: set[str]) -> list[tuple[str, str]]:
    rng = random.Random(SEED)
    rows: list[tuple[str, str]] = []
    for intent, (vi, en) in TEMPLATES.items():
        seen: set[str] = set()
        attempts = 0
        while len(seen) < per_intent and attempts < per_intent * 50:
            attempts += 1
            english = rng.random() < 0.25
            template = rng.choice(en if english else vi)
            text = augment(fill(template, rng, english), rng)
            key = text.lower().strip(" ?.!")
            if key in banned or text in seen:
                continue
            seen.add(text)
        rows.extend((text, intent) for text in sorted(seen))
    rng.shuffle(rows)
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-intent", type=int, default=340)
    args = parser.parse_args()

    test_lines = (ROOT / "intent-testset.tsv").read_text(encoding="utf-8").strip().splitlines()[1:]
    banned = {line.split("\t")[0].lower().strip(" ?.!") for line in test_lines}
    rows = generate(args.per_intent, banned)

    out = ROOT / "intent-train.tsv"
    out.write_text("text\tintent\n" + "".join(f"{t}\t{i}\n" for t, i in rows), encoding="utf-8")
    counts = {intent: sum(1 for _, i in rows if i == intent) for intent in TEMPLATES}
    print(f"wrote {len(rows)} rows to {out.name}: {counts}")


if __name__ == "__main__":
    main()
