from library.views import media_range_serve
from django.urls import re_path
from library import views

from django.conf import settings
from django.conf.urls.static import static
from django.urls import path, include

"""
URL configuration for libarr project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import path, include
from django.urls import re_path as url

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', views.index),
    path('login/', views.login_form),
    path("profile/login/", views.login_form),
    path("profile/logout/", views.logout_form),
    path("profile/register/", views.register, name="register"),
    path("profile/register/toggle/", views.toggle_registrations),
    path("player/<int:book_id>/", views.player),
    path("offline-player/", views.offline_player),
    path("library/", views.library),
    path("personal/", views.personal),
    path("personal/theme", views.theme),
    path("personal/homepage", views.homepage),
    path("personal/radius", views.radius),
    path("personal/uifont", views.ui_font),
    path("users/", views.users),
    path("content/", views.content),
    path('covers/<int:bookId>/options', views.get_covers),
    path('covers/<int:bookId>/upload', views.cover_upload),
    path('synced/<str:filename>', views.serve_lbrr),
    path('progress/<int:book_id>/', views.update_last_read_progress),
    path('bookmarks/<int:book_id>/', views.new_bookmark),
    path('locations/<int:book_id>/', views.save_locations_json),
    path('library/search/', views.search_library),
    url('', include('pwa.urls')),  # You MUST use an empty string as the URL prefix,
    path("personal/epubDefault", views.custom_epub_default),
    path('define/<str:word>', views.define, name='define'),
    path('downloader/', views.download_books),
    path('books/delete-bookmark/<int:book_id>/', views.delete_bookmark),
    path('merge/', views.merge_pair),
    path('upload/', views.handle_file_upload, name='handle_file_upload'),
    path("jobs/", views.jobs),
    path("jobs/clear/<int:job_id>/", views.delete_job),
    path('player/display-settings/<int:book_id>/', views.display_settings, name='display_settings'),
    path('api/library/',  views.api_library, name='api_library'),
    # path('api/comic-pages/<int:book_id>/<int:page_index>/',  views.serve_comic_pages, name='serve_comic_pages'),
    path("api/comic-pages/<int:book_id>/<int:page_index>/",
        views.serve_comic_pages_info,
        name="serve_comic_pages_info",),
    path("api/comic-page/<int:book_id>/<int:page_index>/",
        views.serve_comic_page_image,
        name="serve_comic_page_image",),
    path("librarycard/<int:book_id>/", views.library_card),
    path("bookmodal/<int:book_id>/", views.book_modal),
    path('api/locations/<str:book_id>/', views.get_locations, name='get_locations'),
    path('api/sync-locations/', views.sync_locations, name='sync_locations'),
    path('vr-library/', views.vr_library),
    path('vr-debug/', views.vr_debug),
    path('vr-book-text/<int:book_id>/', views.vr_book_text),
]


if settings.DEBUG:
    urlpatterns += [
        re_path(r'^books/(?P<path>.+)$', media_range_serve, name='dev-media'),
    ]