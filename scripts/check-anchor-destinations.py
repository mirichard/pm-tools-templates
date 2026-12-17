#!/usr/bin/env python3
"""Audit explicit heading bookmarks in rendered Markdown; never rewrite content.

A heading-like anchor is an explicit ID/name that uniquely matches a visible
heading using the repository's historical normalized slug convention. Other
aliases (including compatibility anchors) require human interpretation. This
uses CommonMark plus selected GFM extensions, not GitHub's exact sanitizer.
"""

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys

from markdown_it import MarkdownIt

VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
HEADINGS = frozenset(f"h{level}" for level in range(1, 7))
RENDERER = MarkdownIt("commonmark", {"html": True}).enable(["table", "strikethrough"])


@dataclass(eq=False)
class Element:
    tag: str
    attrs: list = field(default_factory=list)
    parent: "Element | None" = None
    children: list = field(default_factory=list)
    closed: bool = False


class RenderedDocument(HTMLParser):
    """Ignore escaped code and comments; preserve actual element ancestry."""
    def __init__(self, rendered):
        super().__init__(convert_charrefs=True)
        self.root = Element("document")
        self.stack = [self.root]
        self.elements = []
        self.feed(rendered)
        self.close()

    def add(self, tag, attrs):
        parent = self.stack[-1]
        node = Element(tag, attrs, parent)
        parent.children.append(node)
        self.elements.append(node)
        return node

    def handle_starttag(self, tag, attrs):
        node = self.add(tag, attrs)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.add(tag, attrs)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                self.stack[index].closed = True
                del self.stack[index:]
                break

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def content(node):
    return [item for item in node.children if not isinstance(item, str) or item.strip()]


def text(node):
    if node.tag == "img":
        return dict(node.attrs).get("alt", "") or ""
    return "".join(item if isinstance(item, str) else text(item) for item in node.children)


def heading_text(node):
    return " ".join(text(node).split())


def slug(title):
    # This is the historic migration/maintenance script's convention, not a
    # claim to implement GitHub's exact algorithm (emoji and suffix rules vary).
    return re.sub(r"-+", "-", re.sub(r"\s+", "-", re.sub(r"[^\w\s\-_]", "", title).lower().strip())).strip("-")


def hidden(node):
    while node:
        if node.tag in {"template", "script", "style"} or any(key == "hidden" for key, _ in node.attrs):
            return True
        node = node.parent
    return False


def explicit_ids(node):
    return {value for key, value in node.attrs if value and (key == "id" or (node.tag == "a" and key == "name"))}


def empty_anchor(node):
    return (isinstance(node, Element) and node.tag == "a" and node.closed
            and bool(explicit_ids(node)) and not content(node) and not hidden(node))


def anchor_only(node):
    return empty_anchor(node) or (isinstance(node, Element) and node.tag == "p"
                                  and bool(content(node)) and all(empty_anchor(x) for x in content(node)))


def describe(node):
    if node is None:
        return "end of document"
    if isinstance(node, str):
        return repr(node.strip()[:100])
    return f"<{node.tag}> {heading_text(node)[:100]!r}"


def at_heading(anchor, heading, root):
    # An ID on or inside its own heading really lands there.
    node = anchor
    while node is not None:
        if node is heading:
            return not hidden(anchor), "inside intended heading"
        node = node.parent
    if not empty_anchor(anchor):
        return False, "not a visible empty, explicitly closed anchor"
    block = anchor
    if anchor.parent.tag == "p" and anchor_only(anchor.parent):
        block = anchor.parent
    if block.parent is not root:
        return False, f"inside {describe(block.parent)}"
    siblings = content(root)
    index = siblings.index(block) + 1
    # Multiple compatibility anchors may intentionally share the same heading.
    while index < len(siblings) and anchor_only(siblings[index]):
        index += 1
    next_node = siblings[index] if index < len(siblings) else None
    return next_node is heading, f"next rendered block {describe(next_node)}"


def analyze(markdown):
    """Return rendered ID locations, visible headings, and confident violations."""
    doc = RenderedDocument(RENDERER.render(markdown))
    headings = defaultdict(list)
    ids = defaultdict(list)
    for node in doc.elements:
        if node.tag in HEADINGS and node.parent is doc.root and not hidden(node):
            key = slug(heading_text(node))
            if key:
                headings[key].append(node)
        # Hidden DOM elements do not serve as usable targets. Still count their
        # explicit IDs as collisions with visible targets (when under a real tag).
        for value in explicit_ids(node):
            ids[value].append(node)
    issues = {}
    status = {}
    for anchor_id, nodes in ids.items():
        candidates = headings.get(anchor_id, [])
        if len(nodes) != 1:
            status[anchor_id] = "duplicate"
            issues[(anchor_id, "duplicate")] = f"{len(nodes)} rendered elements share explicit ID/name"
        elif nodes[0].tag == "a" and not nodes[0].closed:
            status[anchor_id] = "malformed"
            issues[(anchor_id, "malformed")] = "explicit anchor element has no closing tag"
        elif not candidates or (nodes[0].tag != "a" and nodes[0].tag not in HEADINGS):
            # Non-anchor element IDs can deliberately identify other content.
            # Still detect their collisions, but do not infer a destination.
            status[anchor_id] = "unmatched"
        elif len(candidates) != 1:
            status[anchor_id] = "ambiguous"
        else:
            heading = candidates[0]
            correct, observed = at_heading(nodes[0], heading, doc.root)
            status[anchor_id] = "correct" if correct else "misplaced"
            if not correct:
                issues[(anchor_id, "misplaced")] = f"expected {describe(heading)}; {observed}"
    return headings, ids, status, issues


def tracked_markdown(root):
    result = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], check=True, capture_output=True)
    paths = set(result.stdout.decode("utf-8").split("\0"))
    return sorted(p for p in paths if p.lower().endswith(".md"))


def git_read(root, base, path):
    # Distinguish absent files from an invalid/failed repository read: base is
    # validated before iteration; callers only ask for paths present in base.
    return subprocess.check_output(["git", "-C", str(root), "show", f"{base}:{path}"]).decode("utf-8")


def base_paths(root, base):
    subprocess.run(["git", "-C", str(root), "rev-parse", "--verify", f"{base}^{{commit}}"], check=True, capture_output=True)
    result = subprocess.check_output(["git", "-C", str(root), "ls-tree", "-r", "--name-only", "-z", base])
    return set(result.decode("utf-8").split("\0"))


def check(root, base=None, strict=False, report=None):
    paths = tracked_markdown(root)
    if not paths:
        raise ValueError("no tracked Markdown files found")
    previous = base_paths(root, base) if base else set()
    issues = []
    regressions = []
    ambiguous = Counter()
    for path in paths:
        markdown = (root / path).read_text(encoding="utf-8")
        headings, ids, status, current = analyze(markdown)
        ambiguous.update(s for s in status.values() if s in {"unmatched", "ambiguous"})
        old = {}
        if base and path in previous:
            previous_markdown = git_read(root, base, path)
            if previous_markdown == markdown:
                old = current
            else:
                _, _, old_status, old = analyze(previous_markdown)
                # Don't silently lose a known valid explicit target if its
                # unique heading remains. A code/comment copy doesn't count.
                for anchor_id, state in old_status.items():
                    if state == "correct" and anchor_id not in ids and len(headings.get(anchor_id, [])) == 1:
                        current[(anchor_id, "missing")] = "previously valid explicit target missing while its heading remains"
        for (anchor_id, kind), detail in current.items():
            finding = {"path": path, "id": anchor_id, "kind": kind, "detail": detail}
            issues.append(finding)
            # Compare identity (not source line number), allowing historical
            # debt without permitting new violations at another path or ID.
            prior = old.get((anchor_id, kind))
            worsened_duplicate = (kind == "duplicate" and prior is not None
                                  and int(detail.split()[0]) > int(prior.split()[0]))
            if strict or (base and (prior is None or worsened_duplicate)):
                regressions.append(finding)
    summary = {"files_checked": len(paths), "issues": len(issues), "regressions": len(regressions),
               "unmatched_aliases": ambiguous["unmatched"], "ambiguous_aliases": ambiguous["ambiguous"]}
    print(json.dumps(summary, ensure_ascii=False))
    for row in regressions:
        print(f"FAIL {row['path']} #{row['id']}: {row['kind']}; {row['detail']}")
    if report:
        report.write_text(json.dumps({"summary": summary, "issues": issues, "regressions": regressions},
                                     ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if not base and not strict:
        print("Audit-only: existing placement findings reported; no regression comparison performed.")
    return int(bool(regressions))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--base", help="Reject new findings relative to a verified Git base commit")
    mode.add_argument("--strict", action="store_true", help="Reject all confident findings")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    try:
        return check(args.root.resolve(), args.base, args.strict, args.report)
    except (OSError, UnicodeError, ValueError, subprocess.CalledProcessError) as error:
        print(f"ERROR: cannot complete destination audit: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
