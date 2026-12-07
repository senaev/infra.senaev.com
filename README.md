# infra.senaev.com

A personal Kubernetes and LLM-agent platform.

I run my own services: my website [senaev.com](nextjs-app/), n8n automations, LLM agents with MCP servers that work with my notes and code, a media server and a VPN. They run on rented VPS servers and my own servers at home, but the way production runs at work: a merge deploys a change, an alert tells me when something breaks, and it stays secure even though AI agents work inside it.

- **Infrastructure as code:** Terraform creates the Hetzner Cloud server (control plane) and its Tailscale access; scripts bootstrap the Kubernetes (k3s) control plane and the workers; every service is a Helm chart.
- **Network:** six nodes in different places, joined by a Tailscale mesh, dual-stack IPv4 and IPv6.
- **CI/CD:** GitHub Actions finds the services and charts that a change touches, builds only their images, deploys them with Helm and waits until the rollout is ready.
- **Observability:** VictoriaMetrics and Grafana for metrics, a ClickHouse log stack, Datadog, and alerts to Telegram. A Grafana MCP server lets LLM agents read the metrics too.
- **Security:** secrets live in HashiCorp Vault; services authenticate each other with mTLS from a private CA. The agents run without approval prompts, so the limits are outside them: the SSH key stays in a sidecar (an agent can push but can't read the key), each MCP server needs my Google login, and a command on a node needs my approval in Telegram.
- **LLM workspaces:** isolated workspaces for coding agents (Claude Code, Codex, OpenCode) that work with my repos and use MCP servers to access my notes and telemetry.
- **Backend services in TypeScript and Node.js:** cluster-helper (Telegram and webhooks), obsidian-sync (an MCP server for my notes), and a prompt API that runs Claude Code on a schedule for my daily tasks.

**Result:** since November 2026, the scheduled Claude Code agent has run 14 job search rounds. I applied for 11 positions it found and added 8 job sources it proposed.
