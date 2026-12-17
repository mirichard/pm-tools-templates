"""Check rendered destinations of the first-time PM kit's displaced bookmarks."""

from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
import sys

from markdown_it import MarkdownIt


ROOT = Path(__file__).resolve().parent.parent
DOCUMENT = Path("quick-start-kits/first-time-pm-starter/README.md")
BOOKMARKS = {
    "quick-reference": "### 📊 Quick Reference",
    "getting-started-10-minutes": "## Getting Started (10 Minutes)",
    "step-1-project-charter-5-minutes": "### Step 1: Project Charter (5 minutes)",
    "step-2-stakeholder-register-3-minutes": "### Step 2: Stakeholder Register (3 minutes)",
    "step-3-communication-plan-2-minutes": "### Step 3: Communication Plan (2 minutes)",
}
VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
HEADINGS = {f"h{level}" for level in range(1, 7)}


@dataclass(eq=False)
class Element:
    tag: str
    attrs: list = field(default_factory=list)
    parent: "Element | None" = None
    children: list = field(default_factory=list)
    explicitly_closed: bool = False


class RenderedDocument(HTMLParser):
    """Collect actual HTML elements, not escaped code or comment text."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Element("document")
        self.stack = [self.root]
        self.elements = []

    def add_element(self, tag, attrs):
        parent = self.stack[-1]
        node = Element(tag, attrs, parent)
        parent.children.append(node)
        self.elements.append(node)
        return node

    def handle_starttag(self, tag, attrs):
        node = self.add_element(tag, attrs)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.add_element(tag, attrs)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                self.stack[index].explicitly_closed = True
                del self.stack[index:]
                break

    def handle_data(self, data):
        self.stack[-1].children.append(data)

    # HTMLParser's default handle_comment discards comments, including fake tags.


def content_children(node):
    return [child for child in node.children if not isinstance(child, str) or child.strip()]


def node_text(node):
    return "".join(child if isinstance(child, str) else node_text(child) for child in node.children)


def describe(node):
    if node is None:
        return "end of document"
    if isinstance(node, str):
        return repr(node.strip())
    text = " ".join(node_text(node).split())
    if node.tag in HEADINGS:
        return repr(f"{'#' * int(node.tag[1])} {text}")
    return f"<{node.tag}> {text[:120]!r}"


def destination(anchor, root):
    if anchor.tag != "a" or content_children(anchor) or not anchor.explicitly_closed:
        return None, "bookmark is not an empty anchor element with a closing tag"
    if any(name == "hidden" for name, _ in anchor.attrs):
        return None, "bookmark has the hidden attribute"
    # CommonMark typically wraps a standalone inline HTML anchor in a paragraph.
    # Reject anchors inside list items, code, blockquotes, or mixed paragraphs:
    # their rendered position is not immediately before a top-level heading.
    block = anchor
    if anchor.parent.tag == "p" and content_children(anchor.parent) == [anchor]:
        block = anchor.parent
    if block.parent is not root:
        container = block.parent
        return None, f"bookmark is inside {describe(container)}, not a standalone block"
    # Comments and whitespace do not create visible DOM blocks.
    blocks = content_children(root)
    index = blocks.index(block)
    following = blocks[index + 1] if index + 1 < len(blocks) else None
    return following, f"next rendered content {describe(following)}"


def validate(root):
    path = root / DOCUMENT
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as error:
        print(f"FAIL {DOCUMENT}: cannot read applicable document: {error}")
        return 1

    # CommonMark with inline HTML enabled, plus relevant GFM block extensions.
    # GitHub's generated heading IDs are intentionally not counted as explicit
    # IDs. The target contract is an explicit empty anchor + rendered heading.
    renderer = MarkdownIt("commonmark", {"html": True}).enable(["table", "strikethrough"])
    document = RenderedDocument()
    document.feed(renderer.render(text))
    document.close()

    failed = False
    for bookmark, heading in BOOKMARKS.items():
        # HTMLParser normalizes attribute names, not attribute values; quoted
        # and unquoted IDs are both recognized and values remain case-sensitive.
        matches = [node for node in document.elements for name, value in node.attrs
                   if name == "id" and value == bookmark]
        prefix = f"FAIL {DOCUMENT}: bookmark {bookmark!r}; expected {heading!r}"
        if len(matches) != 1:
            observed = "missing" if not matches else f"{len(matches)} occurrences (duplicate)"
            print(f"{prefix}; observed {observed}")
            failed = True
            continue
        following, observed = destination(matches[0], document.root)
        expected_marks, expected_text = heading.split(" ", 1)
        if isinstance(following, Element) and any(name == "hidden" for name, _ in following.attrs):
            observed += " (hidden attribute)"
            following = None
        if (not isinstance(following, Element)
                or following.tag != f"h{len(expected_marks)}"
                or " ".join(node_text(following).split()) != expected_text):
            print(f"{prefix}; observed {observed}")
            failed = True
    if not failed:
        print(f"PASS {DOCUMENT}: validated {len(BOOKMARKS)} rendered bookmark destinations")
    return int(failed)


if __name__ == "__main__":
    sys.exit(validate(ROOT))
