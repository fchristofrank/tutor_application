"""Copy legacy FranklinClasses records into the login, student, and tutor collections.

  python migrate_collections.py --dry-run
  python migrate_collections.py --confirm

The legacy collection is left unchanged. Re-running the confirmed migration skips
records whose IDs are already present in their destination collection.
"""
import argparse
import sys

import pymongo.errors

from common import get_collections


DESTINATIONS = {"user": "login", "review": "student", "image": "tutor"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--confirm", action="store_true", help="copy records into the new collections")
    args = ap.parse_args()

    cols = get_collections(ensure_indexes=args.confirm)
    copied = skipped = 0
    for kind, destination in DESTINATIONS.items():
        kind_copied = kind_skipped = 0
        source = cols["legacy"].find({"kind": kind}).sort("_id", 1)
        for original in source:
            doc = dict(original)
            doc.pop("kind", None)
            if kind == "review":
                account = cols["login"].find_one(
                    {"_id": doc.get("studentUserId"), "role": "student"},
                    {"username": 1, "displayName": 1},
                )
                if account:
                    doc.setdefault("studentUsername", account["username"])
                    doc.setdefault("studentName", account.get("displayName", account["username"]))
                else:
                    doc.setdefault("studentUsername", "")
            elif kind == "image":
                processed = cols["legacy"].find_one(
                    {"kind": "rawtext", "imageId": doc["_id"]},
                    {"createdAt": 1},
                )
                if processed:
                    doc["status"] = "processed"
                    if processed.get("createdAt"):
                        doc.setdefault("processedAt", processed["createdAt"])
            target = cols[destination]
            if target.find_one({"_id": doc["_id"]}, {"_id": 1}):
                skipped += 1
                kind_skipped += 1
                continue
            if args.dry_run:
                copied += 1
                kind_copied += 1
                continue
            try:
                target.insert_one(doc)
                copied += 1
                kind_copied += 1
            except pymongo.errors.DuplicateKeyError as exc:
                sys.exit(
                    f"Cannot migrate {kind} {doc['_id']}: a unique field conflicts in "
                    f"the {destination} collection ({exc})."
                )
        print(f"{kind} -> {destination}: ready={kind_copied}, already present={kind_skipped}")

    ignored = cols["legacy"].count_documents({"kind": {"$nin": list(DESTINATIONS)}})
    print(f"{'Would copy' if args.dry_run else 'Copied'} {copied} record(s); skipped {skipped}.")
    if ignored:
        print(f"Left {ignored} other legacy record(s) untouched (including OCR raw text).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
