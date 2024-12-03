from django.core.files.storage import default_storage
from ebooklib import epub
from wispar import models
from django.db.models import Max

def upload_and_save_book(book_file):

    book_medium = ''
    if book_file.name.endswith('.epub'):
        book_medium = 'Ebook'
    else:
        book_medium = 'Audiobook'

    new_book = models.Book(
        bookId = '1',
        title = "",
        author = "",
        medium = book_medium,
        isbn = '',
        publication_date = '1',
        language = '',
        filefield = book_file,
    )

    new_book.save()
    saved_book = models.Book.objects.get(bookId='1')
    book_meta = epub.read_epub(default_storage.path(saved_book.filefield.name))

    metadata = {
        'title': book_meta.get_metadata('DC', 'title')[0][0] if book_meta.get_metadata('DC', 'title') else "Unknown",
        'author': book_meta.get_metadata('DC', 'creator')[0][0] if book_meta.get_metadata('DC', 'creator') else "Unknown",
        'language': book_meta.get_metadata('DC', 'language')[0][0] if book_meta.get_metadata('DC', 'language') else "Unknown",
        'identifier': book_meta.get_metadata('DC', 'identifier')[0][0] if book_meta.get_metadata('DC', 'identifier') else "Unknown",
    }
    
    saved_book.bookId = get_book_id()
    saved_book.title = metadata['title']
    saved_book.author = metadata['author']
    saved_book.language = metadata['language']
    saved_book.save()


def get_book_id():
    highest_bookid = models.Book.objects.aggregate(Max('bookId'))['bookId__max']
    return highest_bookid + 1

def delete_book(bookId, format='Ebook'):
    try:
        book_to_delete = models.Book.objects.filter(bookId=bookId, medium=format)

        deletion_response = ()
        for book in book_to_delete:
            deletion_response = book.delete()
        # the response from django will be a tuple, where the first element is the number of books deleted, the second is a dictionary containing information about the deleted books
        return deletion_response[0] == 1
        
    except Exception as e:
        return False

# Updates the user's theme
def update_theme(theme, user):
    try:
        pass
        # user.theme = theme;
        # user.save()
        
    except Exception as e:
        return False