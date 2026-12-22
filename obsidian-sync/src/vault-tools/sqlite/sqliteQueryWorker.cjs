/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS child runs without a transpiler */
// Plain CommonJS: runs directly under Node, without tsx hooks or application modules.
const { DatabaseSync, constants } = require('node:sqlite');

const { allowedSqlFunctions } = require('../queryWorker/allowedSqlFunctions.cjs');
const { quoteSqlIdentifier } = require('../queryWorker/quoteSqlIdentifier.cjs');

const MAX_RESULT_BYTES = 262144;
// Extended result codes: SQLITE_CONSTRAINT_CHECK, _FOREIGNKEY, _NOTNULL, _PRIMARYKEY, _UNIQUE, _ROWID, _DATATYPE.
const SCHEMA_CONSTRAINT_ERROR_CODES = new Set([
    275,
    787,
    1299,
    1555,
    2067,
    2579,
    3091,
]);
let stage = 'initialization';

class PublicQueryError extends Error {}
const fail = (message) => {
    throw new PublicQueryError(message);
};

/**
 * Input: { databases: [{ name, base64 }], writable: name | null, sql, params, maxRows }.
 * Each database is loaded in memory under its schema name; nothing is read from or written to disk.
 */
function query(input) {
    const db = new DatabaseSync(':memory:', {
        allowExtension: false,
        enableDoubleQuotedStringLiterals: false,
    });

    try {
        // eslint-disable-next-line no-restricted-syntax -- This standalone CommonJS worker runs without application modules.
        if (!db.limits || typeof db.setAuthorizer !== 'function' || typeof db.deserialize !== 'function') {
            fail('Node 24.22 or newer is required');
        }

        // SQLite allocations are separate from V8's heap; this cap is process-local.
        db.exec('PRAGMA hard_heap_limit=67108864; PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF');
        db.enableDefensive(true);

        stage = 'database loading';
        for (const { name, base64 } of input.databases) {
            db.exec(`ATTACH ':memory:' AS ${quoteSqlIdentifier(name)}`);
            const image = Buffer.from(base64, 'base64');

            db.deserialize(image, { dbName: name });
            // Reading the schema validates the image before any user SQL runs.
            db.prepare(`SELECT count(*) FROM ${quoteSqlIdentifier(name)}.sqlite_schema`).get();
        }

        Object.assign(db.limits, {
            length: 262144,
            sqlLength: 65536,
            column: 128,
            exprDepth: 50,
            compoundSelect: 20,
            vdbeOp: 100000,
            functionArg: 32,
            attach: 0,
            likePatternLength: 1024,
            variableNumber: 128,
        });
        if (db.limits.attach !== 0) {
            fail('SQLite resource limits are unavailable');
        }

        const names = new Set(input.databases.map(({ name }) => name));
        let edits = false;
        const authorize = (action, first, second, database) => {
            if (action === constants.SQLITE_SELECT || action === constants.SQLITE_RECURSIVE) {
                return constants.SQLITE_OK;
            }

            if (action === constants.SQLITE_READ) {
                // A null database is a CTE or subquery column; a named one must be a loaded file.
                return database === null || names.has(database) ? constants.SQLITE_OK : constants.SQLITE_DENY;
            }

            if (action === constants.SQLITE_FUNCTION) {
                return allowedSqlFunctions.has(second) ? constants.SQLITE_OK : constants.SQLITE_DENY;
            }

            const edit = action === constants.SQLITE_INSERT || action === constants.SQLITE_UPDATE || action === constants.SQLITE_DELETE;

            if (edit && database === input.writable && !first.toLowerCase().startsWith('sqlite_')) {
                edits = true;

                return constants.SQLITE_OK;
            }

            return constants.SQLITE_DENY;
        };

        // total_changes() also counts trigger writes, which `changes` of a view edit leaves out.
        const readTotalChanges = () => Number(db.prepare('SELECT total_changes() AS total').get().total);
        const totalChangesBefore = readTotalChanges();

        stage = 'SQL preparation/authorization';
        db.setAuthorizer(authorize);
        let statement;

        try {
            statement = db.prepare(input.sql);
        } catch (error) {
            // Preparation reads no rows, so its message names only SQL and schema objects.
            fail(`SQL rejected: ${error.message}`);
        }

        if (statement.sourceSQL.trim() !== input.sql.trim()) {
            fail('Exactly one SQL statement is required');
        }

        const columns = statement.columns().map(({ name, type }) => {
            return {
                name,
                declaredType: type,
            };
        });

        // Some statements, such as VACUUM and REINDEX, never reach the authorizer.
        if (!columns.length && !edits) {
            fail('Only SELECT, INSERT, UPDATE and DELETE statements are supported');
        }

        if (columns.length && edits) {
            fail('Edits with RETURNING are unsupported');
        }

        if (!columns.length) {
            stage = 'SQL edit execution';
            let changes;

            try {
                ({ changes } = statement.run(...input.params));
            } catch (error) {
                // These name only the constraint or column. RAISE() of a trigger (SQLITE_CONSTRAINT_TRIGGER) is left
                // out: its message can be built from stored values.
                if (SCHEMA_CONSTRAINT_ERROR_CODES.has(error.errcode)) {
                    fail(`SQL edit rejected: ${error.message}`);
                }

                throw error;
            }

            db.setAuthorizer(null);
            const affectedRows = Number(changes);

            if (readTotalChanges() === totalChangesBefore) {
                return {
                    columns,
                    rows: [],
                    truncated: false,
                    truncationReason: null,
                    affectedRows,
                    database: null,
                };
            }

            const check = db.prepare(`PRAGMA ${quoteSqlIdentifier(input.writable)}.quick_check`).get();

            if (check.quick_check !== 'ok') {
                fail('Edited database failed its integrity check');
            }

            const edited = db.serialize(input.writable);

            return {
                columns,
                rows: [],
                truncated: false,
                truncationReason: null,
                affectedRows,
                database: Buffer.from(edited).toString('base64'),
            };
        }

        // A statement that returns rows never writes, even INSERT … RETURNING.
        db.setAuthorizer(null);
        db.exec('PRAGMA query_only=ON');
        statement.setReadBigInts(true);
        statement.setReturnArrays(true);

        const result = {
            columns,
            rows: [],
            truncated: false,
            truncationReason: null,
            affectedRows: null,
            database: null,
        };
        const baseJson = JSON.stringify(result);
        const baseBytes = Buffer.byteLength(baseJson);
        let rowBytes = 0;

        stage = 'SQL execution/result conversion';
        for (const raw of statement.iterate(...input.params)) {
            if (result.rows.length >= input.maxRows) {
                result.truncated = true;
                result.truncationReason = 'row_limit';
                break;
            }

            const row = raw.map((value) => {
                if (typeof value === 'bigint') {
                    return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(value) : String(value);
                }

                if (ArrayBuffer.isView(value)) {
                    fail('BLOB results are unsupported; use hex() or CAST AS TEXT');
                }

                // eslint-disable-next-line no-restricted-syntax -- This standalone CommonJS worker runs without application modules.
                if (typeof value === 'number' && !Number.isFinite(value)) {
                    fail('Non-finite results are unsupported');
                }

                return value;
            });
            const rowJson = JSON.stringify(row);
            const bytes = Buffer.byteLength(rowJson) + 1;

            if (baseBytes + rowBytes + bytes > MAX_RESULT_BYTES) {
                result.truncated = true;
                result.truncationReason = 'byte_limit';
                break;
            }

            rowBytes += bytes;
            result.rows.push(row);
        }

        return result;
    } finally {
        db.close();
    }
}

/** Same engine protocol for the subprocess and direct engine tests. */
function execute(input) {
    try {
        return { result: query(input) };
    } catch (error) {
        // Never expose raw SQLite messages, which can embed cell contents or SQL.
        const message = error instanceof PublicQueryError ? error.message : `Query rejected during ${stage}; check the SQL, parameters and resource limits`;

        return { error: message };
    }
}

module.exports = { execute };

if (require.main === module) {
    // Parent sends bounded immutable snapshots; the worker never opens vault paths.
    const inputChunks = [];
    let inputBytes = 0;

    process.stdin.on('data', (chunk) => {
        inputBytes += chunk.length;
        if (inputBytes > 65000000) {
            process.exit(1);
        }

        inputChunks.push(chunk);
    });
    process.stdin.on('end', () => {
        try {
            const inputText = Buffer.concat(inputChunks).toString('utf8');
            const input = JSON.parse(inputText);

            inputChunks.length = 0;
            const output = execute(input);
            const outputJson = JSON.stringify(output);

            process.stdout.write(outputJson);
        } catch {
            const errorJson = JSON.stringify({ error: 'Invalid SQLite query input' });

            process.stdout.write(errorJson);
        }
    });
}
