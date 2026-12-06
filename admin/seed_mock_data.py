"""Insert or refresh demo accounts and reviews for testing the app flows.

  python seed_mock_data.py --confirm

The script only updates documents marked with its demo seed key. It refuses to
overwrite an account with a demo username that was created by another process.
"""
import argparse
import datetime as dt
import sys

import bcrypt
from pymongo import ReturnDocument

from common import get_collections

SEED_KEY = "tutor-review-demo-v1"
DEMO_PASSWORD = "test123!"
USERS = (
    {"seedId": "tutor", "username": "demo_tutor", "displayName": "Demo Tutor", "role": "tutor"},
    {"seedId": "student-ravi", "username": "demo_ravi", "displayName": "Ravi Kumar", "role": "student"},
    {"seedId": "student-asha", "username": "demo_asha", "displayName": "Asha Patel", "role": "student"},
    {"seedId": "student-leo", "username": "demo_leo", "displayName": "Leo Martin", "role": "student"},
)


def monday_of_week(date: dt.date) -> str:
    return (date - dt.timedelta(days=date.weekday())).isoformat()


def review_rows(weeks: list[str]) -> list[dict]:
    this_week, *older_weeks = weeks
    rows = [
        {
            "seedId": "draft-ravi",
            "week": this_week,
            "studentUsername": "demo_ravi",
            "studentName": "Ravi Kumar",
            "student": "student-ravi",
            "className": "8",
            "text": "Good work explaining your method. Check each calculation carefully before handing in.",
            "status": "draft",
        },
        {
            "seedId": "draft-asha",
            "week": this_week,
            "studentUsername": "demo_asha",
            "studentName": "Asha Patel",
            "student": "student-asha",
            "className": "12",
            "text": "You made a thoughtful observation. Next time, include the evidence that supports your answer.",
            "status": "draft",
        },
        {
            "seedId": "draft-unassigned",
            "week": this_week,
            "studentUsername": "mina_shah",
            "studentName": "Mina Shah",
            "student": None,
            "className": "8",
            "text": "Your ideas are clear. Add more detail to support your main point.",
            "status": "draft",
        },
    ]

    published = (
        ("student-ravi", "demo_ravi", "Ravi Kumar", "8", "You showed steady progress this week. Keep practising the word problems."),
        ("student-asha", "demo_asha", "Asha Patel", "12", "Excellent teamwork during the experiment. Your notes were clear and complete."),
        ("student-leo", "demo_leo", "Leo Martin", "8", "A strong story with an engaging beginning. Review punctuation in your final draft."),
    )
    for week_index, week in enumerate(older_weeks, start=1):
        for student, username, name, class_name, text in published:
            rows.append(
                {
                    "seedId": f"published-{student}-week-{week_index}",
                    "week": week,
                    "studentUsername": username,
                    "studentName": name,
                    "student": student,
                    "className": class_name,
                    "text": text,
                    "status": "published",
                }
            )
    return rows


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--confirm", action="store_true", help="confirm writing demo records to the configured MongoDB")
    args = ap.parse_args()
    if not args.confirm:
        ap.error("database writes require --confirm")

    cols = get_collections()
    now = dt.datetime.now(dt.timezone.utc)

    for user in USERS:
        existing = cols["login"].find_one(
            {"username": user["username"]},
            {"seedKey": 1, "seedId": 1},
        )
        if existing and (
            existing.get("seedKey") != SEED_KEY or existing.get("seedId") != user["seedId"]
        ):
            sys.exit(
                f"Refusing to overwrite existing account '{user['username']}'. "
                "Choose different demo usernames or remove the account manually."
            )

    user_ids = {}
    for user in USERS:
        doc = cols["login"].find_one_and_update(
            {"seedKey": SEED_KEY, "seedId": user["seedId"]},
            {
                "$set": {
                    **user,
                    "passwordHash": bcrypt.hashpw(DEMO_PASSWORD.encode(), bcrypt.gensalt(10)).decode(),
                    "updatedAt": now,
                },
                "$inc": {"tokenVersion": 1},
                "$setOnInsert": {"seedKey": SEED_KEY, "createdAt": now},
            },
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        user_ids[user["seedId"]] = doc["_id"]

    today = dt.date.today()
    weeks = [monday_of_week(today - dt.timedelta(weeks=offset)) for offset in range(4)]
    rows = review_rows(weeks)
    for row in rows:
        student_id = user_ids[row["student"]] if row["student"] else None
        fields = {
            "tutorId": user_ids["tutor"],
            "week": row["week"],
            "studentUsername": row["studentUsername"],
            "studentName": row["studentName"],
            "className": row["className"],
            "text": row["text"],
            "studentUserId": student_id,
            "status": row["status"],
            "source": "manual",
            "updatedAt": now,
        }
        if row["status"] == "published":
            fields["publishedAt"] = now
        cols["student"].update_one(
            {"seedKey": SEED_KEY, "seedId": row["seedId"]},
            {
                "$set": fields,
                "$setOnInsert": {"seedKey": SEED_KEY, "seedId": row["seedId"], "createdAt": now},
            },
            upsert=True,
        )

    print("Demo data is ready.")
    print(f"Current week: {weeks[0]} (three drafts; Mina Shah is intentionally unassigned)")
    print("Older weeks: published reviews are available in the student feeds.")
    print(f"Password for all demo accounts: {DEMO_PASSWORD}")
    for user in USERS:
        print(f"  {user['role']:7} {user['username']:12} {user['displayName']}")
    print(f"Inserted or refreshed {len(rows)} demo reviews.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
