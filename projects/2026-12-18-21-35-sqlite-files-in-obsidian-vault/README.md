# 2026-12-18 — SQLite files in the Obsidian vault

- [x] Replace the CSV tables in the vault with SQLite files, and remove the CSV query tool.

## Goal

The finance transactions live in the vault as yearly CSVs, `@senaev/finances/transactions/YYYY.csv`.
In total that is 12 files (2015–2026), 18,981 rows and 7.87 MB. `obsidian-csv_query` reads them.

The final goal is to keep them as SQLite database files instead:

- **No CSV parsing on every query.** A full-folder `csv_query` takes about 2 s today, and most of
  that time goes into loading the CSV text into a temporary SQLite database.
- **A real schema.** Typed columns, indexes and constraints replace all-TEXT columns that need a
  `CAST` in every query.
- **Standard tools.** After `gunzip` the file opens in `sqlite3`, DB Browser, Datasette, Python and
  `node:sqlite`.
- **Less space.** gzip makes the database about 6 times smaller. Plain SQLite alone saves little
  (see [Context](#context)).

The only other table in the vault is `short_links/short_links.csv`, two links that senaev.com reads.
It becomes `short_links/short_links.sqlite` (#581).

When no table is left in CSV, all the CSV query code is removed (Q9).

## Context

- **Questions and measurements.** Q1–Q11 with the owner's answers, the measurements and the
  baseline of the conversion are in
  [2026-12-18-12-58-questions-and-measurements.md](2026-12-18-12-58-questions-and-measurements.md).
  This folder is the only place of the project: its note in the vault was moved here on 2026-12-22.
- **Space, measured on a 120-row slice of `2025.csv`:**

  | Format | Share of CSV size |
  | --- | --- |
  | SQLite, all TEXT | 107% |
  | SQLite, typed with lookup tables | 89% |
  | The same without `agent_comment` | 30% |
  | CSV with gzip -9 | 18% |

- **The worker subprocess stays.** `node:sqlite` is synchronous and cannot interrupt a running
  query, so killing a child process (`SIGKILL` at 5 s) is the only reliable deadline. The child
  also gives the memory caps and the `--permission` file sandbox. The worker never opens a vault
  file. It gets the bytes on stdin, opens them with `deserialize()` into `:memory:`, and returns
  an edited image with `serialize()`.
- **SQLite attaches at most 10 databases to one connection,** and `limits.attach` cannot raise
  that. So with one file per year, the 12 yearly files cannot all be read in one query.
- **File layout (Q1).** One file next to the CSVs, `transactions.sqlite.gz`, with all years and the
  comments. Obsidian Sync allows 5 MB per file on the Standard plan of the vault
  ([plans](https://obsidian.md/help/sync/plans)), and the `obsidian-vault-file-too-large` alert
  fires at 4.5 MB. The database is about 7 MB, so it is compressed. The first layout, three
  uncompressed files (`transactions.sqlite`, `comments-until-2021.sqlite`,
  `comments-from-2022.sqlite`), was moved to the vault trash after the switch.
- **Compression, measured in the pod on those three files together (7,004,160 bytes):**

  | Method | Size, bytes | Time to pack |
  | --- | --- | --- |
  | gzip 6 (chosen; 39 ms to unpack) | 1,189,457 | 160 ms |
  | gzip 9 | 1,165,305 | 476 ms |
  | zstd 3 | 1,108,375 | 70 ms |
  | zstd 19 | 861,411 | 5.8 s |
  | brotli 11 | 784,300 | 29 s |

- **Schema.** It is inside the database: `SELECT name, sql FROM sqlite_schema`. The conversion
  script that created it was removed from the code in step 9, and is in the git history up to #587.
- **Switched on 2026-12-23.** The database is the only register. The CSVs are in the vault trash.
- **Binary files and Obsidian Sync.** Sync cannot merge a binary file, so the last write wins.
  The files must stay in rollback-journal mode, not WAL, so that no `-wal` or `-shm` sidecars
  appear in the vault.

## Plan

1. Done: add `obsidian-sqlite_query` next to the unchanged `csv_query`, in four PRs: #569 (shared
   query runner), #578 (SQLite engine), #571 (hash-checked save), #572 (the tool). The tool does
   not carry over the SQL limits of `csv_query`.
   - **Input:** one `.sqlite`, `.sqlite3`, `.db` or `.sqlite.gz` file, plus up to 9 attached read-only files.
   - **Access:** `expectedHash` omitted reads, a hash changes the file, `null` creates it.
   - **SQL:** anything inside the file, one statement or a script: schema changes, `PRAGMA`,
     `VACUUM`, all built-in functions.
   - **Save:** atomic, after the whole SQL succeeds and `quick_check` passes. The hash is checked
     again before the save.
   - **Denied:** opening files from SQL (`ATTACH`, `VACUUM INTO`, extensions).
   - **Rejected:** WAL-mode files.
   - **Code:** `obsidian-sync/src/vault-tools/sqlite/` and `tools/sqliteQueryTool.ts`. The
     subprocess runner is in `vault-tools/queryWorker/`.
2. Done: get the owner's answers to Q1–Q11. Q9: `csv_query` is removed completely.
3. Done: write the schema and the conversion script (#579). `check` converts and verifies in
   memory, `save` also creates the files.
4. Done on 2026-12-22: check 2015, then all years, then create the first three databases. Every CSV
   rebuilt from them has the same bytes.
5. Done on 2026-12-23: read and save `.sqlite.gz` (#582), convert everything into one
   `transactions.sqlite.gz` (#583), and run `check` and `save` again.
6. Done on 2026-12-23: create `short_links/short_links.sqlite` by hand, then merge #581.
7. Done on 2026-12-23: try `obsidian-sqlite_query` through MCP, and compare the reports of
   `My Finances Framework` from the CSVs and from the database. All of them match.
8. Done on 2026-12-23: the owner approved the switch, and the vault notes that named the CSVs as the
   current register now name the database, starting with `My Finances Framework`.
9. Done on 2026-12-23: remove `csv_query` with its worker, tests, documentation and packages, and
   the conversion script. The owner decided to remove all the old vault files too: the three first
   databases, `csv.params.json`, `short_links.csv` and the 12 yearly CSVs. They are in the
   recoverable vault trash.
10. Done on 2026-12-23: describe the columns inside both databases of the vault, as SQL comments in
    their schemas, and shorten the column section of `My Finances Framework`. The descriptions are
    not in this repository.

`csv.params.json` holds only the sort order of the CSVs, so it gets no replacement: a query sorts
with `ORDER BY`. A separate description file or a "describe" tool is not needed either, because
one query of `sqlite_schema` returns the structure with its comments.

## Verification

- `npm run simple-checks` passes. The tests cover reads across files, changes and their hash
  checks, creating a file, constraint errors, and the denied statements.
- After a deploy, ask ChatGPT or Claude Code to use `obsidian-sqlite_query` in the vault:
  - create a test `.sqlite` file;
  - read it;
  - change it with `expectedHash`;
  - try a change without `expectedHash`, which must be refused.

  Then check the `📓 Obsidian MCP message` logs of cluster-helper.
- After the migration, the same reports from `My Finances Framework` give the same totals from
  the SQLite files as from the CSVs.

## Result

Finished on 2026-12-23. The vault has no CSV tables left, and `csv_query` is gone.

- **Data:** `transactions.sqlite.gz` (18,981 transactions, 1.2 MB instead of 7.87 MB of CSVs) and
  `short_links.sqlite`. Their schemas describe the columns.
- **Tool:** `obsidian-sqlite_query` reads and edits them.
- **Fallback:** the CSVs and the first three databases stay in the vault trash until the owner
  empties it.
