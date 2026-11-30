from django.db import models
from django.db.models import Q, CheckConstraint
from django.contrib.auth.models import User, Group
from django.core.files.storage import default_storage
from django.core.files.base import ContentFile
import os
import requests
import hashlib
from libarr.settings import MEDIA_ROOT
from django.conf import settings
from django.utils.translation import gettext_lazy as _
from django.db.models.signals import post_save
from django.dispatch import receiver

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
    hearted_books_visible = models.BooleanField(default=False)
    library_visible = models.BooleanField(default=False) # Homepage visibility
    curved_radius = models.BooleanField(default=True) 
    ui_font = models.CharField(max_length=255, default='Roboto Slab')
    custom_epub_default = models.BooleanField(default=False)
    row_order = models.CharField(max_length=255, default='recently_read,recently_added,recent_release,hearted,library')
    class Meta:
        db_table = 'personalsettings'
        app_label = 'libarr'
        
class Book(models.Model):
    # Required
    bookId           = models.IntegerField(null=False, blank=False)
    title            = models.CharField(max_length=255)

    # Minimum one required
    text_filefield   = models.FileField(max_length=255, null=True, blank=True)
    audio_filefield  = models.FileField(max_length=255, null=True, blank=True)
    comic_filefield  = models.FileField(max_length=255, null=True, blank=True)
    
    # Common, optional
    author           = models.CharField(max_length=255, null=True, blank=True)
    isbn             = models.CharField(max_length=50)
    publication_date = models.CharField(max_length=50, null=True, blank=True)
    language         = models.CharField(max_length=255, null=True, blank=True)
    description      = models.TextField(null=True, blank=True)
    publisher        = models.CharField(max_length=255, null=True, blank=True)
    series           = models.CharField(max_length=255, null=True, blank=True)

    # Eg. "A Study in Scarlet", the first Sherlock Holmes book, would be '1', and the second in the series "The Sign of Four ", '2'
    # For a comic this refers to the Issue Number, the position in (that release of) that comic series
    index_in_series  = models.IntegerField(null=True, blank=True)

    total_word_count = models.IntegerField(null=True, blank=True)

    allowed_groups = models.ManyToManyField(
        Group,
        through='ContentRestrictions',
        related_name='accessible_books',
    )

    class Meta:
        db_table = 'books'
        constraints = [
            # Ensure at least one of text, audio, or comic is present
            CheckConstraint(
                check=(Q(text_filefield__isnull=False) | Q(audio_filefield__isnull=False) | Q(comic_filefield__isnull=False)),
                name='at_least_one_filefield'
            ),
        ]

    def __str__(self):
        return f"{self.title} by {self.author or 'Unknown Author'} ({self.medium})"
    
    @property
    def _cover_rel_path(self):
        """
        Build the relative storage path where we saved the cover.
        """
        # pick the right FileField
        if self.medium in ("ebook", "both"):
            filefield = self.text_filefield
        elif self.medium == "comic":
            filefield = self.comic_filefield
        else:
            filefield = self.audio_filefield

        # e.g. "Tolstoy/War and Peace/War and Peace.epub"
        rel_book_path = filefield.name or ""
        folder = os.path.dirname(rel_book_path)
        filename = f"{self.bookId}-cover.webp"
        return os.path.join(folder, filename)

    @property
    def cover_url(self):
        """
        Returns a public URL for the cover image, or None if it doesn't exist.
        """
        rel_path = self._cover_rel_path
        if default_storage.exists(rel_path):
            return default_storage.url(rel_path)
        return "None"

    @property
    def medium(self) -> str:
        """ 
        Determine availability based on which file fields are populated:
            - 'ebook' if only text exists
            - 'audiobook' if only audio exists
            - 'both' if both text and audio exist
            - 'comic' if comic/manga/graphic novel
            - 'none' if none exist (unlikely under constraint)
        """
        has_text  = bool(self.text_filefield)
        has_audio = bool(self.audio_filefield)
        has_comic = bool(self.comic_filefield)
        if has_text and has_audio:
            return 'both'
        if has_text:
            return 'ebook'
        if has_audio:
            return 'audiobook'
        if has_comic:
            return 'comic'
        return 'none'

    def delete(self, *args, **kwargs):
        # Remove associated files before deleting model
        has_audio = self.audio_filefield and self.audio_filefield.name
        has_text =  self.text_filefield and self.text_filefield.name
        has_comic = self.comic_filefield and self.comic_filefield.name
        text_path = ""
        audio_path = ""

        cover_rel_path = self._cover_rel_path
        if default_storage.exists(cover_rel_path):
            default_storage.delete(cover_rel_path)
            
        # Remove location JSON if ebook or linked
        if self.medium in ('ebook', 'both'):
            loc_path = default_storage.path(f'locations/{self.bookId}_locations.json')
            if os.path.isfile(loc_path):
                os.remove(loc_path)

        # Remove chapter/emission/vtt files if audio or linked
        if self.medium in ('audiobook', 'both'):
            base, _ = os.path.splitext(self.audio_filefield.path)
            for suffix in ('', '.json', '.vtt', '_emissions.cache', '_waveformsize.cache'):
                path = base + suffix
                if os.path.isfile(path):
                    os.remove(path)

        if has_text:
            text_path = self.text_filefield.path
            if os.path.isfile(text_path):
                os.remove(text_path)
        if has_audio:
            audio_path = self.audio_filefield.path
            if os.path.isfile(audio_path):
                os.remove(audio_path)

        if has_text:
            folder = os.path.dirname(text_path)
            if os.path.isdir(folder) and not os.listdir(folder):
                os.rmdir(folder)
        if has_audio:
            folder = os.path.dirname(audio_path)
            if os.path.isdir(folder) and not os.listdir(folder):
                os.rmdir(folder)

        if has_comic:
            comic_path = self.comic_filefield.path
            if os.path.isfile(comic_path):
                os.remove(comic_path)


        # Remove any related TitleLocation records
        from .models import TitleLocation
        TitleLocation.objects.filter(book_id=self.bookId).delete()

        super().delete(*args, **kwargs)

@receiver(post_save, sender=Book)
def ensure_cover(sender, instance, created, **kwargs):
    from library.controller import fetch_cover_data
    # Try to get the raw image bytes and its mime
    data, mime = fetch_cover_data(instance.bookId)
    if not data:
        return


    if instance.medium in ("ebook", "both"):
        filefield = instance.text_filefield
    elif instance.medium == "comic":
        filefield = instance.comic_filefield
    else:
        filefield = instance.audio_filefield


    # e.g. "Tolstoy/War and Peace/War and Peace.epub"
    rel_book_path = filefield.name
    # strip off the filename, leaving "Tolstoy/War and Peace"
    folder = os.path.dirname(rel_book_path)
    # build your cover filename
    cover_name = f"{instance.bookId}-cover.webp"
    print("Setting rel path...")
    # final path: "Tolstoy/War and Peace/123–cover.webp"
    rel_path = os.path.join(folder, cover_name)

    # If there's already a file there, we are done
    if default_storage.exists(rel_path):
        return

    # Save the new bytes under that same name
    default_storage.save(rel_path, ContentFile(data))
    print(f"Cached cover for Book {instance.bookId} at {rel_path}")

@receiver(post_save, sender=Book)
def apply_default_group_access(sender, instance, created, **kwargs):
    if not created:
        return
    # the groups you actually want to ALLOW
    allowed = Group.objects.filter(name__in=settings.DEFAULT_ALLOWED_GROUPS)
    # everyone else should be BANNED
    to_ban = Group.objects.exclude(pk__in=allowed.values_list('pk', flat=True))
    # this writes ContentRestrictions rows for each group in `to_ban`
    instance.allowed_groups.set(to_ban)

class TitleLocation(models.Model):
    # Timestamp
    audio_location = models.FloatField(null=True, blank=True)
    # CFI string eg. "book.epub#epubcfi(/6/4[chap01ref]!/4[body01]/10[para05]/3:10)"
    # https://idpf.org/epub/linking/cfi/
    text_location = models.CharField(max_length=255, null=True, blank=True)
    #
    comic_location = models.IntegerField(null=True, blank=True, default=0)# Page/image number
    location_text_snippet = models.CharField(max_length=255, null=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name='title_locations')
    progress_percentage = models.IntegerField(null=True)
    last_read_at = models.DateTimeField(auto_now=True)
    # Timestamp (client-reported, normalized to UTC) of the last progress
    # beacon that updated this row. Used to reject out-of-order/stale beacons.
    last_reported_at = models.DateTimeField(null=True, blank=True)
    bookmark_type = models.CharField(
        max_length=18,
                choices=[('bookmark', 'bookmark'), ('highlight', 'cfi'), ('last_read_position', 'last_read_position')]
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
    human_reference_note = models.TextField(null=True, blank=True)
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
        related_name='display_settings'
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
        default=1030,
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
        default=SyncedWordStyle.HIGHLIGHT
    )
    force_single_page_comic = models.BooleanField(default=False)
    updated = models.DateTimeField(auto_now=True)
    created = models.DateTimeField(auto_now_add=True)
    favourite = models.BooleanField(default=False)

    class Meta:
        unique_together = ('user', 'book')
        verbose_name = _('Book Display Setting')
        verbose_name_plural = _('Book Display Settings')

    def __str__(self):
        return f"{self.user}'s settings for {self.book}"

class ReadingState(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    bookId = models.IntegerField()
    previous_locations = models.JSONField(default=list)
    last_updated = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('user', 'bookId')

class UserLog(models.Model):
    user   = models.ForeignKey(User, on_delete=models.CASCADE)
    bookId = models.IntegerField(blank=True, null=True)
    verb   = models.CharField(max_length=255)
    dateTime = models.DateTimeField(auto_now=True)
