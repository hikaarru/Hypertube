FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1 \
    # The libtorrent wheel ships its own OpenSSL: point it at Debian's CA bundle so HTTPS web seeds verify.
    SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt SSL_CERT_DIR=/etc/ssl/certs
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt requirements-dev.txt ./
ARG DEV=0
RUN if [ "$DEV" = "1" ]; then pip install -r requirements-dev.txt; else pip install -r requirements.txt; fi
COPY app ./app
COPY tests ./tests
COPY pytest.ini ./
RUN useradd -r -u 10001 worker && mkdir -p /media && chown worker /media
USER worker
EXPOSE 8000
CMD ["python", "-m", "app.main"]
