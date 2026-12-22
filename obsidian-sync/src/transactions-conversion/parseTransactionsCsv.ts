import { parse } from 'csv-parse/sync';

import {
    createCsvRow, CSV_COLUMNS, type CsvRow,
} from './transactionsSchema';

export type YearCsv = { year: string; text: string };

/** The rows of a yearly CSV with every cell exactly as written: nothing is trimmed or skipped. */
export function parseTransactionsCsv({ year, text }: YearCsv): CsvRow[] {
    const [
        header,
        ...records
    ] = parse(text) as string[][];

    if (header?.join() !== CSV_COLUMNS.join()) {
        throw new Error(`${year}.csv does not have the expected columns`);
    }

    return records.map((record) => createCsvRow((_column, index) => record[index]!));
}
