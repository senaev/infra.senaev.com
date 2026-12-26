# Worklog

## 2026-12-26 13:16 — The gateway gives Fluent Bit records the field names of the old agent

- Tested outside the cluster with the real programs: `otelcol-k8s` 0.165.0 and Fluent Bit 5.2.2 read the same
  files of 8 pods (Deployment, DaemonSet, StatefulSet, Job, no owner, unknown to the API) and sent them over
  mTLS to `otelcol-contrib` 0.165.0 with the rendered gateway config:

  ```
  records 24 24 24 | expected 24
  old agent unchanged by the new gateway: True
  records without differences (pod.start_time, cluster.uid ignored): 24
  ```

- Decided by the agent: more fields than the README asked for (image, owner, restart count, `service.*`),
  because real rows in ClickHouse have them and the owner wants the same fields.
- A trap: in the `transform` processor, `set` with a missing key of `log.cache` writes an empty value and does
  not skip the statement. `ServiceName` became empty until each statement got a `where ... != nil`.

## 2026-12-26 13:10 — The owner chose Fluent Bit for all nodes

- Decided by the owner in the chat, after a second measurement with equal conditions (mTLS and pod
  metadata): about 3 times less memory and CPU than the own build of the Collector and 6 to 7 times fewer
  disk writes. There is also an official image, so we do not build one.
- The owner accepts the split records at a rotation, and asked to test the renewal of the certificates
  before the migration. It works: see the [README](README.md).
- The owner proposed to change the fields in ClickHouse instead of the agent. Recommended instead: rename
  them in the gateway, because then neither the agent, nor the table, nor Grafana changes.

## 2026-12-26 12:39 — First choice: a minimal OpenTelemetry build (replaced by the decision above)

- The idea: build the same Collector with only the modules in use. Same configuration, queue, certificates
  and fields, but we would build and update the image ourselves.
- The owner accepts a short gap or duplicates in the logs during the change, and wants the same agent on
  all nodes, not two different ones.

Candidates that were compared:

| Candidate | Result |
|---|---|
| Fluent Bit | Chosen. Reloads changed certificates since 5.1 ([docs](https://docs.fluentbit.io/manual/administration/transport-security)). Can split a record at a log rotation ([issue 11602](https://github.com/fluent/fluent-bit/issues/11602), open) |
| vlagent | The smallest in the [benchmark of VictoriaMetrics](https://victoriametrics.com/blog/log-collectors-benchmark-2026/), its own vendor. Sends only to VictoriaLogs ([docs](https://docs.victoriametrics.com/victorialogs/vlagent/)), so ClickHouse would have to go |
| Vector | The largest in that benchmark (154 MiB), with the same rotation problem ([issue 24981](https://github.com/vectordotdev/vector/issues/24981), open) |
| [Rotel](https://github.com/rotel-dev/rotel) | Small and in Rust, but version 0.2 of a small project; its README shows no queue on the disk |
| Grafana Alloy | The download is 139 MiB compressed: the same problem as now |
| Filebeat, Fluentd | Lost logs at 10,000 lines per second in that benchmark |
| Loggie | No commits since 2024 |

No opinions of users from Reddit: the site refused automated access.

Other options for firstvds: more memory for the node (2 GB, costs money and probably a reboot), or no agent
there (its VPN and Traefik logs would no longer reach ClickHouse).
