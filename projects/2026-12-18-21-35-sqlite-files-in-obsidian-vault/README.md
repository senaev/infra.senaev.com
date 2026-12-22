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

- **Where the questions are.** The owner's vault note
  `projects/2026-12-18-12-58-transactions-csv-to-sqlite.md` holds the measurements and the open
  questions Q1–Q11, with the owner's answers to come. The vault-side decisions (schema, migration,
  the old CSVs) are made there. This folder tracks the code side.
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
  that. So with one file per year, the 12 yearly files cannot all be read in one query. This is
  input to Q1 (one file per year, or one file in total).
- **Binary files and Obsidian Sync.** Sync cannot merge a binary file, so the last write wins.
  The files must stay in rollback-journal mode, not WAL, so that no `-wal` or `-shm` sidecars
  appear in the vault.

## Plan

1. In review: add `obsidian-sqlite_query` next to the unchanged `csv_query`, in four stacked PRs:
   #569 (shared query runner), #578 (SQLite engine), #571 (hash-checked save), #572 (the tool).
   - **Input:** 1–10 `.sqlite`, `.sqlite3` or `.db` files, each attached by name.
   - **Reads:** typed rows.
   - **Edits:** only `INSERT`, `UPDATE` and `DELETE`, on the one file that has `expectedHash`.
     The file is saved atomically after `quick_check`, and its hash is checked again before the
     save.
   - **Denied:** schema changes, `PRAGMA`, `ATTACH`, transactions, `VACUUM` and `REINDEX`.
   - **Rejected:** WAL-mode files.
   - **Code:** `obsidian-sync/src/vault-tools/sqlite/` and `tools/sqliteQueryTool.ts`. The parts
     shared with `csv_query` are in `vault-tools/queryWorker/`.
2. Get the owner's answers to Q1–Q11 in the vault note.
3. Write the schema (tables, types, constraints, indexes) and the mapping of every CSV column and
   `agent_comment` pattern to it.
4. Write a conversion script and run it on one year (2015) first. Check the row counts, the sums
   per currency and account, and a round trip of every value against the CSV. Then convert all
   years.
5. Adjust the tool to the answers. Depending on Q2, Q8 and Q9, that can mean the file extension,
   schema changes through the tool, or creating new files.
6. Update the vault notes that describe `csv_query`, starting with `My Finances Framework`.
7. Remove the CSV-only code paths if Q9 says so, and handle the old CSVs as Q10 says.

## Verification

- `npm run simple-checks` passes. The tests cover reads across files, edits and their hash
  checks, constraint errors, and the denied statements.
- After a deploy, ask ChatGPT or Claude Code to run `obsidian-sqlite_query` on a test `.sqlite`
  file in the vault:
  - a read;
  - an edit with `expectedHash`;
  - a denied `PRAGMA`.

  Then check the `📓 Obsidian MCP message` logs of cluster-helper.
- After the migration, the same reports from `My Finances Framework` give the same totals from
  the SQLite files as from the CSVs.
