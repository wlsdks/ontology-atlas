"""Builds src/app/fonts/atlas-rare-letters.woff2: the letters of Pretendard its 92 web parts leave out.

The parts and the whole file are the same drawings, but the whole file holds 2,307 letters more, such
as the accented letters of European names. Shipping it for those carried the other 12,029 twice. This
keeps only the letters no part has, and writes their ranges into src/app/fonts.css, so nothing is
fetched for a letter the file does not hold. Run it after an upgrade of `pretendard`;
src/app/fonts.test.ts fails until then.

The SIL Open Font License lets a modified version ship, but not under the reserved name Pretendard, so
the file calls itself Atlas Rare Letters and keeps the copyright and licence lines.

Usage: uvx --from 'fonttools[woff]==4.69.1' python -I scripts/design/build-rare-letters-font.py
"""

import pathlib
import re

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "node_modules/pretendard/dist/web/variable"
WHOLE = PACKAGE / "woff2/PretendardVariable.woff2"
OUT = ROOT / "src/app/fonts/atlas-rare-letters.woff2"
STYLES = ROOT / "src/app/fonts.css"
NAME = "Atlas Rare Letters"
COPYRIGHT, TRADEMARK, LICENCE, LICENCE_URL = 0, 7, 13, 14


def letters(path):
    font = TTFont(path)
    found = set(font.getBestCmap())
    font.close()
    return found


def ranges(points):
    runs = []
    for point in sorted(points):
        if runs and point == runs[-1][1] + 1:
            runs[-1][1] = point
        else:
            runs.append([point, point])
    return ", ".join(f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}" for a, b in runs)


def rename(font):
    names = font["name"]
    for record in list(names.names):
        if record.nameID in (COPYRIGHT, LICENCE, LICENCE_URL):
            continue
        text = record.toUnicode()
        if record.nameID == TRADEMARK:
            names.removeNames(nameID=TRADEMARK)
        elif "pretendard" in text.lower():
            plain = NAME.replace(" ", "") if record.nameID in (6, 25) or " " not in text else NAME
            record.string = re.sub(r"pretendard( ?variable)?", plain, text, flags=re.IGNORECASE)


def main():
    covered = set().union(*(letters(part) for part in (PACKAGE / "woff2-dynamic-subset").glob("*.woff2")))
    rare = letters(WHOLE) - covered
    options = subset.Options()
    options.flavor = "woff2"
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.recalc_timestamp = False
    font = subset.load_font(str(WHOLE), options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=rare)
    subsetter.subset(font)
    rename(font)
    OUT.parent.mkdir(exist_ok=True)
    subset.save_font(font, str(OUT), options)

    styles = STYLES.read_text(encoding="utf-8")
    face = re.compile(r"(font-family: '" + NAME + r"';[^}]*?unicode-range: )[^;]*;")
    styles, changed = face.subn(lambda found: found.group(1) + ranges(rare) + ";", styles)
    if changed != 1:
        raise SystemExit(f"expected one face named {NAME} in {STYLES}, found {changed}")
    STYLES.write_text(styles, encoding="utf-8")
    print(f"{len(rare)} letters, {OUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
