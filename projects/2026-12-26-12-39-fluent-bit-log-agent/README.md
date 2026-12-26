# Fluent Bit log agent

- [ ] The log agent on every node is Fluent Bit instead of the OpenTelemetry Collector, and it no longer overloads firstvds

## Goal

The log agent (`otel-agent`) restarts about 10 times a day on firstvds (1 vCPU, 1 GB) and makes the whole
node read from the disk all the time. Replace it with Fluent Bit on every node. The gateway, the
certificates, the ClickHouse table and the fields that Grafana reads stay the same.

## Context

The agent is `otel-agent` in the [logs chart](../../provisioning/helm/telemetry/clickhouse-logs/values.yaml).
The gateway (`otel-gateway` on hetzner) stays an OpenTelemetry Collector: it writes to ClickHouse and has
enough memory.

### Cause, measured on firstvds on 2026-12-26

- The kubelet restarts the agent after failed liveness probes: 223 failures in 24 hours. The exit code is 0
  and there is no OOM kill.
- The container is full: `memory.current` 133976064 of `memory.max` 134217728, of which only 38 MB is
  memory of the process (`anon`) and 95 MB is file cache.
- The kernel drops file pages and reads them again: `workingset_refault_file` 2263172 pages (about 9 GB)
  in the 7 minutes after a start. The executable is 196509856 bytes, the queue file is 33562624 bytes.
- The agent waits for the disk almost half of the time: `io.pressure` `some avg60=49.73`.
- Before the agent came (2026-11-22) the node read about 1 MB/s. Now it reads more than 50 MB/s on
  average. The agents on the other nodes read almost nothing.
- A higher limit is not a fix: with 256Mi the node started to swap on 2026-11-22.

### Comparison

One run outside the cluster, all agents at the same time, without a memory limit: mTLS, a queue on the
disk, 15 pods, 165 lines per second, 2 minutes. Every agent delivered all 24750 lines.

| | Resident memory | Own memory | CPU, millicores | Disk writes |
|---|---|---|---|---|
| `otelcol-k8s` 0.165.0, the current one | 145 MiB | 55 MiB | 22 | 1586 KiB/s |
| Own build of the Collector with only the used modules | 73 MiB | 25 MiB | 24 | 1592 KiB/s |
| The same without the processor `k8s_attributes` | 38 MiB | 14 MiB | 24 | 1581 KiB/s |
| **Fluent Bit 5.2.2** | **25 MiB** | **6 MiB** | **8** | **241 KiB/s** |

The Collectors got only a part of the pod metadata from the fake Kubernetes API, Fluent Bit got all of it.
The other candidates are in the [worklog](project-worklog.md).

### Certificates: tested

Fluent Bit 5.2.2 sent over gRPC with mTLS (TLS 1.3) to a Collector. The certificate was replaced on the disk
in the way of the kubelet (the symlink `..data`), without a restart of Fluent Bit:

| | Certificate replaced | Certificate not replaced |
|---|---|---|
| After the first certificate expired | continues | stops, `certificate expired` |
| After the CA was replaced too | continues | stops |
| Lines delivered | 1367 of 1367, no duplicates | 612 of 1367 |

So the current port of the gateway (4317, gRPC) stays, and no new port is needed.

### Settings that must not keep the default

- `tls.verify_hostname: on`. The default is `off`: any certificate of our CA would pass as the gateway.
- `retry_limit: no_limits`. The default is 1 retry, then the logs are dropped.
- `storage.type: filesystem` for the input and `storage.total_limit_size` for the output: the queue on the
  disk and its limit.
- `refresh_interval`: 5 seconds instead of 60. After a rotation, Fluent Bit can find the new file only at
  the next scan; a file that is rotated again before it is lost
  ([pull request 12784](https://github.com/fluent/fluent-bit/pull/12784), open).
- `logs_body_key: $log` and `logs_body_key_attributes: true`. Without them the metadata is not sent.

### Fields

Fluent Bit sends one map `kubernetes` with other names (`pod_name` instead of `k8s.pod.name`) and no
resource attributes. Two places can fix it:

| Place | Work |
|---|---|
| Gateway (recommended) | About 12 lines: the processors `transform` and `groupbyattrs`. No migration |
| ClickHouse | New expressions for 7 `k8s.*` columns, a rewrite of the logs of up to 450 days, and another way to fill `ServiceName`, which is in the sorting key. The logs view of Grafana expects the OpenTelemetry names (`otelEnabled`), so its settings change too |

The gateway way is tested with this configuration; the output has the same resource attributes as today
for the namespace, pod, container and node:

```yaml
transform:
  error_mode: ignore
  log_statements:
    - set(log.attributes["k8s.namespace.name"], log.attributes["kubernetes"]["namespace_name"])
    - set(log.attributes["k8s.pod.name"], log.attributes["kubernetes"]["pod_name"])
    - set(log.attributes["k8s.pod.uid"], log.attributes["kubernetes"]["pod_id"])
    - set(log.attributes["k8s.container.name"], log.attributes["kubernetes"]["container_name"])
    - set(log.attributes["k8s.node.name"], log.attributes["kubernetes"]["host"])
    - set(log.attributes["log.iostream"], log.attributes["stream"])
    - delete_matching_keys(log.attributes, "^(kubernetes|stream|time|_p)$")
groupbyattrs:
  keys: [k8s.namespace.name, k8s.pod.name, k8s.pod.uid, k8s.container.name, k8s.node.name]
```

Not done yet: `service.name` (the column `ServiceName`) and `k8s.deployment.name`. The filter option
`owner_references: on` gives the ReplicaSet, and its name holds the name of the Deployment. Not tested yet:
records of the old agent, which pass through the same gateway during the change and must stay as they are.

### Known bug: split records

At a rotation, containerd can write the first half of a line to the old file and the second half to the
new one. Fluent Bit sends them as two records ([issue 11602](https://github.com/fluent/fluent-bit/issues/11602),
open). The report counts 34 such records in 1 hour at 10,000 lines per second from 2 pods; we have far fewer
lines. No text is lost, but a JSON line split in this way cannot be parsed. The owner accepts it.

## Plan

- [ ] Gateway: add the two processors, `service.name` and `k8s.deployment.name`. Compare with real rows of
  the old agent in ClickHouse. Records of the old agent must not change.
- [ ] Add Fluent Bit 5.2.2 or newer as a DaemonSet, on firstvds only; remove `otel-agent` from that node.
  Use the image `ghcr.io/fluent/fluent-bit`: senaev-media cannot download from Docker Hub.
  - It needs the certificate `otel-agent-tls` mounted as a directory, the label that the NetworkPolicy of
    the gateway allows, the right to read pods, and the same `exclude` list as today.
  - It has its own storage folder and starts at the end of the files.
- [ ] Watch firstvds for 24 hours and compare with the numbers above.
- [ ] Move the other nodes, the home nodes one at a time.
- [ ] Choose the memory limit from the measured use. Remove `otel-agent` and its storage folders on the
  nodes; ask the owner before deleting them. Update the section "Telemetry" in `AGENTS.md`.

A short gap or some duplicates in the logs during the change are acceptable for the owner. If Fluent Bit
fails, the way back is `otel-agent` on that node: its storage folder stays until the last step.

## Verification

- On firstvds for 24 hours: no restarts of the agent, no failed liveness probes, and clearly fewer disk
  reads and major page faults of the node. Use Grafana (VictoriaMetrics) with the name of the new pod:

  ```
  increase(kube_pod_container_status_restarts_total{pod=~"fluent-bit.*"}[24h])
  increase(prober_probe_total{pod=~"fluent-bit.*",result="failed"}[24h])
  rate(node_disk_read_bytes_total{node="firstvds",device="vda"}[1h])
  rate(node_vmstat_pgmajfault{node="firstvds"}[10m])
  ```

- New logs of every node arrive in ClickHouse, with the same resource attributes and `ServiceName` as before.
- The logs view in Grafana works without changes.
- The agent continues to send after its client certificate is renewed in the cluster. The certificates live
  for 7 days and are renewed 3 days before the end.
