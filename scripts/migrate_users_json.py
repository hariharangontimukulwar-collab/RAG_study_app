#!/usr/bin/env python3
"""One-shot helper to import legacy frontend/users.json into Postgres frontend_users."""

from __future__ import annotations

import argparse
import json
import os
import sys
import uuid
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--users-json",
        default=str(Path(__file__).resolve().parents[1] / "frontend" / "users.json"),
    )
    parser.add_argument(
        "--database-url",
        default=os.getenv("DATABASE_URL", "postgresql://docmind:docmind@localhost:5432/docmind"),
    )
    args = parser.parse_args()

    path = Path(args.users_json)
    if not path.exists():
        print(f"No users.json found at {path}")
        return 0

    try:
        import psycopg
    except ImportError:
        print("psycopg is required. Install backend requirements first.", file=sys.stderr)
        return 1

    users = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(users, list):
        print("users.json must contain a list", file=sys.stderr)
        return 1

    dsn = args.database_url.replace("postgresql+psycopg://", "postgresql://", 1)
    imported = 0
    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            for user in users:
                email = str(user.get("email") or "").strip().lower()
                password = user.get("password")
                if not email or not password:
                    continue
                cur.execute(
                    """
                    INSERT INTO frontend_users (
                        id, email, password_hash, first_name, last_name, mobile,
                        date_of_birth, age, gender, profession, study_field,
                        job_role, other_profession
                    ) VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                    )
                    ON CONFLICT (email) DO NOTHING
                    """,
                    (
                        str(uuid.uuid4()),
                        email,
                        password,
                        user.get("firstName"),
                        user.get("lastName"),
                        user.get("mobile"),
                        user.get("dateOfBirth"),
                        user.get("age"),
                        user.get("gender"),
                        user.get("profession"),
                        user.get("studyField"),
                        user.get("jobRole"),
                        user.get("otherProfession"),
                    ),
                )
                imported += cur.rowcount
        conn.commit()
    print(f"Imported {imported} user(s) from {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
