import os
import sys

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))


def get_collection():
    uri = os.environ.get("MONGODB_URI", "")
    if not uri or "<DB_PASSWORD>" in uri:
        sys.exit("MONGODB_URI is not set. Copy .env.example to .env and fill it in.")
    client = MongoClient(uri, serverSelectionTimeoutMS=15000)
    return client[os.environ.get("MONGODB_DB", "Tutorial")][
        os.environ.get("MONGODB_COLLECTION", "FranklinClasses")
    ]
