FROM node:24.22.1-alpine

RUN apk add --no-cache openssl ca-certificates

COPY mitm-proxy/package*.json /app/mitm-proxy/
WORKDIR /app/mitm-proxy
RUN npm ci --omit=dev
COPY mitm-proxy /app/mitm-proxy

USER node
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
