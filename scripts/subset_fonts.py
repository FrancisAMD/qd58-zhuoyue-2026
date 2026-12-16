#!/usr/bin/env python3
"""Re-subset the two self-hosted CJK fonts in place.

The full fonts carry every CJK code point (25k and 31k glyphs, 13MB together),
which is far more than a school site ships. This script rebuilds
assets/fonts/*.woff2 from a fixed charset:

  * GB2312 levels 1 and 2 (6763 characters) — everyday text and most names
  * ASCII, Latin-1 supplement and Latin extended — foreign university names
  * CJK punctuation, fullwidth forms and the usual typographic symbols
  * every non-ASCII character the repository itself ships (pages, app
    strings, the university catalogues), so site-owned text never falls back

Characters outside the charset (rare name characters, free-form chat) fall
back per glyph to the system sans-serif/serif in the CSS font stacks.

Run after changing any site copy or the catalogues:

    pip install fonttools brotli
    python3 scripts/subset_fonts.py
"""
import pathlib
import sys

from fontTools import subset as fonttools_subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONTS = [
    "assets/fonts/lxgw-wenkai-lite-regular.woff2",
    "assets/fonts/source-han-sans-cn-variable.woff2",
]
TEXT_SOURCES = [
    "index.html",
    "admin.html",
    "privacy.html",
    "app.js",
    "account-deletion-ui.js",
    "university-logo-wall.js",
    "asset-sources.js",
    "card-motion.js",
    "time-format.js",
]


def build_charset():
    chars = set()
    for hi in range(0xB0, 0xF8):
        for lo in range(0xA1, 0xFF):
            try:
                chars.add(bytes([hi, lo]).decode("gb2312"))
            except UnicodeDecodeError:
                pass
    chars.update(chr(c) for c in range(0x20, 0x7F))
    chars.update(chr(c) for c in range(0xA0, 0x250))
    for start, end in ((0x2013, 0x2027), (0x3000, 0x303F), (0xFF01, 0xFF5E), (0xFFE0, 0xFFE6)):
        chars.update(chr(c) for c in range(start, end))
    sources = list(TEXT_SOURCES)
    sources += [str(path.relative_to(ROOT)) for path in (ROOT / "data").glob("*.json")]
    for name in sources:
        path = ROOT / name
        if path.exists():
            chars.update(ch for ch in path.read_text(encoding="utf-8") if ord(ch) > 0x7E)
    return "".join(sorted(chars))


def main():
    text = build_charset()
    print(f"charset: {len(text)} characters")
    for rel in FONTS:
        path = ROOT / rel
        before = path.stat().st_size
        font = TTFont(path)
        options = fonttools_subset.Options()
        options.flavor = "woff2"
        subsetter = fonttools_subset.Subsetter(options)
        subsetter.populate(text=text)
        subsetter.subset(font)
        font.flavor = "woff2"
        font.save(path)
        after = path.stat().st_size
        print(f"{rel}: {before / 1048576:.2f} MB -> {after / 1048576:.2f} MB")
    if "--check" in sys.argv:
        for rel in FONTS:
            font = TTFont(ROOT / rel)
            cmap = font.getBestCmap()
            missing = [ch for ch in text if ord(ch) not in cmap]
            print(rel, "glyphs:", len(cmap), "missing from charset:", len(missing))


if __name__ == "__main__":
    main()