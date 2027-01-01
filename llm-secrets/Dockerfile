FROM node:24.22.1-alpine

RUN apk add --no-cache openssl ca-certificates

# Node resolves the imports of the linked senaev-utils from its real path, so its dependencies are
# installed next to it.
COPY senaev-utils/package*.json /app/senaev-utils/
COPY llm-secrets/package*.json /app/llm-secrets/
WORKDIR /app/senaev-utils
RUN npm ci --omit=dev
WORKDIR /app/llm-secrets
RUN npm ci --omit=dev
COPY senaev-utils/src /app/senaev-utils/src
COPY llm-secrets /app/llm-secrets

USER node
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
