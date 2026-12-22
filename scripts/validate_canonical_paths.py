#!/usr/bin/env python3
import json
import os
import ntpath
import stat
import sys
from typing import List, Dict, Any

REPO_ROOT = os.path.realpath(os.path.join(os.path.dirname(__file__), os.pardir))
TEMPLATES_JSON = os.path.join(REPO_ROOT, "templates", "templates.json")


def load_templates() -> List[Dict[str, Any]]:
    if not path_exists("templates/templates.json"):
        raise SystemExit("Unsafe or missing templates/templates.json")
    fd = os.open(TEMPLATES_JSON, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    with os.fdopen(fd, "rb") as f:
        opened, current = os.fstat(f.fileno()), os.lstat(TEMPLATES_JSON)
        if not path_exists("templates/templates.json") or (opened.st_dev, opened.st_ino) != (current.st_dev, current.st_ino) or not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1:
            raise SystemExit("Unsafe opened templates/templates.json")
        max_bytes = 8 * 1024 * 1024
        if opened.st_size > max_bytes:
            raise SystemExit("Documentation catalog exceeds 8 MiB")
        content = f.read(max_bytes + 1)
        if len(content) > max_bytes:
            raise SystemExit("Documentation catalog exceeds 8 MiB")
        data = json.loads(content.decode("utf-8"))
        if isinstance(data, dict) and isinstance(data.get("templates"), list):
            return data["templates"]
        if isinstance(data, list):
            return data
        raise SystemExit("templates.json format not recognized (expected list or object with a templates array)")


def path_exists(rel_path: str) -> bool:
    if not isinstance(rel_path, str) or not rel_path or "\x00" in rel_path or "\\" in rel_path:
        return False
    if os.path.isabs(rel_path) or ntpath.splitdrive(rel_path)[0] or ".." in rel_path.split("/"):
        return False
    candidate = os.path.abspath(os.path.join(REPO_ROOT, rel_path))
    try:
        if candidate == REPO_ROOT or os.path.commonpath((REPO_ROOT, candidate)) != REPO_ROOT:
            return False
        entry = os.lstat(candidate)
        return stat.S_ISREG(entry.st_mode) and entry.st_nlink == 1 and os.path.realpath(candidate) == candidate
    except (OSError, ValueError):
        return False


def main() -> int:
    templates = load_templates()
    errors = []

    # Track canonical ownership to ensure uniqueness
    canonical_owner: Dict[str, str] = {}

    for t in templates:
        if not isinstance(t, dict):
            errors.append("[INVALID] Template record must be an object")
            continue
        title = next((value for value in (t.get("title"), t.get("name"), t.get("path")) if isinstance(value, str) and value), "<unknown>")
        canonical = t.get("canonical_path")
        if "canonical_path" in t and (not isinstance(canonical, str) or not canonical):
            errors.append(f"[INVALID] canonical_path must be a non-empty string for '{title}'")
            canonical = None
        if canonical:
            if not path_exists(canonical):
                errors.append(f"[MISSING] canonical_path is missing or unsafe for '{title}': {canonical}")
            owner = canonical_owner.get(canonical)
            if owner and owner != title:
                errors.append(
                    f"[DUPLICATE] canonical_path claimed by multiple templates: '{owner}' and '{title}' -> {canonical}"
                )
            else:
                canonical_owner[canonical] = title

        alts = t.get("alternate_paths", [])
        if not isinstance(alts, list):
            errors.append(f"[INVALID] alternate_paths must be an array for '{title}' (got {type(alts).__name__})")
            alts = []
        # Validate alternates exist and are distinct from canonical
        for ap in alts:
            if not isinstance(ap, str) or not ap:
                errors.append(f"[INVALID] alternate_paths must contain non-empty strings; invalid entry for '{title}': {ap!r}")
                continue
            if canonical and ap == canonical:
                errors.append(f"[REDUNDANT] alternate path equals canonical for '{title}': {ap}")
            if not path_exists(ap):
                errors.append(f"[MISSING] alternate path is missing or unsafe for '{title}': {ap}")

        # If a bare 'path' field exists, sanity check it too
        p = t.get("path")
        if "path" in t:
            if not isinstance(p, str) or not p:
                errors.append(f"[INVALID] path must be a non-empty string for '{title}'")
            elif not path_exists(p):
                errors.append(f"[MISSING] declared path is missing or unsafe for '{title}': {p}")

    if errors:
        print("Canonical/alternate path validation failed with the following issues:\n")
        for e in errors:
            print("- ", e)
        print(f"\nTotal issues: {len(errors)}")
        return 1

    print("All canonical_path, alternate_paths, and path entries are valid and unique.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
