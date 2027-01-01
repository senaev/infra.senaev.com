FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Built from the repository root: transcriber links senaev-utils with a file: dependency, so the
# library's manifest has to exist before `npm ci` can resolve it.
COPY senaev-utils/package*.json ./senaev-utils/
COPY transcriber/package*.json ./transcriber/

# senaev-utils is linked as a symlink, and Node resolves a module's own imports from its real
# path -- so its dependencies must be installed next to the library itself.
WORKDIR /app/senaev-utils
RUN npm ci --omit=dev

WORKDIR /app/transcriber
RUN npm ci --omit=dev

COPY senaev-utils/src /app/senaev-utils/src
COPY transcriber /app/transcriber

USER node
EXPOSE 8081 8443
CMD ["npm", "start"]
