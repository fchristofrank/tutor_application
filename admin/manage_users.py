"""Create or reset logins.

  python manage_users.py create --role tutor   --username asha   --name "Mrs Asha"
  python manage_users.py create --role student --username ravi01 --name "Ravi Kumar"
  python manage_users.py reset  --username ravi01
  python manage_users.py list

Leave out --password to get a generated one (printed once). The student's --name should be
used as the student's display name. The username is the identifier the tutor writes on review
sheets; OCR matches reviews to student logins by that username.
Resetting a password also logs that user out of every phone.
"""
import argparse
import datetime as dt
import getpass
import secrets
import sys

import bcrypt
import pymongo.errors

from common import get_collections

# No 0/O/1/l/I so a password read aloud over the phone is not misheard.
ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def gen_password() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(8))


def hash_pw(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt(10)).decode()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create")
    c.add_argument("--role", choices=["tutor", "student"], required=True)
    c.add_argument("--username", required=True)
    c.add_argument("--name", required=True, help="display name")
    c.add_argument("--password")
    r = sub.add_parser("reset")
    r.add_argument("--username", required=True)
    r.add_argument("--password")
    sub.add_parser("list")
    args = ap.parse_args()

    col = get_collections()["login"]
    if args.cmd == "list":
        for u in col.find({}).sort([("role", 1), ("username", 1)]):
            print(f"{u['role']:8} {u['username']:20} {u.get('displayName', '')}")
        return 0

    username = args.username.strip().lower()
    pw = args.password or gen_password()
    if len(pw) < 6:
        sys.exit("Password must be at least 6 characters.")

    if args.cmd == "create":
        try:
            col.insert_one(
                {
                    "username": username,
                    "displayName": args.name.strip(),
                    "role": args.role,
                    "passwordHash": hash_pw(pw),
                    "tokenVersion": 0,
                    "createdAt": dt.datetime.now(dt.timezone.utc),
                }
            )
        except pymongo.errors.DuplicateKeyError:
            sys.exit(f"Username '{username}' already exists. Use 'reset' to change its password.")
        print(f"Created {args.role} '{username}'. Password: {pw}")
    else:
        res = col.update_one(
            {"username": username},
            {"$set": {"passwordHash": hash_pw(pw)}, "$inc": {"tokenVersion": 1}},
        )
        if not res.matched_count:
            sys.exit(f"No user '{username}'.")
        print(f"Password for '{username}' reset. New password: {pw}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
