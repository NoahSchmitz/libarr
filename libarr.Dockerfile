FROM python:3.12-trixie AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
# Create the app directory
RUN mkdir /app
WORKDIR /app

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

RUN pip install --no-cache-dir --upgrade pip
COPY requirements.txt /app/
RUN pip install --no-cache-dir -r requirements.txt


FROM python:3.12-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive \
    PATH="/opt/venv/bin:$PATH" \
    TORCH_HOME="/app/volume/torch_cache"

RUN apt-get update && \
    apt-get upgrade -y && \
    apt-get install -y \
        ffmpeg \
        calibre \
        imagemagick \
        libarchive-tools \
        unar \
        libmariadb3 \
        libmagic1t64 && \
    rm -rf /var/lib/apt/lists/*

COPY unrardll.py /usr/lib/calibre/unrardll.py
RUN chmod 644 /usr/lib/calibre/unrardll.py

RUN useradd -m -r appuser && \
    mkdir -p /app/volume/uploads \
             /app/volume/converted \
             /app/volume/staticfiles \
             /app/volume/books \
             /app/volume/temp \
             /app/volume/torch_cache \
             /app/nltk_data && \
    chown -R appuser:appuser /app

COPY --from=builder --chown=appuser:appuser /opt/venv /opt/venv

WORKDIR /app
USER appuser

RUN python -c "import nltk; nltk.download('stopwords', download_dir='/app/nltk_data')"

COPY --chown=appuser:appuser . .

EXPOSE 8000