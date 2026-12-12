# Intel's GPU device plugin, republished to ghcr.io/senaev/intel-gpu-plugin unchanged.
# Intel publishes it only on Docker Hub, and senaev-media cannot download Docker Hub image
# layers: the pull of intel/intel-gpu-plugin hangs there. The node pulls from ghcr.io.
# Raise the tag and the digest together; the chart is templates/intel-gpu-plugin.yaml.
FROM intel/intel-gpu-plugin:0.37.3@sha256:020e26fc01a9f22431af8e51b97506767a32f7e50599057546611d8399a0b28b
LABEL org.opencontainers.image.source=https://github.com/senaev/infra.senaev.com
