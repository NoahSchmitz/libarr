from django.db import models
from django.contrib.auth.models import User, Group
from django.core.files.storage import default_storage
import os
from libarr.settings import MEDIA_ROOT
from django.conf import settings
from django.utils.translation import gettext_lazy as _

class libarrUser(models.Model):
    # fields
    first_name = models.CharField(max_length=255)
    last_name = models.CharField(max_length=255)
    username = models.CharField(max_length=255, unique=True)

    def __str__(self):
        return f"{self.first_name} {self.last_name} ({self.username})"

    # meta options to make sure the table name is "users"
    class Meta:
        db_table = 'users'
        app_label = 'libarr'

class PersonalSettings(models.Model):
    # fields
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    theme = models.CharField(max_length=255)
    recently_read_visible = models.BooleanField(default=True)
    recently_added_visible = models.BooleanField(default=True)
    recent_release_visible = models.BooleanField(default=True)
    library_visible = models.BooleanField(default=False)
    curved_radius = models.BooleanField(default=True) 
    ui_font = models.CharField(max_length=255, default='Roboto Slab')
    custom_epub_default = models.BooleanField(default=False)
    row_order = models.CharField(max_length=255, default='recently_read,recently_added,recent_release,library')
    class Meta:
        db_table = 'personalsettings'
        app_label = 'libarr'
    
class Book(models.Model):
    # fields
    bookId = models.IntegerField(null=False, blank=False)
    title = models.CharField(max_length=255)
    author = models.CharField(max_length=255, null=True, blank=True)  # optional field
    medium = models.CharField(
        max_length=10, 
        choices=[('Audiobook', 'Audiobook'), ('Ebook', 'Ebook'), ('Linked', 'Linked')]
    )
    linked_medium = models.BooleanField()
    isbn = models.CharField(max_length=50)
    publication_date = models.CharField(null=True, blank=True, max_length=50)
    language = models.CharField(max_length=255, null=True, blank=True)
    text_filefield = models.FileField(null = True, max_length=255)
    audio_filefield = models.FileField(null = True, max_length=255)

    # meta options to ensure table name and constraint
    class Meta:
        db_table = 'books'

    def __str__(self):
        return f"{self.title} by {self.author} as an {self.medium}"
    
    def delete(self, *args, **kwargs):
        # Delete the associated file before deleting the instance
        if self.text_filefield or self.audio_filefield:
            # Ensure the file path is correct and exists

            # Only try to delete if there's actually a filename
            if self.text_filefield and self.text_filefield.name:
                text_path = self.text_filefield.path
                if os.path.isfile(text_path):
                    os.remove(text_path)

            if self.audio_filefield and self.audio_filefield.name:
                audio_path = self.audio_filefield.path
                if os.path.isfile(audio_path):
                    os.remove(audio_path)
            cached_cover_file_path = default_storage.path(f'{self.bookId}-cover.jpeg')
            if os.path.isfile(cached_cover_file_path):
                print(f"Removing cached cover file at: {cached_cover_file_path}")
                os.remove(cached_cover_file_path)
            else:
                cached_cover_file_path = default_storage.path(f'{self.bookId}-cover.webp')
                if os.path.isfile(cached_cover_file_path):
                    print(f"Removing cached cover file at: {cached_cover_file_path}")
                    os.remove(cached_cover_file_path)
                else:
                    print(f"Cached cover file not found at: {cached_cover_file_path}")
            if self.medium == 'ebook' or self.linked_medium:
                locations_filepath =default_storage.path(f'locations/{self.bookId}_locations.json')
                if os.path.isfile(locations_filepath):
                    os.remove(locations_filepath)
            if self.medium == 'audiobook' or self.linked_medium:
                json_chap_file = self.audio_filefield.path.split('.')[0] + '.json'
                if os.path.isfile(json_chap_file):
                    os.remove(json_chap_file)
                vtt_file = self.audio_filefield.path.split('.')[0] + '.vtt'
                if os.path.isfile(vtt_file):
                    os.remove(vtt_file)
                emissions_file = self.audio_filefield.path.split('.')[0] + '_emissions.cache'
                if os.path.isfile(emissions_file):
                    os.remove(emissions_file)
                waveform_file = self.audio_filefield.path.split('.')[0] + '_waveformsize.cache'
                if os.path.isfile(waveform_file):
                    os.remove(waveform_file)
        TitleLocation.objects.filter(book_id=self.bookId).delete()
        super(Book, self).delete(*args, **kwargs)

class TitleLocation(models.Model):
    # Timestamp
    audio_location = models.FloatField(null=True)
    # CFI string eg. "book.epub#epubcfi(/6/4[chap01ref]!/4[body01]/10[para05]/3:10)"
    # https://idpf.org/epub/linking/cfi/
    text_location = models.CharField(max_length=255, null=True)
    location_text_snippet = models.CharField(max_length=255, null=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name='title_locations')
    progress_percentage = models.IntegerField(null=True)
    last_read_at = models.DateTimeField(auto_now=True)
    bookmark_type = models.CharField(
        max_length=18,
                choices=[('bookmark', 'cfi'), ('highlight', 'cfi'), ('last_read_position', 'last_read_position')]
    )
    time_remaining = models.IntegerField(null=False, default=-1)

    class Meta:
        db_table = 'bookmarks'


class RegistrationToggle(models.Model):
    users_can_register = models.BooleanField(null=False, default=True)

    def toggle(self, user):
        if user.is_superuser:
            self.users_can_register = not self.users_can_register
        else:
            return "You don't have permission to toggle registrations."
        
    class Meta:
        db_table = 'registration_toggle'

class ContentRestrictions(models.Model):
    book = models.ForeignKey(Book, on_delete=models.CASCADE)
    group = models.ForeignKey(Group, on_delete=models.CASCADE)

    class Meta:
        db_table = 'content_restrictions'


class TempFile(models.Model):
    existingPath = models.CharField(unique=True, max_length=255)
    name = models.CharField(max_length=255)
    eof = models.BooleanField()

    def delete(self, *args, **kwargs):
        # Delete the associated file before deleting the instance
        if os.path.isfile(MEDIA_ROOT + '/temp/' + self.existingPath):
            # Ensure the file path is correct and exists
            os.remove(MEDIA_ROOT + '/temp/' + self.existingPath)
        super(TempFile, self).delete(*args, **kwargs)

class Job(models.Model):
    STATUS_CHOICES = [
        ('queued', 'Queued'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
        ('cancelled', 'Cancelled'),
    ]
    job_id = models.CharField(max_length=255, unique=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='queued')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    function = models.CharField(max_length=255)
    arguments = models.TextField(null=True, blank=True)
    progress = models.IntegerField(null=True, blank=True)
    result = models.TextField(null=True, blank=True)
    error = models.TextField(null=True, blank=True)
    class Meta:
        db_table = 'jobs'
        app_label = 'libarr'

    def __str__(self):
        return f"Job {self.job_id} - {self.status}"

class BookDisplaySettings(models.Model):
    class FontFamily(models.TextChoices):
        DEFAULT = '', _('Default')
        LIBRE_BASKERVILLE = 'Libre Baskerville', _('Libre Baskerville')
        EB_GARAMOND = 'EB Garamond', _('EB Garamond')
        ZILLA_SLAB = 'Zilla Slab', _('Zilla Slab')
        INTER = 'Inter', _('Inter')
        ROBOTO_SLAB = 'Roboto Slab', _('Roboto Slab')
        ARIAL = 'Arial', _('Arial')

    class Flow(models.TextChoices):
        PAGINATED = 'paginated', _('Paginated')
        SCROLLED = 'scrolled', _('Scrolled')
        SCROLLED_DOC = 'scrolled-doc', _('Scrolled Document')

    class Layout(models.TextChoices):
        REFLOWABLE = 'reflowable', _('Reflowable')

    class Spread(models.TextChoices):
        NONE = 'none', _('None')
        AUTO = 'auto', _('Auto')

    class Direction(models.TextChoices):
        LTR = 'ltr', _('Left-to-Right')
        RTL = 'rtl', _('Right-to-Left')

    class SyncedWordStyle(models.TextChoices):
        HIGHLIGHT = 'highlight-synced', _('Highlight Synced Word')
        UNDERLINE = 'underline-synced', _('Underline Synced Word')
        NONE = 'no-synced', _('No Synced Indicator')

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='book_display_settings'
    )
    book = models.ForeignKey(
        Book,
        on_delete=models.CASCADE,
        related_name='display_settings'
    )
    font_size = models.PositiveIntegerField(
        default=100,
        help_text=_('Font size as percentage')
    )
    font_family = models.CharField(
        max_length=50,
        choices=FontFamily.choices,
        default=FontFamily.DEFAULT
    )
    leading = models.DecimalField(
        max_digits=4,
        decimal_places=2,
        default=1.0,
        help_text=_('Line height (e.g., 1.5)')
    )
    layout = models.CharField(
        max_length=20,
        choices=Layout.choices,
        default=Layout.REFLOWABLE
    )
    flow = models.CharField(
        max_length=20,
        choices=Flow.choices,
        default=Flow.PAGINATED
    )
    spread = models.CharField(
        max_length=10,
        choices=Spread.choices,
        default=Spread.NONE
    )
    min_spread_width = models.PositiveIntegerField(
        default=1000,
        help_text=_('Minimum width for two-page spread')
    )
    direction = models.CharField(
        max_length=3,
        choices=Direction.choices,
        default=Direction.LTR
    )
    synced_word_style = models.CharField(
        max_length=20,
        choices=SyncedWordStyle.choices,
        default=SyncedWordStyle.NONE
    )
    updated = models.DateTimeField(auto_now=True)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('user', 'book')
        verbose_name = _('Book Display Setting')
        verbose_name_plural = _('Book Display Settings')

    def __str__(self):
        return f"{self.user}'s settings for {self.book}"
