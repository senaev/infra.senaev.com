# obsidian-sync

The file tools (upload, read, patch, move, trash) are described in [`FILE_TOOLS.md`](FILE_TOOLS.md).

## SQLite command

`POST /vault/sqlite_query` / MCP `obsidian-sqlite_query` runs SQL on a SQLite database file of the
vault. `expectedHash` selects what the SQL may do:

- omitted: read only;
- the latest SHA-256 of the file: change it;
- `null`: create the file.

```json
{
  "path": "data/items.sqlite",
  "expectedHash": "<latest SHA-256>",
  "sql": "INSERT INTO items VALUES (?, ?)",
  "params": ["00123", "first"]
}
```

The arguments, the results and the limits are in the tool description
(`sqlite_query` in `senaev-utils/src/obsidianVaultTools/vaultToolDefinitions.ts`).

The SQL runs in a disposable Node process, one query at a time, so that a query over its deadline can
be stopped. The process gets the database bytes on its input, no secrets in its environment, and
read access to its own code only. Code: `src/vault-tools/sqlite/` and `src/vault-tools/queryWorker/`.

A change is saved only when the file still has the expected hash. This check does not lock out other
writers of the vault, such as Obsidian Sync.

## Vault size telemetry

`obsidian-sync` serves Prometheus metrics at `/metrics` for vmagent (cluster-internal
only, allowed by NetworkPolicy). It scans filesystem metadata no more than once every
15 seconds, without opening file contents or following symlinks. The inventory counts
visible vault files, including attachments and databases, but excludes hidden paths
(`.obsidian`, `.trash`, `.git`), `plugins/` and `node_modules/` at any depth.

Metrics include `obsidian_vault_files_total`, `obsidian_vault_bytes_total`,
`obsidian_vault_files_by_type{type=...}`, `obsidian_vault_bytes_by_type{type=...}`,
`obsidian_vault_largest_file_bytes{path=...,type=...}`, `obsidian_vault_oversized_files`,
`obsidian_vault_forbidden_names{path=...}`, `obsidian_vault_scan_success`, and
`obsidian_vault_last_scan_timestamp_seconds`. Only the largest file and the first forbidden
name are carried as a path label. A scan failure reports
`obsidian_vault_scan_success 0` instead of stale file totals.

The vault store adds `obsidian_vault_store_*` metrics of its reads, writes and memory cache
(`src/vault-store/vaultStoreMetrics.ts`), without file paths.

The **Obsidian Vault** Grafana dashboard shows counts, sizes, file types, largest
file path/size, scan status, the memory cache, and the reads and writes. Existing Alertmanager-to-Telegram routing triggers
`obsidian-vault-file-too-large` for a largest file above **4,500,000 bytes** for
2 minutes, `obsidian-vault-forbidden-name` for a file or a folder that some devices cannot save for
2 minutes, and `obsidian-vault-telemetry-unavailable` for failed/stale scans for
5 minutes. These rules live in the `senaev-com` Helm chart.
