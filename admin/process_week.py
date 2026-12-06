"""Weekly job: pending photos -> raw text + draft reviews, then delete each photo.

  python process_week.py                    process every pending photo
  python process_week.py --week 2026-11-30  only that week (Monday date)
  python process_week.py --dry-run          run the model, print results, change nothing
  python process_week.py --keep-images      store results but do not delete photos

A photo is deleted only after its raw text and reviews are read back from the database.
Failed photos stay in place; just run the script again.
"""
import argparse
import datetime as dt
import re
import sys

from common import get_collection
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

    col = get_collection()
    query = {"kind": "image", "status": "pending"}
    if args.week:
        query["week"] = args.week
    # Don't pull image bytes into the listing; fetch each one when its turn comes.
    pending = list(col.find(query, {"data": 0}).sort("createdAt", 1))
    print(f"{len(pending)} pending photo(s){' (dry run)' if args.dry_run else ''}")
    if not pending:
        return 0

    students = {
        norm(u.get("displayName", u["username"])): u["_id"]
        for u in col.find({"kind": "user", "role": "student"})
    }
    ok = failed = 0

    for i, meta in enumerate(pending, 1):
        label = f"[{i}/{len(pending)}] {meta['week']} {meta['_id']}"
        try:
            # Already processed in an earlier run that crashed before deleting the photo.
            done = col.find_one({"kind": "rawtext", "imageId": meta["_id"]}, {"_id": 1})
            if done and not args.dry_run:
                print(f"{label}: already stored, just cleaning up")
                if not args.keep_images:
                    col.delete_one({"_id": meta["_id"], "kind": "image"})
                ok += 1
                continue

            doc = col.find_one({"_id": meta["_id"]})
            raw, reviews, provider = extract(bytes(doc["data"]))

            if args.dry_run:
                print(f"{label}: {len(reviews)} review(s)")
                for r in reviews:
                    print(f"   - {r['student'] or '(no name)'} | {r['class']} | {r['review'][:100]}")
                ok += 1
                continue

            now = dt.datetime.now(dt.timezone.utc)
            raw_id = col.insert_one(
                {
                    "kind": "rawtext",
                    "imageId": meta["_id"],
                    "tutorId": meta["tutorId"],
                    "week": meta["week"],
                    "provider": provider,
                    "text": raw,
                    "createdAt": now,
                }
            ).inserted_id
            drafts = [
                {
                    "kind": "review",
                    "tutorId": meta["tutorId"],
                    "week": meta["week"],
                    "rawtextId": raw_id,
                    "studentName": r["student"] or "(name missing)",
                    "className": r["class"],
                    "text": r["review"],
                    "studentUserId": students.get(norm(r["student"])),  # exact name match, else tutor picks
                    "status": "draft",
                    "source": "ocr",
                    "createdAt": now,
                }
                for r in reviews
            ]
            col.insert_many(drafts)

            # Read back before deleting anything.
            stored = col.count_documents({"kind": "review", "rawtextId": raw_id})
            if stored != len(drafts) or not col.find_one({"_id": raw_id}):
                raise RuntimeError("read-back check failed; photo kept")
            if not args.keep_images:
                col.delete_one({"_id": meta["_id"], "kind": "image"})
            print(f"{label}: saved {stored} review(s){'' if not args.keep_images else ' (photo kept)'}")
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
