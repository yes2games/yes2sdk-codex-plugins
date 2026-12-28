#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
log=$(mktemp "${TMPDIR:-/tmp}/checks.XXXXXX")
trap 'rm -f "$log"' EXIT

step() {
  local name=$1 began=$SECONDS rc=0
  shift
  "$@" >"$log" 2>&1 </dev/null || rc=$?
  if [ "$rc" -eq 0 ]; then
    grep '^Warning: ' "$log" || true
    echo "ok    $((SECONDS - began))s  $name"
    return 0
  fi
  cat "$log"
  echo "FAIL  $((SECONDS - began))s  $name: $*"
  [ "$rc" -ne 127 ] || exit 2
  exit 1
}

cli=$(sed -n 's|.*@openai/codex@\([0-9][0-9.]*\).*|\1|p' .github/workflows/ci.yml)
if [ -z "$cli" ] || ! command -v npx >/dev/null; then
  echo "checks: needs npx and the CLI version pinned in .github/workflows/ci.yml" >&2
  exit 2
fi
codex=(npx --yes "@openai/codex@$cli")

install_test() {
  local home version root d out
  home=$(mktemp -d "${TMPDIR:-/tmp}/codex-home.XXXXXX")
  out=$(
    export CODEX_HOME="$home"
    "${codex[@]}" plugin marketplace add ./ >&2 &&
      "${codex[@]}" plugin add yes2sdk@yes2games >&2 &&
      "${codex[@]}" mcp list &&
      "${codex[@]}" mcp get yes2sdk
  ) || { rm -rf "$home"; return 1; }
  version=$(node -p "require('./.codex-plugin/plugin.json').version")
  root="$home/plugins/cache/yes2games/yes2sdk/$version"
  for d in skills/*/; do
    [ -f "$root/${d}SKILL.md" ] || { echo "installed plugin is missing ${d}SKILL.md"; rm -rf "$home"; return 1; }
  done
  rm -rf "$home"
  grep -q 'yes2sdk .*https://mcp.yes2games.com/mcp' <<<"$out" || { echo "yes2sdk MCP server was not registered"; return 1; }
  grep -q 'env_http_headers: X-Yes2-Api-Key=YES2_API_KEY' <<<"$out" || { echo "yes2sdk env_http_headers (X-Yes2-Api-Key) did not survive install"; return 1; }
}

step validate node scripts/validate-plugin.mjs
step tool-routing node scripts/check-tool-routing.mjs
step install-test install_test
echo "passed in ${SECONDS}s"
