"""Verify a full Marco Forever ZIP and optionally recover it to a fresh folder."""

import argparse
import json
from pathlib import Path, PurePosixPath
import shutil
import stat
import zipfile


def read_json(archive, name):
    with archive.open(name) as entry:
        return json.load(entry)


def verify(archive):
    paths = {}
    for info in archive.infolist():
        path = PurePosixPath(info.filename)
        if (path.is_absolute() or ".." in path.parts or "\\" in info.filename
                or ":" in info.filename or info.filename in paths
                or stat.S_ISLNK(info.external_attr >> 16)):
            raise ValueError("Unsafe or duplicate path in the ZIP")
        paths[info.filename] = info
    if "archive.json" not in paths:
        raise ValueError("Choose the full family archive ZIP")
    manifest = read_json(archive, "archive.json")
    if manifest.get("version") != 1 or manifest.get("archive") != "Marco Forever":
        raise ValueError("Unsupported archive manifest")
    originals = {}
    for path in paths:
        if not path.endswith("/memory.json"):
            continue
        record = read_json(archive, path)
        parent = PurePosixPath(path).parent
        for file in record["files"]:
            stored = str(parent / file["archivePath"])
            if (file["id"] in originals or stored not in paths
                    or paths[stored].file_size != file["size"]):
                raise ValueError("A contribution is missing a declared original or has a conflicting size")
            originals[file["id"]] = stored
    albums = {row["id"] for row in manifest["albums"]}
    for row in manifest["albums"]:
        if row["parent_id"] is not None and row["parent_id"] not in albums:
            raise ValueError("An album references a missing parent")
    for row in manifest["memberships"]:
        if row["album_id"] not in albums or row["file_id"] not in originals:
            raise ValueError("An album points to a missing original")
    for row in manifest["display_assets"]:
        name = row["archivePath"]
        if (row["file_id"] not in originals or name not in paths
                or paths[name].file_size != row["size"]):
            raise ValueError("A memorial display asset is missing")
    if archive.testzip() is not None:
        raise ValueError("A ZIP entry failed its integrity check")
    return len(originals), len(albums)


def recover(archive, destination):
    destination.mkdir(parents=False, exist_ok=False)
    for info in archive.infolist():
        target = destination.joinpath(*PurePosixPath(info.filename).parts)
        if info.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with archive.open(info) as source, target.open("xb") as output:
            shutil.copyfileobj(source, output, length=1024 * 1024)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path)
    parser.add_argument("--recover-to", type=Path, help="Recover files and manifests into a new folder")
    args = parser.parse_args()
    try:
        with zipfile.ZipFile(args.backup) as archive:
            originals, albums = verify(archive)
            if args.recover_to:
                recover(archive, args.recover_to)
    except (KeyError, OSError, ValueError, zipfile.BadZipFile) as error:
        parser.exit(1, str(error) + "\n")
    print(f"Verified {originals} original files and {albums} album records.")
    if args.recover_to:
        print("Recovered files and manifests to the new folder.")


if __name__ == "__main__":
    main()
