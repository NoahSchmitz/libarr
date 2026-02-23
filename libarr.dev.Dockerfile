FROM mcr.microsoft.com/devcontainers/python:3.12-bookworm

ENV PYTHONUNBUFFERED 1

RUN apt-get clean \
    && apt-get update \
    && export DEBIAN_FRONTEND=noninteractive \
    && apt-get install -y --no-install-recommends mariadb-server ffmpeg calibre imagemagick libarchive-tools unar

COPY unrardll.py /usr/lib/calibre/unrardll.py
RUN chmod 644 /usr/lib/calibre/unrardll.py

RUN mkdir -p volume/books/temp
RUN mkdir -p volume/upload

COPY requirements.txt /tmp/pip-tmp/

RUN pip3 --disable-pip-version-check --no-cache-dir install -r /tmp/pip-tmp/requirements.txt \
   && rm -rf /tmp/pip-tmp

RUN mkdir -p /app/nltk_data && \
   python -c "import nltk; nltk.download('stopwords', download_dir='/app/nltk_data')"