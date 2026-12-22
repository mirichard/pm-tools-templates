"""Validate the visual comparison threshold before accepting capture evidence."""

import re
import json
from pathlib import Path
from decimal import Decimal


def parse_threshold(value: str) -> float:
    """Return an ordinary percentage from zero through one hundred, inclusive."""
    # The summary step accepts decimal notation only. Use the same lexical
    # contract before comparison and Decimal for the exact range check.
    if len(value) > 32 or re.fullmatch(r"[0-9]{1,3}(?:\.[0-9]+)?", value) is None:
        raise ValueError("Visual difference threshold must be a decimal percentage from 0 to 100")
    parsed = Decimal(value)
    if not Decimal(0) <= parsed <= Decimal(100):
        raise ValueError("Visual difference threshold must be from 0 to 100")
    return float(parsed)


_SCOPES = frozenset(("comprehensive", "templates-only", "docs-only", "themes-only", "critical-only", "custom"))
_RESOLUTIONS = frozenset(("standard", "mobile-only", "desktop-only", "high-resolution", "all-resolutions"))
_DEFAULT_POLICY = {
    "test_scope": "comprehensive",
    "test_resolution": "standard",
    "diff_threshold": "2",
    "custom_paths": [],
}


def resolve_visual_policy(event_name: str) -> dict:
    """Use fixed PR policy; full runs use reviewed policy from their checkout."""
    if event_name == "pull_request":
        return dict(_DEFAULT_POLICY)
    with Path(".github/visual-regression-policy.json").open(encoding="utf-8") as policy_file:
        policy = json.load(policy_file)
    if not isinstance(policy, dict) or set(policy) != set(_DEFAULT_POLICY):
        raise ValueError("Visual policy has missing or unsupported controls")
    if (not isinstance(policy["test_scope"], str) or policy["test_scope"] not in _SCOPES
            or not isinstance(policy["test_resolution"], str) or policy["test_resolution"] not in _RESOLUTIONS):
        raise ValueError("Invalid visual test scope or resolution")
    if not isinstance(policy["diff_threshold"], str):
        raise ValueError("Visual difference threshold must be a decimal string")
    parse_threshold(policy["diff_threshold"])
    paths = policy["custom_paths"]
    if (not isinstance(paths, list) or any(not isinstance(path, str) or not path for path in paths)
            or len(paths) != len(set(paths))):
        raise ValueError("Custom paths must be unique nonempty discovered paths")
    if policy["test_scope"] == "custom" and not paths:
        raise ValueError("Custom visual scope requires explicit reviewed discovered paths")
    return policy


def expected_capture_ids(matrix: list) -> tuple[str, ...]:
    """Validate the discovery matrix before trusting any capture manifests."""
    valid = {
        "chromium_mobile", "chromium_desktop", "chromium_mobile_portrait",
        "chromium_mobile_landscape", "chromium_desktop_full_hd", "chromium_desktop_standard",
        "chromium_desktop_2k", "chromium_desktop_4k", "chromium_tablet_portrait",
    }
    if not isinstance(matrix, list) or not matrix:
        raise ValueError("Missing visual capture matrix")
    identifiers = tuple(item.get("identifier") for item in matrix if isinstance(item, dict))
    if (len(identifiers) != len(matrix) or any(not isinstance(item, str) or item not in valid for item in identifiers)
            or len(set(identifiers)) != len(identifiers)):
        raise ValueError("Invalid or duplicate visual capture identifiers")
    return identifiers
