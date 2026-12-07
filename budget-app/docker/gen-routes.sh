#!/bin/sh
# Prints nginx locations for the app's dynamic pages.
#
# The export writes a page with a variable part as a file named after the
# variable, e.g. transaction/[id].html. This turns each one into a rule so
# that /transaction/123 is answered with that file.
set -eu
out="$1"
cd "$out"
find . -name '*\[*\]*.html' | sort | while read -r file; do
  path="${file#.}"                      # /transaction/[id].html
  route="${path%.html}"                 # /transaction/[id]
  # [id] → one path segment; everything else is matched as written.
  pattern="$(printf '%s' "$route" | sed -e 's/\./\\./g' -e 's/\[[^]]*\]/[^\/]+/g')"
  # A real page at that address still wins (e.g. a later /transaction/new.html).
  printf 'location ~ "^%s/?$" { add_header Cache-Control "no-cache" always; try_files $uri $uri.html "%s" =404; }\n' "$pattern" "$path"
done
