from django.contrib.auth.models import User, Group, AnonymousUser
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required
from django.shortcuts import render, redirect, HttpResponse
from django.utils.http import url_has_allowed_host_and_scheme
from django.http import HttpResponseRedirect, Http404, HttpResponseBadRequest
from .forms import UploadFileForm
from wispar import models
from wispar.settings import MEDIA_ROOT
from library.controller import upload_and_save_book


from django.core.files.storage import default_storage
import random
from io import BytesIO
from PIL import Image
import base64
import os


# Create your views here.
@login_required
def index(request):
    context ={
        'library': ([None] * 24),
        'recently_read': ([None] * 3),
        'recently_added': ([None] * 10),
        'recent_release': ([None] * 15),
        'title': 'Wisparr',
    }
    return render(request, 'index.html', context)

@login_required
def show_cover(request, filename):

    try:
        # Open the file in binary mode
        with open(default_storage.path(filename), 'rb') as f:
            file_content = f.read()
        
        # Create a response with the binary content
        file_response = HttpResponse(file_content, content_type='image/png')
        # Set content-disposition to inline to display in browser (optional)
        file_response['Content-Disposition'] = f'inline; filename="{filename}"'
    except FileNotFoundError:
        raise Http404("Cover file not found.")
    
    return file_response
    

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
    context ={
        'title': 'Content Settings',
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