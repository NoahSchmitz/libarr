from django.contrib.auth.models import User, Group, AnonymousUser
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required
from django.shortcuts import render, redirect, HttpResponse
from django.utils.http import url_has_allowed_host_and_scheme
from django.http import HttpResponseRedirect, Http404, HttpResponseBadRequest
from .forms import UploadFileForm
from wispar import models
from wispar.settings import MEDIA_ROOT
from library.controller import upload_and_save_book, delete_book, update_theme
from django.shortcuts import get_object_or_404
from django.http import HttpResponse, Http404
from django.contrib.auth.decorators import login_required
from ebooklib import epub
from django.core.files.storage import default_storage
import random
from io import BytesIO
from PIL import Image
import base64
import os
import json


# Create your views here.
@login_required
def index(request):
    books = models.Book.objects.all()
    context ={
        'library': books,
        'recently_read': books,
        'recently_added': books,
        'recent_release': books,
        'title': 'Wisparr',
    }
    return render(request, 'index.html', context)


@login_required
def show_cover(request, bookId):
    # Fetch the book object using its primary key or other field
    saved_book = get_object_or_404(models.Book, bookId=bookId)

    try:
        # Read the EPUB file
        book_meta = epub.read_epub(saved_book.filefield.path)

        # Extract the cover metadata
        imgdir = book_meta.get_metadata('OPF', 'cover')[0][1]["content"]
        img = book_meta.get_item_with_id(imgdir)

        # Return the cover image as an HTTP response
        response = HttpResponse(img.content, content_type='image/png')
        response['Content-Disposition'] = f'inline; filename="cover.png"'
        return response

    except FileNotFoundError:
        raise Http404("Cover file not found.")
    except KeyError:
        raise Http404("Cover metadata not found.")

    

@login_required
def library(request):
    books = models.Book.objects.all()
    context ={
        'library': books,
        'title': 'Library - Wisparr',
    }
    return render(request, 'library.html', context)

@login_required
def settings(request):
    context ={
        'title': 'Settings - Wisparr',
    }
    return render(request, 'settings.html', context)

@login_required
def personal(request):
    context ={
        'title': 'Personal Settings',
    }
    return render(request, 'personal.html', context)

@login_required
def users(request):
    context ={
        'title': 'User Settings',
    }
    return render(request, 'users.html', context)

@login_required
def content(request):
    books = models.Book.objects.all()
    context ={
        'title': 'Content Settings',
        'library': books
    }

    # Probably we should have another funtion eventually for uploads
    if request.method == "POST":
        try:
            uploaded_book_file = request.FILES['book']

            upload_and_save_book(uploaded_book_file)
            
            context["success_message"] = "Book upload Succesful"
            return redirect('/content/')
        except Exception as e:
            print(e)
            context["error_message"] = e
            return render(request, 'content.html', context)
    elif request.method == "DELETE":
        try:
            data = json.loads(request.body)
            bookId = data.get('bookId')
            
            book_was_deleted = delete_book(bookId)

            if book_was_deleted:
                return render(request, 'content.html', context)
        except Exception as e:
            context["error_message"] = e
            return render(request, 'content.html', context)

    return render(request, 'content.html', context)

@login_required
def upload(request):
    if request.method == "POST":
        context ={
            'title': 'Upload Content',
        }
    else:
        context ={
            'title': 'Upload Content',
        }
    return render(request, "upload.html", context)

def theme(request):
    context = {
            'title': 'Personal Settings'
    }
    
    if request.method == "POST":
        try:
            # Reads from post request to change user's preferred theme
            theme = request.POST.get("wispar_theme","")
            update_theme(theme, request.user)
            return render(request, 'personal.html', context)
            
        except Exception as e:
            context["error_message"] = e
            return render(request, 'content.html', context)
        
@login_required
def player(request, book_id):
    curr_book = models.Book.objects.get(bookId=book_id)
    context ={
        'title': curr_book.title,
        'epub_filepath': curr_book.filefield.name
    }
    return render(request, 'player.html', context)

def login_form(request):
    login_error = ""
    next_url = request.GET.get('next', '/profile/')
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
        "title": 'Login - Wisparr',
        "next": next_url,
        "login_error": login_error
    }
    return render(request, "login.html", context)

@login_required
def profile(request):
    title = 'Profile: ' + request.user.username
    context = {
        "user": request.user,
        "title": title,
    }
    return render(request, 'profile.html', context)

def logout_form(request):
    logout(request)
    return redirect("/profile/login/")

def serve_epub(request, filename): 
    # Construct the file path 
    file_path = os.path.join(MEDIA_ROOT, filename)
    if not os.path.exists(file_path): 
        return HttpResponse("File not found", status=404) 
    
    # Open the file in binary mode and return it as a response 
    with open(file_path, 'rb') as epub_file: 
        response = HttpResponse(epub_file.read(), content_type='application/epub+zip') 
        response['Content-Disposition'] = f'inline; filename="{filename}"' 
        return response
