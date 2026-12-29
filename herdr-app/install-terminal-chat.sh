#!/bin/sh
# Installs the Agent Chat (terminal-chat) mod from Hon-Lu/herdr-threads at a
# pinned commit into the Herdr app home. It is a separate mod from this
# repo's `agent-chat` fork: it lives at mods/terminal-chat, uses
# data/terminal-chat, and opens from the palette as "Open Agent Chat".
#
#   ~/Documents/dotfiles/herdr-app/install-terminal-chat.sh
#   ~/Documents/dotfiles/herdr-app/install-terminal-chat.sh --dry-run
#   HERDR_APP_HOME=/some/dir install-terminal-chat.sh
#
# link.sh calls this automatically. A marker remembers which commit is
# installed so later link.sh runs skip the download.

set -eu

repo_url=https://github.com/Hon-Lu/herdr-threads.git
# Bump this commit to update Agent Chat; it is read from the repo, not a branch.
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
      echo "install-terminal-chat.sh: unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

if [ ! -d "$home_dir" ]; then
  echo "install-terminal-chat.sh: $home_dir does not exist." >&2
  echo "Install Herdr, open it once, quit it, then run this again." >&2
  exit 1
fi

mod=terminal-chat
stamp="$home_dir/.terminal-chat-commit"

installed() {
  [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$commit" ] || return 1
  [ -f "$home_dir/mods/$mod/mod.json" ] || return 1
  [ -f "$home_dir/mods/$mod/main.js" ] || return 1
  return 0
}

if installed; then
  echo "keep    $mod ($commit already installed)"
  exit 0
fi

if [ "$dry_run" = 1 ]; then
  echo "install $mod $commit -> $home_dir/mods/$mod"
  exit 0
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/terminal-chat-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM

echo "fetch   $mod $commit from $repo_url"
git clone --quiet --no-checkout "$repo_url" "$tmp/repo"
git -C "$tmp/repo" fetch --quiet origin "$commit"
git -C "$tmp/repo" checkout --quiet --force "$commit"

src="$tmp/repo/terminal-chat/mods/terminal-chat"
if [ ! -f "$src/mod.json" ] || [ ! -f "$src/main.js" ]; then
  echo "install-terminal-chat.sh: unexpected upstream mod at $commit" >&2
  exit 1
fi

mkdir -p "$home_dir/mods"
dst="$home_dir/mods/$mod"
rm -rf "$dst"
cp -R "$src" "$dst"
printf '%s\n' "$commit" > "$stamp"
echo "install $mod $commit -> $dst"

if command -v herdr-app >/dev/null 2>&1; then
  if ! HERDR_APP_HOME="$home_dir" herdr-app check "$dst" >/dev/null 2>&1; then
    echo "install-terminal-chat.sh: herdr-app check failed for $mod" >&2
    HERDR_APP_HOME="$home_dir" herdr-app check "$dst" >&2 || true
    exit 1
  fi
  echo "checked $mod"
fi
