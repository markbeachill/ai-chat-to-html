#!/usr/bin/env python3
"""Put a release of the desktop app on docs/download.html.

Usage: build-download-page.py VERSION FOLDER_OF_BUILT_FILES
The build in .github/workflows/build.yml runs this; you don't normally need to.
"""
import re
import sys
from datetime import date
from pathlib import Path

PAGE = Path(__file__).parent / "docs" / "download.html"
RELEASES = "https://github.com/markbeachill/ai-chat-to-html/releases"
FILES = [
    ("Windows", "AI-Chat-to-HTML-Windows-setup.exe", "Installs for you, with a Start menu entry"),
    ("Windows, no install", "AI-Chat-to-HTML-Windows-portable.exe", "One file that runs from anywhere"),
    ("Mac, Apple silicon", "AI-Chat-to-HTML-Mac-arm64.dmg", "M1 and later"),
    ("Mac, Intel", "AI-Chat-to-HTML-Mac-x64.dmg", "Older Macs"),
    ("Linux", "AI-Chat-to-HTML-Linux.AppImage", "Make it executable, then run it"),
]


def main(version: str, folder: str) -> None:
    rows = []
    for system, name, note in FILES:
        size = (Path(folder) / name).stat().st_size / 1_000_000  # missing file: stop
        rows.append(f'        <tr><td><a href="{RELEASES}/download/v{version}/{name}">{system}</a></td>'
                    f"<td>{note}</td><td>{size:.0f} MB</td></tr>\n")
    today = date.today()
    block = ("      <table>\n        <tr><th>Download for</th><th>What it is</th><th>Size</th></tr>\n"
             + "".join(rows) + "      </table>\n"
             f"      <p>Version {version}, {today.day} {today:%B %Y}. "
             f'<a href="{RELEASES}">All versions</a></p>\n')
    page = PAGE.read_text(encoding="utf-8")
    page, count = re.subn(r"(<!-- APP DOWNLOADS START[^\n]*\n).*?( *<!-- APP DOWNLOADS END -->)",
                          lambda m: m.group(1) + block + m.group(2), page, flags=re.S)
    if count != 1:
        sys.exit("The APP DOWNLOADS markers are missing from docs/download.html")
    PAGE.write_text(page, encoding="utf-8")
    print(f"Download page now offers version {version}")


if __name__ == "__main__":
    main(*sys.argv[1:])
