# The CoupleFlow web app: a static export of the Expo app, served by nginx.
#
# Nothing about one install is baked in. The build puts placeholders where the
# API address and sign-in client IDs go, and the container fills them in from
# its environment when it starts (docker/40-runtime-config.sh):
#
#   API_URL               required, e.g. https://api.example.com
#   GOOGLE_WEB_CLIENT_ID  optional, Google sign-in in the browser
#   APPLE_WEB_CLIENT_ID   optional, Apple Services ID for sign-in in the browser
#
# Build:  docker build -t coupleflow-web budget-app
# Run:    docker run -p 8080:8080 -e API_URL=http://localhost:8081 coupleflow-web

# The export is plain JavaScript, so it is built once on the build machine's own
# architecture, however many architectures the final image is published for.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app

# .npmrc carries the install settings the lock file was made with.
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

COPY . .

ENV EXPO_PUBLIC_API_URL=__COUPLEFLOW_API_URL__ \
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=__COUPLEFLOW_GOOGLE_WEB_CLIENT_ID__ \
    EXPO_PUBLIC_APPLE_WEB_CLIENT_ID=__COUPLEFLOW_APPLE_WEB_CLIENT_ID__ \
    EXPO_NO_TELEMETRY=1 \
    CI=1
RUN npx expo export -p web --output-dir /out \
 && sh docker/gen-routes.sh /out > /routes.conf

# Runs as a non-root user and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /routes.conf /etc/nginx/coupleflow-routes.conf
COPY --chmod=755 docker/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
# Owned by the nginx user so the start-up script can fill in the placeholders.
COPY --from=build --chown=101:101 /out /usr/share/nginx/html

# Release version, shown at /version.txt
ARG VERSION=dev
USER root
RUN echo "$VERSION" > /usr/share/nginx/html/version.txt && chown 101:101 /usr/share/nginx/html /usr/share/nginx/html/version.txt
USER 101

EXPOSE 8080
