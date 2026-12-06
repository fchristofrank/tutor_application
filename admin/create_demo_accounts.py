"""Create the MongoDB collections and three local/demo login accounts.

  python create_demo_accounts.py --confirm

All three accounts use the demo password test123!. Do not use these credentials
for a public or production deployment.
"""
import argparse
import datetime as dt
import sys

import bcrypt
import pymongo.errors
from pymongo import ReturnDocument

from common import get_collections

SEED_KEY = "tutor-review-demo-v1"
DEMO_PASSWORD = "test123!"
ACCOUNTS = (
    {
        "seedId": "tutor",
        "username": "demo_tutor",
        "displayName": "Demo Tutor",
        "role": "tutor",
    },
    {
        "seedId": "student-karthik-8",
        "username": "karthik_8",
        "displayName": "Karthik (Standard 8)",
        "role": "student",
    },
    {
        "seedId": "student-christo-12",
        "username": "christo_12",
        "displayName": "Christo (Standard 12)",
        "role": "student",
    },
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--confirm", action="store_true", help="confirm creating collections and demo accounts")
    args = parser.parse_args()
    if not args.confirm:
        parser.error("database writes require --confirm")

    cols = get_collections(ensure_indexes=False)
    db = cols["login"].database
    collection_names = [cols[name].name for name in ("login", "student", "tutor")]
    if len(set(collection_names)) != len(collection_names):
        sys.exit("MONGODB_LOGIN_COLLECTION, MONGODB_STUDENT_COLLECTION, and MONGODB_TUTOR_COLLECTION must be different.")

    existing_collections = set(db.list_collection_names())
    for name in collection_names:
        if name not in existing_collections:
            db.create_collection(name)

    cols["login"].create_index("username", unique=True, name="login_username")
    cols["tutor"].create_index([("tutorId", 1), ("clientId", 1)], unique=True, name="tutor_client")
    cols["student"].create_index(
        [("sourceImageId", 1), ("sourceReviewIndex", 1)],
        unique=True,
        partialFilterExpression={"sourceImageId": {"$exists": True}},
        name="student_ocr_source",
    )

    existing_usernames = set()
    for account in ACCOUNTS:
        existing = cols["login"].find_one(
            {"username": account["username"]},
            {"seedKey": 1, "seedId": 1},
        )
        if existing:
            existing_usernames.add(account["username"])
        if existing and (
            existing.get("seedKey") != SEED_KEY or existing.get("seedId") != account["seedId"]
        ):
            sys.exit(
                f"Refusing to overwrite existing account '{account['username']}'. "
                "Choose another demo username or inspect the account manually."
            )

    now = dt.datetime.now(dt.timezone.utc)
    for account in ACCOUNTS:
        try:
            cols["login"].find_one_and_update(
                {"seedKey": SEED_KEY, "seedId": account["seedId"]},
                {
                    "$set": {
                        **account,
                        "passwordHash": bcrypt.hashpw(DEMO_PASSWORD.encode(), bcrypt.gensalt(10)).decode(),
                        "updatedAt": now,
                    },
                    "$inc": {"tokenVersion": 1},
                    "$setOnInsert": {"seedKey": SEED_KEY, "createdAt": now},
                },
                upsert=True,
                return_document=ReturnDocument.AFTER,
            )
        except pymongo.errors.DuplicateKeyError:
            sys.exit(
                f"Username '{account['username']}' was claimed while creating demo accounts. "
                "No existing account was overwritten."
            )
        state = "reset" if account["username"] in existing_usernames else "created"
        print(f"{state}: {account['role']} {account['username']} ({account['displayName']})")

    print(f"Collections ready: {', '.join(collection_names)}")
    print(f"Demo password for all three accounts: {DEMO_PASSWORD}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
