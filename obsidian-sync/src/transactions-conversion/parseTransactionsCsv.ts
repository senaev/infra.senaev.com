import { CsvError, parse } from 'csv-parse/sync';

import {
    createCsvRow, CSV_COLUMNS, type CsvRow,
} from './transactionsSchema';

export type YearCsv = { year: string; text: string };

/** A parser error can quote a cell, so only its code and line are passed on, without a cause. */
function parseRecords({ year, text }: YearCsv) {
    try {
        return parse(text) as string[][];
    } catch (error) {
        const place = error instanceof CsvError ? `: ${error.code} at line ${String(error.lines)}` : '';

        throw new Error(`${year}.csv is not a valid CSV${place}`);
    }
}

/** The rows of a yearly CSV with every cell exactly as written: nothing is trimmed or skipped. */
export function parseTransactionsCsv(file: YearCsv): CsvRow[] {
    const [
        header,
        ...records
    ] = parseRecords(file);

    if (header?.join() !== CSV_COLUMNS.join()) {
        throw new Error(`${file.year}.csvdoes not have the expected columns`);
    }

    return records.map((record) => createCsvRow((_column, index) => record[index]!));
}
