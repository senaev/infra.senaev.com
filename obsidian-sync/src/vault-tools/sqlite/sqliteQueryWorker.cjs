/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS child runs without a transpiler */
// Plain CommonJS: runs directly under Node, without tsx hooks or application modules.
const { DatabaseSync, constants } = require('node:sqlite');

const { quoteSqlIdentifier } = require('../queryWorker/quoteSqlIdentifier.cjs');

const MAX_RESULT_BYTES = 262144;
// SQLite's own allocations, outside V8's heap: room for a 25 MiB image, its copy and a VACUUM.
const SQLITE_HEAP_LIMIT_BYTES = 134217728;
let stage = 'initialization';

class PublicQueryError extends Error {}
const fail = (message) => {
    throw new PublicQueryError(message);
};

/** Runs `run`, turning an SQLite error into a message for the caller. */
function runSql(run) {
    try {
        return run();
    } catch (error) {
        // The caller owns the data, and command error messages are never logged.
        if (error?.code === 'ERR_SQLITE_ERROR') {
            fail(`SQLite: ${error.message}`);
        }

        throw error;
    }
}

function loadImage(db, name, base64) {
    const image = Buffer.from(base64, 'base64');

    db.deserialize(image, { dbName: name });
    // Reading the schema validates the image before any user SQL runs.
    db.prepare(`SELECT count(*) FROM ${quoteSqlIdentifier(name)}.sqlite_schema`).get();

    return image;
}

function serializeImage(db, name) {
    const image = db.serialize(name);

    return Buffer.from(image);
}

/** Whether the text after a complete statement holds only comments, whitespace and semicolons. */
function isBlankSql(sql) {
    const withoutComments = sql.replace(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, '');

    return /^[ \t\n\f\r;]*$/.test(withoutComments);
}

/** Reads the rows of a statement within the row and byte caps of a response. */
function readRows(statement, input, result) {
    statement.setReadBigInts(true);
    statement.setReturnArrays(true);
    const baseJson = JSON.stringify(result);
    const baseBytes = Buffer.byteLength(baseJson);
    let rowBytes = 0;

    for (const raw of statement.iterate(...input.params)) {
        if (result.rows.length >= input.maxRows) {
            result.truncated = true;
            result.truncationReason = 'row_limit';
            break;
        }

        const row = raw.map((value) => {
            if (typeof value === 'bigint') {
                if (value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)) {
                    return Number(value);
                }

                return String(value);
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
}

/**
 * Input: { main: base64 | null, attached: [{ name, base64 }], writable, sql, params, maxRows }.
 * `main` is the database the SQL works on (null starts an empty one); attached databases are
 * read-only. Every image lives in memory: the worker reads and writes no file.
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

        db.exec(`PRAGMA hard_heap_limit=${SQLITE_HEAP_LIMIT_BYTES}; PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF`);
        // Defensive mode blocks the few statements that can corrupt a database file, such as writable_schema.
        db.enableDefensive(true);

        stage = 'database loading';
        const mainBefore = input.main === null ? serializeImage(db, 'main') : loadImage(db, 'main', input.main);
        const attachedBefore = input.attached.map(({ name, base64 }) => {
            db.exec(`ATTACH ':memory:' AS ${quoteSqlIdentifier(name)}`);

            return {
                name,
                image: loadImage(db, name, base64),
            };
        });

        Object.assign(db.limits, {
            length: 1000000,
            sqlLength: 65536,
            exprDepth: 100,
            functionArg: 32,
            likePatternLength: 1024,
            variableNumber: 128,
            // One slot above the loaded files: VACUUM attaches a temporary database of its own.
            attach: input.attached.length + 1,
        });

        stage = 'setup';
        if (!input.writable) {
            db.exec('PRAGMA query_only=ON');
        }

        const attachedNames = input.attached.map(({ name }) => name);
        const loaded = new Set(attachedNames);

        loaded.add('main');

        // SQL may use only the loaded databases: VACUUM's temporary database has no file name,
        // any other ATTACH would open a file, and DETACH would drop a loaded database. A read
        // keeps query_only on for its whole run.
        db.setAuthorizer((action, first, second) => {
            if (action === constants.SQLITE_ATTACH) {
                if (first === '') {
                    return constants.SQLITE_OK;
                }

                return constants.SQLITE_DENY;
            }

            if (action === constants.SQLITE_DETACH) {
                if (loaded.has(first)) {
                    return constants.SQLITE_DENY;
                }

                return constants.SQLITE_OK;
            }

            const setsPragma = action === constants.SQLITE_PRAGMA && second !== null;

            if (setsPragma && !input.writable && first.toLowerCase() === 'query_only') {
                return constants.SQLITE_DENY;
            }

            return constants.SQLITE_OK;
        });

        const readTotalChanges = () => Number(db.prepare('SELECT total_changes() AS total').get().total);
        const totalChangesBefore = readTotalChanges();
        const result = {
            columns: [],
            rows: [],
            truncated: false,
            truncationReason: null,
            changes: 0,
            database: null,
        };

        stage = 'SQL execution';
        const statement = runSql(() => db.prepare(input.sql));

        // `sourceSQL` is the text of the first statement, up to and including its semicolon.
        const remainingSql = input.sql.slice(statement.sourceSQL.length);

        if (isBlankSql(remainingSql)) {
            result.columns = statement.columns().map(({ name, type }) => {
                return {
                    name,
                    declaredType: type,
                };
            });

            runSql(() => {
                if (result.columns.length) {
                    readRows(statement, input, result);
                } else {
                    statement.run(...input.params);
                }
            });
        } else {
            if (input.params.length) {
                fail('params work only with a single SQL statement, not with a script');
            }

            runSql(() => db.exec(input.sql));
        }

        result.changes = readTotalChanges() - totalChangesBefore;

        // A read ran with query_only on, so it changed nothing.
        if (!input.writable) {
            return result;
        }

        stage = 'change detection';
        for (const { name, image } of attachedBefore) {
            const after = serializeImage(db, name);

            if (!after.equals(image)) {
                fail(`Attached database ${name} is read-only; nothing was saved`);
            }
        }

        const mainAfter = serializeImage(db, 'main');

        if (mainAfter.equals(mainBefore)) {
            return result;
        }

        stage = 'integrity check';
        const check = db.prepare('PRAGMA main.quick_check').get();

        if (check.quick_check !== 'ok') {
            fail('The changed database failed its integrity check; nothing was saved');
        }

        result.database = mainAfter.toString('base64');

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
        const message = error instanceof PublicQueryError ? error.message : `Query failed during ${stage}; check the SQL, parameters and resource limits`;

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
