# 2026-12-18 — SQLite files in the Obsidian vault

- [ ] Replace the yearly transaction CSVs in the vault with SQLite files that the Obsidian MCP tools and standard SQLite tools read directly.

## Goal

The finance transactions live in the vault as yearly CSVs, `@senaev/finances/transactions/YYYY.csv`.
In total that is 12 files (2015–2026), 18,981 rows and 7.87 MB. `obsidian-csv_query` reads them.

The final goal is to keep them as SQLite database files instead:

- **No CSV parsing on every query.** A full-folder `csv_query` takes about 2 s today, and most of
  that time goes into loading the CSV text into a temporary SQLite database.
- **A real schema.** Typed columns, indexes and constraints replace all-TEXT columns that need a
  `CAST` in every query.
- **Standard tools.** The same files open in `sqlite3`, DB Browser, Datasette, Python and
  `node:sqlite`.
- **Less space.** This comes mainly from restructuring `agent_comment`, which is 47% of the data.
  Plain SQLite alone saves nothing (see [Context](#context)).

Once the CSVs are migrated, the CSV-only code paths in `obsidian-sync/src/vault-tools/csv/` can be
removed (or kept for small CSVs, depending on Q9).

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
- **File layout (Q1).** One transactions file for all years, and the comments in two more files.
  Everything together is 7.0 MB, but Obsidian Sync allows 5 MB per file on the Standard plan of the
  vault ([plans](https://obsidian.md/help/sync/plans)). The `obsidian-vault-file-too-large` alert
  fires at 4.5 MB. The files are next to the CSVs:

  | File | Size |
  | --- | --- |
  | `transactions.sqlite` | 2.91 MB |
  | `comments-until-2021.sqlite` | 1.75 MB |
  | `comments-from-2022.sqlite` | 2.34 MB |

- **Schema.** `obsidian-sync/src/transactions-conversion/transactionsSchema.ts`.
- **Two copies until the switch.** The CSVs stay the only place for edits until the owner decides
  to switch. If a CSV changes before that, the databases must be created again. After the switch
  only the databases are edited, and the CSVs stay as a frozen copy.
- **Binary files and Obsidian Sync.** Sync cannot merge a binary file, so the last write wins.
  The files must stay in rollback-journal mode, not WAL, so that no `-wal` or `-shm` sidecars
  appear in the vault.

## Plan

1. Done: add `obsidian-sqlite_query` next to the unchanged `csv_query`, in four PRs: #569 (shared
   query runner), #578 (SQLite engine), #571 (hash-checked save), #572 (the tool). The tool does
   not carry over the SQL limits of `csv_query`.
   - **Input:** one `.sqlite`, `.sqlite3` or `.db` file, plus up to 9 attached read-only files.
   - **Access:** `expectedHash` omitted reads, a hash changes the file, `null` creates it.
   - **SQL:** anything inside the file, one statement or a script: schema changes, `PRAGMA`,
     `VACUUM`, all built-in functions.
   - **Save:** atomic, after the whole SQL succeeds and `quick_check` passes. The hash is checked
     again before the save.
   - **Denied:** opening files from SQL (`ATTACH`, `VACUUM INTO`, extensions).
   - **Rejected:** WAL-mode files.
   - **Code:** `obsidian-sync/src/vault-tools/sqlite/` and `tools/sqliteQueryTool.ts`. The parts
     shared with `csv_query` are in `vault-tools/queryWorker/`.
2. Done, except Q9 (the future of `csv_query`): get the owner's answers to Q1–Q11.
3. Done: write the schema and the conversion script (#579). `check` converts and verifies in
   memory, `save` also creates the files.
4. Done on 2026-12-22: check 2015, then all years, then create the databases. Every CSV rebuilt
   from them has the same bytes.
5. Try `obsidian-sqlite_query` through MCP, and compare the reports of `My Finances Framework`
   from the CSVs and from the databases.
6. When the owner decides to switch, update the vault notes that describe `csv_query`, starting
   with `My Finances Framework`. The CSVs stay (Q10).
7. Remove the conversion script after the switch, and the CSV-only code paths if Q9 says so.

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
