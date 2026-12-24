#!/bin/sh
# Updates the vendored Better Sidebar mod in this repo from upstream.
#
#   ~/Documents/dotfiles/herdr-app/update-better-sidebar.sh
#   UPSTREAM_REF=main ./update-better-sidebar.sh
#
# The repo copy is linked into ~/.config/herdr-app/mods by link.sh, so this
# keeps the mod, its icons, layout and keys restorable from a fresh clone.
# A settings block saved in mods/better-sidebar/mod.json (through the link) is
# carried across the update.

set -eu

repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
dst="$repo_dir/mods/better-sidebar"
upstream=${UPSTREAM_REPO:-https://github.com/munza/herdr-mods.git}
ref=${UPSTREAM_REF:-main}

if [ ! -d "$dst" ]; then
  echo "update-better-sidebar: $dst is missing" >&2
  exit 1
fi
if ! command -v git >/dev/null 2>&1; then
  echo "update-better-sidebar: git is required" >&2
  exit 1
fi
if ! command -v rsync >/dev/null 2>&1; then
  echo "update-better-sidebar: rsync is required" >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "update-better-sidebar: node is required to keep the settings block" >&2
  exit 1
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/better-sidebar.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM

git clone --quiet --depth 1 --branch "$ref" "$upstream" "$tmp/upstream"
src="$tmp/upstream/better-sidebar"

if [ ! -f "$src/mods/better-sidebar/mod.json" ]; then
  echo "update-better-sidebar: upstream has no better-sidebar mod" >&2
  exit 1
fi

settings=$(node -e '
const fs = require("fs");
try {
  const json = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  if (json && json.settings !== undefined) process.stdout.write(JSON.stringify(json.settings));
} catch {}
' "$dst/mod.json")

rsync -a --delete \
  --exclude '/README.md' --exclude '/RECIPE.md' --exclude '/preview.png' \
  --exclude '/LICENSE' --exclude '/NOTICE' \
  --exclude '/jsconfig.json' --exclude '/gpui-kit.d.ts' --exclude '/herdr.d.ts' \
  "$src/mods/better-sidebar/" "$dst/"

cp "$src/RECIPE.md" "$src/README.md" "$src/preview.png" "$dst/"
cp "$tmp/upstream/LICENSE" "$tmp/upstream/NOTICE" "$dst/"

if [ -n "$settings" ]; then
  node -e '
const fs = require("fs");
const file = process.argv[1];
const settings = JSON.parse(process.argv[2]);
const json = JSON.parse(fs.readFileSync(file, "utf8"));
json.settings = settings;
fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
' "$dst/mod.json" "$settings"
fi

version=$(node -e '
const fs = require("fs");
console.log(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).version ?? "unknown");
' "$dst/mod.json")
echo "better-sidebar: updated repo copy to $version ($ref)"
echo "better-sidebar: run $repo_dir/link.sh if this machine is not linked yet"
