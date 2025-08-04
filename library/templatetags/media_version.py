import os
from urllib.parse import urlparse, unquote
from django import template
from django.conf import settings

register = template.Library()


@register.filter
def version_file(url):
    """
    Given something like '/books/author/8-title/8-cover.webp',
    strip any '?v=...', URL-decode the path, and look up the file mtime so that
    clients see '/books/.../8-cover.webp?v=<timestamp>'.
    """
    # Parse out and drop any existing query string (?v=...)
    parsed = urlparse(url)
    path = parsed.path

    # It should start with MEDIA_URL
    if not path.startswith(settings.MEDIA_URL):
        return url

    # Remove the MEDIA_URL prefix and any leading slash
    rel = path[len(settings.MEDIA_URL):].lstrip('/')

    # URL-decode it so '%20' → ' '
    rel = unquote(rel)

    # Build the filesystem path
    full_path = os.path.join(settings.MEDIA_ROOT, rel)

    try:
        mtime = int(os.path.getmtime(full_path))
        return f"{path}?v={mtime}"
    except (OSError, ValueError):
        # Couldn’t find/read the file—just return the original URL
        return url