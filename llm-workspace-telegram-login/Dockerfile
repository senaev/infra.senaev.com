FROM node:24.22.1-bookworm-slim

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# procps: the Codex CLI calls ps to look for its daemon.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates procps tini \
    && rm -rf /var/lib/apt/lists/*

# The bot runs `claude auth`, `claude mcp` and `codex login` against the login folders of the
# claude-code and codex pods. Keep each pin equal to the one in claude-code/Dockerfile and
# codex/Dockerfile: raise them together in a pull request.
RUN npm install --global --no-audit --no-fund @anthropic-ai/claude-code@2.1.325 \
    && claude --version
RUN npm install --global --no-audit --no-fund @openai/codex@0.170.0 \
    && codex --version

# The HOME of the claude-code container, mounted when the workspace enables Claude Code.
ENV HOME=/home/claude \
    DISABLE_UPDATES=1

# Built from the repository root: it links senaev-utils with a file: dependency, as the other
# services do. Its own dependencies are installed next to it, because Node resolves a linked
# module's imports from its real path.
COPY senaev-utils/package*.json /app/senaev-utils/
COPY llm-workspace-telegram-login/package*.json /app/llm-workspace-telegram-login/
WORKDIR /app/senaev-utils
RUN npm ci --omit=dev
WORKDIR /app/llm-workspace-telegram-login
RUN npm ci --omit=dev
COPY senaev-utils/src /app/senaev-utils/src
COPY llm-workspace-telegram-login /app/llm-workspace-telegram-login

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/app/llm-workspace-telegram-login/node_modules/.bin/tsx", "/app/llm-workspace-telegram-login/src/main.ts"]
