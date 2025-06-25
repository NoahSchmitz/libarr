from django.contrib.auth.models import User, Group
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required, user_passes_test
from django.shortcuts import render, redirect, HttpResponse, get_object_or_404
from django.utils.http import url_has_allowed_host_and_scheme, http_date
from django.http import Http404, HttpResponse, Http404, JsonResponse, FileResponse, HttpResponseNotModified, StreamingHttpResponse, HttpResponseBadRequest
from libarr import models
from libarr.models import Book
from libarr.models import BookDisplaySettings
from libarr.settings import MEDIA_ROOT, STATICFILES_DIRS
from library.controller import cache_image_from_binary, cache_online_cover_locally, upload_and_save_book, delete_book, update_theme, get_cover, get_cover_options, \
    update_or_create_last_read_bookmark, update_homescreen, get_books_with_progress_percentage, convert_last_read_at_to_hours, check_user_permissions, \
    get_groups_and_group_permissions, create_new_perms_role, delete_perms_role, edit_perms_role, edit_user_roles, get_users_and_groups, \
    can_access_content_page, can_access_permissions_page, determine_row_order, delete_user, can_access_book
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
from math import floor
from django.core.exceptions import PermissionDenied
from threading import Lock
from django.conf import settings

lock = Lock()

# Create your views here.


@login_required
def index(request):

    user = request.user

    books = get_books_with_progress_percentage(user)
    convert_last_read_at_to_hours(books)

    # Get the most recent reads
    recently_read = (books.filter(title_locations__user=request.user,
                     title_locations__bookmark_type='last_read_position').order_by('-title_locations__last_read_at')[:20])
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
        book = Book.objects.get(bookId=book_id, medium='Ebook')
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
        'synced_word_style'
    ]

    # Only overwrite fields if a non-null value is provided
    for field in updatable:
        if field in data and data[field] is not None:
            setattr(settings_obj, field, data[field])

    settings_obj.save()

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
def show_cover(request, bookId):
    return get_cover(bookId)


@login_required
def library(request):

    books = get_books_with_progress_percentage(request.user)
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


@login_required
def personal(request):
    themes = ["Modern Light", "Modern Dark", "Classic Light", "Classic Dark", "Urban Fog", "Emerald Canopy", "Ocean Depths", "Twilight Bloom", "Paperwhite",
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

    context = determine_row_order(
        context, request.user, 'recently_read', 'recently_added', 'recent_release')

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
@user_passes_test(can_access_content_page, login_url="/", redirect_field_name=None)
def content(request):

    books = get_books_with_progress_percentage(request.user)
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

    if request.method == "POST":
        try:
            res = handle_file_upload(request)
            return res
        except Exception as e:
            print(e)
            context["error_message"] = str(e)
            return render(request, 'content.html', context)
    elif request.method == "DELETE":
        # print('Trying to delete...')
        try:
            data = json.loads(request.body)
            bookId = data.get('bookId')

            book_was_deleted = delete_book(bookId)

            if book_was_deleted:
                print('Success! Book deleted')
            else:
                print('Book Failed to delete!')
        except Exception as e:
            print(e)
            context["error_message"] = e
            return render(request, 'content.html', context)
    # Update Title Metadata
    elif request.method == 'PUT':
        print('Updating metadata...')
        data = json.loads(request.body)
        print(data)
        # map your JSON keys → model attributes
        field_map = {
            'title':       'title',
            'author':      'author',
            'isbn':        'isbn',
            'pub-date':    'publication_date',
            'language':    'language',
            'newBookId':   'bookId',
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
            cover_url = data.get(f'selectedImage-{bookId}')
            if cover_url and cover_url != 'null':
                print("Caching cover from URL...")
                cache_online_cover_locally(cover_url, bookId)
            # If/Else? Check

            books_to_update = models.Book.objects.filter(bookId=bookId)
            # print(f'Books to update: {books_to_update.count()}, BookId: {bookId}')

            # loop through each book instance
            for title in books_to_update:
                # for each field, only assign if the key is present AND not empty/None
                for json_key, attr in field_map.items():
                    if json_key in data and data[json_key]:
                        setattr(title, attr, data[json_key])

                # linked-medium is a boolean flag
                title.linked_medium = bool(data.get('linked-medium'))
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

    return render(request, 'content.html', context)


@login_required
def player(request, book_id):
    # Initialize variables
    curr_ebook = None
    curr_audiobook = None
    last_place_read = None
    past_bookmarks = None

    if not can_access_book(request.user, book_id) and not request.user.is_superuser:
        raise Http404

    # Retrieve the ebook
    curr_ebook = models.Book.objects.filter(
        bookId=book_id, medium='ebook').first()
    if not curr_ebook:
        print(f"No ebook found with bookId={book_id}")

    # Retrieve the audiobook
    curr_audiobook = models.Book.objects.filter(
        bookId=book_id, medium='audiobook').first()
    if not curr_audiobook:
        print(f"No audiobook found with bookId={book_id}")
    context = {}

    if not curr_audiobook and not curr_ebook and book_id != 1:
        raise Http404

    # Retrieve or default display settings
    display_settings = None
    if curr_ebook:
        display_settings = BookDisplaySettings.objects.filter(
            user=request.user,
            book=curr_ebook
        ).first()

    # Unpack settings or use defaults
    defaults = {
        'font_size': 100,
        'font_family': '',
        'leading': 1.0,
        'layout': 'reflowable',
        'flow': 'paginated',
        'spread': 'auto',
        'min_spread_width': 1000,
        'direction': 'ltr',
        'synced_word_style': 'no-synced'
    }
    settings_values = {}
    for key, default in defaults.items():
        settings_values[key] = getattr(
            display_settings, key, default) if display_settings else default

    # Base context
    context = {
        'book_id': book_id,
        'title': curr_ebook.title if curr_ebook else curr_audiobook.title if curr_audiobook else "Offline",
        # I should add a description section to the model so we can put the actual description here
        'description':
            'The Libarr Player is a full featured online player for your eBook and Audiobook collection.\
            With syncing between your audio and text copies, you can switch between reading and listening with ease.',
        'author': curr_ebook.author if curr_ebook else curr_audiobook.author if curr_audiobook else "Offline",
        'medium': curr_ebook.medium if curr_ebook else curr_audiobook.medium if curr_audiobook else "Offline",
        'vtt': None,
        'audiobook': curr_audiobook.audio_filefield if curr_audiobook else None,
        'book_filepath': curr_ebook.text_filefield.name if curr_ebook else None,
        'audio_location': None,
        'ebook_location': None,
        'ui_font': determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
        'user_perms': check_user_permissions(request.user),
        'custom_epub_default': determine_epub_default(request.user),
        'bookmarks': models.TitleLocation.objects.filter(book__bookId=book_id, user=request.user),
        # Inject individual display settings for template use
        **settings_values
    }

    # ADD AUDIOBOOK POSITION?

    # Retrieve the last place read
    last_place_read = models.TitleLocation.objects.filter(
        book=curr_ebook, user=request.user, bookmark_type='last_read_position').first()
    if not last_place_read:
        print("No previous last place read found.")
    if last_place_read:
        context.update({
            'audio_location': str(last_place_read.audio_location),
            'ebook_location': last_place_read.text_location,
            'progress_percentage': last_place_read.progress_percentage,
            'last_read_at': str(last_place_read.last_read_at),
            'time_remaining': last_place_read.time_remaining,
        })

    # Retrieve the bookmarks
    past_bookmarks = models.TitleLocation.objects.filter(
        book=curr_ebook, user=request.user)
    # print(len(past_bookmarks))
    if not past_bookmarks:
        print("No previous bookmarks.")

    # ADD AUDIOBOOK Bookmarks?

    # Check if both curr_ebook and curr_audiobook are retrieved
    if curr_ebook and curr_audiobook:
        base = curr_audiobook.audio_filefield.name.rsplit('.', 1)[0]
        context['vtt'] = f"{base}.vtt"
    # Library view for audio-only
    elif curr_audiobook and not curr_ebook:
        books = get_books_with_progress_percentage(request.user)
        convert_last_read_at_to_hours(books)
        context['library'] = books

    return render(request, 'player.html', context)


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
            context["error_message"] = e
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
                register_error = e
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


@login_required
def serve_epub(request, filename):
    # Construct the file path
    file_path = os.path.join(MEDIA_ROOT, filename)
    if not os.path.exists(file_path):
        return HttpResponse("File not found", status=404)

    # Open the file in binary mode and return it as a response
    with open(file_path, 'rb') as epub_file:
        response = HttpResponse(
            epub_file.read(), content_type='application/epub+zip')
        response['Content-Disposition'] = f'inline; filename="{filename}"'
        return response


@login_required
def serve_vtt(request, filename):
    # Construct the file path
    file_path = os.path.join(MEDIA_ROOT, filename)
    if not os.path.exists(file_path):
        return HttpResponse("File not found", status=404)

    # Open the file in binary mode and return it as a response
    with open(file_path, 'rb') as vtt_file:
        response = HttpResponse(vtt_file.read(), content_type='text/vtt')
        response['Content-Disposition'] = f'inline; filename="{filename}"'
        return response


def serve_wspr(request, filename):
    zs = zipstream.ZipFile(mode='w', compression=zipstream.ZIP_DEFLATED)

    # extract the bookId
    book_id = filename.rsplit('-', 1)[-1].rsplit('.', 1)[0]
    books = models.Book.objects.filter(bookId=book_id)

    files_to_zip = []
    for book in books:
        # 1) book file itself
        ebook_filepath = book.text_filefield.path if book.text_filefield.path else None
        ebook_filename = book.text_filefield.name if book.text_filefield.name else None
        
        audiobook_filepath = book.audio_filefield.path if book.text_filefield.path else None
        audiobook_filename = book.audio_filefield.name if book.text_filefield.name else None
        
        if ebook_filepath is not None:
            files_to_zip.append((ebook_filepath, ebook_filename))
        if audiobook_filepath is not None:
            files_to_zip.append((audiobook_filepath, audiobook_filename))
        

        # 2) if audiobook, include .json and .vtt siblings
        if audiobook_filepath is not None:
            base_path, _ext = os.path.splitext(audiobook_filepath)
            base_name, _ext = os.path.splitext(audiobook_filename)

            json_path = base_path + '.json'
            vtt_path = base_path + '.vtt'

            # check if they exist on disk
            if os.path.exists(json_path):
                files_to_zip.append((json_path, base_name + '.json'))
            if os.path.exists(vtt_path):
                files_to_zip.append((vtt_path,  base_name + '.vtt'))
    # stream everything into the zip
    for disk_path, arcname in files_to_zip:
        zs.write(disk_path, arcname=arcname)
    response = StreamingHttpResponse(zs, content_type='application/zip')
    response['Content-Disposition'] = f"attachment; filename={filename}"
    return response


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
        print("failed to save last position: ", e)
        return HttpResponse(status=500)


@login_required
def delete_bookmark(request, book_id):
    user = request.user
    book = models.Book.objects.filter(bookId=book_id).first()
    try:
        bookmark_data = request.POST.dict()
        # Try to get the bookmark for the current user with the given book_id.
        bookmark = models.TitleLocation.objects.get(
            user=user, book=book, bookmark_type=bookmark_data['bookmark_type'], text_location=bookmark_data['text_location'])
        bookmark.delete()
        return HttpResponse(status=200)
    except models.TitleLocation.DoesNotExist:
        # Return 404 if no such bookmark exists.
        return HttpResponse(status=404)
    except Exception as e:
        print("Failed to remove bookmark:", e)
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
    search_string = request.POST.get('search_input')
    found_books = get_books_with_progress_percentage(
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


# def handle_file_upload(request):
#     file = request.FILES['file'].read()
#     fileName = request.POST['filename']
#     existingPath = request.POST['existingPath']
#     end = request.POST['end']
#     nextSlice = request.POST['nextSlice']
#     print("Handling Upload")

#     # Return invaild response if any part of the file is invalid
#     if file == "" or fileName == "" or existingPath == "" or end == "" or nextSlice == "":
#         res = JsonResponse({'data': 'Invalid Request'})
#         return res
#     else:
#         # If the file upload has not begun, begin to write new file
#         if existingPath == 'null':
#             print("Path was null")
#             path = MEDIA_ROOT + '/temp/' + fileName
#             with open(path, 'wb+') as destination:
#                 destination.write(file)
#             # If old temp exists, delete it from temp folder/models.
#             try:
#                 old = models.TempFile.objects.get(existingPath=fileName)
#                 old.delete()
#             except Exception as e:
#                 print("Temp File issue:", e)
#                 # pass

#             TempFile = models.TempFile()
#             TempFile.existingPath = fileName
#             TempFile.eof = end
#             TempFile.name = fileName
#             TempFile.save()

#             # If the first chunk was the only chunk, open the file and upload it, before deleting the temporary location
#             if int(end):
#                 res = JsonResponse(
#                     {'data': 'Uploaded Successfully', 'existingPath': fileName})
#                 path = MEDIA_ROOT + '/temp/' + TempFile.existingPath
#                 # EXPLANATION: Going to try to continue leverageing the auto-converter worker Jed wrote for *all* upload handling
#                 # Benefits: Page becomes responsive immediatley after file is uploaded, does not have to wait for caching/merging jobs to queue
#                 # or for any of the metadata api calls to finish. This also means we get a Calibre/ffmpeg pass on everything, which helps
#                 # with epub compatibility w/ epub.js for example Standard Ebooks look great after a calibre pass, get weird navigation 
#                 # (and previously sizing issues) without. For Audio similarly, even if the file is already an M4B or similar, a pass through 
#                 # ffmpeg => mono 32k opus will make alignment more likely to complete, esp with "limited" memeory (32GB is limiting atm for long titles)   
#                 try:
#                     lock.acquire()
#                     with open(path, 'rb') as uploaded_book_file:
#                         upload_and_save_book(uploaded_book_file)
#                 except Exception as e:
#                     print(e)
#                 finally:
#                     lock.release()
#                     TempFile.delete()
#             else:
#                 res = JsonResponse({'existingPath': fileName})
#             return res
#         else:
#             # If the file is in progress being uploaded, continue upload
#             path = MEDIA_ROOT + '/temp/' + existingPath
#             model_id = models.TempFile.objects.get(existingPath=existingPath)
#             if model_id.name == fileName:
#                 if not model_id.eof:
#                     with open(path, 'ab+') as destination:
#                         destination.write(file)
#                     if int(end):
#                         model_id.eof = int(end)
#                         model_id.save()
#                         res = JsonResponse(
#                             {'data': 'Uploaded Successfully', 'existingPath': model_id.existingPath})
#                         try:
#                             lock.acquire()
#                             with open(path, 'rb') as uploaded_book_file:
#                                 upload_and_save_book(uploaded_book_file)
#                         except Exception as e:
#                             print(e)
#                         finally:
#                             lock.release()
#                             model_id.delete()

#                     else:
#                         # Continue upload
#                         res = JsonResponse(
#                             {'existingPath': model_id.existingPath})
#                     return res
#                 else:
#                     res = JsonResponse({'data': 'EOF found. Invalid request'})
#                     return res
#             else:
#                 res = JsonResponse(
#                     {'data': 'No such file exists in the existingPath'})


def handle_file_upload(request):
    """
    Chunked upload → temp in MEDIA_ROOT/temp/
    On last chunk, move to MEDIA_ROOT/ (books folder).
    """
    chunk_file = request.FILES['file']
    filename   = request.POST['filename']
    is_final   = bool(int(request.POST['end']))  # "1" for last chunk

    # relative paths under MEDIA_ROOT
    temp_rel_path  = f"temp/{filename}"
    final_rel_path = filename   # ends up at MEDIA_ROOT/filename

    # 1) write or append this chunk into temp/
    if default_storage.exists(temp_rel_path):
        with default_storage.open(temp_rel_path, 'ab') as dest:
            dest.write(chunk_file.read())
    else:
        default_storage.save(temp_rel_path, ContentFile(chunk_file.read()))

    # 2) if final chunk, copy into root and delete temp
    if is_final:
        # if a file with this name already exists, overwrite it
        if default_storage.exists(final_rel_path):
            default_storage.delete(final_rel_path)

        # copy bytes from temp → final
        with default_storage.open(temp_rel_path, 'rb') as src:
            default_storage.save(final_rel_path, ContentFile(src.read()))

        # remove the temp assembly
        default_storage.delete(temp_rel_path)

        return JsonResponse({
            'data': 'Uploaded Successfully',
            'file_path': final_rel_path,  # e.g. "mybook.epub"
        })

    # 3) not final yet: tell client where to resume
    return JsonResponse({'existingPath': filename})

@login_required
@user_passes_test(can_access_content_page, login_url="/", redirect_field_name=None)
def download_books(request):
    context = {
        'title': 'Download Books - Libarr',
        'user_perms': check_user_permissions(request.user),
        'ui_font': determine_font(request.user),
        'rounded_corners': determine_corners(request.user),
    }
    return render(request, "downloader.html", context)


@login_required
def serve_cfi_json(request, filename):
    # Construct the file path
    file_path = os.path.join(MEDIA_ROOT, filename)
    if not os.path.exists(file_path):
        return HttpResponse("File not found", status=404)

    # Open the file in binary mode and return it as a response
    with open(file_path, 'rb') as json_file:
        response = HttpResponse(
            json_file.read(), content_type='application/json')
        response['Content-Disposition'] = f'inline; filename="{filename}"'
        return response


def stream_audio(request, filename):
    # Resolve full path
    path = os.path.join(settings.MEDIA_ROOT, filename)
    if not os.path.exists(path):
        return HttpResponse(status=404)

    # Compute validators
    file_stat = os.stat(path)
    total_size = file_stat.st_size
    last_mod = file_stat.st_mtime
    # ETag as MD5 of last-modified timestamp + path
    etag_raw = f"{last_mod}-{filename}".encode()
    etag = hashlib.md5(etag_raw).hexdigest()

    # Check conditional headers (only when not requesting a Range)
    if 'Range' not in request.headers:
        if_match = request.headers.get('If-None-Match')
        if if_match == f'"{etag}"':
            return HttpResponseNotModified()
        if request.headers.get('If-Modified-Since') == http_date(last_mod):
            return HttpResponseNotModified()

    # Handle byte ranges for streaming
    range_header = request.headers.get('Range', '')
    if range_header:
        # Parse e.g. "bytes=0-1023"
        _, bytes_range = range_header.split('=', 1)
        start_str, end_str = bytes_range.split('-')
        start = int(start_str)
        end = int(end_str) if end_str else total_size - 1
        length = end - start + 1

        with open(path, 'rb') as f:
            f.seek(start)
            chunk = f.read(length)

        response = HttpResponse(
            chunk,
            status=206,
            content_type='audio/mp4'
        )
        response['Content-Range'] = f'bytes {start}-{end}/{total_size}'
        response['Content-Length'] = str(length)
    else:
        # Full-file response stream
        response = FileResponse(open(path, 'rb'), content_type='audio/mp4')
        response['Content-Length'] = str(total_size)

    # Common caching headers
    response['Accept-Ranges'] = 'bytes'
    response['Cache-Control'] = 'public, max-age=31536000, immutable'
    response['ETag'] = f'"{etag}"'
    response['Last-Modified'] = http_date(last_mod)

    return response


@login_required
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
