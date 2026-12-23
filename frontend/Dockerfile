FROM node:26.15.1-alpine3.24 AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN node third-party.mjs --check && npm run build

FROM nginx:alpine3.24
# Require the patched Alpine Brotli decoder and curl runtime packages.
RUN apk add --no-cache --upgrade \
    'busybox>=1.37.0-r35' \
    'brotli-libs>=1.2.1-r0' \
    'curl>=8.23.0-r0'
COPY --chmod=644 nginx-main.conf /etc/nginx/nginx.conf
COPY --chmod=644 nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=644 security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

USER nginx

# Skip the root-oriented image entrypoint. All writable nginx paths live in /tmp.
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
