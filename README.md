# infra.senaev.com

A personal Kubernetes and LLM-agent platform.

I run my own services: my website [senaev.com](nextjs-app/), n8n automations, LLM agents with MCP servers that work with my Obsidian notes and code, a media server and a VPN. They run on rented VPS servers and my own Proxmox servers at home, but the way production runs at work: a merge deploys a change, an alert tells me when something breaks, and it stays secure even though AI agents work inside it.

- **Infrastructure as code:** Terraform creates the Hetzner Cloud server (control plane) and its Tailscale access; scripts bootstrap the Kubernetes (k3s) control plane and the workers; every service is a Helm chart.
- **Network:** several nodes in different places, joined by a Tailscale mesh, dual-stack IPv4 and IPv6.
- **CI/CD:** GitHub Actions finds the services and charts that a change touches, builds only their images, deploys them with Helm and waits until the rollout is ready.
- **Observability:** VictoriaMetrics and Grafana for metrics, a ClickHouse log stack, Datadog, and alerts to Telegram. A Grafana MCP server lets LLM agents read the metrics too.
- **Security:** secrets live in HashiCorp Vault; services authenticate each other with mTLS from a private CA. The agents run without approval prompts, so the limits are outside them: the SSH key stays in a sidecar (an agent can push but can't read the key), each MCP server needs my Google OAuth login, and a command on a node needs my approval in Telegram.
- **[LLM workspaces](#llm-workspaces):** isolated workspaces for coding agents (Claude Code, Codex, OpenCode, Oh My Pi) that work with my repos and use MCP servers to access my notes and telemetry.
- **Backend services in TypeScript and Node.js:** cluster-helper (Telegram and webhooks), obsidian-sync (an MCP server for my notes), and a prompt API that runs Claude Code on a schedule for my daily tasks.

## LLM workspaces

To use the `senaev` workspace from a laptop, paste these functions into a Bash or Zsh terminal
or save them in `~/.bashrc` or `~/.zshrc`. SSH runs `kubectl` on the control plane, so the laptop
only needs SSH access to `root@senaev.com`. Both containers share `/code`.

```bash
rcodex() {
  ssh -t root@senaev.com 'kubectl -n senaev-com exec -it deploy/senaev-codex -c codex -- codex agents --remote unix:// -C /code'
}

rclaude() {
  ssh -t root@senaev.com 'kubectl -n senaev-com exec -it deploy/senaev-claude-code -c claude-code -- claude'
}
```

Run `rcodex` to browse sessions on the running Codex daemon or start a new one.
Run `rclaude` to start a new interactive Claude Code session in `/code`.
