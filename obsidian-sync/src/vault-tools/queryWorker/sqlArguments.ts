import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { requiredNonEmptyString, type ToolArguments } from 'senaev-utils/src/toolServer/toolArguments';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

/** The statement arguments shared by the SQL query tools: `sql`, `params` and `maxRows`. */
export function readSqlStatementArguments(args: ToolArguments) {
    const sql = requiredNonEmptyString(args, 'sql');

    if (sql.length > 16000 || sql.includes('\0')) {
        throw invalidArguments('SQL must be at most 16000 characters without NUL');
    }

    const params = args.params === undefined ? [] : args.params;
    const maxRows = args.maxRows === undefined ? 200 : args.maxRows;

    if (!Array.isArray(params) || params.length > 100 || params.some((value) => value !== null && (!isString(value) || value.length > 65536))) {
        throw invalidArguments('params must contain at most 100 strings (up to 65536 characters) or null values');
    }

    const paramsJson = JSON.stringify(params);

    if (Buffer.byteLength(paramsJson) > 65536) {
        throw invalidArguments('Serialized params must fit within 64 KiB total');
    }

    const isInteger = isNumber(maxRows) && Number.isInteger(maxRows);

    if (!isInteger || maxRows < 1 || maxRows > 1000) {
        throw invalidArguments('maxRows must be 1..1000');
    }

    return {
        sql,
        params: params as (string | null)[],
        maxRows,
    };
}
