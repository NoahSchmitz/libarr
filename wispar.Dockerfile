# Use the official Python runtime image
FROM python:3.12 AS builder
 
# Create the app directory
RUN mkdir /app
 
# Set the working directory inside the container
WORKDIR /app
 
# Set environment variables 
# Prevents Python from writing pyc files to disk
ENV PYTHONDONTWRITEBYTECODE=1
#Prevents Python from buffering stdout and stderr
ENV PYTHONUNBUFFERED=1 
 
# RUN apt-get update && \
#     apt-get install -y git pkg-config python3-dev libmariadb3 libmariadb-dev build-essential systemd

# Upgrade pip
RUN pip install --upgrade pip 
 
# Copy the Django project  and install dependencies
COPY requirements.txt  /app/
 
# run this command to install all dependencies 
RUN pip install --no-cache-dir -r requirements.txt

FROM python:3.12

RUN useradd -m -r appuser && \
    mkdir /app&& \
    mkdir /app/staticfiles&& \
    mkdir /app/books&& \
    # mkdir /app/books/ebooks&& \
    # mkdir /app/books/audiobooks&& \
    # mkdir /app/books/cover&& \
    chown -R appuser /app


# RUN mkdir /app/staticfiles

# Copy the Python dependencies from the builder stage
COPY --from=builder /usr/local/lib/python3.12/site-packages/ /usr/local/lib/python3.12/site-packages/
COPY --from=builder /usr/local/bin/ /usr/local/bin/



# Set the working directory
WORKDIR /app

# Copy application code
COPY --chown=appuser:appuser . .

# Set environment variables to optimize Python
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1 

# Switch to non-root user
USER appuser
 
# Expose the Django port
EXPOSE 8000

# CMD ["python", "manage.py", "collectstatic", "--no-input", "--clear"]
# ENTRYPOINT ["/app/linux_mariadb_setup.sh"]
 
# Start the application using Gunicorn
# CMD ["gunicorn", "--bind", "0.0.0.0:8000", "--workers", "3", "wispar.wsgi:application"]