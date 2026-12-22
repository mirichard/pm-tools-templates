"""Validate the visual comparison threshold before accepting capture evidence."""

import re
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
