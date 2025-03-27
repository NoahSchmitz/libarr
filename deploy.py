from dotenv import set_key
from pathlib import Path
import re
import string
import secrets
import subprocess
import os



symbols = ['*', '%', '!', '$', '#', '+'] # Can add more

env_file_path = Path("new.env")

if not os.path.exists(env_file_path): #If an .env file already exists, it will just run the docker command to deploy

    env_file_path.touch(mode=0o600, exist_ok=True)

    # Validates the user's database username
    while True:
        db_user = input('Please enter the name of the database user (leave empty for username "admin"):\n')
        if not db_user:
            db_user = "admin"
            break
        if not re.match("^[A-Za-z_]+$", db_user):
            print ("Error! Please enter only letters or numbers\n")
            continue
        else:
            break

    # Validates the user's database password
    while True:
        db_pw = input('\nPlease enter a password for the database.\nPassword must be at least eight characters long, with one letter, number and special character (leave empty for a randomly generated password):\n')
        if not db_pw:
            for _ in range(9):
                db_pw += secrets.choice(string.ascii_lowercase)
                db_pw += secrets.choice(string.ascii_uppercase)
                db_pw += secrets.choice(string.digits)
                db_pw += secrets.choice(symbols)
            break
        if not re.match("^(?=.*[A-Za-z])(?=.*\\d)(?=.*[@$!%*#?&])[A-Za-z\\d@$!%*#?&]{8,}$", db_pw):
            print ("Error! Password must consist of eight characters, with one letter, number and special character!\n")
            continue
        else:
            break

    # Validates the user's wispar username
    while True:
        wispar_user = input('\nPlease enter the username for your Wispar admin account (leave empty for admin):\n')
        if not wispar_user:
            wispar_user = "admin"
            break
        if not re.match("^[A-Za-z_]+$", wispar_user):
            print ("Error! Please enter only letters or numbers")
            continue
        else:
            break


    while True:
        wispar_pw = input('\nPlease enter a password for your Wispar account.\nPassword must be at least eight characters long, with one letter, number and special character (leave empty for a randomly generated password):\n')
        if not wispar_pw:
            alphabet = string.ascii_letters + string.digits
            wispar_pw = ''.join(secrets.choice(alphabet) for i in range(13))
            break
        if not re.match("^(?=.*[A-Za-z])(?=.*\\d)(?=.*[@$!%*#?&])[A-Za-z\\d@$!%*#?&]{8,}$", db_pw):
            print ("Error! Password must consist of eight characters, with one letter, number and special character!\n")
            continue
        else:
            break

    set_key(dotenv_path=env_file_path, key_to_set="DEBUG", value_to_set="0")
    set_key(dotenv_path=env_file_path, key_to_set="DJANGO_ALLOWED_HOSTS", value_to_set="*")
    set_key(dotenv_path=env_file_path, key_to_set="DB_HOST", value_to_set="db")
    set_key(dotenv_path=env_file_path, key_to_set="DB_ENGINE", value_to_set="django.db.backends.mysql")
    set_key(dotenv_path=env_file_path, key_to_set="DB_NAME", value_to_set="wispar_db")
    set_key(dotenv_path=env_file_path, key_to_set="DB_USER", value_to_set=str(db_user))
    set_key(dotenv_path=env_file_path, key_to_set="DB_PASSWORD", value_to_set=str(db_pw))
    set_key(dotenv_path=env_file_path, key_to_set="CSRF_TRUSTED_ORIGINS", value_to_set="http://localhost:1337 https://localhost:1337")
    set_key(dotenv_path=env_file_path, key_to_set="DJANGO_SUPERUSER_USERNAME", value_to_set=str(wispar_user))
    set_key(dotenv_path=env_file_path, key_to_set="DJANGO_SUPERUSER_PASSWORD", value_to_set=str(wispar_pw))
    set_key(dotenv_path=env_file_path, key_to_set="DJANGO_SUPERUSER_EMAIL", value_to_set="")

print("skipped it all")
# subprocess.Popen("docker compose -f docker-compose-prod.yaml up -d --build")