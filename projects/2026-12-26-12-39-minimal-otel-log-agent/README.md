# Minimal OpenTelemetry log agent

- [ ] The log agent on every node is our own OpenTelemetry Collector build with only the modules it uses, and it no longer overloads firstvds

## Goal

The log agent (`otel-agent`) restarts about 10 times a day on firstvds (1 vCPU, 1 GB) and makes the whole
node read from the disk all the time. Replace the ready-made `otelcol-k8s` image with our own small build
of the same Collector. The configuration, the queue on the disk, the certificates and the fields in
ClickHouse stay the same.

## Context

The agent is `otel-agent` in the [logs chart](../../provisioning/helm/telemetry/clickhouse-logs/values.yaml).
The gateway (`otel-gateway` on hetzner) stays as it is: it needs the ClickHouse exporter and has enough
memory.

### Cause, measured on firstvds on 2026-12-26

- The kubelet restarts the agent after failed liveness probes: 223 failures in 24 hours. The exit code is 0
  and there is no OOM kill.
- The container is full: `memory.current` 133976064 of `memory.max` 134217728, of which only 38 MB is
  memory of the process (`anon`) and 95 MB is file cache.
- The kernel drops file pages and reads them again: `workingset_refault_file` 2263172 pages (about 9 GB)
  in the 7 minutes after a start. The executable is 196509856 bytes, the queue file is 33562624 bytes.
- The agent waits for the disk almost half of the time: `io.pressure` `some avg60=49.73`.
- Disk reads over 10 seconds, MB/s:

  ```
  24.39 otelcol-k8s
  19.42 k3s-agent
  16.37 traefik
  8.43 containerd
  5.42 tailscaled
  ```

- Before the agent came (2026-11-22) the node read about 1 MB/s. Now it reads more than 50 MB/s on
  average. The agents on the other nodes read almost nothing.
- A higher limit is not a fix: with 256Mi the node started to swap on 2026-11-22.

### Comparison

Runs outside the cluster, without a memory limit and without mTLS: 8 files, about 160 lines per second, OTLP
to a local Collector, memory after 90 seconds. The two Collectors ran the rendered configuration of the
chart with an empty fake Kubernetes API; in the cluster the list of pods takes more memory.

| | Executable | Own memory (`RssAnon`) | Resident memory (`VmRSS`) |
|---|---|---|---|
| `otelcol-k8s` 0.165.0, the current one | 187 MiB | 58 MiB | 147 MiB |
| Minimal build of 0.165.0 | 73 MiB | 24 MiB | 70 MiB |
| Minimal build without `k8s_attributes` | 42 MiB | 21 MiB | 51 MiB |
| Fluent Bit 5.2.2 without Kubernetes metadata | 76 MiB | 12 MiB | 27 MiB |

The processor `k8s_attributes` comes from the preset `kubernetesAttributes` of the chart. It adds the names
of the Deployment, the image and so on. Without it, only the fields from the path of the log file stay:
namespace, pod, container. Removing it is a possible next step if 70 MiB is still too much, but it changes
the fields in ClickHouse, so the owner decides.

The owner chose the minimal build: it keeps the configuration and the data format. Fluent Bit is the
fallback. The other candidates are in the [worklog](project-worklog.md).

### The build

This manifest for the [OpenTelemetry Collector Builder](https://opentelemetry.io/docs/collector/extend/ocb/)
compiled with Go 1.27.5 and `CGO_ENABLED=0`:

```yaml
dist:
  name: otelcol-logs
  output_path: ./out
receivers:
  - gomod: github.com/open-telemetry/opentelemetry-collector-contrib/receiver/filelogreceiver v0.165.0
processors:
  - gomod: github.com/open-telemetry/opentelemetry-collector-contrib/processor/k8sattributesprocessor v1.4.0
  - gomod: go.opentelemetry.io/collector/processor/memorylimiterprocessor v0.165.0
exporters:
  - gomod: go.opentelemetry.io/collector/exporter/otlpexporter v0.165.0
extensions:
  - gomod: github.com/open-telemetry/opentelemetry-collector-contrib/extension/healthcheckextension v0.165.0
  - gomod: github.com/open-telemetry/opentelemetry-collector-contrib/extension/storage/filestorage v0.165.0
providers:
  - gomod: go.opentelemetry.io/collector/confmap/provider/envprovider v1.71.0
  - gomod: go.opentelemetry.io/collector/confmap/provider/fileprovider v1.71.0
```

This build started with the rendered configuration, answered the health check and accepted the feature gate
`stanza.synchronousLogEmitter`. Not tested yet: mTLS with the renewal of certificates, a real Kubernetes
API, and the fields that come from the path of the log file.

## Plan

- [ ] Add the image: a top-level service folder with a `Dockerfile` that runs the builder with pinned
  versions. CI finds and publishes it ([deployment guide](../../.github/README.md)). senaev-media cannot
  download from Docker Hub, so ghcr.io is also the right place for it.
- [ ] Run the new image on firstvds only; the other nodes keep the current one. It uses the same storage
  folder, so it continues from the saved offsets. Two agents must never run on one node with that folder.
- [ ] Watch firstvds for 24 hours and compare with the numbers above.
- [ ] Decide with the owner:
  - it helps: move all nodes to the new image and remove the old one, so that one agent is left;
  - it does not help enough: test Fluent Bit on firstvds, or give the node 2 GB of memory.
- [ ] Choose the memory limit from the measured use, and update its comment in `values.yaml`.

A short gap or some duplicates in the logs during the change are acceptable for the owner.

## Verification

- On firstvds for 24 hours: no restarts of the agent, no failed liveness probes, and clearly fewer disk
  reads and major page faults of the node. Use Grafana (VictoriaMetrics):

  ```
  increase(kube_pod_container_status_restarts_total{pod=~"otel-agent.*"}[24h])
  increase(prober_probe_total{pod=~"otel-agent.*",result="failed"}[24h])
  sum by (pod) (rate(container_fs_reads_bytes_total{pod=~"otel-agent.*",container="otel-agent"}[1h]))
  rate(node_disk_read_bytes_total{node="firstvds",device="vda"}[1h])
  rate(node_vmstat_pgmajfault{node="firstvds"}[10m])
  ```

- New logs of every node arrive in ClickHouse with the same fields as before.
- The agent continues to send after its client certificate is renewed. The certificates live for 7 days
  and are renewed 3 days before the end.
