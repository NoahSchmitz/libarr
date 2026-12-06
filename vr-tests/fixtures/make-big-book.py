#!/usr/bin/env python3
"""Create the large-book fixture for vr-tests/bigbook.cjs.

Builds a ~1M-word EPUB with a deterministic word count and registers
it as a Book row so the big-book regression suite can run against it.

The expected word count is embedded in the EPUB's TITLE PAGE as
"[words=N]"; bigbook.cjs reads it back from the shelf title, so the
test and the fixture can never drift out of sync.

NOTE: this script must run in an environment with the project's
Django deps + DB access — normally the server container:

    docker exec vrtest-server python3 \
        /workspaces/libarr/vr-tests/fixtures/make-big-book.py

or locally with the project venv active and the DB reachable.

Remove the fixture again with:
    Book.objects.filter(bookId=9999).delete()
and by deleting the generated <media root>/bigtest9999.epub.
"""
import os
import random
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
os.chdir(ROOT)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'libarr.settings')
import django  # noqa: E402

django.setup()

from ebooklib import epub  # noqa: E402
from django.conf import settings as S  # noqa: E402
from libarr.models import Book  # noqa: E402

BOOK_ID = int(sys.argv[1]) if len(sys.argv) > 1 else 9999
CH = 1000    # chapters
WPC = 1000   # words per chapter

random.seed(42)
WORDS = (
    "the quick brown fox jumps over a lazy dog near the river where "
    "old maps and lanterns gather dust beneath the willow tree. "
    "Sailors count their knots at dawn while the harbor fog rolls "
    "in past the lighthouse and the gulls circle higher each year. "
    "A cartographer once marked this valley as a place of quiet "
    "thunder, where the stones remember every footstep and the "
    "meadow keeps its shape through all the changing seasons. "
).split()

# Title page: "Big Test Book [words=N]" = 4 words, "Test Author" = 2.
TOTAL_WORDS = 6 + CH * (2 + WPC)
TAG = "[words=%d]" % TOTAL_WORDS

print("generating epub: %d chapters x %d words = %d total words"
      % (CH, WPC, TOTAL_WORDS))
e = epub.EpubBook()
e.set_identifier("bigtest%d" % BOOK_ID)
e.set_title("Big Test Book")
e.set_language("en")
e.add_author("Test Author")

tp = epub.EpubHtml(title="Title", file_name="title.xhtml", lang="en")
tp.content = ("<html><body><h1>Big Test Book %s</h1>"
              "<p>Test Author</p></body></html>") % TAG
e.add_item(tp)

items = [tp]
toc = [epub.Link("title.xhtml", "Title", "title")]
for i in range(CH):
    cid = "ch%04d" % i
    words = " ".join(random.choice(WORDS) for _ in range(WPC))
    html = ("<html><body><h1>Chapter %d</h1><p>%s</p></body></html>"
            % (i + 1, words))
    item = epub.EpubHtml(title="Chapter %d" % (i + 1),
                         file_name=cid + ".xhtml", lang="en")
    item.content = html
    e.add_item(item)
    items.append(item)
    toc.append(epub.Link(cid + ".xhtml", "Chapter %d" % (i + 1), cid))

e.toc = toc
e.add_item(epub.EpubNcx())
e.add_item(epub.EpubNav())
# NB: the nav item is deliberately NOT in the spine — the reader's
# extractor walks spine items, and the nav's TOC link list would add a
# junk chapter of 1000 chapter titles.
e.spine = items

media_root = str(S.MEDIA_ROOT)
os.makedirs(media_root, exist_ok=True)
fname = "bigtest%d.epub" % BOOK_ID
path = os.path.join(media_root, fname)
epub.write_epub(path, e, {})
print("epub written:", path, os.path.getsize(path), "bytes")

Book.objects.filter(bookId=BOOK_ID).delete()
# Copy the ISBN from an existing book if one exists (the shelf model
# wants a real ISBN for a realistic row); fall back to a test one.
src = Book.objects.filter(bookId=5001).first()
b = Book(
    bookId=BOOK_ID,
    title="Big Test Book %s" % TAG,
    author="Test Author",
    isbn=src.isbn if src else "9780000000000",
    text_filefield=fname,
    total_word_count=TOTAL_WORDS,
)
b.save()
print("book created: bookId=%d title=%r total_word_count=%d"
      % (BOOK_ID, b.title, TOTAL_WORDS))
