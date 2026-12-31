FROM node:22-alpine

# better-sqlite3 is a native module and requires build tools to compile
RUN apk add --no-cache python3 make g++

# Pinned: a new version can change how the bot reads its config (see entrypoint.sh).
RUN npm install -g @grinev/opencode-telegram-bot@0.31.0

COPY opencode-telegram-bot/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
