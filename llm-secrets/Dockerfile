FROM node:24.22.1-alpine

RUN apk add --no-cache openssl ca-certificates

COPY llm-secrets/package*.json /app/llm-secrets/
WORKDIR /app/llm-secrets
RUN npm ci --omit=dev
COPY llm-secrets /app/llm-secrets

USER node
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
