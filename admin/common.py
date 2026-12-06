import os
import sys

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

_client = None


def get_collections(ensure_indexes=True):
    global _client
    uri = os.environ.get("MONGODB_URI", "")
    if not uri or "<DB_PASSWORD>" in uri:
        sys.exit("MONGODB_URI is not set. Copy .env.example to .env and fill it in.")
    _client = MongoClient(uri, serverSelectionTimeoutMS=15000)
    db = _client[os.environ.get("MONGODB_DB", "Tutorial")]
    cols = {
        "login": db[os.environ.get("MONGODB_LOGIN_COLLECTION", "login")],
        "student": db[os.environ.get("MONGODB_STUDENT_COLLECTION", "student")],
        "tutor": db[os.environ.get("MONGODB_TUTOR_COLLECTION", "tutor")],
        "legacy": db[
            os.environ.get(
                "MONGODB_LEGACY_COLLECTION",
                os.environ.get("MONGODB_COLLECTION", "FranklinClasses"),
            )
        ],
    }
    if ensure_indexes:
        cols["login"].create_index("username", unique=True, name="login_username")
        cols["tutor"].create_index([("tutorId", 1), ("clientId", 1)], unique=True, name="tutor_client")
        cols["student"].create_index(
            [("sourceImageId", 1), ("sourceReviewIndex", 1)],
            unique=True,
            partialFilterExpression={"sourceImageId": {"$exists": True}},
            name="student_ocr_source",
        )
    return cols
