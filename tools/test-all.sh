#!/usr/bin/env bash
# Runs every test suite. Needs: php 8.3 (+pdo_mysql), node 22, and a MySQL 8 reachable with --user/--pass (default hf/hf on 127.0.0.1).
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== deps =="; [ -d node_modules/.bin ] && [ -d node_modules/ajv ] && [ -d node_modules/clipper2-js ] || npm install --no-audit --no-fund
echo "== i18n ==";   (cd packages/i18n && node scripts/check.mjs)
echo "== schema =="; (cd packages/schema && npx --no-install vitest run && npx --no-install tsc --noEmit)
echo "== plan-kernel =="; (cd packages/plan-kernel && npx --no-install vitest run && npx --no-install tsc --noEmit)
echo "== php + mysql =="; php apps/api/tests/run.php "$@"
