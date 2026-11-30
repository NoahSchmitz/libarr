from math import floor, isfinite
from pathlib import Path
import datetime
import zipfile
from django.core.files.storage import default_storage
from django.core.files.base import ContentFile
from django.core.files import File
from django.http import JsonResponse
from django.db.models import Max, ExpressionWrapper, Subquery, Value, \
    DurationField, OuterRef, F, Q, FileField
from django.db.models.functions import Coalesce
from django.contrib.auth.models import Group, Permission, User
from django.utils import timezone
from django.db import transaction, OperationalError
import time
from mutagen.mp4 import MP4, MutagenError, MP4Cover
import ebooklib
from ebooklib import epub
from alignment.forced_alignment import ForcedAlignment
from libarr import models, settings
from olclient.openlibrary import OpenLibrary
import requests
import os
import re
import io
from bs4 import BeautifulSoup
from django.contrib.contenttypes.models import ContentType
from PIL import Image
import subprocess
from alignment import forced_alignment_worker
from django.db.models import Max
from libarr.models import Book, BookDisplaySettings
from django.core.files.base import ContentFile
from dateutil import parser as date_parser
from django.utils.text import slugify
import rarfile
import json

# v----- HOMESCREEN CUSTOMIZATION -----v
def update_homescreen(recently_read_row, recently_added_row, recent_release_row, hearted, library_visible, row_order, user):
    # Retrieve or create the PersonalSettings instance for the user
    user_settings, created = models.PersonalSettings.objects.get_or_create(
        user=user)

    # Update the visibility settings
    user_settings.recently_read_visible  = str(recently_read_row)
    user_settings.recently_added_visible = str(recently_added_row)
    user_settings.recent_release_visible = str(recent_release_row)
    user_settings.hearted_books_visible  = str(hearted)
    user_settings.library_visible = str(library_visible)
    user_settings.row_order = row_order
    # Save the changes to the database
    user_settings.save()

def determine_row_order(user, books):
    context = {}
    try:
        user_settings, _         = models.PersonalSettings.objects.get_or_create(user=user)
        recently_read_visible    = user_settings.recently_read_visible
        recently_added_visible   = user_settings.recently_added_visible
        recently_release_visible = user_settings.recent_release_visible
        hearted_visible          = user_settings.hearted_books_visible

        recently_read = None
        # Determine if recently read is visible
        if recently_read_visible and books != None:
            # Get the most recent reads
            recently_read = (books.filter(
                title_locations__user=user, 
                title_locations__bookmark_type='last_read_position'
            ).annotate(latest_read=Max('title_locations__last_read_at'))
            .order_by('-latest_read')[:20])
            convert_last_read_at_to_hours(recently_read)

        recently_added = None
        # Determine if recently added is visible
        if recently_added_visible and books != None:
            # Reverse the order of recently added books (Show last added first)
            recently_added = books.order_by('-id')[:20]
            convert_last_read_at_to_hours(recently_added)

        recent_release = None
        if recently_release_visible and books != None:
            # Determine if last read is visible
            recent_release = books.order_by('-publication_date')[:20]
            convert_last_read_at_to_hours(recent_release)

        hearted = None
        if hearted_visible and books != None:
            # Filter the annotated `books` queryset
            hearted = books.filter(
                display_settings__user=user, 
                display_settings__favourite=True
            )
            
            convert_last_read_at_to_hours(hearted)
            

        row_order_v = user_settings.row_order or "recently_read,recently_added,recent_release,hearted,library,"
        rows = row_order_v.split(',')

        context = {
            'library': books,
            "themes": "",
            'library_visible': user_settings.library_visible,
            'title': 'Libarr - Home',
            'description':
                'Libarr is a free, open-source, self-hostable ebook/audiobook management solution. \
                Libarr handles the syncing of progress, annotations, and metadata between devices, \
                as well as syncing progress between audio and text versions of the same title.',
            'ui_font': determine_font(user),
            'user_perms': check_user_permissions(user),
            'rounded_corners': determine_corners(user),
            'row_one': None,
            'row_two': None,
            'row_three': None,
            'row_four': None,
            'row_one_title': "",
            'row_two_title': "",
            'row_three_title': "",
            'row_four_title': "",
            'row_one_visible': False,
            'row_two_visible': False,
            'row_three_visible': False,
            'row_four_visible': False,
            'row_order': row_order_v,
        }

        # Map row types to their respective values
        content_mapping = {
            'recently_read': {
                'data': recently_read,
                'title': "Recently Read",
                'visible': recently_read_visible
            },
            'recently_added': {
                'data': recently_added,
                'title': "Recently Added",
                'visible': recently_added_visible
            },
            'recent_release': {
                'data': recent_release,
                'title': "Recent Releases",
                'visible': recently_release_visible
            },
            'hearted': {
                'data': hearted,
                'title': "Favourites",
                'visible': hearted_visible
            }
        }
        for idx, row_key in enumerate(rows[:4], start=1):
            row_config = content_mapping.get(row_key)
            if row_config:
                context[f'row_{["one", "two", "three", "four"][idx-1]}'] = row_config['data']
                context[f'row_{["one", "two", "three", "four"][idx-1]}_title'] = row_config['title']
                context[f'row_{["one", "two", "three", "four"][idx-1]}_visible'] = row_config['visible']
    except Exception as e:
        print(f'Error fetching user homepage row settings: {str(e)}')
        # defaults
        context['library_visible'] = True
        context['row_one'] = recently_read
        context['row_one_title'] = "Recently Read"
        context['row_one_visible'] = True
        context['row_two'] = recently_added
        context['row_two_title'] = "Recently Added"
        context['row_two_visible'] = True
        context['row_three'] = recent_release
        context['row_three_title'] = "Recent Releases"
        context['row_three_visible'] = True
        context['row_four'] = hearted
        context['row_four_title'] = "Favourites"
        context['row_four_visible'] = False
    return context

def update_theme(theme, user):
    try:
        pass
        # user.theme = theme;
        # user.save()

    except Exception as e:
        return False
# ^----- HOMESCREEN CUSTOMIZATION -----^

def extract_audio_metadata(book_file):
    """Read an MP4-based audiobook, pull tags."""
    try:
        audio = MP4(book_file)
    except MutagenError as e:
        print('A Mutagen exception occurred: ', e)
        return None

    tags = audio.tags or {}
    # helper to pick first element or Unknown
    def gettag(key): return tags.get(key, ['Unknown'])[0]

    raw_date = gettag('\xa9day')[:10]
    if raw_date:
        try:
            raw_date = date_parser.parse(raw_date).date().isoformat()
        except (ValueError, TypeError):
            raw_date = raw_date[:10]  # best guess
    standard_author_name = gettag('\xa9ART')
    if standard_author_name.__contains__(','):
        standard_author_name = standard_author_name.split(
            ',')[1].strip() + " " + standard_author_name.split(',')[0].strip()
    meta = {
        'title':            gettag('\xa9nam') or gettag('\xa9alb'),
        'author':           standard_author_name,
        'isbn':             gettag('----:com.apple.iTunes:ASIN'),
        'publication_date': raw_date or 'Unknown',
        'language':         gettag('\xa9lan'),
        'description':      tags.get('desc', [''])[0],
        # 'genre':            gettag('\xa9gen'),
    }
    # print("returning audio metadata")
    return meta

# v----- EBOOK METADATA UPDATING/RETRIEVAL -----v
def extract_epub_metadata(book_file):
    """Read an EPUB, pull the same keys out of its DC metadata."""
    def get_meta(list_of_tuples):
        return list_of_tuples[0][0] if list_of_tuples and list_of_tuples[0] else "Unknown"

    try:
        book_file.seek(0)
    except (AttributeError, io.UnsupportedOperation):
        pass

    book_meta = epub.read_epub(book_file)
    # try to find a valid ISBN
    isbn = "Unknown"
    for ident in book_meta.get_metadata('DC', 'identifier') or []:
        val = ident[0] if ident and ident[0] else None
        if val and validate_isbn(val[:14]):
            isbn = val[:14]
            break

    # Standardize 'Lastname, Firstname' style names to 'Firstname Lastname'
    standard_author_name = get_meta(book_meta.get_metadata('DC', 'creator'))
    if standard_author_name.__contains__(','):
        standard_author_name = standard_author_name.split(',')[1].strip() + " " + standard_author_name.split(',')[0].strip()
    
    # Check Language value
    # print(get_meta(book_meta.get_metadata('DC', 'language')))
    book_lang = 'Unknown'
    if get_meta(book_meta.get_metadata('DC', 'language')) == "und":
        book_lang = "Unknown"

    # print("Description: ", get_meta(book_meta.get_metadata('DC', 'description')))
    return {
        'title':            get_meta(book_meta.get_metadata('DC', 'title'))[:200],
        'author':           standard_author_name,
        'isbn':             isbn,
        'publication_date': get_meta(book_meta.get_metadata('DC', 'date'))[:10],
        'language':         book_lang,
        'description':      get_meta(book_meta.get_metadata('DC', 'description')),
        'publisher':        get_meta(book_meta.get_metadata('DC', 'publisher')),       
    }

def fix_with_isbn(metadata, all_validated):
    print("trying to fix w/ ISBN")
    # print(f'Using Google API: {google}, Using OL API: {ol_api}')

    if metadata.get('identifier') == "Unknown":
        # print("Error: ISBN is missing. Cannot proceed without an identifier.")
        return all_validated

    fetched_metadata_ol = {}
    fetched_metadata_google = {}

    # Fetch metadata from Open Library
    if settings.USE_OPEN_LIBRARY_API:
        fetched_metadata_ol = openlibrary_api_query(metadata)
        if fetched_metadata_ol.get('title') == "Unknown":
            # print("Open Library did not return data for this ISBN.")
            fetched_metadata_ol = {}

    # Update metadata using fetched data
    all_validated = update_ebook_metadata(
        metadata, fetched_metadata_ol, fetched_metadata_google)
    if all_validated:
        return all_validated

    # Fetch metadata from Google Books API
    if settings.USE_GOOGLE_BOOKS_API:
        fetched_metadata_google = google_books_api_query(
            f'isbn:{sanitize_isbn(metadata["isbn"])}')
        if not fetched_metadata_google.get('items'):
            # print("Google Books API did not return data for this ISBN.")
            fetched_metadata_google = {}

    # Update metadata using fetched data
    all_validated = update_ebook_metadata(
        metadata, fetched_metadata_ol, fetched_metadata_google)

    return all_validated

def fix_with_title(metadata, all_validated):
    print(f'Invalid ISBN provided, trying with Title: {metadata.get("title")}...')

    if metadata.get("title") == "Unknown":
        print("Error: Title is missing. Cannot proceed without a title.")
        return all_validated

    # Fetch metadata from Open Library and Google Books APIs using the title
    fetched_metadata_ol = openlibrary_api_query(metadata) if settings.USE_OPEN_LIBRARY_API else {}
    fetched_metadata_google = google_books_api_query(
        f'intitle:{metadata["title"]}') if settings.USE_GOOGLE_BOOKS_API else {}

    # Update metadata using fetched data
    all_validated = update_ebook_metadata(
        metadata, fetched_metadata_ol, fetched_metadata_google)
    return all_validated

def fix_with_filename(metadata, all_validated):
    # print("trying to fix w/ title")
    filename = metadata['filepath']
    query = filename.strip()
    suffix = is_django_generated_suffix(query)
    if suffix:
        # Remove appended Django suffix
        query = query.split('_')
        query = ' '.join(query[:len(query) - 1])
    query = query.replace("-", " ").replace("_", " ").replace(".", " ")
    print(f'Using filename-derived query: "{query}"')

    # Fetch metadata from Open Library and Google Books APIs using the filename-derived query
    fetched_metadata_ol = openlibrary_api_query(metadata) if settings.USE_OPEN_LIBRARY_API else {}
    fetched_metadata_google = google_books_api_query(f'intitle:{query}') if settings.USE_GOOGLE_BOOKS_API else {}
    # TODO: Add check for ol
    if fetched_metadata_google.get('totalItems') != 0:
        # Update metadata using fetched data
        all_validated = update_ebook_metadata(metadata, fetched_metadata_ol, fetched_metadata_google)
    else:
        all_validated = False
    return all_validated

def fix_with_text(metadata, all_validated, book_file):
    query = sanitize_text(get_middle_sentences(book_file, 50))
    if query == "":
        print("Error: Could not extract text from the file.")
        return all_validated

    # print(f'Using extracted text for metadata lookup: {query}')

    # Fetch metadata from Open Library and Google Books APIs using extracted text
    # TODO: Figure this out lmao
    # fetched_metadata_ol = openlibrary_api_query(metadata) if ol_api else {}
    fetched_metadata_google = google_books_api_query(query) if settings.USE_GOOGLE_BOOKS_API else {}

    # Update metadata using fetched data
    all_validated = update_ebook_metadata(metadata, None, fetched_metadata_google)

    return all_validated

def fix_missing_ebook_metadata(metadata, book_file):
    """
    Fixes missing metadata fields by identifying and handling 'Unknown' values.
    Parameters:
        metadata (dict): A dictionary containing book metadata.
    Returns:
        dict: The updated metadata dictionary.
    """
    # If local metadata is complete, return
    if update_ebook_metadata(metadata, None, None):
        print(f'Local Metadata is complete, skipping online sources...')
        return metadata
    all_validated = True
    print("Trying Online Sources...")
    try:
        if metadata.get('isbn') != "Unknown":
            print(f'isbn is: {metadata.get('isbn')}, Sanatizing to: {sanitize_isbn(metadata.get('isbn'))}')
            metadata['isbn'] = sanitize_isbn(metadata.get('isbn'))
            # Check if we have a "valid" ISBN, If so update missing data
            # This assumes there will be a single (or no) response from the api for the provided ISBN (Which should be the case AKAIK)
            if validate_isbn(metadata["isbn"]):
                all_validated = fix_with_isbn(metadata, all_validated)
                # If there are no Unknown values, return metadata
                # TODO: It may be nice to try validating local metadata rather than take it as fact
                # - Maybe search title & author and ensure there is at least one result from api's, if not, assume bad local metadata
                if all_validated:
                    return metadata
        # If there is missing metadata after attempting ISBN lookup, use title instead
        if metadata.get('title') != "Unknown":
            all_validated = fix_with_title(metadata, all_validated)
        else:
            print(f'Invalid Title {metadata.get('title')} provided, trying with filename: {metadata.get('filepath')}')
            all_validated = fix_with_filename(metadata, all_validated)
        if all_validated:
            return metadata
        else:
            print(f'Filename: "{metadata['filepath']}" does not contain title, trying solely text based search')
            all_validated = fix_with_text(metadata, all_validated, book_file)
            if all_validated:
                return metadata
            else:
                # TODO: Maybe prompt/ask the user for manual input on remaining missing items?
                return metadata
    except Exception as e:
        print("Error while fixing metadata:", e)
        return metadata or {}

def update_ebook_metadata(metadata, fetched_metadata_ol, fetched_metadata_google):
    print("In update_ebook_metadata")
    fetched_metadata_ol = fetched_metadata_ol or {}
    fetched_metadata_google = fetched_metadata_google or {}
    all_validated = True
    for metadata_type, value in metadata.items():
        # print(metadata_type, " - Current: ", value)
        if value == "Unknown":
            if metadata_type == "isbn":
                continue
            new_value = "Unknown"
            if fetched_metadata_ol:
                new_value = fetched_metadata_ol.get(metadata_type, "Unknown")
            if new_value == "Unknown" and fetched_metadata_google:
                new_value = fetch_from_google_metadata(
                    metadata_type, fetched_metadata_google)

            if new_value != "Unknown":
                metadata[metadata_type] = new_value
                print(f'Updated {metadata_type} from API: {metadata[metadata_type]}')
            else:
                print(f'Missing {metadata_type} and could not update from any available data sources.')
                # If we don't know the ISBN, we shouldn't pick one at 'random', the only metadata type we can ignore for completeness is id
                if metadata_type != "isbn":
                    all_validated = False
        else:
            print(f'Saving Local File Metadata: {metadata_type}: {value}')

    return all_validated

def fetch_from_google_metadata(metadata_type, google_data):
    if 'items' in google_data and google_data['items']:
        sorted_books = sorted(
            google_data['items'], key=prioritize, reverse=True)
        best_book_info = sorted_books[0].get('volumeInfo', {})

        if metadata_type == "title":
            return best_book_info.get('title', "Unknown")
        elif metadata_type == "author":
            authors = best_book_info.get('authors')
            return ', '.join(authors) if authors else "Unknown"
        elif metadata_type == "publication_date":
            return best_book_info.get('publishedDate', "Unknown")
        elif metadata_type == "language":
            return best_book_info.get('language', "Unknown")
    else:
        print(f'No data found in Google Books API for {metadata_type}.')
    return "Unknown"

def openlibrary_api_query(metadata):
    ol = OpenLibrary()
    lookup_isbn = metadata["isbn"]
    metadata_title = metadata["title"]
    metadata_author = metadata['author']

    # Initialize variables
    book_data = None
    authors = []

    # Try fetching book information by ISBN
    try:
        # print('Trying Open Library lookup by ISBN...')
        book_data = ol.Edition.get(isbn=lookup_isbn)
    except Exception as e:
        print(f'Error retrieving OpenLibrary data with ISBN: {e}')

    # If book_data is still None, try fetching by title
    if not book_data:
        # print(f'ISBN lookup failed for {lookup_isbn}, trying with title: {metadata_title}')
        try:
            # Search for works by title
            book_search_result = ol.Work.search(title=metadata_title)
            if book_search_result:
                print(
                    'open Library Title Match! Metadata extraction not yet working lol')
            else:
                print('No search results found for the title.')
        except Exception as e:
            print(f'Error retrieving OpenLibrary data with Title: {e}')

    if not book_data:
        print('Failed to retrieve book data from Open Library.')
        return metadata  # Return metadata as is if no data was found

    # print('Extracting data from Open Library')

    # Extract data from book_data
    metadata['title'] = getattr(book_data, 'title', metadata['title'])
    # print(f"Title: {metadata['title']}")

    # Get authors
    authors = getattr(book_data, 'authors', [])
    if authors:
        author_names = []
        for author in authors:
            try:
                # If author is an object with attributes
                if hasattr(author, 'name'):
                    author_names.append(author.name)
                # If author is a dictionary with 'key', fetch the author data
                elif isinstance(author, dict) and 'key' in author:
                    author_data = ol.get(f"{author['key']}.json")
                    author_names.append(author_data.get('name', 'Unknown'))
                else:
                    print(f'Unknown author format: {author}')
            except Exception as e:
                print(f'Error retrieving author data: {e}')
                author_names.append('Unknown')
        metadata['author'] = ', '.join(
            author_names) if author_names else metadata['author']
    # print(f"Author(s): {metadata['author']}")

    # Get publication date
    metadata['publication_date'] = getattr(
        book_data, 'publish_date', metadata['publication_date'])
    # print(f"Publication Date: {metadata['publication_date']}")

    # Get language
    languages = getattr(book_data, 'languages', [])
    if languages:
        language_codes = []
        for lang in languages:
            if isinstance(lang, dict):
                code = lang.get('key', '').split('/')[-1]
                language_codes.append(code)
            else:
                # If lang is an object, try to access its attributes
                code = getattr(lang, 'key', '').split('/')[-1]
                language_codes.append(code)
        metadata['language'] = ', '.join(
            language_codes) if language_codes else metadata['language']
    else:
        print('No language data found in Open Library.')
    # print(f"Language: {metadata['language']}")

    return metadata

def google_books_api_query(query):
    api_url = 'https://www.googleapis.com/books/v1/volumes'
    params = {
        'q': query,
        'key': settings.GOOGLE_BOOKS_API_KEY
    }
    try:
        print("Trying to make request to Google Books API...")
        api_response = requests.get(api_url, params=params, timeout=10)
        # print(f'Request: {api_response.request.url} received response with status code: {api_response.status_code}')
        api_response.raise_for_status()
        # print("returning json results")
        return api_response.json()
    except requests.exceptions.Timeout:
        print("Request to Google Books API timed out.")
        return {}
    except requests.exceptions.HTTPError as http_err:
        print(f'HTTP error occurred: {http_err}')
        return {}
    except requests.exceptions.RequestException as e:
        print("Error during API request:", e)
        return {}

def get_first_sentences(epub_path, sentence_count=2):
    # print('Opening book for chapter text...')
    try:
        book = epub.read_epub(epub_path.path)
        # Use get_items() method to get text items
        text_items = [item for item in book.get_items(
        ) if item.media_type == 'application/xhtml+xml']
        if not text_items:
            print("No text items found in the EPUB file.")
            return ''
        first_chapter = text_items[0]
        soup = BeautifulSoup(first_chapter.get_content(), 'html.parser')
        text = soup.get_text()
        sentences = text.split('.')
        return '. '.join(sentences[:sentence_count]).strip() + '.'
    except Exception as e:
        print("ERROR WITH FIRST SENTENCE")
        print(e)
        return ''

def get_middle_sentences(book_file, sentence_count=5):
    print(f'Opening book:{book_file} for text extraction...')
    try:
        book = epub.read_epub(book_file)
        # Get the spine (reading order)
        spine = book.spine
        total_items = len(spine)
        if total_items == 0:
            print("No spine items found.")
            return ''

        # Calculate the middle index
        middle_index = total_items // 2

        # Extract from the middle item
        idref, _ = spine[middle_index]
        item = book.get_item_with_id(idref)
        if item.media_type == 'application/xhtml+xml':
            soup = BeautifulSoup(item.get_content(), 'html.parser')
            text = soup.get_text(separator=' ', strip=True)
            if text:
                sentences = text.split('.')
                sentences = [s.strip() for s in sentences if s.strip()]
                if len(sentences) >= sentence_count:
                    extracted_text = '. '.join(
                        sentences[:sentence_count]).strip()
                    return extracted_text + '.'
        print("No suitable content found in middle item.")
        return ''
    except Exception as e:
        print("ERROR WITH TEXT EXTRACTION")
        print(e)
        return ''
# ^----- EBOOK METADATA UPDATING/RETRIEVAL -----^

# v----- COMIC METADATA UPDATING/RETRIEVAL -----v
def obtain_comic_metadata(book_filepath):
    """Read an cbz, pull info out of its metadata."""
    file_path = book_filepath
    print(f"Attempting to process file: {file_path}")
    # Check if the file actually exists before running the command
    if not os.path.exists(file_path):
        print(f"ERROR: File not found at '{file_path}'")
        return {'title': f"{os.path.basename(file_path)}"}
    else:
        comic_metadata = extract_comic_metadata(file_path) 
        if comic_metadata == None:
            comic_metadata = get_online_comic_meta(file_path)
            if comic_metadata == None:
                comic_metadata = {'title': f"{os.path.basename(file_path)}"}
        if os.path.exists(file_path):
            os.remove(file_path)
        return comic_metadata

def get_online_comic_meta(file_path):
    try:
        print("looking online...")
        result = subprocess.run(
            [
                "comictagger",
                "-s",           # save tags
                "-o",           # Search Online
                "-f",           # use filename
                "--tags-write", # Tag type (ComicReader)
                "cr",
                file_path     # Pass the constructed path directly
            ],
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as e:
        print(f"ComicTagger failed with return code {e.returncode}")
        print(e.stderr)
    print(result.stderr)
    return extract_comic_metadata(file_path)

def extract_comic_metadata(file_path):
    try:
        result = subprocess.run(
            [
                "comictagger",
                "-p",         # print tags
                "-j",
                file_path     # Pass the constructed path directly
            ],
            capture_output=True,
            text=True,
        )

    except subprocess.CalledProcessError as e:
        print(f"ComicTagger failed with return code {e.returncode}")
        print(e.stderr)

    comic_md = json.loads(result.stdout)['md']
    print(comic_md)
    if comic_md == None:
        return None
    
    print("Done with comictagger")

    return parse_comic_metadata_json(comic_md, file_path)

def parse_comic_metadata_json(comic_md, file_path):
    credits = comic_md.get("credits")
    writers = []
    for credit in credits:
        if credit.get("role") == "Writer":
            standard_author_name = credit.get("person")
            # Standardize 'Lastname, Firstname' style names to 'Firstname Lastname'
            if credit.get("person").__contains__(','):
                standard_author_name = standard_author_name.split(',')[1].strip() + " " + standard_author_name.split(',')[0].strip()
            writers.append(standard_author_name)
    writers_combined = ', '.join(writers)

    # # Check Language value
    book_lang = 'Unknown'
    if comic_md.get("language") == "null":
        book_lang = "Unknown"

    os.remove(file_path)

    return {
        'title':            comic_md.get("series")[:190] + " - " + comic_md.get("issue"),
        'author':           writers_combined,
        'isbn':             "",
        'publication_date': str(comic_md.get("month")) + "/" + str(comic_md.get("day")) + "/" + str(comic_md.get("year")),
        'language':         book_lang,
        'description':      comic_md.get("description"),
        'publisher':        comic_md.get("publisher"),
        'series':           comic_md.get("series")[:200],
        'index_in_series':  comic_md.get("issue"),
    }

# ^----- COMIC METADATA UPDATING/RETRIEVAL -----^

# v----- UTILS -----v

def count_words_in_epub(epub_file_object):
    """
    Calculates the total word count from an EPUB file object.

    Args:
        epub_file_object: A binary file-like object containing the EPUB data.

    Returns:
        int: The total word count, or 0 if the file cannot be processed.
    """
    try:
        epub_file_object.seek(0)
    except (AttributeError, io.UnsupportedOperation):
        pass

    try:
        book = epub.read_epub(epub_file_object)
        total_words = 0

        # Iterate through all documents in the EPUB
        for item in book.get_items_of_type(ebooklib.ITEM_DOCUMENT):
            # Extract content as HTML
            content = item.get_content()
            
            # Use BeautifulSoup to parse HTML and get plain text
            soup = BeautifulSoup(content, 'html.parser')
            text = soup.get_text()
            
            # Split text into words and add to the total count
            total_words += len(text.split())

        return total_words

    except Exception as e:
        print(f"Error processing file: {e}")
        return 0

def is_django_generated_suffix(file_name):
    # Regex pattern to match Django's random suffix (e.g., '_gd8dsa7d9')
    pattern = r'_[a-zA-Z0-9]{7,}$'
    # base_name = file_name.rsplit('.', 1)[0]  # Remove the file extension
    return bool(re.search(pattern, file_name))

def sanitize_text(text):
    # Remove line breaks and carriage returns
    text = text.replace('\n', ' ').replace('\r', '')
    # Remove extra whitespace
    text = ' '.join(text.split())
    # Optionally, escape quotes if necessary
    # text = text.replace('"', '\\"').replace("'", "\\'")
    return text

def default_metadata():
    """All the relevant keys, defaulting to 'Unknown' (or empty)."""
    return {
        'title':            'Unknown',
        'author':           'Unknown',
        'isbn':             'Unknown',
        'publication_date': 'Unknown',
        'language':         'Unknown',
        'description':      '',
        # 'genre':            'Unknown',
        'publisher':        'Unknown',
        'series':           'Unknown',
        'index_in_series':  0,
        'total_word_count': 0,
    }

def prioritize(book):
    """
    Prioritize Google Books api results by ratings or ratingsCount, first result is often "low quality" 
    eg, someone selling low quality public domain ebook copy, unrelated Fan Fic/Sequels, etc.
    Args:
        book (JSON book info): book information to use in prioritizing a collection
    Returns:
        priority score: Having a lot of ratings is twice as important as having a high rating, having neither is 0 (lowest possible)
    """
    volume_info = book.get('volumeInfo', {})
    # Default values for missing keys, 0
    average_rating = volume_info.get('averageRating', 0)
    ratings_count = volume_info.get('ratingsCount', 0)
    # Having a lot of ratings is twice as important as having a high rating, having neither is 0 (lowest possible)
    # Assumptions:
    #   - The  "correct" book is *most commonly* going to be the most commonly known, and thus have the most reviews
    #   - The "correct" book is *more likely* to have high user reviews (compared to knock offs/copycats/plagerism, etc.)
    return (ratings_count * 2, average_rating)

def sanitize_isbn(isbn):
    """
    Remove spaces and dashes from the ISBN.

    Args:
        isbn (str): ISBN to sanitize.

    Returns:
        str: ISBN without spaces or dashes.
    """
    # print(f'Sanatizing ISBN: {isbn}')
    return ''.join([char for char in isbn.replace("-", "").replace(" ", "") if char.isdigit()])

def validate_isbn_10(isbn):
    """
    Validate an ISBN-10 number.

    Args: isbn (str): The ISBN-10 number as a string.

    Returns: bool: True if the ISBN is valid, False otherwise.
    """
    isbn = isbn.upper()
    if len(isbn) != 10:
        return False

    total = 0
    for i in range(9):
        if not isbn[i].isdigit():
            return False
        digit = int(isbn[i])
        total += digit * (10 - i)

    # Handle the last character, which can be a digit or 'X'
    last_char = isbn[9]
    if last_char == 'X':
        digit = 10
    elif last_char.isdigit():
        digit = int(last_char)
    else:
        return False
    total += digit

    # ISBN-10 is valid if the total modulo 11 is zero
    is_valid = total % 11 == 0
    return is_valid

def validate_isbn_13(isbn):
    """
    Validate a 13-digit ISBN number.

    Args: isbn (str): The ISBN-13 number as a string.

    Returns: bool: True if the ISBN is valid, False otherwise.
    """
    if len(isbn) != 13 or not isbn.isdigit():
        return False

    total = sum(
        (int(isbn[i]) if i % 2 == 0 else int(isbn[i]) * 3)
        for i in range(12)
    )
    check_digit = (10 - (total % 10)) % 10

    is_valid = check_digit == int(isbn[12])
    return is_valid

def validate_isbn(isbn):
    """
    Validate ISBN number based on length and character types:
    - ISBN-10: 10 characters, all digits except possible 'X' as last character
    - ISBN-13: 13 characters, all digits.

    Args: isbn (str): ISBN to validate.

    Returns: bool: True if valid, False otherwise.
    """

    # print(f'Validating ISBN: "{isbn}"')
    isbn = sanitize_isbn(isbn)

    if len(isbn) == 10:
        # print('Doing ISBN-10 check digit check')
        is_valid = validate_isbn_10(isbn)
        # print(f'ISBN-10: {isbn} validity is {is_valid}')
        return is_valid
    elif len(isbn) == 13 and isbn.isdigit():
        # print('Doing ISBN-13 check digit check')
        is_valid = validate_isbn_13(isbn)
        # print(f'ISBN-13: {isbn} validity is {is_valid}')
        return is_valid
    else:
        print("Not a 10 or 13 digit number")
    return False

# Tolerance for the stale-beacon guard: a beacon whose client timestamp is
# this far behind the stored one is treated as an out-of-order duplicate and
# skipped. Covers network reordering and modest clock skew between devices.
STALE_BEACON_TOLERANCE_SECONDS = 15

# Values clients send when a medium isn't present on the current page.
_INVALID_LOCATION_VALUES = {'', 'null', 'none', 'nan'}


def _parse_client_timestamp(value):
    """
    Parse a client-reported ISO-8601 timestamp into an aware UTC datetime.
    Accepts 'Z'-suffixed, offset-suffixed, and naive strings (naive = UTC).
    Returns None when the value is missing or unparseable.
    """
    if not value:
        return None
    if isinstance(value, datetime.datetime):
        dt = value
    else:
        text = str(value).strip()
        if not text:
            return None
        if text.endswith(('Z', 'z')):
            text = text[:-1] + '+00:00'
        try:
            dt = date_parser.parse(text)
        except (ValueError, OverflowError, TypeError):
            return None
    if dt.tzinfo is None:
        dt = timezone.make_aware(dt, datetime.timezone.utc)
    return dt.astimezone(datetime.timezone.utc)


def _parse_audio_location(value):
    """Audio position in seconds; 0/blank means 'no audio on this device'."""
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return None
    if not isfinite(seconds) or seconds <= 0:
        return None
    return seconds


def _parse_text_location(value):
    """CFI string; blank/null sent by pages without an epub."""
    if value is None:
        return None
    text = str(value).strip()
    if text.lower() in _INVALID_LOCATION_VALUES:
        return None
    return text[:255]


def _parse_comic_location(value):
    """Page number; 0 means 'no comic on this device'."""
    try:
        page = int(float(value))
    except (TypeError, ValueError):
        return None
    return page if page > 0 else None


def _parse_progress_percentage(value):
    try:
        percent = float(value)
    except (TypeError, ValueError):
        return None
    if not isfinite(percent):
        return None
    return max(0, min(100, int(percent)))


def _parse_time_remaining(value):
    try:
        seconds = int(float(value))
    except (TypeError, ValueError):
        return None
    if not isfinite(seconds):
        return None
    return seconds


def update_or_create_last_read_bookmark(data):
    """
    Takes data from most recent position of current book being read, and either creates a bookmark at the last read position
    if reading for the first time, or updates the existing mark.
    Args:
        data: Dict containing all relevant information for bookmark
    Returns:
        True if successfully updated/created, False otherwise

    Concurrency and safety notes:
      - The whole read-modify-write runs in a transaction that locks the
        Book row, so two devices beconing the same book can't both see
        "no row" and create duplicates. A final dedupe sweep is a
        backstop for backends without row locks (e.g. SQLite in tests).
      - A beacon whose client timestamp (last_read_at) is older than the
        stored one, beyond a small skew tolerance, is skipped so an
        out-of-order beacon can't overwrite a newer position.
      - Each field is validated independently and only valid, present
        fields are written: a text-only reader no longer wipes the stored
        audio position, and 0/'null'/NaN values are ignored instead of
        corrupting or aborting the save.
    """
    try:
        book = data['book']
        user = data['user']
        if book is None or user is None:
            return False

        incoming_ts = _parse_client_timestamp(data.get('last_read_at'))

        # Validate fields up front; invalid ones are simply not applied.
        updates = {}
        text_loc = _parse_text_location(data.get('text_location'))
        if text_loc is not None:
            updates['text_location'] = text_loc
        audio_loc = _parse_audio_location(data.get('audio_location'))
        if audio_loc is not None:
            updates['audio_location'] = audio_loc
        comic_loc = _parse_comic_location(data.get('comic_location'))
        if comic_loc is not None:
            updates['comic_location'] = comic_loc
        progress = _parse_progress_percentage(data.get('progress_percentage'))
        if progress is not None:
            updates['progress_percentage'] = progress
        time_rem = _parse_time_remaining(data.get('time_remaining'))
        if time_rem is not None:
            updates['time_remaining'] = time_rem
        if incoming_ts is not None:
            updates['last_reported_at'] = incoming_ts

        # Retry on transient lock contention: a progress beacon that loses
        # a lock race should retry rather than 500 and drop the update.
        # Backends without row-lock waits (SQLite) can also fail a write
        # instantly when two writers deadlock on lock upgrades; the winner
        # commits in milliseconds, so exponential backoff lands the retry
        # after it.
        for _attempt in range(5):
            try:
                with transaction.atomic():
                    # Serialize last-read writes for this book across devices/users.
                    models.Book.objects.select_for_update().filter(pk=book.pk).first()

                    existing_last_read_bookmark = models.TitleLocation.objects.filter(
                        user_id=user.id, book=book, bookmark_type="last_read_position"
                    )

                    # Stale-beacon guard: skip out-of-order beacons.
                    if existing_last_read_bookmark.exists():
                        latest = existing_last_read_bookmark.order_by(
                            '-last_reported_at', '-last_read_at').first()
                        if (latest.last_reported_at is not None
                                and incoming_ts is not None
                                and latest.last_reported_at > incoming_ts
                                + datetime.timedelta(seconds=STALE_BEACON_TOLERANCE_SECONDS)):
                            print(f"Skipped stale progress beacon for book {book.pk}: "
                                  f"stored {latest.last_reported_at} is newer than "
                                  f"reported {incoming_ts}")
                            return True

                    old_last_read_bookmark = existing_last_read_bookmark.first()
                    if old_last_read_bookmark is not None:
                        for field, value in updates.items():
                            setattr(old_last_read_bookmark, field, value)
                        old_last_read_bookmark.save()
                        created_pk = old_last_read_bookmark.pk
                    else:
                        # Nothing valid to store yet (e.g. all fields were 0/null).
                        if not updates:
                            return True
                        # Don't create a row from a beacon that carries no actual
                        # position: at least one location, or real progress, is
                        # required (time_remaining alone is not a position).
                        has_location = any(k in updates for k in
                                           ('text_location', 'audio_location',
                                            'comic_location'))
                        if not has_location and updates.get('progress_percentage', 0) <= 0:
                            return True
                        new_last_read_bookmark = models.TitleLocation(
                            audio_location=updates.get('audio_location'),
                            text_location=updates.get('text_location'),
                            comic_location=updates.get('comic_location', 0),
                            user=user,
                            book=book,
                            bookmark_type='last_read_position',
                            progress_percentage=updates.get('progress_percentage', 0),
                            time_remaining=updates.get('time_remaining', -1),
                            last_reported_at=updates.get('last_reported_at'),
                        )
                        new_last_read_bookmark.save()
                        created_pk = new_last_read_bookmark.pk

                    # Backstop dedupe: if a concurrent create slipped past the lock
                    # (backends without FOR UPDATE support), collapse to one row,
                    # keeping the most recent.
                    duplicates = models.TitleLocation.objects.filter(
                        user_id=user.id, book=book,
                        bookmark_type='last_read_position'
                    ).exclude(pk=created_pk)
                    if duplicates.exists():
                        keeper = existing_last_read_bookmark.order_by(
                            '-last_reported_at', '-last_read_at').first()
                        duplicates.exclude(pk=keeper.pk).delete()

                return True
            except OperationalError as e:
                if _attempt >= 4:
                    raise
                print(f"Progress save retry after lock contention "
                      f"({_attempt + 1}/4): {e}")
                time.sleep(min(0.8, 0.1 * (2 ** _attempt)))
    except Exception as e:
        print("Error updating or creating bookmark: ", e)
        return False

def convert_last_read_at_to_hours(books):
    for book in books:
        if book.last_read_hours_ago:
            book.last_read_hours_ago = book.last_read_hours_ago.total_seconds() * -1
            if book.last_read_hours_ago < 3600:
                # need a non falsey value for the template to render correctly
                book.last_read_hours_ago = -1
            else:
                book.last_read_hours_ago = floor(
                    int(book.last_read_hours_ago) / 3600)

def delete_book(bookId):
    try:
        book_to_delete = models.Book.objects.filter(bookId=bookId)
        for book in book_to_delete:
            print(f'Deleting {book.title}')
            book.delete()
        if len(models.Book.objects.filter(bookId=bookId)) == 0:
            return True
        else:
            return False
    except Exception as e:
        print(e)
        return False
# ^----- UTILS -----^

# v----- UPLOAD PROCCESSING -----v
def upload_and_save_book(job_id, book_filepath, old_file_root):
    """
    Upload file and save new book object:
    Args:
        book_file (epub, m4b/audio, zip): new book to be added
    Returns:
    """
    job = forced_alignment_worker.job_started(job_id)

    with open(book_filepath, 'rb') as f:
       data = f.read()
    #Wrap it in a BytesIO so it's still “open” and seekable
    buffer = io.BytesIO(data)
    buffer.seek(0)
    #Return a Django File object pointing at that buffer
    new_name = os.path.basename(book_filepath)
    book_file = File(buffer, name=new_name)

    book_filename, ext = os.path.splitext(book_file.name.lower())
    print("Starting upload of: ", book_filename)
    medium_map = {'.epub': 'ebook', '.m4b': 'audiobook', '.cbz': 'comic', '.cbr': 'comic'}
    file_medium = medium_map.get(ext)
    print("File medium: ", file_medium)
    word_count = 0
    
    if not file_medium:
        print("Unknown medium; JSON or VTT? ", slugify(os.path.basename(book_filename)))
        library = models.Book.objects.all()
        for book in library:
            path = ""
            if book.medium in ('ebook', 'both'):
                path, _ = os.path.splitext(os.path.basename(book.text_filefield.name.lower()))
            else:
                path, _ = os.path.splitext(os.path.basename(book.audio_filefield.name.lower()))
            # print("PATH: ", path, "FILE: ", f"{slugify(os.path.basename(book_filename))}")
            if os.path.basename(path) == f"{slugify(os.path.basename(book_filename))}":
                print("Found Title Match for ")
                if book.medium in ('ebook', 'both'):
                    source_name = book.text_filefield.name
                else:
                    source_name = book.audio_filefield.name
                base, _ = os.path.splitext(source_name)
                new_filename = f"{base}{ext}"
                print("saving w/ new name ", new_filename)
                # 2) save it to the new location
                default_storage.save(new_filename, book_file)
                # print("Delete old one")
                # 3) delete the old one
                os.remove(book_filepath)
                job.status = 'completed'
                job.result = 'vtt and/or json file imported'
                job.save()
                return
        job.status = 'Failed'
        job.result = 'No compatible files found for conversion'
        job.save()
        return
    else:
        print("Checking for file metadata")
        try:
            if file_medium == 'ebook':
                extracted = extract_epub_metadata(book_file)
                word_count = count_words_in_epub(book_file)
            elif file_medium == 'audiobook':
                extracted = extract_audio_metadata(book_file)
                if extracted == None:
                    return
            elif file_medium == 'comic':
                # extracted = {'title': re.sub(r'[^A-Za-z0-9]+', ' ', book_filename).title().strip(), }
                extracted = obtain_comic_metadata(book_filepath)
            else:
                extracted = {}
        except Exception as e:
            print(f"Metadata extraction failed for {file_medium}: {e}")
            extracted = {}

    metadata = {**default_metadata(), **extracted}
    metadata['medium'] = file_medium or 'unknown'
    metadata['new_book_id'] = 0
    metadata['filepath'] = old_file_root
    # print(metadata)
    print("File Medium: " + file_medium)
    if file_medium == 'ebook' or file_medium == 'both':
        metadata['total_word_count'] = word_count
        print("Attempting to update ebook meatadata online...")
        try:
            metadata = fix_missing_ebook_metadata(metadata, book_file)
        except Exception as e:
            print("Exception while updating metadata:", e)

    author = slugify(metadata["author"][:75])
    title = slugify(metadata["title"][:75])
    filename = f"{title}{ext}"
    print(author, " - ", title, " - ", filename)

    rel_path = os.path.join(author, title, filename)
    default_storage.save(rel_path, book_file)

    metadata['filepath'] = rel_path
    # 5) Enqueue alignment or save
    if settings.USE_ALIGN == "True":
        forced_alignment_worker.add_job_to_queue('alignment.forced_alignment_worker.attempt_merge', (metadata, models.Book.objects, default_storage, Max,))
    else:
        save_as_new_title(metadata)

    # Placing this here to ensure comics are not deleted before metadata is extracted/ready
    if os.path.exists(book_filepath):
        print("Prepping to delete Converted Copy...")
        try:
            os.remove(book_filepath)
            print("Removed!")
        except Exception as e:
            print('Converted Deletion exception occurred: ', e)
        
    job.status = 'completed'
    job.result = 'File uploaded'
    job.save()
    return rel_path

def restore_lbrr(job_id, lbrr_file_path):
    job = forced_alignment_worker.job_started(job_id)
    job.result = ""
    try:
        with open(lbrr_file_path, 'rb') as lbrr:
            # print("Restoring from lbrr archive!")
            try:
                zf = zipfile.ZipFile(lbrr)
            except Exception as e:
                print('An exception occurred: ', str(e))
                job.result = 'An exception occurred: ' + str(e) 
                job.status = 'failed'
                job.save()
                return False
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
                job.result = job.result + book.title
                book.save()

        os.remove(lbrr_file_path)

    except Exception as e:
        print('An exception occurred: ' + str(e) )
        job.result = 'An exception occurred'
        job.status = 'failed'
        job.save()
        return False

    print(f"Imported {len(entries)} book(s) successfully!")
    job.status = 'completed'
    job.save()
    return True

def should_skip_vtt(audiobook_path: str) -> bool:
    """Return True if a VTT file already exists for the audiobook."""
    vtt_path = forced_alignment_worker.get_vtt_path(audiobook_path)
    if os.path.exists(vtt_path):
        print(f"Skipping alignment; VTT already exists: {vtt_path}")
        return True
    return False

def attempt_merge_pair(job_id, book_a_id: int, book_b_id: int) -> None:
    """
    Specific matching: compare exactly two Book instances.
    """
    
    import logging
    logger = logging.getLogger('long_task_logger')
    
    job = forced_alignment_worker.job_started(job_id)
    
    try:
        # Get job record
        # There should only ever be one, nevertheless, grab the "first"
        book_a = models.Book.objects.filter(
            bookId=book_a_id).order_by('id').first()
        book_b = models.Book.objects.filter(
            bookId=book_b_id).order_by('id').first()
        # Medium check
        if book_a.medium == book_b.medium:
            logger.info("Skipping same-medium pair.")
            print("Skipping same-medium pair.")
            return

        if set([book_a.medium, book_b.medium]) != {"ebook", "audiobook"}:
            logger.info(f"Invalid mediums: {book_a.medium}, {book_b.medium}")
            print(f"Invalid mediums: {book_a.medium}, {book_b.medium}")
            return

        diff = forced_alignment_worker.calculate_difference(
            book_a.title, book_b.title,
            book_a.author, book_b.author
        )
        # This is User initiated, lets take their word for it,
        # At some point, I would like to add a "Are you sure" dialog
        # if it exceeds the edit distance max
        # if diff > settings.EDIT_DISTANCE:
        #     print(f"Edit distance {diff} exceeds tolerance.")
        #     return

        # Assign paths
        ebook, audiobook = (
            (book_a, book_b)
            if book_a.medium == 'ebook' else
            (book_b, book_a)
        )
        ebook_path = default_storage.path(ebook.text_filefield.name)
        audiobook_path = default_storage.path(audiobook.audio_filefield.name)

        if not (os.path.isfile(ebook_path) and os.path.isfile(audiobook_path)):
            return
        #print("valid text + audio")
        logger.info("valid text + audio")
        # Skip if VTT already generated
        if not should_skip_vtt(audiobook_path):
            print('Making CFIs...')
            logger.info('Making CFIs...')
            cfis = ForcedAlignment.build_all_cfis(ebook_path)
            print('Making VTT...')
            logger.info('Making VTT...')
            score, vtt_text, json_text = ForcedAlignment.gen_VTT_by_CFIs(
                audiobook_path, cfis)
            print(f"Alignment confidence: {score}")
            logger.info(f"Alignment confidence: {score}")
            if score >= ForcedAlignment.confidence_match_threshold:
                base = default_storage.path(audiobook.audio_filefield.name)
                ForcedAlignment.write_string_to_file(vtt_text, forced_alignment_worker.get_vtt_path(base))
                ForcedAlignment.write_string_to_file(json_text, forced_alignment_worker.get_json_path(base))
                print('VTT + JSON Complete...')
                logger.info('VTT + JSON Complete...')
                if (job.human_reference_note and job.human_reference_note != None):
                    job.human_reference_note = job.human_reference_note + ' => Alignment json/vtt generated'
                else: # This case *should* never happen 
                    job.human_reference_note = 'Alignment json/vtt generated'
            else:
                print(f"Confidence: {score} < {ForcedAlignment.confidence_match_threshold}, no match found for {ebook.bookId} ↔ {audiobook.bookId}!")
                logger.info(f"Confidence: {score} < {ForcedAlignment.confidence_match_threshold}, no match found for {ebook.bookId} ↔ {audiobook.bookId}!")
                job.status = 'failed'
                job.result = f"Confidence: {score} < {ForcedAlignment.confidence_match_threshold}, no match found!"
                job.save()
                return
        else:
            if (job.human_reference_note and job.human_reference_note != None):
                job.human_reference_note = job.human_reference_note + "Extant alignment vtt/json detected"
            else: # This case *should* never happen 
                job.human_reference_note = "Extant alignment vtt/json detected"
        metadata_dict = {}
        audiobook_meta = audiobook._meta
        for field in audiobook_meta.concrete_fields:
            val = getattr(audiobook, field.name)
            if isinstance(field, FileField):
                # for FileFields, return the filename
                if val and getattr(val, "name", ""):
                    metadata_dict.setdefault("filepath", val.name)
                print(val.name)
                logger.info(val.name)
            else:
                metadata_dict[field.name] = val
        metadata_dict['medium'] = audiobook.medium
        print(metadata_dict)
        logger.info("Metadata: ", metadata_dict)
        job.progress = 90
        forced_alignment_worker.link_books(metadata_dict, ebook.bookId)
        # Mark complete
        job.status = 'completed'
        job.progress = 100
        job.result = f"Successfully aligned & linked: {ebook.bookId} ↔ {audiobook.bookId}"
        job.save()
        print(f"Successfully aligned & linked: {ebook.bookId} ↔ {audiobook.bookId}")
        logger.info(f"Successfully aligned & linked: {ebook.bookId} ↔ {audiobook.bookId}")
    except Exception as e:
        job.status = 'Failed'
        job.error = str(e)
        # job.result = traceback.format_exc() # Save the stack trace for debugging
        job.save()
        logger.info('An exception occurred: '+str(e))
        print('An exception occurred: '+str(e))

def save_as_new_title(metadata):
    new_book = Book(
        bookId=get_book_id(None),
        title="",
        author="",
        isbn='',
        publication_date='1',
        language='',
        description='',
        publisher='',
        series='',
        index_in_series=0,
    )
    # print(metadata.get("index_in_series"))
    if metadata.get("index_in_series") == "Unknown":
        metadata["index_in_series"] = 0

    new_book.title = metadata.get("title",     new_book.title)
    # print("title set")
    new_book.author = metadata.get("author",   new_book.author)
    # print("Author set")
    new_book.isbn = metadata.get("isbn", new_book.isbn)
    # print("ISBN set")
    new_book.publication_date = metadata.get(
        "publication_date", new_book.publication_date)
    # print("Pub Date set")
    new_book.language = metadata.get("language", new_book.language)
    # print("Lang set")
    new_book.description = metadata.get("description", new_book.description)
    new_book.publisher = metadata.get("publisher", new_book.publisher)
    new_book.series = metadata.get("series", new_book.series)
    new_book.index_in_series = int(metadata.get("index_in_series", new_book.index_in_series) or 0)
    new_book.total_word_count = int(metadata.get("total_word_count", new_book.total_word_count) or 0)
    
    if metadata.get("medium") == "ebook":
        new_book.text_filefield = metadata['filepath']
    elif metadata.get("medium") == "audiobook":
        new_book.audio_filefield = metadata['filepath']
    elif metadata.get("medium") == "comic":
        new_book.comic_filefield = metadata['filepath']
    # print("updated metadata.. saving...")
    new_book.save()
    return

def get_book_id(saved_book: Book) -> int:
    """
    Returns a ID number unique to Libarr instance
    - Implementation looks for exact matches
    Args:
        saved_book : book object with metadata contining a valid title and author
    Returns:
        int ID that is one higher than any previous ID if media doesn't already have an ID in another format, else returns format of ID 
    """
    """
    Look for an exact (diff == 0) title/author match in the opposite medium.
    If found, unlink any previous pairing and link to this bookId.
    Otherwise, return a new bookId (max + 1).
    """
    if saved_book is not None:

        title_to_match = saved_book.title.strip()
        author_to_match = (saved_book.author or "").strip()

        # Search candidates (exclude the “null” placeholder bookId=1)
        for candidate in Book.objects.exclude(bookId=1):
            # 1) Skip same-medium books
            if candidate.medium == saved_book.medium:
                continue

            # 2) Compute diff
            diff = float(forced_alignment_worker.calculate_difference(
                title_to_match, candidate.title,
                author_to_match, candidate.author or ""
            ))
            if diff != 0:
                continue

            # 3) Exact match: handle any existing link, then link new one
            if candidate.medium == "both":
                forced_alignment_worker.unlink_book(
                    candidate.bookId,
                    Book.objects,
                    Max
                )

            forced_alignment_worker.link_books(
                saved_book, candidate.bookId, Book.objects)
            return candidate.bookId

    # No exact match → generate next ID
    max_id = Book.objects.aggregate(max_id=Max('bookId'))[
        'max_id'] or 1  # ??? 0?
    next_id = max_id + 1

    # Clean up any orphaned files before returning the new slot
    book_id_prep_cleaup(next_id)
    return next_id

def book_id_prep_cleaup(bookId):
    """
    Cleans up erroneous leftover files from previous failed uploads/deletions and/or user error.
    Args:
        bookId (int): The bookId for which to clean up cached files.
    """
    # Cleanup prior cover images?
    locations_filepath = default_storage.path(
        f'locations/{bookId}_locations.json')
    if os.path.isfile(locations_filepath):
        os.remove(locations_filepath)

    # To check for these, we will need to either include the bookId in the filename, or pass in other information to identify the book
    # json_chap_file = self.audio_filefield.path.split('.')[0] + '.json'
    # if os.path.isfile(json_chap_file):
    #     os.remove(json_chap_file)
    # vtt_file = self.audio_filefield.path.split('.')[0] + '.vtt'
    # if os.path.isfile(vtt_file):
    #     os.remove(vtt_file)
    # emissions_file = self.audio_filefield.path.split('.')[0] + '_emissions.cache'
    # if os.path.isfile(emissions_file):
    #     os.remove(emissions_file)
    # waveform_file = self.audio_filefield.path.split('.')[0] + '_waveformsize.cache'
    # if os.path.isfile(waveform_file):
    #     os.remove(waveform_file)
# ^----- UPLOAD PROCCESSING -----^

# v----- COVER IMAGES -----v
def fetch_cover_data(bookId):
    """
    Try reading local cover files or extracting from EPUB/MP4.
    If none found, return None (caller can decide to hit Google API).
    Returns: (bytes, mime_type) or (None, None)
    """

    book = Book.objects.filter(bookId=bookId).first()
    if not book:
        return None, None

    for ext, mime in [("jpeg", "image/jpeg"), ("webp", "image/webp")]:
        rel = os.path.basename(book._cover_rel_path)
        if default_storage.exists(rel):
            data = default_storage.open(rel, "rb").read()
            return data, mime

    # try EPUB
    if book.medium == "ebook" or book.medium == "both":
        try:
            meta = epub.read_epub(book.text_filefield.path)
            img = extract_cover(meta, bookId)
            if img:
                return img, "image/png"
        except:
            pass

    # try audio
    if book.medium == "audiobook":
        print("Is Audiobook, looking for cover...")
        try:
            audio = MP4(book.audio_filefield.path)
            tags = audio.tags or {}
        except (MutagenError, FileNotFoundError):
            return None, None

        covr = tags.get("covr")
        if not covr:
            return get_online_cover(book), "image/webp"

        # pick the largest image (usually the front cover)
        cover = max(covr, key=lambda c: len(c))

        # determine its native format
        mime = "image/jpeg" if cover.imageformat == MP4Cover.FORMAT_JPEG else "image/png"
        try:
            converted_cover = convert_to_webp_with_imagemagick(cover, 107, 160)
        except Exception as e:
            print('An exception occurred while caching cover...', e)
        if converted_cover is not None:
            return converted_cover, mime
        return bytes(cover), mime
        # try EPUB
    if book.medium == "comic":
        try:
            if book.comic_filefield and book.comic_filefield.path:
                if book.comic_filefield.name.endswith('.cbz'):
                    zf = zipfile.ZipFile(book.comic_filefield.path)
                    all_names = zf.namelist()
                    all_names.sort()
                    # extract into storage
                    for name in all_names:
                        if name.endswith('/') or name.endswith('.xml'):
                            continue
                        if len(zf.read(name)) > 0:
                            img = zf.read(name)
                            converted_cover = convert_to_webp_with_imagemagick(img, 107, 160)
                            return converted_cover, "image/jpeg"
                elif book.comic_filefield.name.endswith('.cbr'):
                    try:
                        rf = rarfile.RarFile(book.comic_filefield.path)
                    except rarfile.BadRarFile:
                        raise ValueError(
                            f"{book.comic_filefield.path!r} is not a valid RAR archive")
                    all_names = rf.namelist()
                    all_names.sort()
                    for name in all_names:
                        if name.endswith('/') or name.endswith('.xml'):
                            continue
                        if len(rf.read(name)) > 0:
                            img = rf.read(name)
                            converted_cover = convert_to_webp_with_imagemagick(img, 107, 160)
                            return converted_cover, "image/jpeg"
        except:
            pass

    # fallback
    return get_online_cover(book), "image/webp"

def extract_cover(book, bookId):
    """
    Returns the raw binary content of the cover image if found,
    otherwise returns None.
    """
    # Method 1: <meta name="cover" content="cover-id" />
    #    This is the standard OPF-based way for some EPUBs.
    cover_meta = book.get_metadata('OPF', 'cover')
    if cover_meta:
        # cover_meta is a list of (tag, attrs) tuples.
        # e.g., [('cover', {'name': 'cover', 'content': 'cover-image'})]
        meta_attrs = cover_meta[0][1]  # Get the dict of attributes
        if 'content' in meta_attrs:
            cover_id = meta_attrs['content']
            maybe_cover_item = book.get_item_with_id(cover_id)
            if maybe_cover_item and maybe_cover_item.media_type.startswith('image'):
                print("Cover found via <meta name='cover'> in the OPF (Method 1).")
                try:
                    converted_cover = convert_to_webp_with_imagemagick(maybe_cover_item.content, 107, 160)
                except Exception as e:
                    print('An exception occurred while caching cover...', e)
                if converted_cover is not None:
                    return converted_cover

    # Method 2: Look for an item with ID="cover" in the manifest (some EPUBs do this).
    cover_item = book.get_item_with_id('cover')
    if cover_item and cover_item.media_type.startswith('image'):
        try:
            converted_cover = convert_to_webp_with_imagemagick(cover_item.content, 107, 160)
        except:
            print('An exception occurred while caching cover...')
        if converted_cover is not None:
            return converted_cover

    # Method 3: Look for any image file that has 'cover' in its filename
    #    (covers named 'cover.jpg', 'cover.png', etc.).
    for item in book.get_items():
        if item.media_type.startswith('image'):
            filename_lower = item.file_name.lower()
            # Check if the filename has 'cover' and a valid image extension
            if 'cover' in filename_lower:
                try:
                    converted_cover = convert_to_webp_with_imagemagick(item.content, 107, 160)
                except:
                    print('An exception occurred while caching cover...')
                if converted_cover is not None:
                    return converted_cover

    # Method 4: Parse cover.xhtml to see if it references an image
    #    Some EPUBs define a dedicated XHTML page named 'cover.xhtml'.
    cover_html_items = [
        i for i in book.get_items()
        if i.file_name.endswith(('cover.xhtml', 'cover.html')) and i.media_type == 'application/xhtml+xml'
    ]
    if cover_html_items:
        for html_item in cover_html_items:
            soup = BeautifulSoup(html_item.content, 'html.parser')
            img_tag = soup.find('img')
            if img_tag and 'src' in img_tag.attrs:
                # The src might be relative (e.g. "../images/cover.jpeg"), find the right item by matching the end of the path/relative path
                img_src = img_tag['src'].strip()
                # Normalize and try to find it in the manifest items
                img_src_basename = img_src.split('/')[-1]
                for item in book.get_items():
                    # Compare with or without path
                    if item.file_name.endswith(img_src_basename) and item.media_type.startswith('image'):
                        try:
                            converted_cover = convert_to_webp_with_imagemagick(item.content, 107, 160)
                        except:
                            print('An exception occurred while caching cover...')
                        if converted_cover is not None:
                            return converted_cover

    # If all methods fail, return None
    print("No cover image found.")
    return None

def get_cover_options(bookId):
    saved_book = models.Book.objects.filter(bookId=bookId).order_by('id').first()

    isbn = saved_book.isbn
    title = saved_book.title
    author = saved_book.author
    data = {}

    # Try with ISBN, most "certain"
    if validate_isbn(isbn):
        print(f'ISBN: {isbn} validated, looking for cover...')
        query = f'isbn:{sanitize_isbn(isbn)}'
        data = google_books_api_query(query)
        # print(JsonResponse(data))
        if 'items' in data and data['items']:
            # print('Sorting...')
            # Sort items by prioritize function (descending order)
            sorted_books = sorted(data['items'], key=prioritize, reverse=True)
            # print("Returning: ", len(sorted_books), " cover options...")
            cover_urls = {'images': []}
            sorted_books[0].get('volumeInfo', {})
            for title in sorted_books:
                title_info = title.get('volumeInfo', {})
                if 'imageLinks' in title_info:
                    # Use the highest resolution image available
                    image_url = title_info['imageLinks'].get('extraLarge') or \
                        title_info['imageLinks'].get('large') or \
                        title_info['imageLinks'].get('medium') or \
                        title_info['imageLinks'].get('thumbnail')
                    if image_url:
                        cover_urls['images'].append(image_url)
            if len(cover_urls) > 0:
                return JsonResponse(cover_urls)

    #  Try with Title + Author
    print("Looking with title for cover...")
    query = f'intitle:{title}+inauthor:{author}'
    data = google_books_api_query(query)
    # print(data)

    #  Trying with Title w/o anything after ',' + Author
    if (data.get('totalItems') and data.get('totalItems') <= 0):
        print("try modified title + Author")
        query = f'intitle:{title.split(',')[0]}+inauthor:{author}'
        data = google_books_api_query(query)

    #  Trying with Title w/o anything after ',' NO AUTHOR
    if (data.get('totalItems') and data.get('totalItems') <= 0):
        print("try modified title NO AUTHOR")
        query = f'intitle:{title.split(',')[0]}'
        data = google_books_api_query(query)

    if 'items' in data and data['items']:
        # print('Sorting...')
        # Sort items by prioritize function (descending order)
        sorted_books = sorted(data['items'], key=prioritize, reverse=True)
        # print("Returning: ", len(sorted_books), " cover options...")
        cover_urls = {'images': []}
        sorted_books[0].get('volumeInfo', {})
        for title in sorted_books:
            title_info = title.get('volumeInfo', {})
            if 'imageLinks' in title_info:
                # Use the highest resolution image available
                image_url = title_info['imageLinks'].get('extraLarge') or \
                    title_info['imageLinks'].get('large') or \
                    title_info['imageLinks'].get('medium') or \
                    title_info['imageLinks'].get('thumbnail')
                if image_url:
                    cover_urls['images'].append(image_url)
        if len(cover_urls) > 0:
            return JsonResponse(cover_urls)
    return JsonResponse({'images': []})

def get_online_cover(saved_book):
    """
    Search Google Books API for cover image
    TODO: Add API key?
    Args: saved_book (libarr book model): book information to used in searching for cover
    Returns: cover (Http Response): Cover image, or 404 if none found, or 500 server error on exception
    """
    # print("looking for cover online...")
    with open(f'{settings.STATICFILES_DIRS[0]}/placeholder.png', 'rb') as file:
        try:
            isbn = saved_book.isbn
            title = saved_book.title
            author = saved_book.author

            if validate_isbn(isbn):
                # print(f'ISBN: {isbn} validated, looking for cover...')
                query = f'isbn:{sanitize_isbn(isbn)}'
                data = google_books_api_query(query)
                isbn_cover_response = select_best_cover(data)

                if isbn_cover_response:
                    # print(f'Found cover based on ISBN: {isbn}, returning...')
                    return isbn_cover_response
                '''
                else:
                    # Open Library
                    cover_url = f'https://covers.openlibrary.org/b/ISBN/{isbn}-L.jpg"
                    image_response = requests.get(cover_url)
                    if image_response.status_code == 200:
                        response = HttpResponse(image_response.content, content_type='image/jpeg')
                        response['Content-Disposition'] = 'inline; filename="cover.jpg"'
                        print('OPEN LIBRARY')
                        return response
                    else:
                        print("No ISBN  cover match,")
                '''
            print("Looking with title for cover...")
            query = f'intitle:{title}+inauthor:{author}'
            data = google_books_api_query(query)
            title_cover_response = select_best_cover(data)
            if title_cover_response:
                # print("Found cover based on title, returning cover...")
                return title_cover_response
        except Exception as e:
            print("Error fetching cover from Google Books API:", e)
    return None

def select_best_cover(data):
    """
    Sorts list of potential covers based on prioritize function, returns "top" result
    Args:
        data (List of 'items' containing JSON book info): potential book matches for cover
    Returns:
        cover/None: Returns cover if  good match found, else, returns None
    """
    if 'items' in data and data['items']:
        # Sort items by prioritize function (descending order)
        sorted_books = sorted(data['items'], key=prioritize, reverse=True)
        # print("Selecting best availible cover from: ", len(sorted_books), " options...")

        # Pick the best match
        best_book_info = sorted_books[0].get('volumeInfo', {})
        if 'imageLinks' in best_book_info:
            # Use the highest resolution image available
            image_url = best_book_info['imageLinks'].get('extraLarge') or \
                best_book_info['imageLinks'].get('large') or \
                best_book_info['imageLinks'].get('medium') or \
                best_book_info['imageLinks'].get('thumbnail')
            if image_url:
                image_response = requests.get(image_url)
                if image_response.status_code == 200:
                    try:
                        converted_cover = convert_to_webp_with_imagemagick(
                            image_response.content, 107, 160)
                    except Exception as e:
                        print('An exception occurred while caching cover...', e)
                    if converted_cover is not None:
                        return converted_cover
    return None

def detect_image_type_pillow(binary_content: bytes) -> str | None:
    """
    Returns uppercase format (e.g. "JPEG", "PNG", "GIF"), or None if invalid.
    """
    try:
        with Image.open(io.BytesIO(binary_content)) as img:
            return img.format.lower()  # e.g. "jpeg", "png", ...
    except Exception:
        return None

def convert_to_webp_with_imagemagick(raw_bytes: bytes, target_width: int, target_height: int, quality: int = 80) -> bytes | None:
    """
    Convert raw image bytes into a WebP of exactly target_width x target_height
    (center-cropped or padded with transparency), then return the WebP bytes.
    Returns None on failure.
    """
    geom = f"{target_width}x{target_height}"
    # Build the ImageMagick command:
    cmd = [
        "magick", "-",                  # read from stdin
        "-quality", str(quality),       # WebP quality
        "-resize", f"{geom}^",          # cover resize
        "-gravity", "center",           # center for extent
        "-background", "none",          # transparent pad
        "-alpha", "set",                # ensure alpha channel
        "-extent", geom,                # crop/pad to exact box
        "webp:-"                        # write WebP to stdout
    ]

    # Try ImageMagick v7+ ("magick"), then fallback to v6 ("convert")
    for binary in (cmd, ["convert"] + cmd[1:]):
        try:
            proc = subprocess.Popen(
                binary,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE
            )
        except FileNotFoundError:
            continue  # try the next binary

        out, err = proc.communicate(input=raw_bytes)
        if proc.returncode != 0:
            print(f"{binary[0]} conversion failed:",
                  err.decode(errors="ignore"))
            return None

        return out

    print("ImageMagick not found on PATH.")
    return None

def cache_online_cover_locally(url, bookId):
    try:
        response = requests.get(url, stream=True)
        if response.status_code == 200:
            print('Caching image...')
            # Extract the file name from the URL
            try:
                raw_bytes = response.content
                cache_image_from_binary(raw_bytes, bookId)
            except Exception as e:
                print(f"Could not read response content: {e}")
                return
    except:
        print('Could not cache cover')

def cache_image_from_binary(binary_content: bytes, bookId: str):
    """
    Save raw image bytes to your default storage under "{bookId}-cover.{ext}".
    """
    saved_book = models.Book.objects.filter(bookId=bookId).order_by('id').first()

    print(f"Caching image for bookId {bookId}...")
    try:
        ext = detect_image_type_pillow(binary_content) or "jpeg"
        print(f"Detected image format: {ext}")
        webp_bytes = convert_to_webp_with_imagemagick(binary_content, 107, 160)
        # choose filename + content
        if webp_bytes:
            file_name = f"{saved_book._cover_rel_path}"
            data = webp_bytes
            print("WebP conversion successful, saving as .webp")
        else:
            print("Falling back to original bytes")
            file_name = f"{saved_book._cover_rel_path}"
            data = binary_content
        try:
            # If there's already a file there, delete it so we overwrite cleanly
            if default_storage.exists(saved_book._cover_rel_path):
                default_storage.delete(saved_book._cover_rel_path)
            default_storage.save(saved_book._cover_rel_path, ContentFile(data))
            print(f"Cached image as {file_name}")
        except Exception as e:
            print(f"Could not save WebP image: {e}")
    except Exception as e:
        print("Could not cache image:", e)
# ^----- COVER IMAGES -----^

# v----- USERS/PERMISSIONS -----v
def fetch_user_permitted_books_with_progress(user, search_string=None):
    # permissions
    if user.is_superuser:
        qs = models.Book.objects.all()
    else:
        group = user.groups.first()
        restricted = (
            models.ContentRestrictions.objects
            .filter(group=group)
            .values_list('book', flat=True)
        )
        qs = models.Book.objects.exclude(id__in=restricted)

    # apply search first, guarding against blank/None
    if search_string:
        s = search_string.strip()
        if s:
            qs = qs.filter(
                Q(title__icontains=s)  |
                Q(author__icontains=s) |
                Q(series__icontains=s) |
                Q(description__icontains=s)
            )

    # subqueries for progress & timestamp
    percentage_sq = (
        models.TitleLocation.objects
        .filter(
            book=OuterRef('pk'),
            user=user,
            bookmark_type='last_read_position',
        )
        .values('progress_percentage')[:1]
    )
    last_read_sq = (
        models.TitleLocation.objects
        .filter(
            book=OuterRef('pk'),
            user=user,
            bookmark_type='last_read_position',
        )
        .values('last_read_at')[:1]
    )

    # annotate “progress” and a positive “hours ago”
    now = timezone.now()
    qs = qs.annotate(
        progress_percentage=Coalesce(Subquery(percentage_sq), 0),
        last_read_at=Subquery(last_read_sq),
        last_read_hours_ago=ExpressionWrapper(
            now - F('last_read_at'),
            output_field=DurationField()
        ),
    )

    return qs

def check_user_permissions(user):

    return_user = {
        'can_delete_books': user.has_perm('libarr.delete_book'),
        'can_add_books': user.has_perm('libarr.add_book'),
        'can_change_permission': user.has_perm('auth.change_permission'),
        'is_superuser': user.is_superuser
    }

    return return_user

def get_groups_and_group_permissions():
    groups = Group.objects.all()
    group_dict = {}
    for group in groups:
        permission_list = []
        for permission in group.permissions.all():
            permission_list.append(permission.codename)
        group_dict[group.name] = permission_list

    return group_dict

def create_new_perms_role(perms_data):
    new_group = Group(
        name=perms_data['new_group_name_input']
    )
    new_group.save()
    libarr_book_content_type = ContentType.objects.get_for_model(models.Book)
    auth_content_type = ContentType.objects.get_for_model(Permission)
    # user_content_type = ContentType.objects.get_for_model(User)
    if ('add_content_check' in perms_data):
        add_book_permission = Permission.objects.get(
            codename="add_book", content_type=libarr_book_content_type)
        new_group.permissions.add(add_book_permission)
    if ('remove_content_check' in perms_data):
        delete_book_permission = Permission.objects.get(
            codename="delete_book", content_type=libarr_book_content_type)
        new_group.permissions.add(delete_book_permission)
    if ('manage_perms_check' in perms_data):
        manage_perms_permission = Permission.objects.get(
            codename="change_permission", content_type=auth_content_type)
        new_group.permissions.add(manage_perms_permission)
    # if ('remove_users_check' in perms_data):
    #     remove_user_permission = Permission.objects.get(codename='delete_user', content_type=user_content_type)
    #     new_group.permissions.add(remove_user_permission)
    new_group.save()

def delete_perms_role(perms_data):
    group_to_delete = Group.objects.get(name=perms_data['select-role'])

    users_to_reassign = group_to_delete.user_set.all()
    basic_group = Group.objects.get_or_create(name="Basic Reader")[0]

    for user in users_to_reassign:
        basic_group.user_set.add(user)
    group_to_delete.delete()

def edit_perms_role(perms_data):
    group_to_edit = Group.objects.get(name=perms_data['select-role'])
    group_to_edit.permissions.clear()  # delete all permissions for this group

    can_add_books = 'add_content_check' in perms_data
    can_remove_books = 'remove_content_check' in perms_data
    can_manage_perms = 'manage_perms_check' in perms_data
    # can_remove_user = 'remove_users_check' in perms_data

    libarr_book_content_type = ContentType.objects.get_for_model(models.Book)
    auth_content_type = ContentType.objects.get_for_model(Permission)
    # user_content_type = ContentType.objects.get_for_model(User)

    if can_add_books:
        group_to_edit.permissions.add(Permission.objects.get(
            codename="add_book", content_type=libarr_book_content_type))
    if can_remove_books:
        group_to_edit.permissions.add(Permission.objects.get(
            codename="delete_book", content_type=libarr_book_content_type))
    if can_manage_perms:
        group_to_edit.permissions.add(Permission.objects.get(
            codename="change_permission", content_type=auth_content_type))
    # if can_remove_user:
    #     group_to_edit.permissions.add(Permission.objects.get(codename="delete_user", content_type=user_content_type))

    group_to_edit.save()

def get_users_and_groups():
    users_with_group = User.objects.all().annotate(
        group_name=Subquery(
            Group.objects.filter(user__id=OuterRef('pk')).values('name')[:1]
        )
    ).filter(is_superuser=0)

    return users_with_group

def edit_user_roles(perms_data):
    users_with_group = get_users_and_groups()

    err_message = None
    for user in users_with_group:
        element_name = f'{user.username}-select-role'
        if element_name in perms_data and perms_data[element_name] != user.group_name:
            try:
                new_group = Group.objects.get(name=perms_data[element_name])
                user.groups.clear()
                new_group.user_set.add(user)
                new_group.save()
                user.save()
            except Group.DoesNotExist as e:
                err_message = "At least one of the assigned roles does not exist."

    if err_message:
        return err_message

def can_access_jobs_page(user):
    return user.has_perm('libarr.add_book') or user.has_perm('libarr.delete_book') or user.is_superuser

def can_access_permissions_page(user):
    return user.has_perm('auth.change_permission') or user.is_superuser

def delete_user(user, perms_data):
    if not user.is_superuser:
        return "You do not have permissions to delete users."
    try:
        deleted = models.User.objects.get(
            username=perms_data['delete-user-button']).delete()[0]
        if not deleted:
            return "An error occurred while deleting that user."
    except Exception as e:
        return f"An error occurred while deleting that user: {e}"

def can_access_book(user, book_id):
    if user.is_superuser:
        return True
    users_group = user.groups.all()[0]
    groups_restrictions = models.ContentRestrictions.objects.filter(
        group=users_group).values("book")
    # not book.bookId, but book.id
    restricted_book_ids = [restriction["book"]
                           for restriction in groups_restrictions]
    possible_restricted_books = models.Book.objects.filter(bookId=book_id)

    for book in possible_restricted_books:
        if book.id in restricted_book_ids:
            return False

    return True
# ^----- USERS/PERMISSIONS -----^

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
