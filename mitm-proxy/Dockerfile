FROM node:24.22.1-alpine

# openssl makes the certificates at start. ca-certificates is the system trust list that the
# clients get, plus the proxy CA.
RUN apk add --no-cache openssl ca-certificates

# senaev-utils is a pinned npm release, so the image does not change with the library.
COPY mitm-proxy/package*.json /app/mitm-proxy/
WORKDIR /app/mitm-proxy
RUN npm ci --omit=dev
COPY mitm-proxy /app/mitm-proxy

# The shared folder is an emptyDir, writable by any user.
USER node
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
