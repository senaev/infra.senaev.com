FROM node:24.22.1-alpine

# openssl makes the certificates at start. ca-certificates is the system trust list that the
# clients get, plus the proxy CA.
RUN apk add --no-cache openssl ca-certificates

WORKDIR /app

# Built from the repository root: mitm-proxy links senaev-utils with a file: dependency, so the
# library's manifest has to exist before `npm ci` can resolve it.
COPY senaev-utils/package*.json ./senaev-utils/
COPY mitm-proxy/package*.json ./mitm-proxy/

# senaev-utils is linked as a symlink, and Node resolves a module's own imports from its real
# path -- so its dependencies must be installed next to the library itself.
WORKDIR /app/senaev-utils
RUN npm ci --omit=dev

WORKDIR /app/mitm-proxy
RUN npm ci --omit=dev

COPY senaev-utils/src /app/senaev-utils/src
COPY mitm-proxy /app/mitm-proxy

# The shared folder is an emptyDir, writable by any user.
USER node
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
