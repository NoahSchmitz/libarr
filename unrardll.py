"""
FOSS shim for Calibre’s unrardll API.
Uses bsdtar (libarchive) or unar to do RAR extraction/listing.
"""
import subprocess, shutil

def extract(archive_path, dest_dir):
    """Extract all files from archive_path into dest_dir."""
    if shutil.which('unar'):
        # -no-directory prevents unar from creating nested folders
        cmd = ['unar', '-o', dest_dir, '-no-directory', archive_path]
    else:
        cmd = ['bsdtar', '-xf', archive_path, '-C', dest_dir]
    subprocess.check_call(cmd)

def names(archive_path):
    """Return a list of member paths inside the archive."""
    if shutil.which('unar'):
        # unar -l prints a table—grab the filename column
        out = subprocess.check_output(['unar','-l',archive_path], text=True)
        # lines look like:    1  12/01/19 15:42   12345  page001.jpg
        names = [line.split()[-1] for line in out.splitlines()
                 if line and line[0].isdigit()]
    else:
        out = subprocess.check_output(['bsdtar','-tf',archive_path], text=True)
        names = [line.strip() for line in out.splitlines() if line.strip()]
    return names