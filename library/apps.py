from django.apps import AppConfig
from django.db.models.signals import post_migrate
import sys

def setup_watchdog_schedule(sender, **kwargs):
    """
    This function only runs AFTER migrations are complete.
    It is completely safe to query the database here.
    """
    # Prevent running during test runs or collectstatic, but DO run it after migrations
    if 'collectstatic' in sys.argv:
        return
        
    from django_q.models import Schedule
    
    print("Setting up Django-Q2 Watchdog Schedule...")
    Schedule.objects.get_or_create(
        name="Directory Watchdog",
        func='alignment.forced_alignment_worker.directory_watchdog',
        defaults={
            'schedule_type': Schedule.MINUTES,
            'minutes': 1,
            'repeats': -1
        }
    )

class LibraryConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'library'

    def ready(self):
        post_migrate.connect(setup_watchdog_schedule, sender=self)