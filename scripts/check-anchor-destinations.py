#!/usr/bin/env python3
"""Audit explicit heading bookmarks in rendered Markdown; never rewrite content.

A heading-like anchor is an explicit ID/name that uniquely matches a visible
heading using the repository's historical normalized slug convention. Other
aliases (including compatibility anchors) require human interpretation. This
uses CommonMark plus selected GFM extensions, not GitHub's exact sanitizer.

Relative link destinations (href/src) are also resolved against tracked files:
a missing file or directory, a path escaping the repository, or a fragment that
matches no heading or explicit ID in a Markdown target is reported. Scheme,
protocol-relative and root-absolute links are not resolved.
"""

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from html.parser import HTMLParser
import json
from pathlib import Path
import posixpath
import re
import subprocess
import sys
from urllib.parse import parse_qs, unquote, urlsplit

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


def github_slug(title):
    # GitHub keeps word characters, hyphens and spaces, then maps each space to a hyphen.
    return re.sub(r"[^\w\- ]", "", title.lower()).replace(" ", "-")


def literal_text(node):
    """Heading text as GitHub slugs it: uncollapsed whitespace, no image alt text."""
    return "".join(item if isinstance(item, str) else "" if item.tag == "img" else literal_text(item)
                   for item in node.children)


def rendered(markdown):
    return RenderedDocument(RENDERER.render(markdown))


def link_destinations(doc):
    for node in doc.elements:
        attr = {"a": "href", "img": "src"}.get(node.tag)
        value = dict(node.attrs).get(attr) if attr else None
        if value and value.strip() and not hidden(node):
            yield value.strip()


def fragment_ids(doc):
    """Case-insensitive targets: explicit IDs plus GitHub and historic heading slugs."""
    found, seen = set(), Counter()
    for node in doc.elements:
        if hidden(node):
            continue
        found.update(value.lower() for value in explicit_ids(node))
        if node.tag in HEADINGS:
            title = heading_text(node)
            literal = literal_text(node)
            for base in {github_slug(literal), github_slug(literal.strip()), github_slug(title), slug(title)} - {""}:
                found.add(base if not seen[base] else f"{base}-{seen[base]}")
                seen[base] += 1
    return found


class Tree:
    """Tracked files in the working tree, or in a base commit."""
    def __init__(self, root, base=None):
        self.root, self.base, self.cache = root, base, {}
        command = ["ls-tree", "-r", "--name-only", "-z", base] if base else ["ls-files", "-z"]
        listing = subprocess.check_output(["git", "-C", str(root), *command]).decode("utf-8")
        self.files = set(listing.split("\0")) - {""}
        self.dirs = {""}
        for path in self.files:
            while (path := posixpath.dirname(path)) not in self.dirs:
                self.dirs.add(path)

    def read(self, path):
        return git_read(self.root, self.base, path) if self.base else (self.root / path).read_text(encoding="utf-8")

    def fragments(self, path):
        if path not in self.cache:
            self.cache[path] = fragment_ids(rendered(self.read(path)))
        return self.cache[path]


def link_findings(path, doc, tree, totals=None):
    """Count unresolved repository-relative destinations; tally checked ones in totals."""
    findings = Counter()
    for href in link_destinations(doc):
        try:
            url = urlsplit(href)
        except ValueError:
            findings[(href, "link-malformed")] += 1
            if totals is not None:
                totals["links_checked"] += 1
            continue
        if url.scheme or url.netloc or url.path.startswith("/"):
            continue
        if totals is not None:
            totals["links_checked"] += 1
        target = path
        if url.path:
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), unquote(url.path)))
            if target == ".." or target.startswith("../"):
                findings[(href, "link-outside-repository")] += 1
                continue
            target = "" if target == "." else target
            if target not in tree.files and target not in tree.dirs:
                findings[(href, "link-missing-target")] += 1
                continue
        fragment = unquote(url.fragment).lower().removeprefix("user-content-")
        # GitHub plain view supports line links; other fragments must resolve.
        line_link = (parse_qs(url.query).get("plain") == ["1"]
                     and re.fullmatch(r"L[1-9]\d*(?:-L[1-9]\d*)?", unquote(url.fragment)))
        if (fragment and target in tree.files and target.lower().endswith(".md")
                and not line_link and fragment not in tree.fragments(target)):
            findings[(href, "link-missing-fragment")] += 1
    return findings


def renamed_from(root, base):
    """Map current path -> base path for files Git detects as renamed since base."""
    out = subprocess.check_output(["git", "-C", str(root), "diff", "--find-renames", "--name-status", "-z", base, "--"])
    fields, renames = out.decode("utf-8").split("\0"), {}
    index = 0
    while index < len(fields) - 1:
        status = fields[index]
        if status.startswith(("R", "C")):
            renames[fields[index + 2]] = fields[index + 1]
            index += 3
        else:
            index += 2
    return renames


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


def totals_broken(link_issues):
    return (row["count"] for row in link_issues)


def check(root, base=None, strict=False, report=None):
    paths = tracked_markdown(root)
    if not paths:
        raise ValueError("no tracked Markdown files found")
    previous = base_paths(root, base) if base else set()
    current_tree = Tree(root)
    base_tree = Tree(root, base) if base else None
    renames = renamed_from(root, base) if base else {}
    link_issues = []
    issues = []
    regressions = []
    ambiguous = Counter()
    totals = Counter()
    for path in paths:
        markdown = (root / path).read_text(encoding="utf-8")
        headings, ids, status, current = analyze(markdown)
        links = link_findings(path, rendered(markdown), current_tree, totals)
        old_links = Counter()
        origin = path if path in previous else renames.get(path)
        if base and links and origin in previous:
            old_links = link_findings(origin, rendered(git_read(root, base, origin)), base_tree)
        for (href, kind), count in links.items():
            finding = {"path": path, "id": href, "kind": kind, "count": count,
                       "detail": f"{count} rendered link(s) to an unresolved tracked destination"}
            link_issues.append(finding)
            if strict or (base and count > old_links[(href, kind)]):
                regressions.append(finding)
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
               "unmatched_aliases": ambiguous["unmatched"], "ambiguous_aliases": ambiguous["ambiguous"],
               "broken_links": len(link_issues), "links_checked": totals["links_checked"],
               "broken_link_occurrences": sum(links_count for links_count in totals_broken(link_issues))}
    print(json.dumps(summary, ensure_ascii=False))
    for row in regressions:
        target = row["id"] if row["kind"].startswith("link-") else f"#{row['id']}"
        print(f"FAIL {row['path']} {target}: {row['kind']}; {row['detail']}")
    if report:
        report.write_text(json.dumps({"summary": summary, "issues": issues, "link_issues": link_issues,
                                     "regressions": regressions},
                                     ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if not base and not strict:
        print("Audit-only: existing placement and link findings reported; no regression comparison performed.")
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
