#!/usr/bin/env python3
"""Sync the boot assets to the OSS mirror bucket.

asset-sources.js serves the fonts, boot crests and the emblem wall catalogue
from this bucket first and falls back to the Cloudflare origin, so every file
under assets/ plus data/university-logo-wall.json has to exist here. Run it
after adding or changing anything in those paths:

    OSS_ACCESS_KEY_ID=... OSS_ACCESS_KEY_SECRET=... python3 scripts/sync_oss.py

The bucket is public-read, so the keys are only needed for this upload; the
whole tree is re-sent every run (about 16MB) and remote objects that no longer
exist locally are deleted, which keeps removed crests from lingering.
"""
import os
import pathlib
import sys

import oss2

ROOT = pathlib.Path(__file__).resolve().parent.parent
ENDPOINT = "https://oss-cn-qingdao.aliyuncs.com"
REGION = "cn-qingdao"
BUCKET = "qd58-zhuoyue-assets"
CACHE_CONTROL = "public, max-age=604800"
FILES = ["data/university-logo-wall.json"]
DIRS = ["assets"]


def main():
    key = os.environ.get("OSS_ACCESS_KEY_ID")
    secret = os.environ.get("OSS_ACCESS_KEY_SECRET")
    if not key or not secret:
        sys.exit("set OSS_ACCESS_KEY_ID and OSS_ACCESS_KEY_SECRET first")
    bucket = oss2.Bucket(oss2.AuthV4(key, secret), ENDPOINT, BUCKET, region=REGION)
    local = set(FILES)
    for name in DIRS:
        local.update(
            path.relative_to(ROOT).as_posix()
            for path in (ROOT / name).rglob("*")
            if path.is_file()
        )
    remote = {obj.key for obj in oss2.ObjectIterator(bucket)}
    for stale in sorted(remote - local):
        bucket.delete_object(stale)
        print("deleted", stale)
    for rel in sorted(local):
        result = bucket.put_object_from_file(
            rel, str(ROOT / rel), headers={"Cache-Control": CACHE_CONTROL}
        )
        if result.status != 200:
            sys.exit(f"upload failed for {rel}: HTTP {result.status}")
    print(f"synced {len(local)} objects to oss://{BUCKET}")


if __name__ == "__main__":
    main()