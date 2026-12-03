# 2026-12-03 — Infrastructure security review

The review covers repository revision `7fbdda62` and GitHub settings read on 2026-12-03.
The [project plan](README.md#plan) defines priorities, sequencing, and owners. P0 calls for
immediate credential triage. P1 covers high-impact boundaries and recovery prerequisites.
P2 covers staged hardening.

## Scope and existing controls

- **Platform.** Reviewed K3s bootstrap, cloud and tailnet provisioning, ingress, Helm, workload
  privileges, and network policy. Rendering all 12 charts with deployment namespaces and
  shared values produced 64 direct workload objects, 17 NetworkPolicies, and 20 Traefik route
  objects. Fourteen workloads used a host port, host networking, host PID, or privileged execution.
  The render covers direct Helm output. Operators and live overrides can generate additional
  objects.
- **Applications.** Reviewed OAuth, mTLS and caller scopes, public API and test surfaces,
  node-command approvals, and code and LLM-workspace trust boundaries. Existing Google OIDC,
  PKCE S256, resource-specific audiences, certificate identity checks, and owner approvals
  provide a foundation. The [approved node commands project](../2026-11-15-10-44-approved-node-commands/README.md)
  documents the expected approval flow.
- **Delivery.** Reviewed five Actions workflows, the deployment planner, SSH and Helm
  deployment, 14 service Dockerfiles, and 13 npm lockfiles. The pipeline has functional checks,
  main-only production deployment, serialized runs, and npm trusted publishing. GitHub's
  default workflow token is read-only and secret push protection is enabled.
- **Secrets and recovery.** Reviewed Vault bootstrap, External Secrets, internal PKI, Terraform
  state, log collection, and backup coverage. Recent changes scoped ingress and monitoring
  RBAC and added mTLS renewal alerts. Earlier owner-side checks are recorded in the
  [mTLS project](../2026-11-22-01-00-mtls-between-node-services/README.md#who-can-read-the-ca-key-2026-12-03).

Production reachability, current credential validity, effective host and cloud policy, and
successful restore remain owner-side verification items. The review used static analysis,
offline rendering, local tests, and GitHub repository metadata.

## Findings and acceptance checks

### SEC-01 — Credential response

Review GitHub secret-scanning alerts and the redacted history-scan candidates with the
credential owners. Keep disposition, access logs, and incident evidence in private operator
records. A detector hit warrants triage. Confirm fixture and example status with the owner,
revoke or rotate real affected credentials, and check dependent consumers with replacements.
Make fixture exceptions specific to the fixture and keep push protection enabled. Track follow-up
on the [GitHub security dashboard](https://github.com/senaev/infra.senaev.com/security).
[GitHub leaked-secret guidance](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret).

### SEC-02 — Control-plane and enrollment access

The K3s install path sets broad read permissions for its administrator kubeconfig. Worker
bootstrap uses the server enrollment credential and passes it through process arguments.
Pre-stage dedicated administrator and deployment identities, restrict the on-host admin file,
and use a worker-scoped enrollment credential through a protected token file. Verify
permissions after restart and reprovisioning, confirm approved administration and deployment
still work, and enroll a recoverable worker before rolling out.
[Control-plane bootstrap](../../provisioning/control-plane/bootstrap-control-plane.sh) ·
[Worker bootstrap](../../provisioning/worker/bootstrap-worker.sh) ·
[K3s cluster access](https://docs.k3s.io/cluster-access) · [K3s tokens](https://docs.k3s.io/cli/token).

### SEC-03 — Deployment trust and change control

Both deployment steps share a stored SSH credential and lack independent verification of
the server key. Some PR-capable jobs request package or release writes, or inherit secrets.
The observed `main` protections block force-pushes and deletion. Required status checks and
reviews were unset, and the production jobs run outside a protected deployment environment.

Use an out-of-band verified host key or fingerprint and separate upload and deployment
identities. Split cluster-wide bootstrap and CRD changes from steady-state chart permissions.
Give PR validation read-only access and scope publication credentials to trusted jobs.
Configure required checks and a production environment with branch restrictions and approval
controls that fit the maintainer's release workflow. In staging, verify a mismatched host key
is rejected, upload cannot deploy, PRs can validate, and only the approved release path
can publish and deploy.
[Deployment workflow](../../.github/workflows/deploy.yml) ·
[Obsidian release workflow](../../.github/workflows/obsidian-personal-tools.yml) ·
[GitHub Actions security](https://docs.github.com/en/actions/reference/security/secure-use) ·
[Branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) ·
[Deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

### SEC-04 — Public edge, administrative access, and diagnostics

Traefik v3.2 is outside vendor security support. Public routes include administrative and test
surfaces. The web ad diagnostics handle user-controlled output, and a request-debug service
can feed request data into broad pod-log collection. Upgrade Traefik on a supported line with
matching CRDs and an immutable image, preserving its namespace-scoped read-only RBAC.
Review each route's audience, access controls, and ownership. Put administrative surfaces
behind tailnet or explicit authentication where appropriate. Retire public diagnostics or
isolate them on a dedicated origin with restricted headers and sanitized output.

Verify ingress and auth status codes, certificate issuance and renewal, VPN passthrough, and
IPv4 and IPv6 behavior. If diagnostics are retained, verify they run on an origin without
first-party cookies and reject unapproved CORS origins. Use synthetic data to check that
diagnostic and proxy logs omit request bodies, cookies, and authorization headers.
[Traefik configuration](../../provisioning/helm/traefik/values.yaml) ·
[Diagnostic chart](../../provisioning/helm/test) ·
[Log collection configuration](../../provisioning/helm/telemetry/clickhouse-logs/values.yaml) ·
[Traefik release support](https://doc.traefik.io/traefik/deprecation/releases/) ·
[OWASP browser output guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).

### SEC-05 — Service identity, connector sessions, and approvals

Some authenticated workload identities reach more routes than their job needs. The public
integration uses a broadly authorized bot credential. The node-command executor trusts the
calling service for the approval decision. Connector refresh tokens have a long lifetime
and lack per-session revocation and reuse detection. Some privileged automation relies on
network identity alone. Command workers inherit credentials from the service that runs them.

- Isolate monitoring in a scrape-only mTLS scope and test the caller/route matrix, including
  rejection of private operations from monitoring and publishing identities.
- Give public integrations dedicated bot identities, allowlisted operations and
  destinations, and scoped revocable client credentials. Verify the supported external
  notifications with those identities.
- Bind a single-use, expiring approval grant to the operation, target, request, and approver.
  Have a separate approval authority issue it and the executor verify it. Test replay,
  mismatched operation, timeout, and the existing owner approval flow.
- Add refresh-token rotation with reuse detection or sender constraint, and per-session
  revocation. Test active clients, concurrent refresh, revocation, expired tokens, and
  audience mismatch.
- Authenticate each privileged automation and LLM prompt API caller. Separate webhook
  ingress from editor access and migrate required workflow inputs before blocking
  environment access. Isolate command workers from service keys, shared authentication
  stores, and broad SSH signing access. Broker short-lived GitHub App credentials for
  authorized repositories and verify an ordinary job sees only its intended inputs.
- Give Grafana MCP a read-only service account or a narrowly scoped equivalent. Limit
  administrative credentials to provisioning, set token lifetimes, and test rotation and
  denied writes.
- Verify webhook origin where the provider supports it and scope side effects to the
  approved operation. Validate MCP Origins when present, bound request processing, and
  keep sensitive callback URLs and private workflow text out of logs.

[Shared mTLS implementation](../../senaev-utils/src/utils/mtls) ·
[OAuth service](../../cluster-helper/src/oauth) · [Node-command service](../../node-shell) ·
[OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) ·
[n8n security settings](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/security.md) ·
[Grafana service accounts](https://grafana.com/docs/grafana/latest/administration/service-accounts/) ·
[GitHub App installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) ·
[MCP transport requirements](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#security-warning).

### SEC-06 — Vault bootstrap and secret distribution

Bootstrap retains reusable root material and sends an administrator credential over the
notification channel. The Vault listener and External Secrets connection use plaintext inside
the cluster. A shared store uses a Vault role that can read the entire KV mount.

Establish a scoped administrative login and exercise a break-glass procedure before revoking
the bootstrap token. Separate recovery material from routine operations and remove credential
delivery through chat, process arguments, and logs. Verify backend TLS from the approved
clients, apply caller-specific network policy, and split Vault paths and roles by consumer
or trust boundary. Constrain store use and audit effective RBAC, including the ability to
create workloads, exec, mint service-account tokens, or request certificates. Test
reconciliation and credential rotation, confirm a consumer cannot read another's secret,
and verify unseal and recovery with protected backup material.
[Vault bootstrap](../../provisioning/control-plane/bootstrap-vault.sh) ·
[Vault chart](../../provisioning/helm/vault) ·
[Vault production hardening](https://developer.hashicorp.com/vault/docs/concepts/production-hardening) ·
[External Secrets security practices](https://external-secrets.io/latest/guides/security-best-practices/) ·
[Kubernetes RBAC practices](https://kubernetes.io/docs/concepts/security/rbac-good-practices/).

### SEC-07 — Namespace, host, and tailnet boundaries

The rendered NetworkPolicies select individual workloads. Unmatched workloads rely on
other boundaries. Several media, monitoring, and administrative workloads need host access
or expose host listeners. Adopt namespace ingress and egress isolation with explicit DNS,
monitoring, and integration allowances. Use version-pinned Pod Security Admission
`audit` and `warn` before enforcing a baseline, so privileged components can move to dedicated
boundaries. Default service accounts to token opt-out and use scoped accounts where needed.

Inventory each host listener and effective cloud, host, and tailnet policy for both IP
families. Restrict management paths to intended peers. Track privileged exceptions with an
owner and review date. Verify required media acceleration, VPN traffic, DNS, and monitoring
from intended sources, and exercise denied flows in staging. Pilot network changes on a
recoverable node and follow the documented tailnet continuity procedures.
[K3s hardening guide](https://docs.k3s.io/security/hardening-guide) ·
[Kubernetes security checklist](https://kubernetes.io/docs/concepts/security/security-checklist/) ·
[NetworkPolicy behavior](https://kubernetes.io/docs/concepts/services-networking/network-policies/) ·
[Tailscale access control](https://tailscale.com/docs/features/access-control).

### SEC-08 — Disaster recovery and security signals

The source configures standalone Vault file storage on one node. The K3s bootstrap leaves
Secrets encryption and API audit flags unset. The repository has an alerting heartbeat and
certificate alerts. Confirm effective encryption, audit devices, and backup schedules with the
owner before changing these controls.

Define backup frequency, retention, recovery point and recovery time for K3s, Vault, and
critical application data. Back up the actual K3s datastore and matching server token in
protected off-node storage. Test a consistent backup and restore for Vault's configured
storage backend, and rehearse internal CA recovery or trust rotation. Store recovery material
with separate access and test restoring onto an isolated target.

Enable Secrets encryption with a tested migration and rollback. Collect Kubernetes audit
metadata and protected Vault audit records with retention and access controls. Add alert
coverage for credential and administrative events, stale backups, and monitoring loss.
Generate benign synthetic events and verify attribution, alert delivery, and log filtering.
[K3s backup and restore](https://docs.k3s.io/datastore/backup-restore) ·
[K3s Secrets encryption](https://docs.k3s.io/security/secrets-encryption) ·
[Vault audit best practices](https://developer.hashicorp.com/vault/docs/audit/best-practices).

### SEC-09 — Dependency and artifact integrity

Dependabot reported five open dependency alerts, including one high-severity runtime
alert. The Obsidian sync dependency tree resolved `minimatch@11.0.5`. Update affected
trees to a release covering all applicable advisories and verify the resulting lockfiles
and tests. All 21 external Action references used tags and the 17 Docker base
image references lacked digest pins. Some build tools use unverified downloads. The root
build context can include local provisioning inputs. Helm deploys through a mutable
`latest` alias, so a chart rollback can select a newer image.

Pin actions to reviewed SHAs or use a workflow dependency lockfile, pin verified base
digests, check download and chart provenance, and narrow build contexts. Add dependency
review and secret, image, and rendered-policy scanning to the existing CI gate. Baseline
findings and assign exceptions an owner and expiration. Pass build-produced digests and
provenance through the existing coordinator and retain the prior deployment digest.
Verify that synthetic files stay outside the build context, that the running digest matches
the build record, and that rollback restores the previous digest without a rebuild.
[CI checks](../../.github/workflows/check.yml) ·
[Image workflow](../../.github/workflows/build-service.yml) ·
[Build context](../../.dockerignore) ·
[High-severity dependency advisory](https://github.com/advisories/GHSA-cf2h-pxjq-68xw) ·
[Related match escaping advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4) ·
[Related memory advisory](https://github.com/advisories/GHSA-hqmv-qgp3-jx75) ·
[Workflow dependency lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles) ·
[Kubernetes image digests](https://kubernetes.io/docs/concepts/containers/images/) ·
[Build attestations](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations).

### SEC-10 — Terraform state and provisioning

The checked-in configuration declares no state backend. It renders a preauthorized one-use
enrollment key through cloud-init, which can retain sensitive material in state and
provisioning records. The apply wrapper automatically approves changes and attempts
imports on failure.

Confirm the effective backend, move state to encrypted and versioned storage with locking
and limited access, and protect plans and bootstrap output. Use narrowly scoped cloud and
tailnet credentials and short-lived enrollment, preserving the required node reachability
settings. Separate reviewed plan and apply from recovery imports. Test state restoration,
lock contention, and provisioning from a reviewed plan in a recoverable environment.
[Terraform configuration](../../terraform) · [Apply wrapper](../../scripts/apply-terraform.sh) ·
[Terraform sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) ·
[Tailscale key management](https://tailscale.com/docs/reference/key-secret-management).
