/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS child runs without a transpiler */
// Plain CommonJS: runs directly under Node, without tsx hooks or application modules.
const { DatabaseSync, constants } = require('node:sqlite');

const { parse } = require('csv-parse/sync');
const { stringify } = require('csv-stringify/sync');

const allowedFunctions = new Set('group_concat row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value abs avg coalesce concat concat_ws count date datetime format glob hex if ifnull iif instr julianday length like likelihood likely lower ltrim max min nullif printf quote replace round rtrim sign strftime string_agg substr substring sum time timediff total trim typeof unicode unixepoch unlikely upper'.split(' '));
const quote = (value) => {
    return `"${value.replaceAll('"', '""')}"`;
};
let stage = 'initialization';

class PublicQueryError extends Error {}
const fail = (message) => {
    throw new PublicQueryError(message);
};

function query(input) {
    const db = new DatabaseSync(':memory:', {
        allowExtension: false,
        enableDoubleQuotedStringLiterals: false,
    });

    try {
        // eslint-disable-next-line no-restricted-syntax -- This standalone CommonJS worker runs without application modules.
        if (!db.limits || typeof db.setAuthorizer !== 'function') {
            fail('Node 24.22 or newer is required');
        }

        // SQLite allocations are separate from V8's heap; this cap is process-local.
        db.exec('PRAGMA hard_heap_limit=67108864; PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF');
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
        if (db.limits.length !== 262144) {
            fail('SQLite resource limits are unavailable');
        }

        db.enableDefensive(true);
        const sources = [];
        const formats = new Map();
        let totalRecords = 0;

        for (const table of input.tables) {
            let headers;

            formats.set(table.name, {
                bom: table.sources[0].text.startsWith('\uFEFF'),
                recordDelimiter: recordDelimiter(table.sources[0].text),
            });
            let insert;
            let insertEmpty;

            for (const source of table.sources) {
                let firstRecord = true;
                let sourceRecords = 0;

                stage = 'CSV parsing/validation/import';
                db.exec('BEGIN');
                parse(source.text, {
                    bom: true,
                    skip_empty_lines: false,
                    max_record_size: 65536,
                    // Returning null prevents csv-parse/sync from retaining records.
                    on_record(record) {
                        const decodedBytes = record.reduce((bytes, cell) => {
                            return bytes + (cell.length ? Buffer.byteLength(cell) : 0);
                        }, 0);

                        if (decodedBytes > 65536) {
                            fail('CSV decoded record contents exceed 64 KiB');
                        }

                        if (firstRecord) {
                            firstRecord = false;
                            if (record.length === 0 || record.length > 100) {
                                fail('CSV requires 1..100 header columns');
                            }

                            const names = record.map((name) => {
                                return name.toLowerCase();
                            });

                            if (record.some((name) => {
                                return !name.trim() || name.includes('\0');
                            }) || new Set(names).size !== names.length || names.some((name) => {
                                return [
                                    '_source_path',
                                    '_source_record',
                                    'rowid',
                                    '_rowid_',
                                    'oid',
                                ].includes(name);
                            })) {
                                fail('CSV has empty, duplicate or reserved headers');
                            }

                            if (!headers) {
                                headers = record;
                                db.exec(`CREATE TABLE ${quote(table.name)} (${[...headers].map((name) => {
                                    return `${quote(name)} TEXT NOT NULL DEFAULT ''`;
                                }).join(',')}) STRICT`);
                                insert = db.prepare(`INSERT INTO ${quote(table.name)} VALUES (${Array(headers.length).fill('?').join(',')})`);
                                insertEmpty = db.prepare(`INSERT INTO ${quote(table.name)} DEFAULT VALUES`);
                            } else if (JSON.stringify(headers) !== JSON.stringify(record)) {
                                fail('CSV headers differ within a table');
                            }
                        } else {
                            if (++totalRecords > 50000) {
                                fail('CSV exceeds 50000 data records');
                            }

                            // Every imported column defaults to empty TEXT. Avoid binding up to
                            // 100 identical empty strings for an entirely empty record.
                            if (decodedBytes === 0) {
                                insertEmpty.run();
                            } else {
                                insert.run(...record);
                            }

                            sourceRecords++;
                        }

                        return null;
                    },
                });
                if (firstRecord && table.sources.length !== 1) {
                    fail('Empty CSV without headers cannot be combined with other files');
                }

                db.exec('COMMIT');
                table.headers = headers;
                source.text = '';
                sources.push({
                    table: table.name,
                    path: source.path,
                    hash: source.hash,
                    size: source.size,
                    records: sourceRecords,
                });
            }
        }

        const classification = classifyAndPrepare(db, input, sources);
        const {
            statement, mutation, creating, alter,
        } = classification;

        if (mutation) {
            if (statement?.columns().length) {
                fail('SQL edits with RETURNING are unsupported');
            }

            stage = 'SQL edit execution';
            let changes = 0;

            if (alter) {
                if (input.params.length) {
                    fail('Column changes do not accept bound parameters');
                }

                db.setAuthorizer(null);
                applyColumnAlter(db, mutation, alter);
            } else {
                ({ changes } = statement.run(...input.params));
                db.setAuthorizer(null);
            }

            if (creating) {
                // This grammar check rejects unsupported CSV schema features, not SQL classification.
                const words = input.sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]/g, ' ');

                if (/\b(CHECK|UNIQUE|REFERENCES|CONSTRAINT|FOREIGN|PRIMARY|DEFAULT|GENERATED|COLLATE|AS|WITHOUT)\b/i.test(words)) {
                    fail('CREATE TABLE persists column names only; constraints and computed schemas are unsupported');
                }

                const info = db.prepare(`PRAGMA table_xinfo(${quote(mutation.name)})`).all();

                const hasUnsupportedColumn = info.some((column) => {
                    const hasUnsupportedType = column.hidden || (column.type !== '' && column.type.toUpperCase() !== 'TEXT');

                    if (hasUnsupportedType) {
                        return true;
                    }

                    return Boolean(column.pk || column.dflt_value !== null || column.notnull);
                });

                if (hasUnsupportedColumn) {
                    fail('CREATE TABLE supports plain column names with optional TEXT only');
                }

                mutation.headers = info.map((column) => {
                    return column.name;
                });
                if (!mutation.headers.length || mutation.headers.length > 100) {
                    fail('CSV requires 1..100 columns');
                }

                const names = mutation.headers.map((name) => {
                    return name.toLowerCase();
                });

                if (new Set(names).size !== names.length || names.some((name) => {
                    return [
                        'rowid',
                        '_rowid_',
                        'oid',
                        '_source_path',
                        '_source_record',
                    ].includes(name);
                }) || mutation.headers.some((name) => {
                    return !name.trim() || name.includes('\0');
                })) {
                    fail('Invalid or reserved CSV column names');
                }

                if (db.prepare(`SELECT count(*) AS n FROM ${quote(mutation.name)}`).get().n !== 0) {
                    fail('CREATE TABLE AS SELECT is unsupported');
                }
            }

            return exportMutation(db, mutation, sources, {
                affectedRows: creating || alter ? 0 : Number(changes),
                schemaChanged: Boolean(creating || alter),
                dialect: formats.get(mutation.name),
            });
        }

        statement.setReadBigInts(true);
        statement.setReturnArrays(true);
        const columns = statement.columns().map(({ name, type }) => {
            return {
                name,
                declaredType: type,
            };
        });

        if (!columns.length) {
            fail('SQL must return columns');
        }

        const result = {
            columns,
            rows: [],
            sources,
            truncated: false,
            truncationReason: null,
        };
        const sourceIdentities = sources.map(({ path, hash }) => {
            return {
                path,
                hash,
            };
        });
        const sourcesJson = JSON.stringify(sourceIdentities);

        const metadataReserve = Buffer.byteLength(sourcesJson) + 1024;
        let rowBytes = 0;
        const resultJson = JSON.stringify(result);

        const baseBytes = Buffer.byteLength(resultJson);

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

            if (baseBytes + rowBytes + bytes > 262144 - metadataReserve) {
                result.truncated = true;
                result.truncationReason = 'byte_limit';
                break;
            }

            rowBytes += bytes;
            result.rows.push(row);
        }

        const finalResultJson = JSON.stringify(result);

        if (Buffer.byteLength(finalResultJson) > 262144 - metadataReserve) {
            fail('Result metadata exceeds output limit');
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
        // Never expose raw parser/SQLite messages, which can embed cell contents or SQL.
        const message = error instanceof PublicQueryError ? error.message : `Query rejected during ${stage}; check CSV structure, SQL, parameters and resource limits`;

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
            const queryResult = execute(input);
            const outputJson = JSON.stringify(queryResult);

            process.stdout.write(outputJson);
        } catch {
            const errorJson = JSON.stringify({ error: 'Invalid CSV query input' });

            process.stdout.write(errorJson);
        }
    });
}

/** SQLite compilation classifies writes even when the statement starts with WITH. */
function classifyAndPrepare(db, input, sources) {
    const tables = new Map(input.tables.map((table) => {
        return [
            table.name.toLowerCase(),
            table,
        ];
    }));
    const reserved = new Set([
        '_source_path',
        '_source_record',
        'rowid',
        '_rowid_',
        'oid',
    ]);
    const canCreate = input.tables.some((table) => {
        return !table.headers && Object.hasOwn(table, 'expectedHash');
    });
    const alter = parseColumnAlter(input.sql);
    let mutation;
    let creating = false;
    let altering = false;
    const authorize = (action, first, second, database) => {
        if (action === constants.SQLITE_ALTER_TABLE) {
            const tableName = second?.toLowerCase();

            const target = tables.get(tableName);

            const targetsExistingTable = alter && first === 'main' && target?.headers;
            const matchesAlter = targetsExistingTable && target.name.toLowerCase() === alter.table.toLowerCase() && target.sources.length === 1;

            if (matchesAlter && Object.hasOwn(target, 'expectedHash')) {
                mutation = target;
                altering = true;
            }

            // Probe SQLite's actual target without admitting schema writes or internal
            // functions. Only a validated ADD/DROP reconstruction can run afterwards.
            return constants.SQLITE_DENY;
        }

        const sourceTableName = first?.toLowerCase();

        const table = tables.get(sourceTableName);

        // Defensive SQLite forbids direct schema writes; CREATE TABLE needs these internal actions.
        if (creating && action === constants.SQLITE_READ && first === 'sqlite_master') {
            return constants.SQLITE_OK;
        }

        if (canCreate && first === 'sqlite_master' && [
            constants.SQLITE_INSERT,
            constants.SQLITE_UPDATE,
        ].includes(action)) {
            return constants.SQLITE_OK;
        }

        if ([
            constants.SQLITE_INSERT,
            constants.SQLITE_UPDATE,
            constants.SQLITE_DELETE,
            constants.SQLITE_CREATE_TABLE,
        ].includes(action)) {
            const invalidTarget = !table || table.sources.length !== 1 || !Object.hasOwn(table, 'expectedHash');

            if (invalidTarget || (database !== 'main' && database !== null)) {
                return constants.SQLITE_DENY;
            }

            if (action === constants.SQLITE_UPDATE) {
                const columnName = second?.toLowerCase();

                if (reserved.has(columnName)) {
                    return constants.SQLITE_DENY;
                }
            }

            if (action === constants.SQLITE_CREATE_TABLE && table.headers) {
                return constants.SQLITE_DENY;
            }

            if (mutation && mutation !== table) {
                return constants.SQLITE_DENY;
            }

            mutation = table;
            creating ||= action === constants.SQLITE_CREATE_TABLE;

            return constants.SQLITE_OK;
        }

        if (action === constants.SQLITE_SELECT || action === constants.SQLITE_RECURSIVE) {
            return constants.SQLITE_OK;
        }

        if (action === constants.SQLITE_READ) {
            const readsKnownTable = database === 'main' && table;

            if (readsKnownTable || (database === null && !first.toLowerCase().startsWith('sqlite_'))) {
                return constants.SQLITE_OK;
            }
        }

        if (action === constants.SQLITE_FUNCTION && allowedFunctions.has(second)) {
            return constants.SQLITE_OK;
        }

        return constants.SQLITE_DENY;
    };

    stage = 'SQL preparation/authorization';
    db.setAuthorizer(authorize);
    try {
        db.prepare(input.sql);
    } catch { /* Metadata-only reads are retried after adding provenance columns. */ }

    db.setAuthorizer(null);
    if (altering) {
        return {
            statement: null,
            mutation,
            creating: false,
            alter,
        };
    }

    for (const table of input.tables) {
        if (!table.headers || table === mutation) {
            continue;
        }

        db.exec(`ALTER TABLE ${quote(table.name)} ADD COLUMN _source_path TEXT NOT NULL DEFAULT ''; ALTER TABLE ${quote(table.name)} ADD COLUMN _source_record TEXT NOT NULL DEFAULT ''`);
        let offset = 0;

        for (const source of sources.filter((candidate) => {
            return candidate.table === table.name;
        })) {
            const statement = db.prepare(`UPDATE ${quote(table.name)} SET _source_path=?, _source_record=CAST(rowid-? AS TEXT) WHERE rowid>? AND rowid<=?`);
            const startRowId = BigInt(offset);
            const endRowId = BigInt(offset + source.records);

            statement.run(source.path, startRowId, startRowId, endRowId);
            offset += source.records;
        }
    }

    if (!mutation) {
        db.exec('PRAGMA query_only=ON');
    }

    db.setAuthorizer(authorize);
    const statement = db.prepare(input.sql);

    if (statement.sourceSQL.trim() !== input.sql.trim()) {
        fail('Exactly one SQL statement is required');
    }

    return {
        statement,
        mutation,
        creating,
    };
}

function exportMutation(db, table, sources, {
    affectedRows, schemaChanged, dialect,
}) {
    stage = 'CSV export validation';
    const chunks = [
        stringify([table.headers], {
            bom: dialect.bom,
            quoted_match: /^\uFEFF/,
            record_delimiter: dialect.recordDelimiter,
        }),
    ];
    let bytes = Buffer.byteLength(chunks[0]);
    let records = 0;
    const sort = parseSort(table.paramsText);
    const order = sort.map(({ expression, direction }) => {
        return `(\n${expression}\n) ${direction}`;
    }).concat('rowid ASC').join(',');

    // Settings are untrusted SQL expressions: never prepare them with authorization off.
    db.setAuthorizer((action, first, second, database) => {
        const readsMain = action === constants.SQLITE_READ && database === 'main';
        const canRead = action === constants.SQLITE_SELECT || (readsMain && first === table.name);

        if (canRead || (action === constants.SQLITE_FUNCTION && allowedFunctions.has(second))) {
            return constants.SQLITE_OK;
        }

        return constants.SQLITE_DENY;
    });
    const statement = db.prepare(`SELECT ${table.headers.map(quote).join(',')} FROM ${quote(table.name)} ORDER BY ${order}`);

    statement.setReturnArrays(true);
    // Reuse the serializer for small batches instead of constructing it for every row.
    // At most 32 bounded records are retained, never the full result set.
    const batch = [];
    const flush = () => {
        if (!batch.length) {
            return;
        }

        const chunk = stringify(batch, { record_delimiter: dialect.recordDelimiter });

        bytes += Buffer.byteLength(chunk);
        if (bytes > 10485760) {
            fail('Edited CSV exceeds 10 MiB');
        }

        chunks.push(chunk);
        batch.length = 0;
    };

    for (const row of statement.iterate()) {
        if (++records > 50000) {
            fail('Edited CSV exceeds 50000 records');
        }

        if (row.some((cell) => {
            // eslint-disable-next-line no-restricted-syntax -- This standalone CommonJS worker runs without application modules.
            return typeof cell !== 'string';
        })) {
            fail('Edited CSV cells must be text; NULL and BLOB values are unsupported');
        }

        if (row.reduce((n, cell) => {
            return n + Buffer.byteLength(cell);
        }, 0) > 65536) {
            fail('Edited CSV record exceeds 64 KiB');
        }

        if (row.some((cell) => {
            return cell.includes('\0');
        })) {
            fail('NUL characters cannot be persisted in CSV');
        }

        batch.push(row);
        if (batch.length === 32) {
            flush();
        }
    }

    flush();
    if (bytes > 10485760) {
        fail('Edited CSV exceeds 10 MiB');
    }

    return {
        columns: [],
        rows: [],
        sources,
        truncated: false,
        truncationReason: null,
        mutation: {
            path: table.sources[0].path,
            table: table.name,
            csv: chunks.join(''),
            affectedRows,
            schemaChanged,
            records,
        },
    };
}

function recordDelimiter(text) {
    let quoted = false;

    for (let i = 0; i < text.length; i++) {
        if (text[i] === '"') {
            if (quoted && text[i + 1] === '"') {
                i++;
            } else {
                quoted = !quoted;
            }
        } else if (!quoted && text[i] === '\r') {
            return text[i + 1] === '\n' ? '\r\n' : '\r';
        } else if (!quoted && text[i] === '\n') {
            return '\n';
        }
    }

    return '\n';
}

/** Recognize only complete ADD/DROP column syntax; identifiers are always re-quoted. */
function parseColumnAlter(sql) {
    const tokens = (sql.match(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:""|[^"])*"|'(?:''|[^'])*'|`(?:``|[^`])*`|\[[^\]]*\]|[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*|[^\s]/g) ?? [])
        .filter((token) => {
            return !token.startsWith('--') && !token.startsWith('/*');
        });
    const keyword = (index, word) => {
        return tokens[index]?.toUpperCase() === word;
    };
    const identifier = (token) => {
        if (!token) {
            return undefined;
        }

        if (/^[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*$/.test(token)) {
            return token;
        }

        if (token.length >= 2 && token[0] === '[' && token.at(-1) === ']') {
            return token.slice(1, -1);
        }

        if (token.length >= 2 && [
            '"',
            '\'',
            '`',
        ].includes(token[0]) && token.at(-1) === token[0]) {
            const unquoted = token.slice(1, -1);
            const doubledQuote = token[0].repeat(2);

            return unquoted.replaceAll(doubledQuote, token[0]);
        }

        return undefined;
    };

    if (tokens.at(-1) === ';') {
        tokens.pop();
    }

    if (!keyword(0, 'ALTER') || !keyword(1, 'TABLE')) {
        return undefined;
    }

    let index = 2;
    let table = identifier(tokens[index++]);

    if (tokens[index] === '.') {
        if (table?.toLowerCase() !== 'main') {
            return undefined;
        }

        index++;
        table = identifier(tokens[index++]);
    }

    const operation = tokens[index++]?.toUpperCase();

    if (operation !== 'ADD' && operation !== 'DROP') {
        return undefined;
    }

    if (keyword(index, 'COLUMN')) {
        index++;
    }

    const column = identifier(tokens[index++]);

    if (operation === 'ADD' && identifier(tokens[index])?.toUpperCase() === 'TEXT') {
        index++;
    }

    if (!table || !column || index !== tokens.length) {
        return undefined;
    }

    return {
        operation,
        table,
        column,
    };
}

/** CSV can persist headers and text cells, but no persistent schema metadata. */
function applyColumnAlter(db, table, alter) {
    const reserved = new Set([
        'rowid',
        '_rowid_',
        'oid',
        '_source_path',
        '_source_record',
    ]);

    const invalidColumn = !alter.column.trim() || alter.column.includes('\0');
    const columnName = invalidColumn ? undefined : alter.column.toLowerCase();

    if (invalidColumn || reserved.has(columnName)) {
        fail('Invalid or reserved CSV column name');
    }

    // The supplied statement was only prepared under a denying authorizer. Execute
    // this narrow trusted reconstruction, never arbitrary SQL with authorization off.
    const definition = alter.operation === 'ADD' ? ' TEXT NOT NULL DEFAULT \'\'' : '';

    db.exec(`ALTER TABLE ${quote(table.name)} ${alter.operation} COLUMN ${quote(alter.column)}${definition}`);
    const headers = db.prepare(`PRAGMA table_xinfo(${quote(table.name)})`).all().map((column) => {
        return column.name;
    });
    const names = headers.map((name) => {
        return name.toLowerCase();
    });

    const invalidHeaders = !headers.length || headers.length > 100 || new Set(names).size !== names.length;

    if (invalidHeaders || names.some((name) => {
        return reserved.has(name);
    })) {
        fail('CSV requires 1..100 unique, nonreserved columns');
    }

    if (headers.reduce((bytes, name) => {
        return bytes + Buffer.byteLength(name);
    }, 0) > 65536) {
        fail('CSV header contents exceed 64 KiB');
    }

    table.headers = headers;
}

/** Keep each fragment inside one parenthesized expression; SQLite handles its semantics. */
function parseSort(text) {
    if (text === undefined) {
        return [];
    }

    let params;

    try {
        params = JSON.parse(text);
    } catch {
        fail('CSV params must be valid JSON');
    }

    const invalidParams = !params || typeof params !== 'object' || Array.isArray(params);
    const invalidSortParams = invalidParams || Object.keys(params).some((key) => {
        return key !== 'sort';
    });

    if (invalidSortParams || !Array.isArray(params.sort) || params.sort.length > 16) {
        fail('CSV params require a sort array with at most 16 entries');
    }

    return params.sort.map((item) => {
        const invalidItem = !item || typeof item !== 'object' || Array.isArray(item);
        const invalidFields = invalidItem || Object.keys(item).some((key) => {
            return key !== 'expression' && key !== 'direction';
        });
        // eslint-disable-next-line no-restricted-syntax -- This standalone CommonJS worker runs without application modules.
        const invalidExpression = invalidFields || typeof item.expression !== 'string' || !item.expression.trim();
        const unsupportedExpression = invalidExpression || item.expression.length > 1000 || item.expression.includes('\0');

        // eslint-disable-next-line no-restricted-syntax -- This standalone CommonJS worker runs without application modules.
        const direction = unsupportedExpression || typeof item.direction !== 'string'
            ? undefined
            : item.direction.toUpperCase();

        if (direction !== 'ASC' && direction !== 'DESC') {
            fail('Each CSV sort entry requires an expression (1..1000 characters) and ASC/DESC direction');
        }

        // Quoted literals/identifiers are single tokens, so their punctuation is harmless.
        // Reject comments, bindings and statement separators; parentheses cannot escape the wrapper.
        const tokens = item.expression.match(/"(?:""|[^"])*"|'(?:''|[^'])*'|`(?:``|[^`])*`|\[[^\]]*\]|--|\/\*|[^\s]/g) ?? [];
        let depth = 0;

        for (const token of tokens) {
            if ([
                '--',
                '/*',
                ';',
                '?',
                ':',
                '@',
                '$',
                '\'',
                '"',
                '`',
                '[',
                ']',
            ].includes(token)) {
                fail('CSV sort expressions cannot contain comments, parameters or SQL statements');
            }

            if (token === '(') {
                depth++;
            } else if (token === ')' && --depth < 0) {
                fail('Unbalanced CSV sort expression');
            }
        }

        if (depth !== 0) {
            fail('Unbalanced CSV sort expression');
        }

        return {
            expression: item.expression,
            direction: item.direction.toUpperCase(),
        };
    });
}
