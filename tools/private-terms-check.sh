#!/bin/sh
# Refuse a commit whose added lines (or message) match the maintainer's private-term list: host and tailnet
# names, private repository names, home paths. The list lives outside this public repository, so the names
# are never published here: one extended regular expression per line, `#` comments allowed, matched without
# regard to case. Its path: $RWEB_PRIVATE_TERMS, else ${XDG_CONFIG_HOME:-$HOME/.config}/rweb/private-terms.
# Without the file the check is skipped with a notice (a contributor without the list commits as usual).
#
# Usage: tools/private-terms-check.sh staged     (pre-commit: the staged diff's added lines)
#        tools/private-terms-check.sh msg FILE   (commit-msg: the message)
set -eu
list=${RWEB_PRIVATE_TERMS:-${XDG_CONFIG_HOME:-$HOME/.config}/rweb/private-terms}
if [ ! -r "$list" ]; then
  echo "private-terms-check: no list at $list; skipped" >&2
  exit 0
fi
pats=$(mktemp)
trap 'rm -f "$pats"' EXIT
grep -v -E '^[[:space:]]*(#|$)' "$list" >"$pats" || true
[ -s "$pats" ] || exit 0

case ${1:-} in
staged)
  # Added lines only, with the file each came from; a binary file shows no added lines.
  hits=$(git diff --cached --no-color --no-ext-diff -U0 --diff-filter=ACMR |
    awk '/^\+\+\+ b\//{f=substr($0,7); next} /^\+/{print f ": " substr($0,2)}' |
    grep -i -E -f "$pats" || true)
  what="staged changes"
  ;;
msg)
  hits=$(grep -v '^#' "${2:?message file}" | grep -i -E -f "$pats" || true)
  what="commit message"
  ;;
*)
  echo "usage: $0 staged | msg FILE" >&2
  exit 2
  ;;
esac
if [ -n "$hits" ]; then
  echo "private-terms-check: the $what match the private-term list ($list):" >&2
  printf '%s\n' "$hits" | cut -c1-200 >&2
  exit 1
fi
