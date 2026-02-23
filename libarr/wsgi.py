"""
WSGI config for libarr project.

It exposes the WSGI callable as a module-level variable named ``application``.

For more information on this file, see
https://docs.djangoproject.com/en/5.1/howto/deployment/wsgi/
"""

import os, sys
# sys.path.append("alignment")
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'libarr.settings')

from django.core.wsgi import get_wsgi_application
application = get_wsgi_application()

import alignment.forced_alignment_worker
# alignment.forced_alignment_worker.start_worker()