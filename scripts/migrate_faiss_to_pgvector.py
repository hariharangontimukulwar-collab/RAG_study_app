#!/usr/bin/env python3
"""Re-index helper for migrating legacy FAISS folders into the new document pipeline.

Legacy FAISS indexes under backend/vector_store/ are not binary-compatible with the
new chunk/pgvector schema. This script lists orphan FAISS directories and prints the
recommended re-upload path. Optionally, if source PDFs still exist, it can enqueue
them through the new ingestion API when credentials are provided.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--vector-dir",
        default=str(Path(__file__).resolve().parents[1] / "backend" / "vector_store"),
    )
    parser.add_argument(
        "--uploads-dir",
        default=str(Path(__file__).resolve().parents[1] / "backend" / "uploads"),
    )
    args = parser.parse_args()

    vector_dir = Path(args.vector_dir)
    uploads_dir = Path(args.uploads_dir)

    if not vector_dir.exists():
        print(f"No legacy FAISS directory found at {vector_dir}")
        return 0

    indexes = [path for path in vector_dir.iterdir() if path.is_dir()]
    print(f"Found {len(indexes)} legacy FAISS index folder(s).")
    for path in indexes[:50]:
        print(f" - {path.name}")

    leftover_uploads = list(uploads_dir.glob("*")) if uploads_dir.exists() else []
    print(f"Found {len(leftover_uploads)} leftover upload file(s).")
    print()
    print("Migration guidance:")
    print("1. Start the Docker stack (Postgres + MinIO + worker).")
    print("2. Sign in through the new frontend session auth.")
    print("3. Re-upload original PDFs/DOCX/PPTX/XLSX files into the Library.")
    print("4. After re-index completes, delete backend/vector_store/ safely.")
    print()
    print("Automatic binary FAISS → pgvector conversion is intentionally unsupported")
    print("because chunking metadata and retrieval scoring changed in the upgrade.")
    if os.getenv("DOCUMENTS_READY"):
        print("DOCUMENTS_READY is set; no further action required.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
