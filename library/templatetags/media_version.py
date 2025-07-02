import os
from django import template
from libarr import settings

register = template.Library()

@register.filter
def version_file(url): 
    """
    Takes a MEDIA_URL (e.g. '/media/foo.jpg') and returns
    '/media/foo.jpg?v=<mtime>' so that whenever the file is
    updated on disk, the URL changes.
    """
    # Only handle media URLs
    if not url.startswith(settings.MEDIA_URL):
        print("nope")
        return url

    # Compute the filesystem path
    rel_path = url[len(settings.MEDIA_URL):]
    full_path = os.path.join(settings.MEDIA_ROOT, rel_path)

    try:
        # Get last-modified time as integer seconds since epoch
        mtime = int(os.path.getmtime(full_path))
        return f"{url}?v={mtime}"
    except (OSError, ValueError):
        # File doesn’t exist (yet) or some other error
        return url