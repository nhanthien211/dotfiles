#!/bin/sh
# Installs the Huntaway layout and its mods from Hon-Lu/herdr-threads at a
# pinned commit into the Herdr app home, so the dotfiles repo only keeps this
# command instead of vendoring the upstream files.
#
#   ~/Documents/dotfiles/herdr-app/install-huntaway.sh
#   ~/Documents/dotfiles/herdr-app/install-huntaway.sh --dry-run
#   HERDR_APP_HOME=/some/dir install-huntaway.sh
#
# link.sh calls this automatically. Installed files live in the Herdr home
# (layouts/huntaway.* and mods/huntaway-*), where huntaway-chrome may rewrite
# the layout at run time; the repo is left clean. A marker remembers which
# commit is installed so later link.sh runs skip the download.

set -eu

repo_url=https://github.com/Hon-Lu/herdr-threads.git
# Bump this commit to update Huntaway; it is read from the repo, not a branch.
commit=b94585cb66d07953ae22f4a65c083b0512a5bd28
home_dir=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
dry_run=0

for arg in "$@"; do
  case $arg in
    -n | --dry-run) dry_run=1 ;;
    --home=*) home_dir=${arg#*=} ;;
    -h | --help)
      awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
      exit 0
      ;;
    *)
      echo "install-huntaway.sh: unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

if [ ! -d "$home_dir" ]; then
  echo "install-huntaway.sh: $home_dir does not exist." >&2
  echo "Install Herdr, open it once, quit it, then run this again." >&2
  exit 1
fi

mods="huntaway-changes huntaway-chrome huntaway-files huntaway-inbox huntaway-newspace huntaway-pane huntaway-spaces huntaway-status huntaway-tabs"
stamp="$home_dir/.huntaway-commit"

installed() {
  [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$commit" ] || return 1
  [ -f "$home_dir/layouts/huntaway.json" ] || return 1
  [ -f "$home_dir/layouts/huntaway.svg" ] || return 1
  for m in $mods; do
    [ -f "$home_dir/mods/$m/mod.json" ] || return 1
  done
  return 0
}

if installed && [ "$dry_run" = 1 ]; then
  echo "keep    huntaway ($commit already installed)"
  exit 0
fi
if installed; then
  echo "keep    huntaway ($commit already installed)"
  exit 0
fi

if [ "$dry_run" = 1 ]; then
  echo "install huntaway $commit -> $home_dir (layouts/huntaway.*, mods/huntaway-*)"
  exit 0
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/huntaway-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM

echo "fetch   huntaway $commit from $repo_url"
git clone --quiet --no-checkout "$repo_url" "$tmp/repo"
git -C "$tmp/repo" fetch --quiet origin "$commit"
git -C "$tmp/repo" checkout --quiet --force "$commit"

src="$tmp/repo/herdr-huntaway/huntaway"
if [ ! -d "$src/mods" ] || [ ! -f "$src/layouts/huntaway.json" ]; then
  echo "install-huntaway.sh: unexpected upstream layout at $commit" >&2
  exit 1
fi

mkdir -p "$home_dir/layouts" "$home_dir/mods"
rm -f "$home_dir/layouts/huntaway.json" "$home_dir/layouts/huntaway.svg" \
  "$home_dir/layouts/huntaway.json.dotfiles-copy"
cp "$src/layouts/huntaway.json" "$home_dir/layouts/huntaway.json"
cp "$src/layouts/huntaway.svg" "$home_dir/layouts/huntaway.svg"

for m in $mods; do
  dst="$home_dir/mods/$m"
  # Remove a previous copy or an old link into the dotfiles repo.
  rm -rf "$dst"
  cp -R "$src/mods/$m" "$dst"
done

printf '%s\n' "$commit" > "$stamp"
echo "install huntaway $commit -> $home_dir"

if command -v herdr-app >/dev/null 2>&1; then
  for m in $mods; do
    if ! HERDR_APP_HOME="$home_dir" herdr-app check "$home_dir/mods/$m" >/dev/null 2>&1; then
      echo "install-huntaway.sh: herdr-app check failed for $m" >&2
      HERDR_APP_HOME="$home_dir" herdr-app check "$home_dir/mods/$m" >&2 || true
      exit 1
    fi
  done
  echo "checked all huntaway mods"
fi
