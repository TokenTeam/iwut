#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

bun install --frozen-lockfile

if [[ ! -e .env.local && ! -L .env.local ]]; then
  cp .env.local.example .env.local
fi

bunx skills@latest install --agent codex --frozen-lockfile

backup=$(mktemp "${TMPDIR:-/tmp}/.gitignore.XXXXXXXX")
cp .gitignore "$backup"
trap 'cp "$backup" .gitignore; rm -f "$backup"' EXIT
bunx @expo/agent-cli@latest skills:sync --agent codex
