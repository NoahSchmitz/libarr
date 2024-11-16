from django.contrib.auth.models import User, Group, AnonymousUser
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required
from django.shortcuts import render, redirect, HttpResponse
from django.utils.http import url_has_allowed_host_and_scheme
from . import models

# Create your views here.
@login_required
def index(request):
    context ={
        'library': ([None] * 24),
        'recently_read': ([None] * 3),
        'recently_added': ([None] * 10),
        'recent_release': ([None] * 15),
    }
    return render(request, 'index.html', context)

@login_required
def library(request):
    context ={
        'library': ([None] * 100),
    }
    return render(request, 'library.html', context)

@login_required
def player(request, book_id):
    return render(request, 'player.html')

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
        "next": next_url,
        "login_error": login_error
    }
    return render(request, "login.html", context)

@login_required
def profile(request):
    return render(request, 'profile.html', {"user": request.user,})

def logout_form(request):
    logout(request)
    return redirect("/profile/login/")