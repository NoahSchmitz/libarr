# -*- coding: utf-8 -*-
"""
FOSS shim for Calibre’s unrardll API.
Uses bsdtar (libarchive) or unar to do RAR extraction/listing.
"""
import subprocess, shutil

def extract(archive_path, dest_dir):
    """Extract all files from archive_path into dest_dir."""
    if shutil.which('bsdtar'):
        cmd = ['bsdtar', '-xf', archive_path, '-C', dest_dir]
    else:
        cmd = ['unar', '-o', dest_dir, archive_path]
    subprocess.check_call(cmd)

def names(archive_path):
    """Return a list of member paths inside the archive."""
    if shutil.which('bsdtar'):
        out = subprocess.check_output(['bsdtar','-tf',archive_path], text=True)
    else:
        out = subprocess.check_output(['unar','-l',archive_path], text=True)
    return [line.strip() for line in out.splitlines() if line.strip()]
