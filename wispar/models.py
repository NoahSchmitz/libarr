from django.db import models
from wispar.settings import MEDIA_ROOT
import os

class WisparUser(models.Model):
    # fields
    first_name = models.CharField(max_length=255)
    last_name = models.CharField(max_length=255)
    username = models.CharField(max_length=255, unique=True)
    theme = models.CharField(max_length=255, default='light')

    def __str__(self):
        return f"{self.first_name} {self.last_name} ({self.username})"

    # meta options to make sure the table name is "users"
    class Meta:
        db_table = 'users'
        app_label = 'wispar'
    


class Book(models.Model):
    # fields
    bookId = models.IntegerField(null=False, blank=False)
    title = models.CharField(max_length=255)
    author = models.CharField(max_length=255, null=True, blank=True)  # optional field
    medium = models.CharField(
        max_length=10, 
        choices=[('Audiobook', 'Audiobook'), ('Ebook', 'Ebook')]
    )
    isbn = models.CharField(max_length=50)
    publication_date = models.CharField(null=True, blank=True, max_length=50)
    language = models.CharField(max_length=255, null=True, blank=True)
    filefield = models.FileField(null = True)

    # meta options to ensure table name and constraint
    class Meta:
        db_table = 'books'
        constraints = [
            models.UniqueConstraint(fields=('bookId', 'isbn'), name='book_constraint')
        ]

    def __str__(self):
        return f"{self.title} by {self.author} as an {self.medium}"
    
    def delete(self, *args, **kwargs):
        # Delete the associated file before deleting the instance
        if self.filefield:
            # Ensure the file path is correct and exists
            file_path = self.filefield.path
            if os.path.isfile(file_path):
                os.remove(file_path)
        super(Book, self).delete(*args, **kwargs)
    
