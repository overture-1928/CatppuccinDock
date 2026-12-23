"""Keep the GitHub landing page and the local documentation navigable."""
from functools import cache
from pathlib import Path
import re
import unittest
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
LINK = re.compile(r"""(?:\]\(|\b(?:src|href)=["'])([^\s"')]+)""")
HEADING = re.compile(r"^#{1,6} +(.+)$", re.MULTILINE)


def links(page):
    """Read inline Markdown links and embedded image paths outside code blocks."""
    fenced = False
    for number, line in enumerate(page.read_text(encoding="utf-8").splitlines(), 1):
        if line.startswith(("```", "~~~")):
            fenced = not fenced
        if not fenced:
            for link in LINK.findall(line):
                url = urlsplit(link)
                if not url.scheme and not url.netloc:
                    target = (page.parent / unquote(url.path)).resolve() if url.path else page
                    yield number, target, unquote(url.fragment)


@cache
def anchors(page):
    # The guides use plain heading slugs and explicit HTML anchors for numbered entries.
    text = page.read_text(encoding="utf-8")
    ids = set(re.findall(r'<a (?:id|name)="([^"]+)"', text))
    for title in HEADING.findall(text):
        slug = re.sub(r"[^\w -]", "", title.strip().lower()).replace(" ", "-")
        ids.add(slug)
    return ids


class DocumentationTests(unittest.TestCase):
    def test_relative_links_and_images(self):
        pages = [*ROOT.glob("*.md"), *DOCS.rglob("*.md")]
        for directory in (".github", "frontend", "backend", "deploy", "scripts"):
            pages.extend((ROOT / directory).glob("*.md"))
        for page in sorted(pages):
            for line, target, fragment in links(page):
                with self.subTest(source=page.relative_to(ROOT), line=line, target=target, fragment=fragment):
                    self.assertTrue(target.is_relative_to(ROOT))
                    self.assertTrue(target.exists())
                    if fragment and target.suffix == ".md":
                        self.assertIn(fragment, anchors(target))

    def test_guides_are_reachable_from_index(self):
        index = DOCS / "README.md"
        linked = {target for _, target, _ in links(index)}
        self.assertFalse(set(DOCS.rglob("*.md")) - linked - {index})
