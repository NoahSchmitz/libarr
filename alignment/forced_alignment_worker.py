from django.utils.text import slugify
from pathlib import Path
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
import hashlib
import libarr
from libarr.models import Job
from libarr.models import Book
from django.conf import settings
from libarr.settings import MEDIA_ROOT, UPLOAD_ROOT
import threading
import time
import random
import os
import io
import subprocess
import uuid
import numpy as np
import magic
import zipfile
import json
import shutil
import tempfile
import re
import rarfile
import zipfile
from alignment.forced_alignment import ForcedAlignment
#from persistqueue import Queue
from Levenshtein import distance as edit_distance
from tqdm import tqdm
from django.core.files import File
from django_q.tasks import async_task

use_align = settings.USE_ALIGN

#job_queue = Queue(path=MEDIA_ROOT+"/job queue", tempdir=MEDIA_ROOT+"/job queue")

server_crashes_until_skip_task = 5

""" def start_worker():
    '''start_worker - starts a worker and watchdog threads'''
    threads = set()
    thread_set_lock = threading.Lock()
    job_queue_worker_thread = threading.Thread(target=job_queue_worker, name="job_queue_worker", daemon=True)
    threads.add(job_queue_worker_thread)
    file_conversion_worker_thread = threading.Thread(target=file_conversion_worker, name="file_conversion_worker", daemon=True)
    threads.add(file_conversion_worker_thread)
    watchdog_thread1 = threading.Thread(target=watchdog, args=(threads, thread_set_lock), name="watchdog", daemon=True)
    threads.add(watchdog_thread1)
    watchdog_thread2 = threading.Thread(target=watchdog, args=(threads, thread_set_lock), name="watchdog", daemon=True)
    threads.add(watchdog_thread2)
    for thread in threads:
        thread.start()

 """
""" def job_queue_worker():
    '''job_queue_worker - executes all functions added to the job queue'''
    print("job queue worker started")
    job = None
    args = None
    finished_job = None

    task_failed_counter_directory = MEDIA_ROOT+"/crash_per_current_task_counter.npy"
    if os.path.exists(task_failed_counter_directory):
        try:
            server_restart_count = np.load(task_failed_counter_directory)
        except (EOFError, ValueError) as e:
            print("Warning: counter file was empty or invalid, resetting to 0:", e)
            server_restart_count = 0
    else:
        server_restart_count = 0
    server_restart_count += 1
    print(
        f"Server restarts during current task counter: {server_restart_count}")
    while True:
        if job_queue.empty():
            server_restart_count = 0
        np.save(task_failed_counter_directory, server_restart_count)
        try:
            job, *args = job_queue.get()
            finished_job = Job.objects.filter(
                arguments=str(args[0]), function=job.__name__).first()
            if finished_job:
                finished_job.status = 'running'
                finished_job.save()
            if server_restart_count < server_crashes_until_skip_task:
                result = job(*args)
                if result != None:
                    print(
                        f"Worker {job}({args}) returned {result}. Results will not be handled")
            else:
                print(
                    f"Server restarted more than {server_crashes_until_skip_task} times. Skipping {job}({args})")
                finished_job.status = 'failed'
        except Exception as e:
            print("Job Queue Worker Thread Exception:", e)
        finally:
            if job is not None:
                print(f"Job Queue Worker Thread finished job {job}({args})")
                job_queue.task_done()

            if finished_job is not None:
                print("job completed!!!")
                finished_job.status = 'completed'
                finished_job.save()
            server_restart_count = 0
 """

def directory_watchdog():
    """
    Scans the target directory for new files and queues them for processing.
    Runs periodically via Django-Q2 Schedule.
    """
    from library.views import restore_lbrr
    valid_audiobook_extensions = get_ffmpeg_supported_inputs()
    scan_dir = UPLOAD_ROOT
    possible_image_extentions_for_covers = {".jpg", ".jpeg", ".jpe", ".jif", ".jfif", ".jfi", ".gif", ".png", ".jp2", ".j2k", ".jpf", ".jpm", ".jpg2", ".j2c", ".jpc", ".jpx", ".mj2",
                                            ".webp", ".heif", ".heifs", ".heic", ".heics", ".avci", ".avcs", ".hif", ".avif", ".jxl", ".tif", ".tiff", ".bmp", ".dip", ".pbm", ".pgm", ".ppm", ".pnm", "bpg", ".svg", ".svgz"}
    other_extentions = {"", ".cache",  ".old", ".npy"}
    # ".json", ".vtt",
    exclude_extention_from_search = other_extentions.union(possible_image_extentions_for_covers)

    print("Watchdog: Scanning for new files...")
    
    for filename in os.listdir(scan_dir):
        file_path = os.path.join(scan_dir, filename)
        old_file_root_name, old_file_ext = os.path.splitext(filename)

        # 1. Check if we are already processing this file
        # This replaces your old in-memory 'been_checked' list!
        if Job.objects.filter(arguments__contains=filename, status__in=['queued', 'processing']).exists():
            continue # Skip, it's already in the queue
        
        print(f"Watchdog: Found new file {filename}. Queuing job.")

        if old_file_ext.lower() == ".lbrr":
            print("Attempting lbrr restoration...")
            with open(file_path, 'rb') as lbrr:
                restore_lbrr(lbrr)
            os.remove(file_path)
            continue

        if old_file_ext.lower() == ".zip":
            print("Attempting zip merge...")
            with open(file_path, 'rb') as zip_archive:
                zip_merge(zip_archive)
            os.remove(file_path)
            continue
        if old_file_ext.lower() in exclude_extention_from_search:
            continue
        
        new_file = convert_to_compatible_format(file_path, old_file_ext, valid_audiobook_extensions)
                
        # Dispatch the job
        add_job_to_queue('library.controller.upload_and_save_book', new_file, filename)

    print("Watchdog: Scan complete.")

def compute_supported_inputs() -> set[str]:
    """get_ffmpeg_supported_inputs - returns a set file extentions that ffmpeg accepts as inputs
        Returns:
            A set of strings. E.g. {".mp3",".m4a",".mov"}
    """
    try:
        ffmpeg_supported_demuxer_output = subprocess.run(
            ["ffmpeg",           # application being invoked
            "-hide_banner",     # Removes copy right disclaimer from output
            "-demuxers"         # Getting the formats that ffmpeg supports as inputs
            ],
            # Output the results of the command here instead of to stdout (the server console)
            capture_output=True,
            text=True            # Output is a string instead of binary output.
        ).stdout                 # store only the output of the subprocess
        # Example output
        """
        File formats:
        D. = Demuxing supported
        .E = Muxing supported
        --
        D  3dostr          3DO STR
        D  alias_pix       Alias/Wavefront PIX image
        D  amrnb           raw AMR-NB
        D  amrwb           raw AMR-WB
        D  anm             Deluxe Paint Animation
        D  aptx_hd         raw aptX HD
        D  aqtitle         AQTitle subtitles
        D  argo_asf        Argonaut Games ASF
        D  bethsoftvid     Bethesda Softworks VID
        D  bfi             Brute Force & Ignorance
        D  h263            raw H.263
        D  jpegxl_pipe     piped jpegxl sequence
        D  matroska,webm   Matroska / WebM
        D  mov,mp4,m4a,3gp,3g2,mj2 QuickTime / MOV
        D  mp3             MP2/3 (MPEG audio layer 2/3)
        D  mpc             Musepack"""
        lines = ffmpeg_supported_demuxer_output.splitlines()
        supported_demuxers = []
        for line in lines:
            line = line.strip()
            if line[0] != "D":  # skip lines "File formats:", ".E = Muxing supported", and "--"
                continue
            elif line[1] != ".":  # skip line " D. = Demuxing supported"
                # take the entries in the second column, split them up by comma and add them to the list
                supported_demuxers.extend(line.split()[1].split(","))
        supported_input_extentions = set()
        print("Parsing ffmpeg for supported file formats")
        for demuxer in tqdm(supported_demuxers):
            ffmpeg_demuxer_details = subprocess.run(
                ["ffmpeg",                  # application being invoked
                "-hide_banner",            # Removes copy right disclaimer from output
                # Requests additional data for the given demuxer
                "-h", f"demuxer={demuxer}"
                ],
                # Output the results of the command here instead of to stdout (the server console)
                capture_output=True,
                # Output is a string instead of binary output.
                text=True
            ).stdout                        # store only the output of the subprocess

            # example output
            """Demuxer mov,mp4,m4a,3gp,3g2,mj2 [QuickTime / MOV]:
            Common extensions: mov,mp4,m4a,3gp,3g2,mj2,psp,m4b,ism,ismv,isma,f4v,avif.
        mov,mp4,m4a,3gp,3g2,mj2 AVOptions:
        -use_absolute_path <boolean>    .D.V....... allow using absolute path when opening alias, this is a possible security issue (default false)"""

            for line in ffmpeg_demuxer_details.splitlines():
                line = line.strip()
                if line.startswith("Common extensions: "):
                    line = line.removeprefix("Common extensions: ")
                    extentions = line.split(",")
                    # remove the trailing "." e.g. "f4v,avif."
                    extentions[-1] = extentions[-1][:-1]
                    for extention in extentions:
                        # prefix every extention with a "." because file_ext from  file_root, file_ext = os.path.splitext(dir_entry)  outputs extentions with "." such as ".mp3"
                        supported_input_extentions.add("."+extention)
    except:
        print('An exception occurred')
    return supported_input_extentions

def ffmpeg_mtime() -> int:
    """Return the last‐modified time of the ffmpeg binary, as a simple cache‐busting key."""
    ffmpeg_path = shutil.which("ffmpeg")
    return int(os.path.getmtime(ffmpeg_path)) if ffmpeg_path else 0

# where to keep our cache
CACHE_FILE = os.path.join(
    MEDIA_ROOT,
    ".cache",
    "ffmpeg_supported_inputs.json"
)

def get_ffmpeg_supported_inputs() -> set[str]:
    # 1) Try reading the cache
    if os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, "r") as f:
                payload = json.load(f)
            if payload.get("ffmpeg_mtime") == ffmpeg_mtime():
                return set(payload["extensions"])
        except (OSError, ValueError, KeyError):
            # unreadable or malformed → ignore and rebuild
            pass

    # 2) Cache miss (or invalid) → recompute
    exts = compute_supported_inputs()

    # ensure cache directory exists
    cache_dir = os.path.dirname(CACHE_FILE)
    os.makedirs(cache_dir, exist_ok=True)

    # write fresh cache
    try:
        with open(CACHE_FILE, "w") as f:
            json.dump({
                "ffmpeg_mtime": ffmpeg_mtime(),
                "extensions": sorted(exts)
            }, f)
    except OSError:
        # if writing fails (e.g. no permissions), just skip caching
        pass

    return exts

def identify_file_type(file: File, valid_audiobook_extensions):
    file_root, file_ext = os.path.splitext(file.name)
    valid_ebook_extensions = {".epub", ".azw", ".azw3", ".azw4", ".cbz", ".cbr", ".cb7", ".cbc", ".chm", ".djvu", ".docx", ".fb2", ".fbz", ".html",
                              ".htmlz", ".kepub", ".lit", ".lrf", ".mobi", ".odt", ".pdf", ".prc", ".pdb", ".pml", ".rb", ".rtf", ".snb", ".tcr", ".txt", ".txtz"}
    comic_book_extensions = {".cbz", ".cbr", ".cb7", ".cbc"}

    # Read the content of the file
    file_content = file.read()

    # Reset the file pointer to the beginning after reading
    file.seek(0)

    # Get both MIME type and file description
    mime = magic.Magic(mime=True)
    file_magic = magic.Magic()
    mime_type = mime.from_buffer(file_content)
    file_description = file_magic.from_buffer(file_content)

    # Initialize the string variable
    file_type = ''

    if file_ext in comic_book_extensions:
        file_type = 'comic'
        print("File is a comic")
    # Use MIME type first
    elif mime_type == 'application/epub+zip' or 'EPUB document' in file_description:
        file_type = 'ebook'
        print("File is a ebook")
    elif mime_type == 'application/zip':
        if is_epub(file_content):
            file_type = 'ebook'
            print("File is a ebook")
        else:
            file_type = 'Invalid ePub, or other zip file'

    elif mime_type in ['audio/mp4', 'audio/x-m4b'] or 'ISO Media' in file_description:
        file_type = 'audiobook'
        print("File is a audiobook")
    elif file_ext in valid_ebook_extensions:
        file_type = 'ebook'
    elif file_ext in valid_audiobook_extensions and file_ext != ".vtt":
        print(file_ext, " is a supported audio format!")
        file_type = 'audiobook'
    return file_type

def is_epub(file_content):
    try:
        # Use BytesIO to handle the in-memory bytes as a file
        with zipfile.ZipFile(io.BytesIO(file_content), 'r') as zf:
            return 'mimetype' in zf.namelist()
    except zipfile.BadZipFile:
        return False

def move_file(old_path, new_path):
    copy_file(old_path, new_path)
    # print("Delete old one")
    # 3) delete the old one
    default_storage.delete(old_path)

def copy_file(old_path, new_path):
    # print("Old Path: ", old_path)
    # print("New Path", new_path)
    if not default_storage.exists(old_path):
        raise FileNotFoundError(f"{old_path} does not exist")
    if old_path == new_path:
        return
    # print("opening file")
    # 1) open the old file
    with default_storage.open(old_path, 'rb') as f:
        data = f.read()
    # print("saving w/ new name")
    # 2) save it to the new location
    default_storage.save(new_path, ContentFile(data))
    
def clear_comic_cache(book_id: int) -> None:
    """
    Delete any cached-extraction dirs for the comic file on Book(pk=book_id).
    Safe‑no‑op if the book or cache dir doesn’t exist.
    """
    try:
        book = Book.objects.get(pk=book_id)
    except Book.DoesNotExist:
        return

    if not book.comic_filefield or not book.comic_filefield.path:
        print("???")
        return

    # compute the same hash suffix we used when extracting
    src_path = book.comic_filefield.path
    path_hash = hashlib.md5(src_path.encode()).hexdigest()[:8]

    COMIC_CACHE_ROOT = os.path.join(settings.MEDIA_ROOT, '.cache', 'comics')
    if not os.path.isdir(COMIC_CACHE_ROOT):
        return

    # remove any subdirectory ending in "-<path_hash>"
    for dirname in os.listdir(COMIC_CACHE_ROOT):
        if dirname.endswith(f"-{path_hash}"):
            full = os.path.join(COMIC_CACHE_ROOT, dirname)
            try:
                shutil.rmtree(full)
            except OSError:
                # log if you like, but don’t blow up on a missing/locked file
                pass

def iter_comic_book_ids():
    """
    Yield every Book PK that has a comic_filefield set.
    """
    # if you want to only include books with a file:
    qs = Book.objects.exclude(comic_filefield__exact="")
    for pk in qs.values_list("pk", flat=True).iterator():
        yield pk

def clear_all_comic_caches():
    """
    Clear cache for every comic in the database.
    """
    print("Clearing Comic Cache...")
    for book_id in iter_comic_book_ids():
        clear_comic_cache(book_id)

def delete_storage_folder(folder_path):
    """
    Delete everything under `folder_path` in the default storage, then
    remove the empty folder itself (if backed by a local filesystem).

    :param folder_path: relative path (no leading slash) to the "directory" in storage
    """
    # Immediate children
    try:
        dirs, files = default_storage.listdir(folder_path)
    except NotImplementedError:
        # some custom storages don’t support listdir()
        dirs, files = [], []

    # Delete files in this folder
    for filename in files:
        file_path = os.path.join(folder_path, filename)
        if default_storage.exists(file_path):
            default_storage.delete(file_path)

    # Recurse into sub‑folders
    for dirname in dirs:
        subfolder = os.path.join(folder_path, dirname)
        delete_storage_folder(subfolder)

    # Remove the folder itself if we’re on FileSystemStorage
    #    (S3 / cloud‑storages treat "folders" as prefixes; nothing to remove)
    if hasattr(default_storage, 'path'):
        abs_path = default_storage.path(folder_path)
        if os.path.isdir(abs_path):
            try:
                os.rmdir(abs_path)
            except OSError:
                # directory not empty or other error
                pass

# natural sort key: split into digit and non-digit runs
_nat_re = re.compile(r'(\d+)')

def natural_key(s: str):
    return [int(t) if t.isdigit() else t for t in _nat_re.split(s)]

def zip_merge(zip_archive):
    with zipfile.ZipFile(zip_archive) as zf:
        # Names in the ZIP (skip directory entries); sorted for stability
        all_names = [n for n in zf.namelist() if not n.endswith('/')]
        all_names.sort()

        folder_stem = Path(zf.filename).stem
        rel_dir = os.path.join("temp", folder_stem)  # path relative to storage
        abs_dir = Path(default_storage.path(rel_dir))
        abs_dir.mkdir(parents=True, exist_ok=True)

        # Extract and record absolute paths in the intended order
        input_paths = []
        for arcname in all_names:
            stem, ext = os.path.splitext(arcname)
            rel_name = os.path.join(rel_dir, slugify(stem) + ext.lower())
            default_storage.save(rel_name, ContentFile(zf.read(arcname)))
            input_paths.append(Path(default_storage.path(rel_name)))

    # Natural sort as a safety net (should handle 1 vs 10, 00a vs 00b, etc.)
    input_paths.sort(key=lambda p: natural_key(p.name))

    # Sane output name in the same directory
    out_ext = input_paths[0].suffix if input_paths else ".mp3"
    out_path = abs_dir / f"{slugify(folder_stem)}_merged{out_ext}"

    # Lossless concat using your helper
    concat_audio_copy([str(p) for p in input_paths], str(out_path))
    move_file(str(out_path), os.path.basename(str(out_path)))
    # default_storage.delete(zf.filename)
    delete_storage_folder(rel_dir)

def _ffconcat_escape(p: Path) -> str:
    s = p.as_posix()
    return s.replace("\\", "\\\\").replace("'", "\\'")

def _ffprobe_duration_ms(path: Path, ffprobe="ffprobe") -> int:
    """Return duration in milliseconds using ffprobe. Raises if not found."""
    out = subprocess.check_output([
        ffprobe, "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(path)
    ], text=True).strip()
    dur_s = float(out)
    return int(round(dur_s * 1000))

def _default_chapter_title(p: Path, index: int) -> str:
    # "01 The Bride.mp3" -> "01 The Bride"
    name = p.stem
    return f"{index:02d} – {name}"

def concat_audio_copy(
    inputs,
    output,
    ffmpeg="ffmpeg",
    ffprobe="ffprobe",
    default_ext=".mp3",
    chapter_titles=None,   # list[str] same length as inputs (optional)
):
    """
    Concatenate audio losslessly via the concat demuxer, copy ALL tags & cover
    from the first input, and add chapters (one per file by default).

    - inputs: list of file paths in the desired order
    - output: path to final file; if no extension given, inferred from inputs or default_ext.
    - chapter_titles: optional list of titles (len == len(inputs)). Default: file stem names.
    """
    inputs = [Path(p).resolve() for p in inputs]
    if not inputs:
        raise ValueError("No inputs provided.")

    # Decide output extension
    out = Path(output)
    if out.suffix == "":
        exts = {p.suffix.lower() for p in inputs if p.suffix}
        out = out.with_suffix(next(iter(exts)) if len(exts) == 1 else default_ext)
    out = out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    # Build concat list file
    with tempfile.NamedTemporaryFile("w", delete=False, suffix=".txt", encoding="utf-8") as flist:
        # header is optional
        flist.write("ffconcat version 1.0\n")
        for p in inputs:
            if not p.exists():
                raise FileNotFoundError(p)
            flist.write(f"file '{_ffconcat_escape(p)}'\n")
        list_path = flist.name

    # Compute durations and create ffmetadata chapters
    if chapter_titles is not None and len(chapter_titles) != len(inputs):
        raise ValueError("chapter_titles length must match number of inputs.")
    titles = chapter_titles or [_default_chapter_title(p, i+1) for i, p in enumerate(inputs)]

    starts = []
    ends = []
    acc = 0
    for p in inputs:
        dur_ms = _ffprobe_duration_ms(p, ffprobe=ffprobe)
        starts.append(acc)
        acc += dur_ms
        ends.append(acc)

    with tempfile.NamedTemporaryFile("w", delete=False, suffix=".ffmeta", encoding="utf-8") as fmeta:
        # ffmetadata header
        fmeta.write(";FFMETADATA1\n")
        # One chapter per file
        for i, (st, en, title) in enumerate(zip(starts, ends, titles), start=1):
            fmeta.write("[CHAPTER]\n")
            fmeta.write("TIMEBASE=1/1000\n")
            fmeta.write(f"START={st}\n")
            fmeta.write(f"END={en}\n")
            # Escape equal signs/backslashes as needed in ffmetadata values
            safe_title = title.replace("\\", "\\\\")
            fmeta.write(f"title={safe_title}\n")
        meta_path = fmeta.name

    # Build ffmpeg command:
    #  - Input 0: the concat list
    #  - Input 1: the first real file (to copy tags and possible cover art)
    #  - Input 2: the chapter metadata (ffmetadata)
    cmd = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "concat", "-safe", "0", "-i", list_path,
        "-i", str(inputs[0]),
        "-f", "ffmetadata", "-i", meta_path,
        # Map streams:
        "-map", "0:a",         # concatenated audio
        "-map", "1:v?",        # copy embedded cover art if present
        "-c:a", "copy",
        "-c:v", "copy",
        # Copy global tags from first file
        "-map_metadata", "1",
        # Use chapters from ffmetadata input
        "-map_chapters", "2",
    ]

    # Format-specific niceties
    ext = out.suffix.lower()
    if ext == ".mp3":
        # ensure ID3v2.3; also keep cover marked as attached_pic
        cmd += ["-id3v2_version", "3", "-disposition:v:0", "attached_pic"]
    elif ext in {".m4a", ".m4b", ".mp4"}:
        # keep attached_pic disposition for MP4 family too
        cmd += ["-disposition:v:0", "attached_pic"]

    cmd += [str(out)]

    try:
        subprocess.run(cmd, check=True)
        return str(out)
    finally:
        for p in (list_path, meta_path):
            try:
                os.unlink(p)
            except FileNotFoundError:
                pass

# def file_conversion_worker():
#     valid_audiobook_extensions = get_ffmpeg_supported_inputs()
#     clear_all_comic_caches()
#     '''file_conversion_worker - periodically looks through the uploaded media to see if there's unsupported media, or not yet added media.
#     If there is, it converts it to supported media and deletes the old copy'''
#     from library.controller import upload_and_save_book
#     from library.views import lock
#     from library.views import restore_lbrr
#     print("file conversion worker started")
#     possible_image_extentions_for_covers = {".jpg", ".jpeg", ".jpe", ".jif", ".jfif", ".jfi", ".gif", ".png", ".jp2", ".j2k", ".jpf", ".jpm", ".jpg2", ".j2c", ".jpc", ".jpx", ".mj2",
#                                             ".webp", ".heif", ".heifs", ".heic", ".heics", ".avci", ".avcs", ".hif", ".avif", ".jxl", ".tif", ".tiff", ".bmp", ".dip", ".pbm", ".pgm", ".ppm", ".pnm", "bpg", ".svg", ".svgz"}
#     other_extentions = {"", ".cache",  ".old", ".npy"}
#     # ".json", ".vtt",
#     exclude_extention_from_search = other_extentions.union(possible_image_extentions_for_covers)

#     been_checked = set()
#     while True:
#         time.sleep(5)
#         try:
#             directory = MEDIA_ROOT
#             audio_files = list(Book.objects.values_list('audio_filefield', flat=True))
#             text_files = list(Book.objects.values_list('text_filefield', flat=True))
#             comic_files = list(Book.objects.values_list('comic_filefield', flat=True))
#             files_already_in_db = audio_files + text_files + comic_files

#             # helper to yield (relpath, fullpath) for every file, one-level deep
#             def iter_media_files(root):
#                 for name in os.listdir(root):
#                     full = os.path.join(root, name)
#                     if os.path.isdir(full):
#                         # inside a subfolder – e.g. "MyBook/MyBook.epub"
#                         for inner in os.listdir(full):
#                             rel = f"{name}/{inner}"
#                             yield rel, os.path.join(full, inner)
#                     else:
#                         # top-level file – e.g. "standalone.epub"
#                         yield name, full

#             for relpath, old_path in iter_media_files(directory):
#                 if old_path.startswith("/workspaces/libarr/volume/books/temp/") or \
#                         old_path.startswith("/workspaces/libarr/volume/books/locations/") or \
#                         old_path.startswith("/workspaces/libarr/volume/books/.cache/") or \
#                         old_path.startswith("/app/volume/books/locations/") or \
#                         old_path.startswith("/app/volume/books/temp/") or \
#                         old_path.startswith("/app/volume/books/.cache/"):
#                     continue
#                 old_file_root_name, old_file_ext = os.path.splitext(relpath)

#                 if old_file_ext.lower() == ".lbrr":
#                     print("Attempting lbrr restoration...")
#                     with open(old_path, 'rb') as lbrr:
#                         restore_lbrr(lbrr)
#                     os.remove(old_path)
#                     continue

#                 if old_file_ext.lower() == ".zip":
#                     print("Attempting zip merge...")
#                     with open(old_path, 'rb') as zip_archive:
#                         zip_merge(zip_archive)
#                     os.remove(old_path)
#                     continue

#                 if old_file_ext.lower() in exclude_extention_from_search:
#                     continue
#                 if relpath in files_already_in_db or relpath in been_checked:
#                     continue
#                 been_checked.add(relpath)

#                 new_file = convert_to_compatible_format(old_path, old_file_ext, valid_audiobook_extensions)
#                 been_checked.add(new_file.name)
#                 # print("Adding converted: ", new_file.name, " to the been checked list!")
#                 #lock.acquire()
#                 try:
#                     add_job_to_queue('library.controller.upload_and_save_book', new_file, old_file_root_name)
#                     #upload_and_save_book(new_file, old_file_root_name)
#                 except Exception as e:
#                     print("converted file upload error", e)
#                 finally:
#                     #lock.release()
#                     been_checked.remove(relpath)
#         except Exception as e:
#             print("File Conversion Worker Thread Exception:", e)

def convert_to_compatible_format(old_path, old_file_ext, valid_audiobook_extensions):
    directory = MEDIA_ROOT
    # chose random strings because it's highly unlikely a user would name their media this.
    temp_epub = directory + \
        "/MW0VqNhRHVMMTp7RCvYtbgugfegimQUIoqZlLKr0DONOTNAMEYOURMEDIATHISORITWILLBEDELETED.epub"
    temp_m4b = directory + \
        "/MW0VqNhRHVMMTp7RCvYtbgugfegimQUIoqZlLKr0DONOTNAMEYOURMEDIATHISORITWILLBEDELETED.m4b"
    if os.path.exists(temp_epub):
        os.remove(temp_epub)
    if os.path.exists(temp_m4b):
        os.remove(temp_m4b)

    with open(old_path, "rb") as old_file_binary:

        file_type = identify_file_type(File(old_file_binary), valid_audiobook_extensions)
        print("Found File: ", old_path, "With filetype: ", file_type)

        if file_type == 'comic':
            old_file_root_name, _ = os.path.splitext(old_path)
            if old_file_ext == ".cbr":
                try:
                    new_path = convert_cbr_to_cbz(old_path)
                    print(new_path)
                    copy_file(new_path, os.path.join("temp", os.path.basename(new_path)))
                except Exception as e:
                    print(e)
                    new_path = old_path
                    print(new_path)
            else: # File is already .cbz
                new_path = old_path
                copy_file(new_path, os.path.join("temp", os.path.basename(new_path)))
        elif file_type == 'ebook':
            new_path = temp_epub
            subprocess.run([
                "ebook-convert",
                old_path,
                new_path,
                "--output-profile",         "generic_eink",
                "--change-justification",   "original",
                "--chapter",                r"//*[((name()='h1' or name()='h2') and re:test(., '\s*((chapter|book|section|part)\s+)|((prolog|prologue|epilogue)(\s+|$))', 'i')) or @class = 'chapter']",
                "--chapter-mark",           "pagebreak",
                # turns on dehyphenate, delete-blank-paragraphs, etc.
                "--enable-heuristics",
                "--flow-size",              "260",
                "--html-unwrap-factor",     "0.4",
                "--margin-top",             "5.0",
                "--margin-bottom",          "5.0",
                "--margin-left",            "5.0",
                "--margin-right",           "5.0",
                "--max-toc-links",          "50",
                "--minimum-line-height",    "120.0",
                "--page-breaks-before",     "/",
                "--pretty-print",
                "--epub-version",           "2",
            ])
        elif file_type == 'audiobook':
            print("Trying ffmpeg...")
            new_path = temp_m4b
            if old_file_ext != ".m4b" or libarr.settings.REENCODE_AUDIO_UPLOADS == "True":
                subprocess.run([
                    "ffmpeg",
                    "-y",                      # overwrite output
                    "-v", "quiet",   # minimize output to reduce
                    "-i", old_path,            # input file
                    "-map_chapters", "0",      # preserve chapters
                    "-c:a", "libopus",         # use Opus codec
                    # 32 kbps (should make this configurable)
                    "-b:a", "32k",
                    "-ac", "1",                # mono
                    # resample to 48 kHz (libopus’s required rate)
                    "-ar", "48000",
                    "-movflags", "+faststart",  # fast-start streaming
                    "-vn",                     # drop video
                    "-f", "mp4",               # MP4/M4B container
                    new_path                   # output path
                ])
            else:
                new_path = old_path
        else:
            print("Unkown filetype, check file validity and extension!")
            new_path = old_path
            with open(new_path, 'rb') as f:
                data = f.read()

                # 2) Wrap it in a BytesIO so it's still “open” and seekable
                buffer = io.BytesIO(data)
                buffer.seek(0)

                # 3) Return a Django File object pointing at that buffer
                new_name = os.path.basename(new_path)
                file_object = File(buffer, name=new_name)
                # always remove the original, once
                os.remove(old_path)
                # if we actually ran ffmpeg and produced a separate temp_m4b, remove that too
                if new_path != old_path and os.path.exists(new_path):
                    os.remove(new_path)
                return file_object  # skip conversion and return original entry if cannot be converted

    if os.path.exists(new_path):
        with open(new_path, 'rb') as f:
            data = f.read()

        # 2) Wrap it in a BytesIO so it's still “open” and seekable
        buffer = io.BytesIO(data)
        buffer.seek(0)

        # 3) Return a Django File object pointing at that buffer
        new_name = os.path.basename(new_path)
        file_object = File(buffer, name=new_name)

        # always remove the original, once
        os.remove(old_path)

        # if we actually ran ffmpeg and produced a separate temp_m4b, remove that too
        if new_path != old_path and os.path.exists(new_path):
            os.remove(new_path)
        return file_object

def convert_cbr_to_cbz(cbr_filepath):
    """
    Extracts a CBR file and compresses its contents into a CBZ file.

    Args:
        cbr_filepath (str or Path): The path to the source CBR (RAR) file.
    """
    source_path = Path(cbr_filepath) # Use Path object for easier manipulation

    if not source_path.is_file():
        print(f"Error: CBR file not found at '{source_path}'")
        return None
    file_stem = source_path.stem # e.g., 'Comic' from 'Comic.cbr'
    parent_folder = source_path.parent # e.g., '/path/to/'
    
    # Create a unique temporary directory
    temp_path = parent_folder / "temp" / f"{file_stem}_tmp"
    cbz_path = parent_folder / f"{file_stem}.cbz"

    print(f"Source: {source_path}")
    print(f"Temporary Dir: {temp_path}")
    print(f"Target CBZ: {cbz_path}")

    try:
        temp_path.mkdir(parents=True, exist_ok=True)
        with rarfile.RarFile(source_path) as rf:
            rf.extractall(path=temp_path)
        
        with zipfile.ZipFile(cbz_path, 'w', zipfile.ZIP_DEFLATED) as zf:
            for file in temp_path.rglob('*'):
                if file.is_file():
                    # Get the relative path for the archive name
                    arcname = file.relative_to(temp_path)
                    zf.write(file, arcname=arcname)
                    
    except rarfile.RarUnknownError as e:
        print(f"Error: Not a valid RAR file or it's corrupted. {e}")
        return None
    except Exception as e:
        print(f"An unexpected error occurred: {e}")
        return None
    finally:
        # Clean up the temporary directory
        if temp_path.exists():
            print(f"Cleaning up temporary directory: '{temp_path}'")
            shutil.rmtree(temp_path)
            print("Cleanup complete.")
            
    print(f"Successfully created '{cbz_path}'")
    return str(cbz_path)

""" def watchdog(threads, thread_set_lock):
    '''watchdog - restarts threads that die unexpectedly
        Args:
            threads - a set containing the threads to be restarted
            thread_set_lock - a semaphore to prevent multiple watchdogs from accessing the threads set at the same time
    '''
    print("watchdog started")
    while True:
        time.sleep(random.randint(5, 15))
        thread_set_lock.acquire()
        dead_threads = []
        for thread in threads:
            if not thread.is_alive():
                print(f"{thread.getName()} has died!")
                dead_threads.append(thread)

        for dead_thread in dead_threads:
            threads.remove(dead_thread)
            if dead_thread.getName() == "watchdog":
                print("a watchdog starts a watchdog")
                new_watchdog_thread = threading.Thread(target=watchdog, args=(
                    threads, thread_set_lock), name="watchdog", daemon=True)
                threads.add(new_watchdog_thread)
                new_watchdog_thread.start()
            elif dead_thread.getName() == "job_queue_worker":
                print("a watchdog starts a job queue worker")
                job_queue_worker_thread = threading.Thread(
                    target=job_queue_worker, name="job_queue_worker", daemon=True)
                threads.add(job_queue_worker_thread)
                job_queue_worker_thread.start()
            elif dead_thread.getName() == "file_conversion_worker":
                print("a watchdog starts a file conversion worker")
                file_conversion_worker_thread = threading.Thread(
                    target=file_conversion_worker, name="file_conversion_worker", daemon=True)
                threads.add(file_conversion_worker_thread)
                file_conversion_worker_thread.start()
        thread_set_lock.release()
 """

def add_job_to_queue(func_name, *args):
    """
    Generic dispatcher for background tasks.
    
    Args:
        func_name (str): The name of the function to run (e.g., 'cache_audiobook')
        *args: Arguments to pass to that function
    """
    job_id = str(uuid.uuid4())

    arguments = str(args[0]) if args else "No Args",
    if func_name == "library.controller.upload_and_save_book":
      arguments = str(args[1])
    
    # Create simplified record for Frontend
    # create this so the UI has something to poll immediately.
    job = Job.objects.create(
        job_id=job_id,
        function=func_name.split(".")[-1].replace("_", " ").title(),
        arguments=arguments,
        status='queued',
        progress=0
    )
    job.save()

    print('There are now: ', Job.objects.count(), " Jobs")
    print(f"Creating job {job_id} for function {func_name}")

    # Dispatch to Django-Q
    # We pass 'job_id' as the first argument so the task can update its own status.
    task_path = f"{func_name}" 
    
    async_task(
        task_path,       # Path to the function
        job_id,          # Pass job_id so the task can update the DB
        *args,           # Pass the actual arguments (book path, etc.)
        task_name=job_id # Optional: easier debugging in Django Admin
    )

    return job_id

def cache_audiobook(job_id, book_path):
    '''
    cache_audiobook - caches emissions an audiobook for forced alignment processes
        Args:
            book_path - Path to the audiobook to be processes
    '''
    try:
        # Get job record
        job = Job.objects.get(job_id=job_id)
        job.status = 'processing'
        job.save()

        print("Caching emissions for forced alignment")
        job = Job.objects.filter(arguments=book_path).first()

        ForcedAlignment.get_emissions_from_audio(book_path)
        print("Finished caching emissions for forced alignment")
        # Mark complete
        job.status = 'completed'
        job.progress = 100
        job.save()
    except Exception as e:
            # 3. Handle Failures Gracefully
            job.status = 'failed'
            job.error = str(e)
            # job.result = traceback.format_exc() # Save the stack trace for debugging
            job.save()
            raise e # Re-raise so Django-Q also knows it failed

def attempt_merge(metadata: dict, models_books_objects, django_max):
    from library.controller import save_as_new_title
    """
    attempt_merge - takes in a newly uploaded book and tries to match it with other books in library
    for forced alignment, using the Book.medium property to determine availability.
    Args:
        saved_book : book object that was just uploaded
    """
    difference_tolerance = settings.EDIT_DISTANCE
    # Iterate over Book instances instead of raw tuples
    candidates = models_books_objects.exclude(bookId=1)
    print("Attempting Merge...")
    lowest_diff = None
    closest_id = None
    to_align = []  # store (book, diff)

    for candidate in candidates:
        diff = float(calculate_difference(
            metadata.get("title"), candidate.title,
            metadata.get("author"), candidate.author
        ))
        print("DEBUG types:", diff, type(diff),
              difference_tolerance, type(difference_tolerance))

        if diff > difference_tolerance:
            continue

        # Use medium property on both objects
        saved_med = metadata.get("medium")  # 'ebook', 'audiobook', or 'both'
        cand_med = candidate.medium

        # Only pair ebook->audiobook or audiobook->ebook (or allow 'both' accordingly)
        if (saved_med == 'ebook' and 'audiobook' in cand_med) or \
           (saved_med == 'audiobook' and 'ebook' in cand_med):
            print(
                f"attempting match: {metadata.get("title")}({saved_med}) <-> {candidate.title}({cand_med})")
            to_align.append((candidate, diff))
        else:
            print(
                f"skipping {metadata.get("title")}({saved_med}) <-> {candidate.title}({cand_med})")

    # If not using full alignment, pick best fuzzy title match
    # if not settings.USE_ALIGN:
    #     for candidate, diff in to_align:
    #         if lowest_diff is None or diff < lowest_diff:
    #             lowest_diff = diff
    #             closest_id = candidate.bookId
    #     if closest_id:
    #         link_books(saved_book, closest_id)
    #    return

    # If USE_ALIGN, perform alignment and collect confidences
    alignments = []
    for candidate, _ in to_align:
        # determine file paths based on which side has which medium
        if metadata.get("medium") == 'ebook':
            ebook_path = metadata['filepath']
            audiobook_path = default_storage.path(
                candidate.audio_filefield.name)
        else:
            ebook_path = default_storage.path(candidate.text_filefield.name)
            audiobook_path = metadata['filepath']

        # skip if VTT already exists
        vtt_path = get_vtt_path(audiobook_path)
        if os.path.exists(vtt_path):
            print(f"VTT exists for {candidate.title}, skipping alignment")
            continue
        print("Building CFI...")
        # build CFIs
        spine = ForcedAlignment.load_spine_html(default_storage.path(ebook_path))
        pairs = []
        for idx, item_id, html in spine:
            pairs.extend(ForcedAlignment.build_word_cfis_for_spine_item(
                spine_index=idx,
                item_id=item_id,
                html_str=html,
                ignore_classes_or_ids=[
                    "pg-footer", "pg-header", "pg-header-heading",
                    "pg-title-no-subtitle", "pg-machine-header"]
            ))
        print("Generating VTT and JSON...")
        # generate VTT & JSON, capture confidence
        conf, vtt_text, json_text = ForcedAlignment.gen_VTT_by_CFIs(default_storage.path(audiobook_path), pairs)
        alignments.append((candidate, conf, vtt_text, json_text))

    # pick best alignment above threshold
    best = [(c, conf, v, j) for c, conf, v, j in alignments
            if conf > ForcedAlignment.confidence_match_threshold]
    if not best:
        print("No high-confidence match found. Saving as new Title...")
        save_as_new_title(metadata)
    candidate, _, vtt, json_data = max(best, key=lambda x: x[1])

    # write out VTT & JSON
    vtt_out = default_storage.path(get_vtt_path(audiobook_path))
    json_out = default_storage.path(get_json_path(vtt_out.replace('.vtt', '.json')))
    ForcedAlignment.write_string_to_file(vtt, vtt_out)
    ForcedAlignment.write_string_to_file(json_data, json_out)
    print("linking....")
    # perform linking
    link_books(metadata, candidate.bookId, models_books_objects)

def get_vtt_path(audiobook_path):
    """
    get_vtt_path : takes in the audiobook path and returns the vtt path
    Args:
        audiobook_path : path to audiobook
    Returns:
        string with the path to the vtt
    """
    file_root, file_ext = os.path.splitext(audiobook_path)
    return str(file_root) + ".vtt"

def get_json_path(audiobook_path):
    """
    get_json_path : takes in the audiobook path and returns the json path
    Args:
        audiobook_path : path to audiobook
    Returns:
        string with the path to the json
    """
    file_root, file_ext = os.path.splitext(audiobook_path)
    return str(file_root) + ".json"

def calculate_difference(title1: str, title2: str, author1: str, author2: str) -> int:
    """
    calculate_difference - Takes in a pair of titles and authors for a given media (ebook, audiobook) and returns the sum of 
    the Levenshtein edit distance for a normalized string representation of the title and, if given, the author. 
    Args:
        title1: title of the media
        title2: title of the media to compare (can be Unknown)
        author1: author of the media
        author2: author of the media to compare (can be Unknown)
    Returns:
        int ID that is the added edit distance between parameters 
    """
    # set to lowercase and remove any characters from string that are not in alphabet of accepted characters
    def normalize(strin): return "".join(
        [(char if char.isalpha() else "") for char in strin.lower()])
    total_diff = 0
    total_diff += edit_distance(normalize(title1), normalize(title2))

    if author1 and author2 and author1 != "Unknown" and author2 != "Unknown":
        total_diff += edit_distance(normalize(author1), normalize(author2))

    return total_diff

def link_books(metadata: dict, new_book_id: int):
    """
    link_books - Takes in a save_book and links it to an existing book_id
    Args:
        saved_book: book to be linked to new_book_id
        new_book_id: book_id of existing medium to link the newly saved_book to
    """
    already_extant_book = Book.objects.get(bookId=new_book_id)
    print("Linking old book: ", new_book_id, " : ",
          already_extant_book.title, " : ", already_extant_book.medium)

    update_fields = []

    if metadata.get("medium") == "audiobook":
        print("Setting Audiofield on extant ebook")
        # Copy audiofile into dir, match extant format name
        base = already_extant_book.text_filefield.name.rsplit('.', 1)[0]
        new_audio_name = f"{base}.m4b"

        move_file(metadata["filepath"], new_audio_name)
        already_extant_book.audio_filefield.name = new_audio_name

        old_json_path = get_json_path(metadata["filepath"])
        old_vtt_path = get_vtt_path(metadata["filepath"])
        new_json_path = f"{base}.json"
        new_vtt_path = f"{base}.vtt"
        move_file(old_json_path, new_json_path)
        move_file(old_vtt_path, new_vtt_path)

        Book.objects.filter(bookId=metadata["bookId"]).delete()
        cover_path = os.path.join(os.path.dirname(already_extant_book.audio_filefield.name), f"{metadata['bookId']}-cover.webp",)
        print(cover_path)
        if default_storage.exists(cover_path):
            default_storage.delete(cover_path)
            base, _ = os.path.splitext(metadata["filepath"])
            for suffix in ('_emissions.cache', '_waveformsize.cache'):
                path = base + suffix
                if default_storage.exists(path):
                    default_storage.delete(path)

        update_fields.append('audio_filefield')

    elif metadata.get("medium") == "ebook":
        print("Setting textfield on extant audiobook")
        # Copy ebook file into dir, match extant audio format name
        base = already_extant_book.audio_filefield.name.rsplit('.', 1)[0]
        new_text_name = f"{base}.epub"
        move_file(metadata["filepath"], new_text_name)
        already_extant_book.text_filefield.name = new_text_name
        update_fields.append('text_filefield')

    # the other fields that should only replace an "Unknown" value
    OTHER_FIELDS = [
        'author',
        'isbn',
        'publication_date',
        'language',
        'description',
        'publisher',
    ]

    # Handle title, with underscore logic:
    current_title = already_extant_book.title
    new_title = metadata.get('title')

    if new_title and new_title != "Unknown":
        # override only if current is "Unknown" OR has '_' while new_title does not
        if (current_title == "Unknown" or
                ("_" in current_title and "_" not in new_title)):
            already_extant_book.title = new_title
            update_fields.append('title')

    # Handle other fields: only if current == "Unknown"
    for field in OTHER_FIELDS:
        current = getattr(already_extant_book, field, None)
        new_val = metadata.get(field)
        if current == "Unknown" and new_val and new_val != "Unknown":
            setattr(already_extant_book, field, new_val)
            update_fields.append(field)

    # Persist only the changed columns in query
    if update_fields:
        already_extant_book.save(update_fields=update_fields)

def unlink_book(book_id, models_books_objects, django_max):  # Remove?
    """
    unlink_book - Takes in a book_id and unlinks all mediums associated with given book_id
    Args:
        book_id: book_id of mediums to be unlinked
    """

    # Renumber the newly unlinked mediums, leaving only one element with the original book_id
    keep_id = True
    book_values_from_db = models_books_objects.filter(
        bookId=book_id).values_list('id', 'audio_filefield', 'text_filefield')
    for element_id, medium, audio_filefield, text_filefield in book_values_from_db:
        if medium == "audiobook":
            file_root, file_ext = os.path.splitext(audio_filefield)
            vtt_save_file = str(file_root) + ".vtt"
            json_save_file = str(file_root) + ".json"
            try:
                os.remove(vtt_save_file)
            except FileNotFoundError:
                # no vtt to remove. Can happen when when books with identical name and author fail to align
                pass
            try:
                os.remove(json_save_file)
            except FileNotFoundError:
                # no json to remove. Can happen when when books with identical name and author fail to align
                pass
        if keep_id:
            keep_id = False
            continue
        else:
            highest_bookid = models_books_objects.aggregate(
                django_max('bookId'))['bookId__max']
            models_books_objects.filter(
                id=element_id).update(bookId=highest_bookid)
