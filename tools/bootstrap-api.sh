#!/usr/bin/env bash
# Turns apps/api (overlay: migrations, services, controllers, routes) into a runnable Laravel app.
# Needs: composer 2 + network. Uses host PHP when it is >= 8.3, otherwise runs everything in Docker (php 8.4 CLI).
# Re-runnable (never overwrites overlay files).
# Host-only platform checks (pcntl/posix don't exist on Windows PHP) are ignored: the real runtime is the
# php:8.3-fpm image in infra/php/Dockerfile, which has pcntl + posix.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IGN="--ignore-platform-req=ext-pcntl --ignore-platform-req=ext-posix"

host_ok=0
if command -v php >/dev/null 2>&1 && php -r 'exit(PHP_VERSION_ID >= 80300 ? 0 : 1);'; then host_ok=1; fi

if [ "$host_ok" = 1 ]; then
  run() { "$@"; }                 # run <cmd...> from the current directory on the host
else
  command -v docker >/dev/null 2>&1 || { echo "Host PHP < 8.3 and Docker not found. Install PHP 8.3+ or Docker." >&2; exit 1; }
  echo ">> Host PHP is < 8.3 (or missing): running composer/artisan in Docker (composer:2)."
  # MSYS_NO_PATHCONV stops Git Bash rewriting /app; pwd -W gives the Windows path when available.
  run() {
    local here; here="$(pwd -W 2>/dev/null || pwd)"
    MSYS_NO_PATHCONV=1 docker run --rm -v "$here:/app" -w /app composer:2 "$@"
  }
fi

cd "$ROOT/apps/api"
if [ -f composer.json ]; then
  echo ">> apps/api already has a Laravel skeleton (composer.json) - keeping it, skipping create-project."
  echo "   (To switch Laravel major versions, remove the skeleton first: see docs/RUN_AND_DEPLOY.md.)"
else
  mkdir -p "$ROOT/.tmp"
  TMP="$ROOT/.tmp/laravel"; rm -rf "$TMP"
  ( cd "$ROOT/.tmp" && run composer create-project laravel/laravel laravel --no-interaction --prefer-dist $IGN )
  cp -rn "$TMP/." "$ROOT/apps/api/"      # no-clobber: never overwrites overlay files
  rm -rf "$ROOT/.tmp"
  cd "$ROOT/apps/api"
fi

run composer require laravel/sanctum opis/json-schema laravel/horizon --no-interaction $IGN
rm -f database/migrations/0001_01_01_000000_create_users_table.php      # we ship our own users table (database/sql/001_identity.sql)
grep -q HoloforgeServiceProvider bootstrap/providers.php || sed -i 's/^\];/    App\\Providers\\HoloforgeServiceProvider::class,\n];/' bootstrap/providers.php
[ -f .env ] || cp .env.example .env
if [ "$host_ok" = 1 ]; then
  php artisan key:generate
  php artisan install:api --no-interaction || true
  php artisan horizon:install || true
else
  run php artisan key:generate
  run php artisan install:api --no-interaction || true
  run php artisan horizon:install || true
fi
echo "Now set DB_* in apps/api/.env (or use docker compose), then: php artisan migrate"
