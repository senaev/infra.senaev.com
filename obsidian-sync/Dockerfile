FROM node:24.22.0-alpine

WORKDIR /app

# Built from the repository root: obsidian-sync links senaev-utils with a file:
# dependency, so the library's manifest has to exist before `npm ci` can
# resolve it.
COPY senaev-utils/package*.json ./senaev-utils/
COPY obsidian-sync/package*.json ./obsidian-sync/

# senaev-utils is linked as a symlink, and Node resolves a module's own imports
# from its real path -- so pino/jose/rxjs must be installed next to the library
# itself. They are unreachable in the service's node_modules from /app/senaev-utils.
WORKDIR /app/senaev-utils
RUN npm ci --omit=dev

WORKDIR /app/obsidian-sync
RUN npm ci --omit=dev

COPY senaev-utils/src /app/senaev-utils/src
COPY obsidian-sync /app/obsidian-sync

RUN chown -R node:node /app

# uid 1000: the init container of the deployment gives it the vault.
USER node

EXPOSE 8443
CMD ["npm", "start"]
