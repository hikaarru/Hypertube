SHELL := /bin/bash
COMPOSE := docker compose
NET := hypertube_default
BANNED := webtorrent|peerflix|pulsar|torrent-stream|torrentstream|streamtorrent|torrent-to-stream|libtorrent-stream

.PHONY: help env up down restart logs ps clean test test-worker test-web test-e2e check-deps lint

help:
	@echo "make env         create .env from .env.example with fresh random secrets (once)"
	@echo "make up          build and start everything on http://localhost:3000 (mail: http://localhost:8025)"
	@echo "make down        stop (data kept)          make clean   stop and delete all data"
	@echo "make logs        follow the logs           make ps      container status"
	@echo "make test        dependency check + lint + worker, unit, API and browser tests (stack must be up)"

env:
	@test ! -f .env || { echo ".env already exists, not touching it"; exit 1; }
	@sed -e "s|^SESSION_SECRET=.*|SESSION_SECRET=$$(openssl rand -hex 32)|" \
	     -e "s|^WORKER_SHARED_SECRET=.*|WORKER_SHARED_SECRET=$$(openssl rand -hex 32)|" \
	     -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$$(openssl rand -hex 16)|" .env.example > .env
	@pw=$$(grep '^POSTGRES_PASSWORD=' .env | cut -d= -f2); sed -i.bak "s|:CHANGE_ME@|:$$pw@|" .env && rm -f .env.bak
	@echo ".env created: add your TMDb / OpenSubtitles / OAuth keys to it"

up:
	@test -f .env || { echo "No .env: run 'make env' (or copy .env.example) first"; exit 1; }
	$(COMPOSE) up -d --build --wait
	@echo "Hypertube is up: http://localhost:3000  (emails: http://localhost:8025)"

down:
	$(COMPOSE) down

restart: down up

clean:
	$(COMPOSE) down -v --remove-orphans

logs:
	$(COMPOSE) logs -f --tail 100

ps:
	$(COMPOSE) ps

## ---- tests ---------------------------------------------------------------

test: check-deps lint test-worker test-web test-e2e
	@echo "All tests passed."

# Subject: no library that turns a torrent into a stream.
check-deps:
	@if grep -RniE '"($(BANNED))"|^($(BANNED))\b' web/package.json web/package-lock.json worker/requirements*.txt; then \
		echo "Banned torrent-streaming dependency found"; exit 1; fi
	@echo "check-deps: no banned torrent-streaming library"

lint:
	docker build -q --target test -t hypertube-web-test web >/dev/null
	docker run --rm hypertube-web-test sh -c "npx tsc --noEmit && npx eslint . --max-warnings 0"

test-worker:
	docker build -q --build-arg DEV=1 -t hypertube-worker-test worker >/dev/null
	@$(COMPOSE) ps --status running --services | grep -qx db || { echo "Stack not running: make up first"; exit 1; }
	docker run --rm --network $(NET) --env-file .env hypertube-worker-test python -m pytest -q

test-web:
	@$(COMPOSE) ps --status running --services | grep -qx proxy || { echo "Stack not running: make up first"; exit 1; }
	docker build -q --target test -t hypertube-web-test web >/dev/null
	docker run --rm --network $(NET) --env-file .env -e HT_BASE_URL=http://proxy -e MAILPIT_URL=http://mail:8025 hypertube-web-test

# Chromium + Firefox + a mobile viewport; any browser console message fails the test.
test-e2e:
	@$(COMPOSE) ps --status running --services | grep -qx proxy || { echo "Stack not running: make up first"; exit 1; }
	docker build -q --target e2e -t hypertube-web-e2e web >/dev/null
	docker run --rm --network $(NET) --env-file .env --ipc=host hypertube-web-e2e
