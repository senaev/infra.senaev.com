# Questions and measurements — SQLite files in the Obsidian vault

Moved on 2026-12-22 from the owner's vault note
`projects/2026-12-18-12-58-transactions-csv-to-sqlite.md`. It holds the measurements, the technical
findings, the questions with the owner's answers, and the baseline of the conversion. Two links to
personal notes are left out, because this repository is public.

Related vault notes: `projects/2026-10-21-10-51-add-mcp-csv-query-command` (how `csv_query` was
built), `projects/2026-10-20-18-15-financial-control-workflow`, and in `@senaev/finances/`:
`My Finances Framework` (documents the use of `csv_query` and the `YYYY.csv` layout),
`Transaction Categories`, `import_verification`. Also `Transacrion (Financal) Accounts`.

## Measurements (2026-12-18, read-only)

Bytes per column across all years:

| Column | Size | Distinct values |
| --- | --- | --- |
| `agent_comment` | 3.71 MB (47%) | 16,185 |
| `description` | 1.14 MB | |
| `import_id` | 0.64 MB | 26 |
| `category` | 0.48 MB | 108 |
| `account_id` | 0.36 MB | 22 |
| everything else | about 1.5 MB | |

A real 48 KB slice of `2025.csv` (120 rows), loaded into `node:sqlite` with `journal_mode=DELETE`
and `VACUUM`, with the rows repeated to the size of one year (2,640 rows):

| Format | Share of CSV | All years (estimate) |
| --- | --- | --- |
| CSV | 100% | 7.9 MB |
| SQLite, all TEXT | 107% | 8.4 MB |
| SQLite, typed + lookup tables | 89% | 7.0 MB |
| SQLite, typed + lookup tables, without `agent_comment` | 30% | 2.4 MB |
| CSV gzip -9 (for comparison) | 18% | 1.4 MB |

Plain SQLite does not save space. The space is in `agent_comment`.

Speed of gzip -9 on an i5-13500T, for reference: one year takes 3 ms to unzip and 16 ms to zip, and
the whole folder 19 ms to unzip. A full-folder `csv_query` takes about 2 s.

## Technical findings

- **The worker process stays; only its CSV handling goes.** `node:sqlite` is synchronous and cannot
  interrupt a running query. The child process is the only reliable 5 s deadline (`SIGKILL`); a
  `worker_threads` thread cannot be stopped inside native SQLite code. The child also gives the
  memory caps (`--max-old-space-size=64`, `PRAGMA hard_heap_limit`) and the `--permission` file
  sandbox.
- **The worker needs no file access.** Node 24.22 has `serialize()` and `deserialize()`. The parent
  reads the file and checks its hash, and the worker loads the bytes in memory. For writes it
  returns the `serialize()` bytes; the parent checks the hash again and replaces the file
  atomically.
- **Several files in one query work.** Each one is loaded into its own schema, and then
  `limits.attach = 0` stops user SQL from attaching anything else.
- **What only the CSV tool needs:** `csv-parse`, `csv-stringify`, header and BOM checks, keeping the
  original line endings, the `csv.params.json` sort sidecar, all-TEXT columns, `_source_path` and
  `_source_record`.
- **Sync:** Obsidian Sync cannot merge binary files; the last write wins. WAL mode must stay off, so
  that no `-wal` or `-shm` files appear in the vault.

## Questions and answers

The owner gave all the answers in Claude Code on 2026-12-22.

### Q1. File layout

One database per year, or one for all years? The first proposal was one per year, so that an edit
uploads 0.3–1 MB to Sync and not the whole history.

**First answer:** One file for everything if it fits the file size limit (assumed to be 10 MB). If
it does not fit, keep separate databases.

**Size check:** Obsidian Sync allows 5 MB per file on Standard and 200 MB on Plus
([plans](https://obsidian.md/help/sync/plans)). Everything in one file was estimated at 7.0–7.2 MB,
the transactions without `agent_comment` at 2.4–3.1 MB, and `agent_comment` alone at 4.0 MB, close
to our 4.5 MB alert. The limit was checked again before the save, with the same result. Old
versions of files also count towards the 1 GB of storage on Standard.

**Answer of 2026-12-22:** One transactions file for all years. The comments go to separate files,
because everything together does not fit 5 MB.

**Final answer (2026-12-23):** One compressed file with everything, `transactions.sqlite.gz`. It is
fine that it no longer opens directly in other tools.

### Q2. File extension

`.sqlite`, `.db` or `.sqlite3`?

**Answer:** `.sqlite`, and `.sqlite.gz` for a compressed file.

### Q3. `agent_comment`

This column is 47% of the data, and the finance framework treats it as the evidence log: "Preserve
existing comments; append decisions and evidence". The options:

- (a) keep it unchanged as TEXT;
- (b) move the repeated machine-generated parts (`XLSX evidence …`, `XLSX source …`,
  `source_fields=…`) into typed columns and keep only the human text;
- (c) move the log into a separate `evidence` table, one row per appended note.

**Answer:** Keep every comment word for word. The first layout had them in two separate files; since
2026-12-23 they are a column of `transactions` again, because one compressed file holds everything.

### Q4. Lookup tables

Store `category`, `account_id`, `import_id`, `transaction_type` and the currencies as IDs of small
lookup tables, or as TEXT with `CHECK` constraints? IDs save about 11% and make renaming a category
a one-row change. TEXT keeps every query simple, without joins.

**Answer:** Lookup tables for categories, accounts and imports, plus a ready-made view so that
queries stay simple.

### Q5. Amounts

INTEGER minor units, or the exact decimal text? Minor units allow exact sums. Every currency in the
data has 2 decimals. Some raw source values with more digits are in comments and stay there.

**Answer:** Whole cents.

### Q6. Dates

Keep the ISO text (`2025-07-21`, `2025-07-21T13:19`, `2025-07-21T13:19:31`), with its mixed
precision on purpose, or convert it?

**Answer:** Exactly as they are now.

### Q7. Row identity

`csv_query` identifies a row by its file and `_source_record`, which changes when the file is
sorted again. Add a stable `id INTEGER PRIMARY KEY`? Some vault notes cite old `_source_record`
numbers and file SHA-256 values. They stay valid only as history.

**Answer:** Yes, a permanent ID for each transaction.

### Q8. What SQL the tool allows

Only SELECT, INSERT, UPDATE and DELETE, or also schema changes and new files?

**Answer:** No limits carried over from the CSV tool. Any SQL works inside the file, including
schema changes and VACUUM, and the tool can create new files.

### Q9. Tool name and CSV support

Should a tool keep reading CSV, for example for `short_links/short_links.csv` (153 bytes, read by
the short-link server itself), or do we drop CSV entirely? For now `obsidian-sqlite_query` exists
next to the unchanged `obsidian-csv_query`.

**Answer (2026-12-23):** Drop CSV entirely. The short links move to SQLite too, and all the CSV
query code is removed when no table is left in CSV.

### Q10. Original CSVs after the conversion

Delete them, move them to the vault trash, or keep a one-time `.csv.gz` archive?

**Answer:** Keep the CSVs for now. Be extra sure that no data is lost and nothing is duplicated.

### Q11. Obsidian Sync settings

Is "Sync all other types" turned on? Otherwise `.sqlite` files may not sync to other devices.

**Answer:** The plan is Standard, and all file types are synced.

## Conversion baseline (2026-12-22, read-only)

The 12 CSVs, 18,981 rows:

| Check | Result | What it means for the conversion |
| --- | --- | --- |
| Fully identical rows | 0 | Nothing is duplicated today |
| Rows with the same `import_id` + `source_excel_row` + `source_page` + `source_record` | 0 | A unique key for every row: the database can refuse duplicates |
| Rows that look like the same payment (same account, dates, amount, description, balance and card) | 66 groups, 76 extra rows, each group within one import | They have different source rows. Do not remove them |
| `amount`, `balance`, `original_amount` not written with exactly 2 decimals | 0 | Whole cents can be turned back into the same text |
| `card_last4` with a leading zero | 1,653 | Keep as text |
| Descriptions or comments with spaces at the start or end | 370 rows | Never trim |
| Rows in the wrong year file | 0 | The year does not need to be stored |
| Empty comments | 289 | Blank must stay blank |
| Comment bytes | 1.59 MB up to 2021, 2.12 MB from 2022 | Two comment files fit easily |

## Safety rules of the conversion

1. The CSVs are only read. Their hashes are recorded before and compared after.
2. A unique index on the source key refuses a second import of the same row.
3. No clean-up: no trimming, no rewording, no removing of similar rows.
4. All 18 columns of every row are rebuilt from the databases and compared with the CSV as exact
   text, in the same order.
5. Also checked: sums per account and currency, every comment linked to one transaction,
   `integrity_check` and foreign keys.
6. The files are saved only if every check passes. 2015 (86 rows) goes first.
7. Until the switch, the CSVs stay the only place for edits. After it, only the databases are
   edited and the CSVs stay as a frozen copy, so the two never get different edits.

## Files created on 2026-12-22 (first layout)

| File | Size | SHA-256 starts with |
| --- | --- | --- |
| `transactions.sqlite` | 2.91 MB | `33a41ddb` |
| `comments-until-2021.sqlite` | 1.75 MB | `a402b8d7` |
| `comments-from-2022.sqlite` | 2.34 MB | `5ea255e5` |
