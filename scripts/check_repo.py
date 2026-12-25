#!/usr/bin/env python3
"""Static hygiene & marketplace asset guard for colab-monitor."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FORBIDDEN_PATTERNS = [
    (re.compile(r"/Users/(?!demo\b)[A-Za-z0-9._-]+/"), "hardcoded macOS user home path"),
    (re.compile(r"gho_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}"), "GitHub token"),
    (re.compile(r"ya29\.[A-Za-z0-9._-]{20,}"), "Google OAuth access token"),
    (re.compile(r"AIza[0-9A-Za-z_-]{30,}"), "Google API key"),
]

SKIP_DIRS = {".git", ".orca", "node_modules", ".DS_Store"}
CHECK_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".json", ".md", ".yml", ".yaml", ".py", ".html", ".css"}


def check_media(manifest: dict, errors: list[str]) -> None:
    limits = [
        (manifest.get("icon"), 256 * 1024, "icon"),
        ((manifest.get("cover") or {}).get("path"), 1024 * 1024, "cover.path"),
    ]
    for shot in manifest.get("screenshots") or []:
        limits.append((shot.get("path"), 1536 * 1024, f"screenshot {shot.get('path')}"))

    for rel, max_bytes, label in limits:
        if not rel:
            continue
        p = ROOT / rel
        if not p.is_file():
            errors.append(f"missing {label}: {rel}")
            continue
        size = p.stat().st_size
        if size > max_bytes:
            errors.append(f"{label} ({rel}) is {size} bytes, exceeds {max_bytes} bytes")


def main() -> int:
    errors: list[str] = []

    manifest_path = ROOT / "orca-plugin.json"
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"ERROR: invalid orca-plugin.json: {exc}")
        return 1

    for key in ("manifestVersion", "id", "name", "version", "execution", "engines", "main"):
        if key not in manifest:
            errors.append(f"orca-plugin.json missing required field: {key}")

    if "publisher" in manifest:
        errors.append("orca-plugin.json should omit deprecated 'publisher' field")

    check_media(manifest, errors)

    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        if path.suffix not in CHECK_SUFFIXES:
            continue
        if path.resolve() == Path(__file__).resolve():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        rel = path.relative_to(ROOT)
        for pattern, label in FORBIDDEN_PATTERNS:
            match = pattern.search(text)
            if match:
                errors.append(f"{rel}: found {label} ({match.group(0)[:40]}...)")

    if errors:
        for err in errors:
            print(f"✗ {err}")
        return 1

    print("✓ Repo hygiene & media checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
