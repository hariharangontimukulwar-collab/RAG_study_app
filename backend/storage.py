import os
import shutil
from pathlib import Path

from flask import current_app


class ObjectStorage:
    def __init__(self):
        self.client = None
        endpoint = current_app.config.get("MINIO_ENDPOINT")
        if endpoint:
            try:
                from minio import Minio

                self.client = Minio(
                    endpoint,
                    access_key=current_app.config["MINIO_ACCESS_KEY"],
                    secret_key=current_app.config["MINIO_SECRET_KEY"],
                    secure=current_app.config["MINIO_SECURE"],
                )
                bucket = current_app.config["MINIO_BUCKET"]
                if not self.client.bucket_exists(bucket):
                    self.client.make_bucket(bucket)
            except Exception:
                current_app.logger.warning("MinIO unavailable; using local storage", exc_info=True)
                self.client = None

    @property
    def root(self):
        root = Path(current_app.config["UPLOAD_ROOT"])
        root.mkdir(parents=True, exist_ok=True)
        return root

    def put(self, key, stream, size, content_type):
        if self.client:
            self.client.put_object(
                current_app.config["MINIO_BUCKET"], key, stream, size, content_type=content_type
            )
            return
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as output:
            shutil.copyfileobj(stream, output)

    def local_path(self, key):
        if not self.client:
            return self.root / key
        target = self.root / ".cache" / key
        target.parent.mkdir(parents=True, exist_ok=True)
        self.client.fget_object(current_app.config["MINIO_BUCKET"], key, str(target))
        return target

    def delete(self, key):
        if self.client:
            self.client.remove_object(current_app.config["MINIO_BUCKET"], key)
        else:
            try:
                os.remove(self.root / key)
            except FileNotFoundError:
                pass


def storage():
    return ObjectStorage()

