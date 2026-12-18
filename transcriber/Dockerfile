# The speaker separation models, checked against their SHA-256.
FROM debian:bookworm-slim AS models
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl bzip2 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /models
RUN curl -fsSLO https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2 \
    && curl -fsSLO https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx \
    && printf '%s\n' \
        '24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488  sherpa-onnx-pyannote-segmentation-3-0.tar.bz2' \
        'f1ee61be04000b50392a63442e5dd9feaea7e81dddd494d3647cf1c3d88a1498  3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx' \
        | sha256sum -c - \
    && tar xjf sherpa-onnx-pyannote-segmentation-3-0.tar.bz2 \
    && rm sherpa-onnx-pyannote-segmentation-3-0.tar.bz2

# glibc, not Alpine: the prebuilt sherpa-onnx library needs it.
FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY --from=models /models /models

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
