#!/bin/sh
# Fills in this install's settings when the container starts.
#
# The web app is built once, with placeholders where the API address and the
# sign-in client IDs go. This replaces them in the JavaScript bundle with the
# container's environment, so one image serves any install.
set -eu

html=/usr/share/nginx/html

if [ -z "${API_URL:-}" ]; then
  echo "coupleflow-web: API_URL is not set. Set it to the address browsers use to reach the API, e.g. https://api.example.com" >&2
  exit 1
fi

# The values end up inside quoted JavaScript strings.
check() {
  case "$2" in
    *\"*|*\'*|*\\*|*'
'*) echo "coupleflow-web: $1 contains a quote, backslash or line break" >&2; exit 1 ;;
  esac
}
check API_URL "$API_URL"
check GOOGLE_WEB_CLIENT_ID "${GOOGLE_WEB_CLIENT_ID:-}"
check APPLE_WEB_CLIENT_ID "${APPLE_WEB_CLIENT_ID:-}"

# A full address is needed. Without http:// or https:// the browser reads it as
# a path on the web app's own address, and every API call lands on this server.
case "$API_URL" in
  http://?*|https://?*) ;;
  *) echo "coupleflow-web: API_URL must start with http:// or https:// (got \"$API_URL\"), e.g. https://api.example.com" >&2; exit 1 ;;
esac

# No trailing slash: the app appends paths such as /users/login.
api_url="${API_URL%/}"

# Escape what sed treats specially in a replacement.
esc() { printf '%s' "$1" | sed -e 's/[&|]/\\&/g'; }

find "$html/_expo" -type f -name '*.js' | while read -r file; do
  if grep -q '__COUPLEFLOW_' "$file"; then
    sed -i \
      -e "s|__COUPLEFLOW_API_URL__|$(esc "$api_url")|g" \
      -e "s|__COUPLEFLOW_GOOGLE_WEB_CLIENT_ID__|$(esc "${GOOGLE_WEB_CLIENT_ID:-}")|g" \
      -e "s|__COUPLEFLOW_APPLE_WEB_CLIENT_ID__|$(esc "${APPLE_WEB_CLIENT_ID:-}")|g" \
      "$file"
  fi
done

echo "coupleflow-web: API address set to $api_url"
