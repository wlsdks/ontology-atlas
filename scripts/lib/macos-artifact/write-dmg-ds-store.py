"""Writes the Finder layout of a mounted, writable DMG volume, without Finder.

scripts/desktop/package-macos-dmg.mjs runs this with the settings that
dmgFinderLayout() in macos-dmg-layout.mjs computes, inside a virtual
environment holding only the hash-pinned packages of
dmg-ds-store-requirements.txt. ds_store writes the .DS_Store records;
mac_alias makes the alias Finder follows to the background picture, which
must already sit on the mounted volume because an alias names a file there.

Usage: python3 -I write-dmg-ds-store.py <settings.json>
"""

import json
import sys

from ds_store import DSStore
from mac_alias import Alias


def encode(record, background_alias):
    kind = record["type"]
    value = record["value"]
    if kind == "plist":
        plist = dict(value)
        for key in record["reals"]:
            plist[key] = float(plist[key])
        if record["code"] == "icvp":
            plist["backgroundImageAlias"] = background_alias
        return plist
    if kind == "long":
        return ("long", int(value))
    if kind == "type":
        return ("type", value.encode("ascii"))
    if kind == "point":
        return (int(value[0]), int(value[1]))
    raise ValueError(f"unknown record type {kind!r} for {record['code']}")


def write_store(settings, background_alias):
    codes = {record["code"] for record in settings["records"]}
    if "icvp" not in codes:
        raise ValueError("the settings carry no icvp record for the background")
    with DSStore.open(settings["storePath"], "w+") as store:
        for record in settings["records"]:
            store[record["name"]][record["code"]] = encode(record, background_alias)


def main(argv):
    if len(argv) != 2:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    with open(argv[1], encoding="utf-8") as settings_file:
        settings = json.load(settings_file)
    background_alias = Alias.for_file(settings["backgroundPath"]).to_bytes()
    write_store(settings, background_alias)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
