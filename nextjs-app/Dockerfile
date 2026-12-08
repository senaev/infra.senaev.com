FROM node:24.22.0-slim AS builder

# Built from the repository root: nextjs-app links senaev-utils with a file:
# dependency, so the library's manifest has to exist before `npm ci` can
# resolve it.
WORKDIR /app
COPY senaev-utils/package*.json ./senaev-utils/
COPY nextjs-app/package*.json ./nextjs-app/

# senaev-utils is linked as a symlink, and Node resolves a module's own imports
# from its real path, so the library's dependencies are installed next to it.
WORKDIR /app/senaev-utils
RUN npm ci --omit=dev --no-audit --no-fund

WORKDIR /app/nextjs-app
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json /app/
COPY senaev-utils/src /app/senaev-utils/src
COPY nextjs-app ./
ENV NODE_ENV=production
RUN npm run build

FROM node:24.22.0-slim

WORKDIR /app/nextjs-app
ENV NODE_ENV=production

COPY --from=builder --chown=node:node /app/nextjs-app/.next/standalone /app/
COPY --from=builder --chown=node:node /app/nextjs-app/public ./public
COPY --from=builder --chown=node:node /app/nextjs-app/.next/static ./.next/static

USER node
# 8443: mTLS for Traefik and vmagent; 8080: only `/api/health`, for the kubelet probes.
EXPOSE 8080 8443
# server/main.ts, bundled by `npm run build`; it serves the standalone build itself.
CMD ["node", "main.js"]
