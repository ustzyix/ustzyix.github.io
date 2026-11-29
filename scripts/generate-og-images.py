#!/usr/bin/env python3
"""Generate deterministic 1200x630 JPEG share cards from local project artwork."""
from __future__ import annotations

import argparse
import io
import json
import re
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
REGISTRY = ROOT / "data/projects.json"
SIZE = (1200, 630)
QUALITY = 88


def project_assets_from_source(source: str) -> list[tuple[str, str, str]]:
    """Extract OG metadata from both JS object keys and JSON-quoted keys."""
    key = lambda name: rf'(?:{name}|"{name}"|\'{name}\')'
    pattern = re.compile(
        rf'{key("id")}\s*:\s*"([a-z0-9-]+)"[\s\S]*?'
        rf'{key("share")}\s*:\s*\{{[\s\S]*?'
        rf'{key("image")}\s*:\s*"([^"]+)"[\s\S]*?'
        rf'{key("imageSource")}\s*:\s*"([^"]+)"',
        re.MULTILINE,
    )
    items = pattern.findall(source)
    if not items:
        raise RuntimeError("No project share image/imageSource entries found.")
    return [(project_id, output, origin) for project_id, output, origin in items]


def project_assets() -> list[tuple[str, str, str]]:
    registry = json.loads(REGISTRY.read_text(encoding="utf-8"))
    projects = registry.get("projects") if isinstance(registry, dict) else None
    if not isinstance(projects, list) or not projects:
        raise RuntimeError("data/projects.json must contain a non-empty projects array.")
    assets = []
    seen = set()
    for project in projects:
        if not isinstance(project, dict):
            raise RuntimeError("Each project registry entry must be an object.")
        project_id = project.get("id")
        share = project.get("share")
        if not isinstance(project_id, str) or not re.fullmatch(r"[a-z0-9-]+", project_id):
            raise RuntimeError("A project has an invalid id.")
        if project_id in seen:
            raise RuntimeError(f"Duplicate project id: {project_id}")
        seen.add(project_id)
        if not isinstance(share, dict):
            raise RuntimeError(f"{project_id}: share metadata is missing.")
        output = share.get("image")
        source = share.get("imageSource")
        if not isinstance(output, str) or not isinstance(source, str):
            raise RuntimeError(f"{project_id}: share image/imageSource metadata is missing.")
        assets.append((project_id, output, source))
    return assets


def safe_repo_path(value: str) -> Path:
    path = (ROOT / value.lstrip("/")).resolve()
    if path != ROOT and ROOT not in path.parents:
        raise RuntimeError(f"Path escapes repository: {value}")
    return path


def render(source_path: Path) -> bytes:
    with Image.open(source_path) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
        image = ImageOps.fit(image, SIZE, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
        output = io.BytesIO()
        image.save(output, format="JPEG", quality=QUALITY, optimize=True, progressive=True, subsampling=0)
        return output.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if generated files are missing or stale")
    args = parser.parse_args()
    failures = []
    assets = project_assets()
    for project_id, output_rel, source_rel in assets:
        if not output_rel.startswith("/og/") or not output_rel.lower().endswith(".jpg"):
            raise RuntimeError(f"{project_id}: OG output must be a root-relative /og/*.jpg path")
        source_path = safe_repo_path(source_rel)
        output_path = safe_repo_path(output_rel)
        if not source_path.is_file():
            raise RuntimeError(f"{project_id}: source artwork is missing: {source_rel}")
        generated = render(source_path)
        if args.check:
            if not output_path.is_file() or output_path.read_bytes() != generated:
                failures.append(f"Missing or stale OG image: {output_rel}")
            else:
                with Image.open(output_path) as image:
                    if image.format != "JPEG" or image.size != SIZE:
                        failures.append(f"Invalid OG image format/dimensions: {output_rel}")
        else:
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(generated)
            print(f"Generated {output_rel} ({SIZE[0]}x{SIZE[1]} JPEG)")
    if failures:
        raise SystemExit("\n".join(failures))
    if args.check:
        print(f"OG image validation passed ({len(assets)} image(s), 1200x630 JPEG).")


if __name__ == "__main__":
    main()
