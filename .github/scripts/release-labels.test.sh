#!/usr/bin/env bash
# Checks release-labels.sh, and that its answer gives the right version. Run it directly; it exits
# non-zero if any answer is wrong.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fail=0
expect() { # <pull requests, one per line> <wanted labels> <wanted next-version output after 1.2.3>
  local got next
  got="$(printf '%s\n' "$1" | "$here/release-labels.sh")" || got=error
  if next="$("$here/next-version.sh" 1.2.3 "$got" 2>/dev/null | tr '\n' ' ' | sed 's/ $//')"; then :; else next=error; fi
  local shown="${1//$'\n'/ | }"
  if [ "$got" != "$2" ] || [ "$next" != "$3" ]; then
    echo "FAIL  [$shown]  wanted [$2] -> [$3]  got [$got] -> [$next]"; fail=1
  else
    echo "ok    [$shown] -> [$got] -> $next"
  fi
}
expect ""                                      ""                    "bump=patch version=1.2.4"
expect "#7"                                    "patch"               "bump=patch version=1.2.4"
expect "#7 bug documentation"                  "bug documentation patch" "bump=patch version=1.2.4"
expect "#7 skip-release"                       "skip-release"        "bump=none version="
expect $'#7 skip-release\n#8 skip-release'     "skip-release skip-release" "bump=none version="
# The case that stopped releases: skip-release merged first, unlabelled pull requests after it.
expect $'#7 skip-release\n#8'                  "patch"               "bump=patch version=1.2.4"
expect $'#7 skip-release\n#8 \n#9 bug'         "patch bug patch"     "bump=patch version=1.2.4"
expect $'#7 skip-release\n#8 minor'            "minor"               "bump=minor version=1.3.0"
expect $'#7\n#8 minor\n#9 major'               "patch minor major"   "bump=major version=2.0.0"
expect $'\n\n#7 skip-release\n\n#8\n'          "patch"               "bump=patch version=1.2.4"
exit $fail
