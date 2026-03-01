from django.contrib.auth.models import User, Group
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required, user_passes_test
from django.shortcuts import render, redirect, HttpResponse, get_object_or_404
from django.utils.http import url_has_allowed_host_and_scheme
from django.http import Http404, HttpResponse, Http404, JsonResponse, StreamingHttpResponse, HttpResponseBadRequest
from alignment import forced_alignment_worker
from libarr import models
from libarr.models import Book
from libarr.models import BookDisplaySettings
from libarr.settings import MEDIA_ROOT, STATICFILES_DIRS, TEMP_DIR
from library.controller import cache_image_from_binary, cache_online_cover_locally, delete_book, update_theme, get_cover_options, \
    update_or_create_last_read_bookmark, update_homescreen, fetch_user_permitted_books_with_progress, convert_last_read_at_to_hours, check_user_permissions, \
    get_groups_and_group_permissions, create_new_perms_role, delete_perms_role, edit_perms_role, edit_user_roles, get_users_and_groups, \
    can_access_jobs_page, can_access_permissions_page, determine_row_order, delete_user, can_access_book, attempt_merge_pair
from django.contrib.auth.decorators import login_required
from django.views.decorators.http import require_POST
from django.core.files.storage import default_storage
from django.core.files.base import ContentFile
from mutagen.mp4 import MP4
import os
import hashlib
import json
import string
import zipstream
from django.core.exceptions import PermissionDenied
from threading import Lock
from django.conf import settings
import datetime
import zipfile
from pathlib import Path
from django.db.models import Max
import rarfile
from django.urls import reverse

lock = Lock()

@login_required
def index(request):

    user = request.user

    books = fetch_user_permitted_books_with_progress(user)
    convert_last_read_at_to_hours(books)

    # Get the most recent reads
    recently_read = (
    books.filter(
        title_locations__user=request.user, 
        title_locations__bookmark_type='last_read_position'
    )
    .annotate(latest_read=Max('title_locations__last_read_at'))
    .order_by('-latest_read')
    [:20]
)
    convert_last_read_at_to_hours(recently_read)

    # Reverse the order of recently added books (Show last added first)
    recently_added = books.order_by('-id')[:20]
    convert_last_read_at_to_hours(recently_added)

    recent_release = books.order_by('-publication_date')[:20]
    convert_last_read_at_to_hours(recent_release)

    context = {
        'library': books,
        'library_visible': False,
        'title': 'Libarr',
        'description':
            'Libarr is a free, open-source, self-hostable ebook/audiobook management solution. \
            Libarr handles the syncing of progress, annotations, and metadata between devices, \
            as well as syncing progress between audio and text versions of the same title.',
        'ui_font': determine_font(request.user),
        'user_perms': check_user_permissions(user),
        'rounded_corners': determine_corners(user),
        'row_one': None,
        'row_two': None,
        'row_three': None,
        'row_one_title': "",
        'row_two_title': "",
        'row_three_title': "",
        'row_one_visible': False,
        'row_two_visible': False,
        'row_three_visible': False,
        'row_order': "",
    }

    context = determine_row_order(
        context, user, recently_read, recently_added, recent_release)
    return render(request, 'index.html', context)

@login_required
def radius(request):
    corner_style = request.POST.get('radius')
    # Retrieve or create the PersonalSettings instance for the user
    user_settings, created = models.PersonalSettings.objects.get_or_create(
        user=request.user)

    # print(f'corner style: {corner_style}')
    if corner_style == 'square':
        # Update the visibility settings
        user_settings.curved_radius = False
        # Save the changes to the database
        user_settings.save()
        # print('Square Corners!')
    else:
        # Update the visibility settings
        user_settings.curved_radius = True
        # Save the changes to the database
        user_settings.save()
        # print('Rounded Corners')

    return HttpResponse("Changed radius!", status=200)

def determine_corners(user):
    user_settings = None
    try:
        user_settings = models.PersonalSettings.objects.get_or_create(
            user=user)
        return user_settings[0].curved_radius
    except Exception as e:
        # Log error but still return the template
        print(f'Error fetching user settings: {str(e)}')
        # Set default values if there's an error
        return True

def determine_page_quant(user, book):
    user_settings = None
    try:
        user_settings = models.BookDisplaySettings.objects.get_or_create(user=user, book=book)
        return user_settings[0].force_single_page_comic
    except Exception as e:
        # Log error but still return the template
        print(f'Error fetching user settings: {str(e)}')
        # Set default values if there's an error
        return False

def determine_epub_default(user):
    user_settings = None
    try:
        user_settings = models.PersonalSettings.objects.get_or_create(
            user=user)
        return user_settings[0].custom_epub_default
    except Exception as e:
        # Log error but still return the template
        print(f'Error fetching user settings: {str(e)}')
        # Set default values if there's an error
        return False

@login_required
@require_POST
def display_settings(request, book_id):
    """
    Create or update BookDisplaySettings for the logged-in user and given book.
    Expects JSON body with any of:
    font_size, font_family, leading, layout, flow, spread,
    min_spread_width, direction, synced_word_style
    """
    # Parse JSON
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return HttpResponseBadRequest("Invalid JSON payload")

    # Lookup the ebook version of the specified bookId
    try:
        book = Book.objects.get(bookId=book_id)
    except Book.DoesNotExist:
        return HttpResponseBadRequest("No Ebook found for the given book_id")

    # Create or fetch the display settings record
    settings_obj, created = BookDisplaySettings.objects.get_or_create(
        user=request.user,
        book=book
    )

    # Fields allowed to update
    updatable = [
        'font_size', 'font_family', 'leading', 'layout',
        'flow', 'spread', 'min_spread_width', 'direction',
        'synced_word_style', 'force_single_page_comic', 'favourite',
    ]

    # Only overwrite fields if a non-null value is provided
    for field in updatable:
        if field in data and data[field] is not None:
            setattr(settings_obj, field, data[field])

    settings_obj.save()
    print(settings_obj.force_single_page_comic)
    return JsonResponse({
        'status': 'ok',
        'created': created
    })

@login_required
def get_covers(request, bookId):
    return get_cover_options(bookId)

@login_required
def cover_upload(request, bookId):
    print("Request: ", request.method)
    if request.method == "POST":
        cover_upload = request.FILES.get(f'cover-upload-{bookId}')
        print(f'Cover upload: {cover_upload}')
        if cover_upload and cover_upload != 'null':
            print("Caching cover from upload...")
            cache_image_from_binary(cover_upload.read(), bookId)
            return HttpResponse("Cover cached successfully", status=200)
        else:
            return HttpResponse("No cover provided", status=400)

@login_required
def library(request):

    books = fetch_user_permitted_books_with_progress(request.user)
    favourites = BookDisplaySettings.objects.filter(user=request.user)
    fav_ids = { f.book for f in favourites if f.favourite }
    for book in books:
        book.is_favourite = book in fav_ids

    convert_last_read_at_to_hours(books)
    context = {
        'library': books,
        'title': 'Library - Libarr',
        'description':
            'The Libarr Library Page gives you easy access to all your digital books, with \
                sorting and filtering availible to helpfind your next read!',
        'ui_font': determine_font(request.user),
        'user_perms': check_user_permissions(request.user),
        'rounded_corners': determine_corners(request.user),
    }
    return render(request, 'library.html', context)

# from django.http       import JsonResponse
# from django.contrib.auth.decorators import login_required
from django.views.decorators.http    import require_GET

from .templatetags.media_version import version_file
from django.utils.text import Truncator

@login_required
@require_GET
def api_library(request):
    # 1) grab exactly the same “books” list your template is using
    books = fetch_user_permitted_books_with_progress(request.user)
    convert_last_read_at_to_hours(books)

    # 2) serialize it into the shape our JS expects
    payload = []
    for book in books:

        payload.append({
            'bookId':              book.bookId,
            'title':               book.title,
            'truncated_title':     Truncator(book.title).chars(13),
            'author':              book.author,
            'cover_url':           version_file(book.cover_url),
            'medium':              book.medium,
            'last_read_hours_ago': book.last_read_hours_ago,
            'progress_percentage': book.progress_percentage,
        })

    return JsonResponse(payload, safe=False)

@login_required
def personal(request):
    themes = ["Modern Light", "Modern Dark", "Classic Light", "Classic Dark", "Urban Fog", "Emerald Canopy", "Ocean Depths", "Twilight Bloom", "Paper White",
              "Void Luminescence", "Frosted Horizon", "Sunset Marina", "Skyline Mist", "Velvet Dusk", "Meadow Breeze", "Golden Ember", "Seafoam Serenity",
              "Desert Mirage", "Golden Harvest", "Stormy Harbor", "Charcoal Ember", "Sunlit Blush", "Autumn Fog"]
    context = {
        "themes": themes,
        'library': None,
        'library_visible': False,
        'title': 'Profile - Libarr',
        'description':
            'Your Libarr Profile Page offers settings to customize your Libarr experience, \
            from the appearance of the UI, to your eBooks defaults styling, here you can customize to your preferences.',
        'ui_font': determine_font(request.user),
        'user_perms': check_user_permissions(request.user),
        'rounded_corners': determine_corners(request.user),
        'custom_epub_default': determine_epub_default(request.user),
        'row_one': None,
        'row_two': None,
        'row_three': None,
        'row_one_title': "",
        'row_two_title': "",
        'row_three_title': "",
        'row_one_visible': False,
        'row_two_visible': False,
        'row_three_visible': False,
        'row_order': "",
    }

    context = determine_row_order(context, request.user, 'recently_read', 'recently_added', 'recent_release')

    context['row_one'] = context['row_order'].split(',')[0]
    context['row_two'] = context['row_order'].split(',')[1]
    context['row_three'] = context['row_order'].split(',')[2]
    return render(request, 'personal.html', context)

@login_required
def homepage(request):
    user = request.user
    if request.method == "POST":
        # print('Updating Homepage')
        if request.POST.get('row_order'):
            row_order = request.POST.get('row_order')
        else:
            print('error')
        recently_read_row = request.POST.get('recently_read')
        recently_added_row = request.POST.get('recently_added')
        recent_release_row = request.POST.get('recent_release')
        library_visible = request.POST.get('library')

        if recently_read_row == 'on':
            recently_read_row = True
        else:
            recently_read_row = False

        if recently_added_row == 'on':
            recently_added_row = True
        else:
            recently_added_row = False

        if recent_release_row == 'on':
            recent_release_row = True
        else:
            recent_release_row = False

        if library_visible == 'on':
            library_visible = True
        else:
            library_visible = False
        # print(row_order)
        update_homescreen(recently_read_row, recently_added_row,
                          recent_release_row, library_visible, row_order, user)
    return HttpResponse("Changed Homescreen!", status=200)

@login_required
@user_passes_test(can_access_permissions_page, login_url="/", redirect_field_name=None)
def users(request):
    context = {}
    all_users = get_users_and_groups()

    groups_and_permissions = get_groups_and_group_permissions()

    context = {
        'title': 'User Settings',
        'user_perms': check_user_permissions(request.user),
        'ui_font': determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        'users': all_users,
        'groups_list': [group for group in groups_and_permissions],
        'groups_dict_json': json.dumps(groups_and_permissions),
        'registrations_are_active': models.RegistrationToggle.objects.get_or_create(id=1)[0].users_can_register
    }
    if (request.method == "GET"):
        return render(request, 'users.html', context)
    elif (request.method == "POST"):
        request_dict = request.POST
        try:
            if ('new-role-button' in request_dict):
                create_new_perms_role(request_dict)
            elif ('delete-button' in request_dict):
                delete_perms_role(request_dict)
            elif ('edit-role-button' in request_dict):
                edit_perms_role(request_dict)
            elif ('change-roles-button' in request_dict):
                edit_user_roles(request_dict)
            elif ('delete-user-button' in request_dict):
                err_str = delete_user(request.user, request_dict)
                if err_str:
                    context['error_message'] = err_str
                    return render(request, 'users.html', context)
            return redirect('/users/')
        except Exception as e:
            print(e)
            if 'Duplicate entry' in str(e):
                context["error_message"] = "A group with that name already exists, please try a different name."
            else:
                context["error_message"] = str(e)
            return render(request, 'users.html', context)

@login_required
# @user_passes_test(can_access_content_page, login_url="/", redirect_field_name=None)
def content(request):

    books = fetch_user_permitted_books_with_progress(request.user)
    favourites = BookDisplaySettings.objects.filter(user=request.user)
    fav_ids = { f.book for f in favourites if f.favourite }
    for book in books:
        book.is_favourite = book in fav_ids
    convert_last_read_at_to_hours(books)

    context = {
        'title': 'Content Settings',
        'description':
            'The Libarr Content Page is a one stop shop for uploading and editing your Titles. \
            Here you can add new content, and manage the metadata and syncing of your current media.',
        'library': books,
        'ui_font': determine_font(request.user),
        'user_perms': check_user_permissions(request.user),
        'rounded_corners': determine_corners(request.user),
    }

    if request.user.is_superuser:
        groups = Group.objects.all()
        for group in groups:
            group.banned_books = [restriction['book'] for restriction in models.ContentRestrictions.objects.filter(
                group_id=group.id).values("book")]

        context['groups'] = groups

    if request.method == "DELETE":
        print('Trying to delete...')
        try:
            data = json.loads(request.body)
            bookId = data.get('bookId')

            book_was_deleted = delete_book(bookId)

            if book_was_deleted:
                print('Success! Book deleted')
                return HttpResponse(status=200)
            else:
                print('Book Failed to delete!')
        except Exception as e:
            print(e)
            context["error_message"] = str(e)
            return render(request, 'content.html', context)
    # Update Title Metadata
    elif request.method == 'PUT':
        print('Updating metadata...')
        data = json.loads(request.body)
        print(data)
        # map your JSON keys → model attributes
        field_map = {
            'newBookId':    'bookId',
            'title':        'title',
            'author':       'author',
            'isbn':         'isbn',
            'pub-date':     'publication_date',
            'language':     'language',
            'description':  'description',
            'publisher':    'publisher',
            'series':       'series',
            'series-index': 'index_in_series',
        }
        bookIdList = data.get('selectedIds')
        bookId = data.get('bookId')

        print(bookId)
        print(bookIdList)
        if bookIdList is None:
            bookIdList = []
            bookIdList.append(bookId)
        elif len(bookIdList) < 1:
            bookIdList.append(bookId)

        for bookId in bookIdList:
            books_to_update = models.Book.objects.filter(bookId=bookId)
            # print(f'Books to update: {books_to_update.count()}, BookId: {bookId}')

            # loop through each book instance
            for title in books_to_update:
                # for each field, only assign if the key is present AND not empty/None
                for json_key, attr in field_map.items():
                    if json_key in data and data[json_key]:
                        setattr(title, attr, data[json_key])

                title.save()
                if request.user.is_superuser:
                    for group in Group.objects.all():
                        if f'{group.name}-toggle' not in data:
                            models.ContentRestrictions.objects.get_or_create(
                                book=title, group=group)
                        else:
                            existing_restrictions = models.ContentRestrictions.objects.filter(
                                book=title, group=group)
                            if len(existing_restrictions) > 0:
                                existing_restrictions[0].delete()
            cover_url = data.get(f'selectedImage-{bookId}')
            if cover_url and cover_url != 'null':
                print("Caching cover from URL...")
                cache_online_cover_locally(cover_url, bookId)
            # If/Else? Check
    return render(request, 'content.html', context)

@login_required
def player(request, book_id):
    # security check
    if not can_access_book(request.user, book_id) and not request.user.is_superuser:
        raise Http404

    book = get_object_or_404(Book, bookId=book_id)

    has_text  = bool(book.text_filefield)
    has_audio = bool(book.audio_filefield)
    has_comic = bool(book.comic_filefield)

    # if someone somehow got here with neither…
    if not (has_text or has_audio or has_comic):
        raise Http404

    # display settings (one lookup, with defaults baked in)
    defaults = {
        'font_size': 100,
        'font_family': '',
        'leading': 1.0,
        'layout': 'reflowable',
        'flow': 'paginated',
        'spread': 'auto',
        'min_spread_width': 1000,
        'direction': 'ltr',
        'synced_word_style': 'no-synced',
        'force_single_page_comic': False,
    }
    disp, _ = BookDisplaySettings.objects.get_or_create(user=request.user, book=book)
    display_settings = {
        k: getattr(disp, k, default)
        for k, default in defaults.items()
    }
    print(display_settings)
    # common context entries
    ctx = {
        'book_id':     book_id,
        'title':       book.title,
        'author':      book.author,
        'medium':      book.medium,
        'cover_url':   book.cover_url,
        'description': book.description or (
            "The Libarr Player is a full featured online player for your eBook and Audiobook collection.\
            With syncing between your audio and text copies, you can switch between reading and listening with ease.",
        
        ),
        'ui_font':         determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        'user_perms':      check_user_permissions(request.user),
        'custom_epub_default': determine_epub_default(request.user),
        **display_settings,
    }

    # URLs for the template
    if has_text:
        ctx['ebook'] = book.text_filefield
        ctx['total_words'] = book.total_word_count
        
    if has_audio:
        ctx['audiobook'] = book.audio_filefield
    
    if has_audio and has_text:
        # build .vtt URL by swapping extension
        base = book.audio_filefield.url.rsplit('.', 1)[0]
        ctx['vtt'] = f"{base}.vtt"
        ctx['audiomapping'] = base + '.json'

    if has_comic:
        print("Opening Comic!")
        total_pages = len(get_sorted_pages(book))
        if book.comic_filefield and book.comic_filefield.path:
            page_urls = [
                reverse("serve_comic_page_image", args=(book_id, i))
                for i in range(total_pages)
            ]
        else:
            return Http404()

        ctx["page_urls"]      = page_urls
        ctx['pagecount'] = total_pages
        ctx['comic'] = True
        # print("locked single: ", determine_page_quant(request.user, book))
        ctx['force_single_page_comic'] = determine_page_quant(request.user, book)

    # bookmarks & last-read
    loc_qs = models.TitleLocation.objects.filter(book=book, user=request.user).order_by('-last_read_at')

    ctx['bookmarks'] = loc_qs
    last = loc_qs.filter(bookmark_type='last_read_position').first()
    if last:
        ctx.update({
            'comic_location': str(last.comic_location),
            'audio_location': str(last.audio_location),
            'ebook_location': str(last.text_location),
            'progress_percentage': last.progress_percentage,
            'last_read_at': str(last.last_read_at),
            'prev_time_remaining': last.time_remaining,
        })

        ctx["leftpage"]       = reverse("serve_comic_page_image", args=(book_id, int(last.comic_location)))
        ctx["rightpage"]      = reverse("serve_comic_page_image", args=(book_id, int(last.comic_location) + 1))
    else:
        ctx["leftpage"]       = reverse("serve_comic_page_image", args=(book_id, 0))
        ctx["rightpage"]      = reverse("serve_comic_page_image", args=(book_id, 1))

    # for audio-only users, send them to the library instead
    if has_audio and not has_text:
        books = fetch_user_permitted_books_with_progress(request.user)
        convert_last_read_at_to_hours(books)
        ctx['library'] = books

    return render(request, 'player.html', ctx)

# Base directory for all comic caches
COMIC_CACHE_ROOT = os.path.join(settings.MEDIA_ROOT, '.cache', 'comics')

def get_cache_dir(path: str) -> str:
    """
    Compute a unique cache‐dir for this file based on its mtime and size
    so that if the file changes on disk we’ll re‐extract.
    """
    stat = os.stat(path)
    key = f"{stat.st_mtime:.0f}-{stat.st_size}-{hashlib.md5(path.encode()).hexdigest()[:8]}"
    return os.path.join(COMIC_CACHE_ROOT, key)

def ensure_extracted(path: str, cache_dir: str) -> None:
    """
    If cache_dir doesn’t exist, extract the archive there.
    """
    if os.path.isdir(cache_dir):
        return

    os.makedirs(cache_dir, exist_ok=True)
    lower = path.lower()
    if lower.endswith('.cbz'):
        with zipfile.ZipFile(path, 'r') as zf:
            for member in zf.namelist():
                # skip directories
                if member.endswith('/'):
                    continue
                zf.extract(member, cache_dir)
    elif lower.endswith('.cbr'):
        try:
            with rarfile.RarFile(path, 'r') as rf:
                for member in rf.namelist():
                    if member.endswith('/'):
                        continue
                    rf.extract(member, cache_dir)
        except rarfile.BadRarFile:
            raise Http404("Invalid RAR archive")
    else:
        raise Http404("Not a CBZ/CBR")

def get_sorted_pages(book):
    """
    Returns list of (name, bytes) for each page, extracting
    once into .cache/comics/ and then re‑using that on subsequent calls.
    """
    src_path = book.comic_filefield.path
    cache_dir = get_cache_dir(src_path)

    # 1) extract if needed
    ensure_extracted(src_path, cache_dir)

    # 2) walk the cache_dir and read out each file
    pages = []
    for root, _, files in os.walk(cache_dir):
        for fname in files:
            rel = os.path.relpath(os.path.join(root, fname), cache_dir)
            with open(os.path.join(root, fname), 'rb') as f:
                pages.append((rel, f.read()))

    # 3) sort by filename (case‑insensitive)
    return sorted(pages, key=lambda x: x[0].lower())

@login_required
def serve_comic_pages_info(request, book_id, page_index):
    book = get_object_or_404(Book, bookId=book_id)
    pages = get_sorted_pages(book)
    # build two URLs (relative is fine)
    left_url  = reverse("serve_comic_page_image", args=(book_id, page_index))
    right_url = reverse("serve_comic_page_image", args=(book_id, page_index + 1))
    return JsonResponse({"leftpage": left_url, "rightpage": right_url})

@login_required
def serve_comic_page_image(request, book_id, page_index):
    book = get_object_or_404(Book, bookId=book_id)
    pages = get_sorted_pages(book)
    try:
        filename, blob = pages[page_index]
    except IndexError:
        raise Http404("Page out of range")
    # guess mime (jpeg, png, etc)
    mime, _ = mimetypes.guess_type(filename)
    return HttpResponse(blob, content_type=mime or "application/octet-stream")

@login_required
def offline_player(request):
    # common context entries
    ctx = {
        'description': (
            "The Libarr Player is a full featured online player for your eBook and Audiobook collection.\
            With syncing between your audio and text copies, you can switch between reading and listening with ease.",
        
        ),
        'ui_font':         determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        'user_perms':      check_user_permissions(request.user),
        'custom_epub_default': determine_epub_default(request.user),
        'offline': 'offline',
        'font_size': 100,
        'font_value': 100,
        'font_family': '',
        'leading': 1.0,
        'layout': 'reflowable',
        'flow': 'paginated',
        'spread': 'auto',
        'min_spread_width': 1000,
        'direction': 'ltr',
        'synced_word_style': 'highlight-synced',
    }
    
    return render(request, 'offline-player.html', ctx)

@login_required
def theme(request):
    context = {
        'title': 'Personal Settings'
    }

    if request.method == "POST":
        try:
            # Reads from post request to change user's preferred theme
            theme = request.POST.get("libarr_theme", "")
            update_theme(theme, request.user)
            return render(request, 'personal.html', context)

        except Exception as e:
            context["error_message"] = e
            return render(request, 'content.html', context)

def ui_font(request):
    context = {
        'title': 'Personal Settings'
    }

    if request.method == "POST":
        user_settings, created = models.PersonalSettings.objects.get_or_create(
            user=request.user)
        try:
            # Reads from post request to change user's preferred font
            font = request.POST.get("interface-font-select", "")
            # Change Font
            user_settings.ui_font = font
            # Save the changes to the database
            user_settings.save()
            return render(request, 'personal.html', context)

        except Exception as e:
            context["error_message"] = str(e)
            return render(request, 'content.html', context)

def determine_font(user):
    user_settings = None
    try:
        user_settings, created = models.PersonalSettings.objects.get_or_create(
            user=user)
        return user_settings.ui_font
    except Exception as e:
        # Log error but still return the template
        print(f'Error fetching user settings: {str(e)}')
        # Set default values if there's an error
        return 'Roboto slab'

def login_form(request):
    login_error = ""
    next_url = request.GET.get('next', '/')
    if request.method == "POST":
        username = request.POST.get('username')
        password = request.POST.get('password')
        user = authenticate(username=username, password=password)
        if user is not None:
            login(request, user)
            if url_has_allowed_host_and_scheme(request.POST.get('next'), None):
                return redirect(request.POST.get('next'))
            else:
                return redirect("/profile/")
        else:
            print("Cant verify User!")
            login_error = "Username and password do not match"
    context = {
        "title": 'Login - Libarr',
        'description':
            'Please login with your username and password to continue to the Libarr app!',
        "next": next_url,
        "login_error": login_error,
        "registrations_are_active": models.RegistrationToggle.objects.get_or_create(id=1)[0].users_can_register
    }
    return render(request, "login.html", context)

def register(request):
    registrations_are_active = models.RegistrationToggle.objects.get_or_create(id=1)[
        0].users_can_register

    if not registrations_are_active:
        raise Http404

    register_error = ""

    if request.method == 'POST':
        username = request.POST.get('username')
        password = request.POST.get('password')
        try:
            new_user = User.objects.create_user(username, password=password)
            basic_reader_group = Group.objects.get_or_create(name="Basic Reader")[
                0]
            basic_reader_group.user_set.add(new_user)
            return redirect("/login/")
        except Exception as e:
            print(f"Error creating user: {e}")
            if 'Duplicate entry' in str(e):
                register_error = "That username is already taken, please pick a different username and try again."
            else:
                register_error = str(e)
    context = {
        "title": 'Register - Libarr',
        'description':
            'Choose a username and password for your Libarr account, and prepare to experience \
            your book library in a whole new way, with synced playback between your ebooks and audiobooks, as well as across all your devices',
        "register_error": register_error
    }
    return render(request, "register.html", context)

def logout_form(request):
    logout(request)
    return redirect("/profile/login/")

def serve_lbrr(request, filename):
    zs = zipstream.ZipFile(mode='w', compression=zipstream.ZIP_DEFLATED)
    book_id = filename.rsplit('-', 1)[-1].rsplit('.', 1)[0]
    books = models.Book.objects.filter(bookId=book_id)

    files_to_zip = []
    metadata_entries = []

    for book in books:
        # --- normalize publication_date ---
        pub = book.publication_date
        if isinstance(pub, (datetime.date, datetime.datetime)):
            pub = pub.isoformat()
        else:
            pub = str(pub) if pub else None

        metadata_entries.append({
            "bookId":           book.bookId,
            "title":            book.title,
            "author":           book.author,
            "isbn":             book.isbn,
            "publication_date": pub,
            "language":         book.language,
            "description":      book.description,
            "publisher":        book.publisher,
            "medium":           book.medium,
            "text_filefield":   book.text_filefield.name,
            "audio_filefield":  book.audio_filefield.name,
        })

        # --- collect the actual files ---
        if book.text_filefield and book.text_filefield.path:
            files_to_zip.append((book.text_filefield.path, book.text_filefield.name))

        if book.audio_filefield and book.audio_filefield.path:
            files_to_zip.append((book.audio_filefield.path, book.audio_filefield.name))
            base_path, _ = os.path.splitext(book.audio_filefield.path)
            base_name, _ = os.path.splitext(book.audio_filefield.name)
            for ext in ('.json', '.vtt'):
                sib = base_path + ext
                if os.path.exists(sib):
                    files_to_zip.append((sib, base_name + ext))
            try:
                cover_disk = default_storage.path(book._cover_rel_path)
            except AttributeError:
                # fallback to MEDIA_ROOT
                cover_disk = os.path.join(settings.MEDIA_ROOT, book._cover_rel_path)

            if os.path.exists(cover_disk):
                files_to_zip.append((cover_disk, os.path.basename(book._cover_rel_path)))
            else:
                print(f"Cover file not on disk at {cover_disk}")
        else:
            print(f"No cover in storage under {book._cover_rel_path}")


    # Dump JSON and encode it to bytes
    metadata_bytes = json.dumps(metadata_entries, indent=2).encode('utf-8')
    zs.writestr('metadata.json', metadata_bytes)

    # write real files
    for disk_path, arcname in files_to_zip:
        zs.write(disk_path, arcname=arcname)

    resp = StreamingHttpResponse(zs, content_type='application/zip')
    resp['Content-Disposition'] = f'attachment; filename={filename}'
    return resp

def restore_lbrr(lbrr):
    # print("Restoring from lbrr archive!")
    zf = zipfile.ZipFile(lbrr)
    entries   = json.loads(zf.read("metadata.json").decode("utf-8"))
    all_names = zf.namelist()

    # extract into storage
    for arc in all_names:
        if arc == "metadata.json":
            continue
        default_storage.save(arc, ContentFile(zf.read(arc)))

    max_id = Book.objects.aggregate(max_id=Max('bookId'))['max_id'] or 0
    next_id = max_id

    for entry in entries:
        next_id += 1

        # helper to match by filename
        def pick(fieldname):
            if not fieldname:
                return None
            base = Path(fieldname).name
            for cand in all_names:
                if cand.endswith(base):
                    return cand
            return None

        tf = pick(entry.get("text_filefield"))
        af = pick(entry.get("audio_filefield"))
        # print("Building!!")
        # Build without saving
        book = Book(
            bookId           = next_id,
            title            = entry["title"],
            author           = entry["author"],
            isbn             = entry["isbn"],
            publication_date = entry["publication_date"],
            language         = entry["language"],
            description      = entry["description"],
            publisher        = entry["publisher"],
        )
        from django.utils.text import slugify
        forced_alignment_worker.move_file(f"{entry["bookId"]}-cover.webp", f"{slugify(entry["author"])}/{slugify(entry["title"])}/{next_id}-cover.webp")

        # Assign filefields before the one save()
        if tf:
            book.text_filefield.name = tf
        if af:
            book.audio_filefield.name = af

        # Now this single save() writes everything
        book.save()

    print(f"Imported {len(entries)} book(s) successfully!")
    return True

@login_required
def update_last_read_progress(request, book_id):
    user = request.user
    book = models.Book.objects.filter(bookId=book_id).first()

    try:
        bookmark_data = request.POST.dict()
        bookmark_data['user'] = user
        bookmark_data['book'] = book

        if update_or_create_last_read_bookmark(bookmark_data):
            return HttpResponse(status=200)
        else:
            return HttpResponse(status=500)
    except Exception as e:
        print("failed to save last position: ", e)
        return HttpResponse(status=500)

@login_required
def new_bookmark(request, book_id):
    user = request.user
    book = models.Book.objects.filter(bookId=book_id).first()

    try:
        bookmark_data = request.POST.dict()
        bookmark_data['user'] = user
        bookmark_data['book'] = book

        new_last_read_bookmark = models.TitleLocation(
            audio_location=bookmark_data['audio_location'],
            text_location=bookmark_data['text_location'],
            comic_location=bookmark_data['comic_location'],
            location_text_snippet=bookmark_data['location_text_snippet'],
            user=bookmark_data['user'],
            book=bookmark_data['book'],
            bookmark_type=bookmark_data['bookmark_type'],
            progress_percentage=int(
                float(bookmark_data['progress_percentage']))
        )
        new_last_read_bookmark.save()

        return HttpResponse(status=200)
    except Exception as e:
        print("failed to save last bookmark: ", e)
        return HttpResponse(status=500)

@login_required
def delete_bookmark(request, book_id):
    user = request.user
    book = get_object_or_404(models.Book, bookId=book_id)
    try:
        bookmark_data = request.POST
        comic_location = bookmark_data.get('comic_location')
        text_location = bookmark_data.get('text_location')
        # Start building a dictionary of query parameters.
        query_params = {
            'user': user,
            'book': book,
            'bookmark_type': bookmark_data.get('bookmark_type')
        }
        # Conditionally add the location to the query parameters.
        if comic_location:
            query_params['comic_location'] = comic_location
        elif text_location:
            query_params['text_location'] = text_location
        else:
            # If no location identifier is provided, the request is invalid.
            return HttpResponse("Missing location identifier.", status=400)
        # .filter(), handles multiple (or zero) results (without error)
        bookmarks_to_delete = models.TitleLocation.objects.filter(**query_params)
        if not bookmarks_to_delete.exists():
            # Return 404 if no such bookmark exists.
            return HttpResponse(status=404)
        # Delete the entire QuerySet
        bookmarks_to_delete.delete()
        return HttpResponse(status=200)
    except Exception as e:
        print(f"Failed to remove bookmark: {e}")
        return HttpResponse(status=500)

@login_required
def save_locations_json(request, book_id):
    locations_directory_filepath = os.path.join(MEDIA_ROOT, 'locations')
    if request.method == 'GET':
        filename = f"{book_id}_locations.json"
        file_path = os.path.join(locations_directory_filepath, filename)
        if not os.path.exists(file_path):
            return HttpResponse("Locations need to be generated", status=204)
    # Open the file in binary mode and return it as a response
        with open(file_path, 'rb') as locations_file:
            response = HttpResponse(
                locations_file.read(), content_type='text/json')
            response['Content-Disposition'] = f'inline; filename="{filename}"'
            return response
    if request.method == 'POST':
        try:
            locations = json.loads(request.body)
            os.makedirs(locations_directory_filepath, exist_ok=True)
            file_path = os.path.join(
                locations_directory_filepath, f"{book_id}_locations.json")
            with open(file_path, 'w') as json_file:
                json.dump(locations, json_file)
            return HttpResponse(status=200)
        except Exception as e:
            print("failed to save locations json: ", e)
            return HttpResponse(status=500)

@login_required
def search_library(request):
    search_string = request.POST.get('search-text-input')
    found_books = fetch_user_permitted_books_with_progress(
        request.user, search_string)
    convert_last_read_at_to_hours(found_books)
    context = {
        'library': found_books,
        'is_search_query': True,
        'title': 'Search Results - Libarr',
        'description':
            'Here we have the search results for your query',
        'user_perms': check_user_permissions(request.user),
        'ui_font': determine_font(request.user),
    }

    return render(request, 'search_results.html', context)

@login_required
def add_user_group(request):
    context = {}
    try:
        if request.method == "POST":
            create_new_perms_role(request.POST)
            return redirect('/users/')
    except Exception as e:
        print(e)
        context["error_message"] = str(e)
        return render(request, 'users.html', context)

def custom_epub_default(request):
    custom_epub_default = request.POST.get('custom-epub-default')
    # print(custom_epub_default)
    # Retrieve or create the PersonalSettings instance for the user
    user_settings, created = models.PersonalSettings.objects.get_or_create(
        user=request.user)

    if custom_epub_default == 'on':
        user_settings.custom_epub_default = True
        # Save the changes to the database
        user_settings.save()
    else:
        user_settings.custom_epub_default = False
        user_settings.save()

    return HttpResponse("Changed ePub Default!", status=200)

@login_required
def define(request, word):
    # Construct the file path
    file_path = f'{STATICFILES_DIRS[0]}/dictionary.json'
    if not os.path.exists(file_path):
        return HttpResponse("File not found", status=404)

    # Step 1: Open the JSON file
    with open(file_path, 'r', encoding='utf-8') as file:
        # Step 2: Convert the JSON content to a dictionary
        data = json.load(file)
    key_word = (word.strip().upper()).rstrip(string.punctuation)
    entry = data.get(key_word)
    if entry is not None:
        return JsonResponse(entry)
    return HttpResponse("Word not found", status=404)

@login_required
def toggle_registrations(request):
    if not request.user.is_superuser:
        raise PermissionDenied
    registration_toggle = models.RegistrationToggle.objects.get_or_create(id=1)[
        0]
    err_str = registration_toggle.toggle(request.user)
    if err_str:
        return HttpResponse(err_str, status=500)
    else:
        registration_toggle.save()
        return HttpResponse(status=200)

def handle_file_upload(request):
    from uuid import uuid4
    # 1. Get POST data safely
    file_chunk = request.FILES.get("file")
    if file_chunk is None:
        return HttpResponseBadRequest("No file part in upload.")
    filename   = request.POST.get('filename')
    existing   = request.POST.get('existingPath')
    is_last    = request.POST.get('end') == '1'

    # 2. Ensure temp dir
    temp_dir = TEMP_DIR
    os.makedirs(temp_dir, exist_ok=True)

    # 3. Decide temp name
    if existing in (None, 'null', ''):
        temp_name = f"{uuid4().hex}_{filename}"
    else:
        temp_name = existing 

    temp_path = os.path.join(temp_dir, temp_name)

    # 4. Append chunk
    with open(temp_path, 'ab') as dest:
        for chunk in file_chunk.chunks():
            dest.write(chunk)

    # 5. If last chunk, finalize
    if is_last:
        with open(temp_path, "rb") as f:
            data = f.read()

        if os.path.exists(os.path.join(settings.UPLOAD_ROOT, filename)):
            os.remove(os.path.join(settings.UPLOAD_ROOT, filename))

        with open(os.path.join(settings.UPLOAD_ROOT, filename), "wb") as file:
            file.write(data);


        os.remove(temp_path)
        return JsonResponse({"success": True})

    # 6. Otherwise, just return the temp_name for the next slice
    return JsonResponse({'existingPath': temp_name})

@login_required
# @user_passes_test(can_access_content_page, login_url="/", redirect_field_name=None)
def download_books(request):
    context = {
        'title': 'Download Books - Libarr',
        'user_perms': check_user_permissions(request.user),
        'ui_font': determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
    }
    return render(request, "downloader.html", context)

@login_required
@user_passes_test(can_access_jobs_page, login_url="/", redirect_field_name=None)
def jobs(request):
    # Initialize the queue
    all_jobs = models.Job.objects.all()
    context = {
        'jobs': all_jobs,
        'user_perms': check_user_permissions(request.user),
        'ui_font': determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        "title": 'Jobs - Libarr',
        'description':
            'A visual listing of all the tasks being executed in the background by the Libarr server.\
            Here you can see the status of your syncing, converting, and other scheduled tasks',
    }
    return render(request, "jobs.html", context)

@login_required
def delete_job(request, job_id):
    if request.method == 'DELETE':
        try:
            job = models.Job.objects.get(id=job_id)
            job.delete()
            return HttpResponse(status=200)
        except models.Job.DoesNotExist:
            return HttpResponse(status=404)
        except Exception as e:
            print(f"Error deleting job: {e}")
            return HttpResponse(status=500)
    return HttpResponse(status=405)

@login_required
def merge_pair(request):
    # Parse the two query parameters
    book_a_id = request.GET.get('bookA_ID', None)
    book_b_id = request.GET.get('bookB_ID', None)

    try:
        book_a_id_int = int(book_a_id) if book_a_id is not None else None
        book_b_id_int = int(book_b_id) if book_b_id is not None else None
    except ValueError:
        return JsonResponse({'error': 'book IDs must be valid integers'}, status=400)
    if book_a_id_int is not None and book_b_id_int is not None:
        print("Adding Merge job to queue...")

        forced_alignment_worker.add_job_to_queue("library.controller.attempt_merge_pair", book_a_id_int, book_b_id_int)
        #attempt_merge_pair(job_id, book_a_id_int, book_b_id_int)
    return JsonResponse({}, status=200)

import mimetypes, os, re
from wsgiref.util import FileWrapper
from django.http import Http404, StreamingHttpResponse

_RANGE_RE = re.compile(r"bytes=(\d+)-(\d*)$")

def media_range_serve(request, path):
    full = os.path.join(settings.MEDIA_ROOT, path)
    if not os.path.exists(full):
        raise Http404()

    size = os.path.getsize(full)
    ctype, _ = mimetypes.guess_type(full, strict=False)
    ctype = ctype or "application/octet-stream"

    # ─── No Range → send whole file ───
    header = request.headers.get("Range")
    if header is None:
        return StreamingHttpResponse(
            FileWrapper(open(full, "rb")),
            content_type=ctype,
            headers={"Content-Length": str(size), "Accept-Ranges": "bytes"},
        )

    m = _MATCH = _RANGE_RE.match(header.strip())
    if not m:
        # malformed -> fall back to full file
        return media_range_serve(request, path)

    start = int(m.group(1))
    end   = int(m.group(2) or size - 1)
    end   = min(end, size - 1)
    length = end - start + 1

    fileobj = open(full, "rb")
    fileobj.seek(start)

    resp = StreamingHttpResponse(
        FileWrapper(fileobj),
        status=206,
        content_type=ctype,
    )
    resp["Content-Length"] = str(length)
    resp["Content-Range"]  = f"bytes {start}-{end}/{size}"
    resp["Accept-Ranges"]  = "bytes"
    resp["Content-Type"]   = "audio/mp4"
    return resp


@login_required
def library_card(request, book_id):
    # security check
    if not can_access_book(request.user, book_id) and not request.user.is_superuser:
        raise Http404
    books = fetch_user_permitted_books_with_progress(request.user)
    
    book = get_object_or_404(books, bookId=book_id)

    favourites = BookDisplaySettings.objects.filter(user=request.user)
    fav_ids = { f.book for f in favourites if f.favourite }
    book.is_favourite = book in fav_ids


    # display settings (one lookup, with defaults baked in)
    defaults = {
        'font_size': 100,
        'font_family': '',
        'leading': 1.0,
        'layout': 'reflowable',
        'flow': 'paginated',
        'spread': 'auto',
        'min_spread_width': 1000,
        'direction': 'ltr',
        'synced_word_style': 'no-synced',
        'force_single_page_comic': False,
    }

    # common context entries
    ctx = {
        'book':        book,
        'ui_font':         determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        'user_perms':      check_user_permissions(request.user),
        'custom_epub_default': determine_epub_default(request.user),
    }

    return render(request, 'librarycard.html', ctx)

@login_required
def book_modal(request, book_id):
    # security check
    if not can_access_book(request.user, book_id) and not request.user.is_superuser:
        raise Http404

    book = get_object_or_404(Book, bookId=book_id)

    # display settings (one lookup, with defaults baked in)
    defaults = {
        'font_size': 100,
        'font_family': '',
        'leading': 1.0,
        'layout': 'reflowable',
        'flow': 'paginated',
        'spread': 'auto',
        'min_spread_width': 1000,
        'direction': 'ltr',
        'synced_word_style': 'no-synced',
        'force_single_page_comic': False,
    }

    # common context entries
    ctx = {
        'book':            book,
        'ui_font':         determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        'user_perms':      check_user_permissions(request.user),
        'custom_epub_default': determine_epub_default(request.user),
    }

    return render(request, 'bookmodal.html', ctx)