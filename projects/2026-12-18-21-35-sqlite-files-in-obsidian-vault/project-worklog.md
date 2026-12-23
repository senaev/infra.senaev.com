# Worklog — SQLite files in the Obsidian vault

## 2026-12-23 11:30 — Described the columns inside the databases, and closed the project

Step 10 of the plan. The owner approved the texts in Claude Code.

- **Both databases of the vault** now have SQL comments for their tables and columns:
  `transactions.sqlite.gz`, with links to the finance notes, and `short_links.sqlite`. SQLite keeps
  a comment that is inside a `CREATE` statement, so `SELECT name, sql FROM sqlite_schema` shows it.
- **How:** `sqlite_query` runs in defensive mode, which blocks edits of `sqlite_schema`. So one script
  copies the rows to temporary tables, creates the tables again with comments and copies the rows
  back. A `CHECK` in the script fails on any difference, and then nothing is saved. It was tried
  first with the real worker on a local database with made-up rows, also with a wrong value.
- **Checked after the change:** 18,981 transactions. The totals per currency are the same as before.
  Both short links are the same, and one of them redirects.
- **A new column:** a comment inside its definition in `ALTER TABLE … ADD COLUMN` is kept too.
- **Vault notes:** `My Finances Framework` names the schema as the description of the columns, and
  its column section is shorter. The `AGENTS.md` of the vault asks for such comments in every
  database.
- **The code did not change.** obsidian-sync creates `short_links.sqlite` only when the file is
  missing, and never changes the schema of an existing one.

**Step 9 after its deploy (#588):** the server refuses `csv_query` as an unknown tool, `sqlite_query`
works, `npm run test:smoke` passes, and the logs of obsidian-sync and cluster-helper show no errors.

**Not done, on purpose:** #589 pinned `senaev-utils` to a published version in obsidian-sync. The
owner closed it, so obsidian-sync still links the folder.

## 2026-12-23 11:00 — Removed `csv_query`, the conversion script and the old vault files

Step 9 of the plan. The owner answered "remove everything" in Claude Code to the question which old
vault files may go to the trash. That covers the yearly CSVs too, which the agent had suggested to
keep for now.

- **Code removed:** the `csv_query` tool with its worker, tests and documentation, the packages
  `csv-parse` and `csv-stringify`, and `obsidian-sync/src/transactions-conversion/`. Generic text
  support for `.csv` files (read, patch, upload, download) stays.
- **Tests kept:** only the CSV tests covered the deadline, the cancellation and the failures of the
  shared subprocess runner, one query at a time, and a query through the HTTP route. The same
  checks now run for `sqlite_query`.
- **Vault notes:** `My Finances Framework`, `income_stream` and `import_verification` no longer
  name the CSVs as existing files. Records of past work still do.
- **Vault files moved to the recoverable trash** (`.trash/mcp/`), each with a check of its hash: the
  three first databases, `csv.params.json`, `short_links.csv` and the 12 yearly CSVs. The hashes of
  the CSVs were still the ones of the conversion, so no edit is missing in the database.

After the deploy: check that the tool list has no `csv_query` and that `sqlite_query` still works.
Next is step 10.

## 2026-12-23 09:23 — Switched from the CSVs to the database

The owner approved the switch in Claude Code. From now on only `transactions.sqlite.gz` is edited.

- **Before the switch:** the hashes of the 12 CSVs and of the database were still the ones of the
  conversion, so no edit is missing.
- **`My Finances Framework`:** describes the database, with an example query and an example edit,
  and calls the CSVs a frozen copy.
- **Other notes:** the import log has a new record, and five more notes point to the database.
  Records of past work and links to a yearly CSV as evidence were not changed.
- **Edits, tried on a small test database** with the main columns and the unique index of the real
  one: adding an import and a row, changing a category and appending to a comment work. An unknown
  category and a second import of the same source row are refused. The test file is in the vault
  trash. The real database has had no edits yet.

Next is step 9. The owner is asked before any file of the vault is deleted.

## 2026-12-23 09:20 — The tool works through MCP, and the finance reports match

Step 7 of the plan is done, in Claude Code through the Obsidian MCP.

**The tool**, on a new test file `.sqlite.gz`, now in the vault trash:

| Call | Result |
| --- | --- |
| Create with `expectedHash: null` (a script of two statements) | Saved |
| `UPDATE … RETURNING` with the current hash and a parameter | Saved, the row is returned |
| `UPDATE` without `expectedHash` | Refused: `attempt to write a readonly database` |
| `DELETE` with an old hash | Refused: `conflict`, with the current hash |
| Read with `transactions.sqlite.gz` attached | The changed row, and 18,981 rows in the attached file |

The `📓 Obsidian MCP message` logs show the calls, with `isToolError: true` for the refused ones.
cluster-helper and obsidian-sync logged no warnings or errors.

**The reports**, each with the same query on the 12 CSVs and on `transactions_view`. Every one
covers all 18,981 rows, except the balances, which use only the rows with a balance:

| Report | Rows | Compared by |
| --- | --- | --- |
| Inflow, outflow and net by year and currency | 29 | every value |
| Count and net by transaction type and currency | 42 | every value |
| Last known balance by account | 5 | every value |
| By month, currency and transaction type | 999 | checksums |
| By month, currency and category | 3,327 | checksums |
| By month, currency and account | 541 | checksums |
| By currency, category and transaction type | 265 | checksums |
| By currency, account and card | 47 | checksums |
| Original amounts by currency pair | 15 | checksums |
| By import and currency | 26 | checksums |

The checksums are sums of the counts, the amounts and parts of the keys, weighted by the position of
the row in the report. They are strong evidence, not a comparison of every value; the byte-for-byte
rebuild of the CSVs at the conversion is the full proof.

The database answered these reports in 0.4–0.7 s, and the CSVs in 1.6–2.2 s. The hashes of the CSVs
and of the database are the same as at the conversion.

Next is step 8: the owner decides when to switch. Until then only the CSVs are edited.

## 2026-12-23 09:03 — transactions.sqlite.gz created, short links read from SQLite

#581, #582 and #583 are merged and deployed together by the run of #583. The runs of the first two
stopped because a newer merge superseded them.

- **Transactions:** the owner approved `check` and then `save` in Telegram. All 18,981 rows match,
  and every CSV rebuilt from the database has the same bytes. The file is 1,211,244 bytes
  (6,979,584 unpacked), SHA-256 `85e9eaa5…`. Its hash in the vault is the same as in both reports,
  the hashes of the CSVs did not change, and Obsidian Sync logged `Upload complete`.
- **Short links:** both links redirect to the same pages as before, and an unknown one answers 404.
  Creating a link was not tried in production.

Next is step 7 of the plan. It needs a new Claude Code session with `obsidian-sqlite_query`
in its tool list, because the session of today loaded its list before the deploy. Then the reports
are compared, and the owner is asked before the switch. Until then only the CSVs are edited.

## 2026-12-23 08:33 — No replacement for csv.params.json

The owner asked in Claude Code whether the database needs a description file or a "describe" tool
in place of `csv.params.json`. Decided: neither. The columns are described inside the database
after the migration, and not in the code of this repository. Checked: SQLite keeps comments inside
`CREATE TABLE` after `ALTER TABLE` and `VACUUM`.

`short_links/short_links.sqlite` was created at 08:24: 2 links, the same as in the CSV.

## 2026-12-23 08:30 — One compressed file, short links, and no CSV in the end

The owner decided in Claude Code:

- **Compression:** the databases are compressed, although they no longer open directly in other
  tools. Claude had dropped the compression from the plan without saying so, and the owner asked
  why. #582 adds `.sqlite.gz` to `obsidian-sqlite_query`.
- **One file:** with gzip everything fits the 5 MB of Sync, so the transactions and the comments
  are joined. The comment is now the column `agent_comment` of `transactions`: a separate table was
  needed only to put comments into other files.
- **Other tables:** a search of the vault found one, `short_links/short_links.csv`. It is converted
  by hand, and #581 makes senaev.com read the database.
- **Q9:** when no table is left in CSV, all the CSV query code is removed.

The project note in the vault is now in the vault trash.

## 2026-12-22 22:00 — Project moved here from the vault

On 2026-12-22 the owner asked in Claude Code to move this project completely from Obsidian to this
repository. The measurements, the findings, Q1–Q11 with the answers, and the conversion baseline
are now in `2026-12-18-12-58-questions-and-measurements.md`. The records of the vault note were
already here, except the baseline of 19:57. Two links to personal notes were left out.

The vault note goes to the vault trash only after this change is merged.

## 2026-12-22 21:49 — Databases created from the real CSVs

#571, #572 and #579 (the conversion script) are merged and deployed. The deploy run of #579 failed
only because the merge of #572 superseded it; the next run deployed both.

The script ran in the obsidian-sync pod through node-shell: `check 2015`, `check`, and, after the
owner saw the report and agreed in Claude Code, `save`.

- All 18,981 rows match, and every CSV rebuilt from the databases has the same bytes.
- The hashes of the 12 CSVs are the same before and after.
- The hashes of the saved files are the same as in the report of `check`.
- The logs of obsidian-sync show `Upload complete` for the three files.

Not done yet: `obsidian-sqlite_query` was not tried through MCP, because the Claude Code session
had loaded its tool list before the deploy.

## 2026-12-22 20:07 — Final layout and the conversion script

On 2026-12-22 the owner decided in Claude Code:

- **Layout:** one transactions file for all years, and the comments word for word in two more
  files, up to 2021 and from 2022. Everything in one file does not fit the 5 MB of Sync Standard.
- **Schema:** lookup tables for categories, accounts and imports with a ready-made view, whole
  cents, dates as they are, a permanent id, and the `.sqlite` extension.
- **CSVs:** they stay for now. No row may be lost or duplicated.

#579 adds the script. It rebuilds every CSV row from the databases and compares all 18 columns as
exact text.

## 2026-12-22 19:57 — Baseline of the CSVs before the conversion

Claude measured the 12 CSVs, read-only, to define how to prove that nothing is lost or duplicated.
There are no identical rows, and the import with its source row, page and record is unique for
every row. 76 rows look like a repeated payment but have different source rows, so they stay. The
table and the safety rules are in `2026-12-18-12-58-questions-and-measurements.md`.

## 2026-12-22 19:40 — Limits of the CSV tool dropped, file size checked

On 2026-12-22 the owner decided in Claude Code that the SQLite tool should not inherit the limits
of `csv_query`, and approved the rework. This answers Q8: the tool allows any SQL inside the file,
and can create files. #578, #571 and #572 were reworked:

- **Dropped:** the DML-only and single-statement rules, the `RETURNING` ban, the function
  allowlist, the ban on creating files, and the `databases[]` input.
- **Kept, because they protect the vault and the service:** the subprocess killed after 5 s with
  memory caps, no file access from SQL, the hash check with an atomic save, `quick_check`, no WAL,
  capped responses, and changes to one file per call.
- SQLite error messages now reach the caller as they are; the server does not log them.

Checked by hand with the real sandboxed subprocess: `VACUUM INTO` a file is denied and creates
nothing, `DELETE` with `VACUUM` returns the image in 36 ms, and a runaway query is killed after
5007 ms.

The owner approved #569 and it is merged.

On Q1 the owner decided the same day: one file for everything if it fits the size limit, separate
databases if not. The limit was assumed to be 10 MB. A check found 5 MB per file on Obsidian Sync
Standard, and about 7.2 MB for one file with everything, so it does not fit. The split is still
to be chosen by the owner.

## 2026-12-22 16:10 — The engine PR #570 became #578

The review loop ran `gh pr merge 570 --auto --squash` while #570's base was the #569 branch.
Nothing blocked a merge into that branch, so GitHub merged #570 into it at once, without the
owner's approval. Claude undid it by resetting `sqlite-1-shared-query-runner` to its own commit
(`85a2fb64`), pushed the engine branch again and opened #578 with the same reviewed code
(`e6df4877`). #571 now targets that branch again.

Rule from this: auto-merge is enabled only on a PR whose base is `main`. A stacked PR gets it
after GitHub retargets it to `main`.

Codex review of the stack brought these accepted fixes:

- **Schema names are quoted** through a shared `quoteSqlIdentifier.cjs`, so a name cannot inject
  SQL into `ATTACH`.
- **Edit errors keep their SQLite message only for schema constraint errors,** recognized by the
  extended error code. A trigger's `RAISE()` text, which can contain stored values, gets the
  generic error.
- **Shared test helpers:** the SQLite test database builder and the in-process test adapter of
  both query workers.

## 2026-12-22 15:25 — PR #512 split into small PRs

On 2026-12-22 the owner said in Claude Code that #512 was too big and asked to split it into
small, semantically independent PRs. #512 was rebased onto `main` and split as follows:

| PR | Content | Based on |
| --- | --- | --- |
| #569 | The sandboxed runner, function allowlist and SQL argument checks move out of `csv_query` into `vault-tools/queryWorker/` (no behavior change) | `main` |
| #570 | The SQLite engine (`sqliteQueryWorker.cjs`, `runSqliteQuery.ts`) with its own in-process tests | #569 |
| #571 | `publishSqlite`: hash-checked atomic save, with tests for save, conflict and size limit | #570 |
| #572 | The `obsidian-sqlite_query` tool and its registration | #571 |
| this PR | This project folder | `main` |

The engine's behavior tests moved from the tool test into #570, so the tool test in #572
covers only file handling and arguments.

#512 was closed in favor of these PRs.

## 2026-12-18 21:35 — Project added to PR #512

On 2026-12-18 the owner asked in Claude Code to add this project to the PR. It describes what we
are doing, what is done, and the final goal.

## 2026-12-18 20:21 — Codex review: two fixes

Codex reviewed 38280870 and left two comments. Both were accepted and fixed in d7da4b7f:

- **An edit through a view with an `INSTEAD OF` trigger was dropped.** SQLite reported 0 changed
  rows, so the edit was not saved. The worker now compares `total_changes()` before and after the
  statement.
- **An edit could grow a file past the 25 MiB read limit (`MAX_FILE_BYTES`).** After that the tool
  could not open the file again. `publishSqlite` now refuses such an image with `file_too_large`
  before it takes the lock.

CI is green. Both threads are resolved. Codex had not reviewed d7da4b7f within 10 minutes.

## 2026-12-18 15:25 — Additive tool, Q1–Q11 left open

On 2026-12-18 the owner asked in Claude Code to create a PR for the SQLite work while Q1–Q11 in
the vault note are still open. Claude chose to add `obsidian-sqlite_query` next to `csv_query`
rather than replace it, so that no answer is decided in code.

The defaults below hold only until the owner answers:

- extensions `.sqlite`, `.sqlite3` and `.db` (Q2);
- data-only DML, with no schema changes and no file creation (Q8);
- a separate tool name (Q9).

Checked by hand with the real sandboxed subprocess:

- a read took about 34 ms;
- an edit returned the serialized database;
- a runaway recursive CTE was killed after 5065 ms.

A check found that SQLite attaches at most 10 databases to one connection, so the 12 yearly files
cannot all be read in one query. This was recorded as input to Q1.

## 2026-12-18 12:58 — Analysis in the vault

These were read-only measurements on the vault. The results and Q1–Q11 are in the vault note
`projects/2026-12-18-12-58-transactions-csv-to-sqlite.md`. Nothing in the vault changed.
