"""Weekly job: pending tutor photos -> student review drafts, then delete each photo.

  python process_week.py                    process every pending photo
  python process_week.py --week 2026-11-30  only that week (Monday date)
  python process_week.py --dry-run          run the model, print results, change nothing
  python process_week.py --keep-images      store results but do not delete photos

Reviews are matched to login accounts by the username written on the sheet. A unique
source-image/review index makes retries safe if processing stops before photo cleanup.
"""
import argparse
import datetime as dt
import re
import sys

from common import get_collections
from ocr import OcrError, extract


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--week", help="only this week, YYYY-MM-DD (the Monday)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--keep-images", action="store_true")
    args = ap.parse_args()
    if args.week and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.week):
        sys.exit("--week must look like 2026-11-30")

    cols = get_collections()
    query = {"status": "pending"}
    if args.week:
        query["week"] = args.week
    pending = list(cols["tutor"].find(query, {"data": 0}).sort("createdAt", 1))
    print(f"{len(pending)} pending photo(s){' (dry run)' if args.dry_run else ''}")
    if not pending:
        return 0

    students = {
        norm(u["username"]): u
        for u in cols["login"].find({"role": "student"}, {"username": 1, "displayName": 1})
    }
    ok = failed = 0

    for i, meta in enumerate(pending, 1):
        label = f"[{i}/{len(pending)}] {meta['week']} {meta['_id']}"
        try:
            doc = cols["tutor"].find_one({"_id": meta["_id"]})
            _, reviews, provider = extract(bytes(doc["data"]))

            if args.dry_run:
                print(f"{label}: {len(reviews)} review(s)")
                for review in reviews:
                    print(
                        f"   - {review['username'] or '(username missing)'} | "
                        f"Class {review['class'] or '(missing)'} | {review['review'][:100]}"
                    )
                ok += 1
                continue

            now = dt.datetime.now(dt.timezone.utc)
            for index, review in enumerate(reviews):
                username = norm(review["username"])
                account = students.get(username)
                fields = {
                    "tutorId": meta["tutorId"],
                    "week": meta["week"],
                    "studentUsername": username,
                    "studentName": account.get("displayName", username) if account else username,
                    "className": review["class"],
                    "text": review["review"],
                    "studentUserId": account["_id"] if account else None,
                    "status": "draft",
                    "source": "ocr",
                    "ocrProvider": provider,
                    "sourceImageId": meta["_id"],
                    "sourceReviewIndex": index,
                    "updatedAt": now,
                }
                cols["student"].update_one(
                    {"sourceImageId": meta["_id"], "sourceReviewIndex": index},
                    {"$setOnInsert": {**fields, "createdAt": now}},
                    upsert=True,
                )

            stored = cols["student"].count_documents({"sourceImageId": meta["_id"]})
            if stored != len(reviews):
                raise RuntimeError("review read-back check failed; photo kept")
            if args.keep_images:
                cols["tutor"].update_one(
                    {"_id": meta["_id"]},
                    {"$set": {"status": "processed", "processedAt": now}},
                )
            else:
                cols["tutor"].delete_one({"_id": meta["_id"]})
            print(f"{label}: saved {stored} review(s){' (photo kept)' if args.keep_images else ''}")
            ok += 1
        except (OcrError, RuntimeError, KeyError) as e:
            failed += 1
            print(f"{label}: FAILED, photo kept for retry -> {e}")
        except Exception as e:  # network blips etc. must not stop the other photos
            failed += 1
            print(f"{label}: FAILED ({type(e).__name__}), photo kept for retry -> {e}")

    print(f"Done. {ok} ok, {failed} failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
