# Worklog

## 2026-12-31 10:20 — Datadog has no line that Fluent Bit lost

- Compared: the 60 hours from 2026-12-28 12:00 to 2026-12-31 00:00 on hetzner, senaev-madrid and
  senaev-media. Datadog has no agent on firstvds, proxmox and proxmox-madrid, so these nodes are not compared.
- What Datadog leaves out: nothing by its settings (no filters, no quota), but it drops blank lines. The
  comparison counts only the lines that are not blank, without `clickhouse`, `otel-gateway` and `fluent-bit`,
  which Fluent Bit excludes on purpose.
- ClickHouse has 6,393,811 lines, Datadog 6,395,147: 1,336 more (0.02 %). The counts of most containers are
  equal, for example (lines): log-generator 2,158,036, vault 137,521, xray 114,681, browserless 93,155.
- Where Datadog has more, it has the same line twice, or a second half of a line, and ClickHouse has the line
  once. Almost all of them are from the restart of the Datadog agent on 2026-12-30 between 21:30 and 21:46
  (claude-code: 1,421 lines in one minute), the others from its network errors and from a pod that restarted
  in a loop. Checked by the time and the text of the lines for the large differences, and by the counts per
  minute for the differences of 1 or 2 lines.
- Where ClickHouse has more, Datadog lost the lines: about 350 of its own agent, at the same restart.
- Hard cases in these 60 hours, all without a loss:
  - 129 rotations of log files, 70 of them of log-generator, whose count is equal.
  - 157 lines longer than 16 KiB, which containerd splits: each one is one complete JSON record.
  - 29 pods of code-tools that replaced each other, and pods that lived for some seconds.
- Memory of the agent on senaev-madrid: it reached 127.7 of 128 MiB on 2026-12-30 at about 14:30. The kernel
  took back about 40 MiB; no restart, no OOM kill, no failed probe. Decided by the agent: the limit stays 128Mi.
- Found: Fluent Bit writes one `info` line for every request to the gateway, about 430,000 lines per day on
  the three nodes. Only Datadog gets them. `log_level: warn` stops this, but it restarts the agents, so it
  waits for the check of the certificate on 2027-01-02.
- The change of the image names is deployed (2026-12-30 07:37): the names are right, and the restart of the
  gateway lost no logs.

## 2026-12-29 23:17 — 38 hours on all nodes; the image names are fixed, the memory limit waits

- No restarts, no refused records in the gateway, no duplicates, no empty `ServiceName`. The four nodes that
  write all the time have logs in each of the 2279 minutes. proxmox-madrid writes as before. proxmox sends no
  logs, as with the old agent, so its delivery is not proven.
- Memory of the agent, the maximum in MiB:

  | | Process (`rss`) | Whole container |
  |---|---|---|
  | firstvds | 15 | 35 |
  | hetzner | 25 | 59 |
  | senaev-madrid | 24 | 104 |
  | senaev-media | 20 | 39 |
  | proxmox-madrid | 5 | 11 |
  | proxmox | 5 | 7 |

- On senaev-madrid the container grows by 2 MiB per hour, but the process and the file cache do not. Probably it
  is memory of the kernel for the many small files of the queue. On hetzner it fell from 55 to 28 MiB
  without a restart, so the kernel can take it back. senaev-madrid reaches the limit of 128Mi on 2026-12-30 at
  about 12:00: only then do we know that the limit is safe, and if a lower one is possible.
- Decided by the agent: this change is only for the gateway. A restart of the agents would reset this test, and
  after 2026-12-30 22:38 also the test of the certificate.
- The image names of about 15 containers had `docker.io/`, and the name of byparr was `sha256`. Tested with the
  real gateway program: the names of all the sample images are right, the other fields do not change.
- Correction: the certificate is not proven by the time in the record of 2026-12-27. The agents restarted on
  2026-12-28 with the renewed certificate, which is valid until 2027-01-02 22:38.

## 2026-12-28 09:15 — Fluent Bit runs on all nodes, `otel-agent` is removed

- The gap in the logs was 8 seconds on hetzner, 5 on senaev-madrid and 26 on senaev-media, without duplicates.
- senaev-madrid has records with an empty text (about 10 % of the lines of `claude-code`). They are real
  empty lines: the old agent had the same part.

## 2026-12-28 09:02 — The owner decided to move all the other nodes together

- Decided by the owner in the chat, after the numbers below, instead of one home node at a time. The change
  replaces only the pod of the log agent and does not touch the network of the nodes. The risk is a gap in
  the logs of all nodes at once, about 80 seconds as on firstvds.
- State before the move: all 6 nodes are ready, no agent restarted, and each node has at least 1.4 GB of free
  memory (firstvds: 290 MiB). The busiest node, hetzner, writes up to 5,071 lines per minute; the test
  outside the cluster had about 10,000 per minute.
- The memory limit stays 128Mi: the maximum on firstvds was 42 MiB, but hetzner and senaev-madrid write
  more logs. The last step chooses the final one.
- The owner asked to compare the logs with Datadog at the end of the project.
- The owner asked if the list of nodes is necessary. It is not, when all nodes have the same agent: the list
  and `otel-agent` are removed from the chart, and a new node gets Fluent Bit without any setting. The way
  back is now only a revert for all nodes, not for one.

## 2026-12-27 13:45 — 24 hours of Fluent Bit on firstvds

24 hours before and after the swap:

| | `otel-agent` | Fluent Bit |
|---|---|---|
| Restarts | 8 | 0 |
| Failed probes | 508 | 1 (at the start) |
| Disk reads of the node / of the agent, MB/s | 59.6 / 54.7 | 12.0 / 0.26 |
| Major page faults of the node, per second | 1773 | 672 |
| CPU of the node busy / waiting for the disk | 67 % / 26 % | 38 % / 13 % |
| CPU of the agent, millicores | 135 | 5 |
| Resident memory of the agent, MiB | 39 | 7 |

- ClickHouse has logs of firstvds in each of the 1440 minutes, without duplicates and empty fields.
- The other 12 MB/s are not from the log agent (Traefik reads 2.7). This is a separate problem.
- `otel-agent-tls` was renewed on 2026-12-26 at 22:38 and the logs continue. The old certificate is valid until
  2026-12-29 22:38, so only after that is the renewal proven in the cluster.

## 2026-12-26 13:38 — Fluent Bit runs on firstvds

- The swap made a gap of 80 seconds in the logs of firstvds (13:37:19–13:38:39): the new agent starts at the
  end of the files.
- `otel-agent` restarted once on the other nodes, because its affinity changed. All nodes stayed ready.

## 2026-12-26 13:31 — Fluent Bit for firstvds is ready and tested outside the cluster

- The nodes with Fluent Bit are in `fluentBit.vpsList` of the logs chart; `otel-agent` runs on all the others.
  The way back for a node is to remove it from this list (or to revert the pull request).
- The files of the chart passed two tests with the real programs. The records are equal to those of the old
  agent (24 of 24). With the gateway down, a `SIGKILL`, a new pod and a rotation, nothing is lost:

  ```
  gateway down; rss MiB 31
  after kill and 30000 more lines; rss MiB 28 | queue on disk KiB 52680
  after the outage; rss MiB 24 | alive True | queue KiB 8
  written 35700 | delivered 35700 | missing [] | duplicates 0 | ... | long message [(1048594, True, True)]
  ```

- The queue holds the pod metadata with every line, so 64 MB is about 40,000 lines of 600 bytes. firstvds
  writes about 1,500 lines in the busiest minute of an hour and 40 in a normal one.
- `storage.max_chunks_up` is 16: the default 128 allows about 256 MB in memory while the gateway is down.
- The memory limit stays 128Mi for the comparison; the last step of the plan chooses the final one.

## 2026-12-26 13:27 — The gateway change is deployed, the old records are the same

- The new pod of the gateway is ready, without restarts and refused records. The logs of firstvds, hetzner,
  senaev-madrid and senaev-media have the same field names as before, and each has a `ServiceName`.
- `proxmox-madrid` writes only once in about 50 minutes, so it had no new lines to check yet.
- The gateway uses 245 MiB instead of 100 MiB (the limit is 512 MiB), a few minutes after its start. Watch it.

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
