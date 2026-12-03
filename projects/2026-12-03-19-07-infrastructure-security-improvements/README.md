# 2026-12-03 — Infrastructure security improvements

- [ ] Reduce the risk of credential exposure and privileged access across the cluster, applications, and delivery pipeline, and verify that critical services can be recovered.

## Goal

Give each person, workload, and CI job only the access it needs. Keep public services and
administrative interfaces on explicit trust boundaries. Make deployed artifacts traceable to a
reviewed commit, and prove that the control plane and secret store can be restored.

## Context

The [security review](2026-12-03-19-07-security-review.md) covers `main` at `7fbdda62`. It
combines three independent reviews of platform security, application authorization, and CI/CD
with a review of Vault, recovery, monitoring, and GitHub settings. See the
[worklog](project-worklog.md) for what was checked.

Build on the existing [mTLS and RBAC work](../2026-11-22-01-00-mtls-between-node-services/README.md)
and [workspace credential isolation](../2026-11-16-20-55-isolate-mcp-credentials/README.md).
The [node recovery constraints](../../AGENTS.md#sensitive-nodes-proxmox-senaev-media-proxmox-madrid-and-senaev-madrid)
apply to every host and tailnet change.

## Plan

| Work item | Priority | Owner | Done when |
|---|---|---|---|
| SEC-01 Credential response | P0 triage | Repository and tailnet owner | Open alerts and history candidates have an owner-recorded disposition. Any affected credential is revoked or rotated, dependents work with replacements, and relevant access logs are reviewed. |
| SEC-02 Control-plane and worker enrollment access | P1 | Platform maintainer | Admin kubeconfig permissions persist across reinstall and restart. Operators, deploy jobs, and worker enrollment use distinct, scoped credentials. |
| SEC-03 Deploy authentication and repository protections | P1 | CI maintainer | Both deployment steps verify the server identity. PR checks use read-only access, production credentials are gated, and main requires passing checks. |
| SEC-04 Supported public edge and diagnostic routes | P1 | Edge and app maintainers | Traefik runs a security-supported release. Admin and test routes have explicit access requirements, and public diagnostics use fixed or sanitized output. |
| SEC-05 Application authorization and privileged tools | P1 | App maintainers | Monitoring has scrape-only access. The executor enforces single-use approvals. Automation and command workers use scoped credentials, and connector sessions support replay detection. |
| SEC-06 Vault credentials, transport, and access | P1 | Secret-store maintainer | Routine administration uses scoped identities. Bootstrap and recovery material have separate custody. Vault clients verify TLS and Vault policies limit secret reads to the intended consumers. |
| SEC-07 Workload, node, and network isolation | P2 | Platform maintainer | Namespace policies and service-account permissions match the traffic and access inventory. Necessary host privileges have documented exceptions and tested containment. |
| SEC-08 Backup, audit, and detection | P1 restore drill, P2 audit rollout | Platform and telemetry maintainers | Restore the cluster datastore and Vault from protected backups in isolation. Detect and attribute selected security events without ingesting sensitive payloads. |
| SEC-09 Dependency and artifact integrity | P1 alert fixes, P2 delivery rollout | CI and app maintainers | Applicable high-severity alerts are remediated. CI pins tooling, checks dependencies and rendered manifests, and deploys a verified image digest that can be rolled back. |
| SEC-10 Terraform state and enrollment | P2 | Infra maintainer | State is access-controlled, encrypted, recoverable, and locked. Provisioning uses reviewed plans and protects enrollment credentials throughout their lifecycle. |

1. Triage SEC-01 privately first. Patch applicable dependency alerts and prepare the edge and
   diagnostic changes in parallel. Establish scoped deployment access in SEC-03 before changing
   the admin kubeconfig in SEC-02.
2. Record recovery objectives and exercise SEC-08 before changing Vault seal handling, enabling
   datastore encryption, or rotating cluster bootstrap credentials. Deliver the Vault and app
   authorization changes in small PRs with a rollback for each cutover.
3. Pilot the remaining changes on workloads and nodes with a recovery path. Review Pod Security
   warnings and allowlisted traffic before enforcement. Keep the existing deploy coordinator
   and use its build output to pass verified digests.

## Verification

- Render affected Helm charts and run the repository checks. Add authorization tests with
  synthetic identities, configuration tests for policy and permissions, and a rollback drill
  for the image digest pilot.
- Have the owner verify effective host permissions, firewall and tailnet rules, Kubernetes
  RBAC, and Vault access on the intended systems. Exercise one node at a time under the
  repository recovery constraints. Verify management reachability and service health at each step.
- Verify legitimate MCP, VPN, ACME, monitoring, and public web traffic through the changed
  boundaries. Review audit events and record sanitized results with the corresponding work item.

## Result

The baseline review and implementation plan are recorded. The work items track remediation
and owner-side verification through follow-up changes.
