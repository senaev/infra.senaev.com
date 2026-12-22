import { stringify } from 'csv-stringify/sync';

import type { YearCsv } from '../parseTransactionsCsv';
import {
    createCsvRow, CSV_COLUMNS, type CsvRow,
} from '../transactionsSchema';

export function csvRow(row: Partial<CsvRow>): CsvRow {
    return {
        ...createCsvRow(() => ''),
        transaction_datetime: '2021-05-02',
        amount: '-10.00',
        currency: 'EUR',
        transaction_type: 'expense',
        category: 'Food / Groceries',
        account_id: 'bank-a',
        import_id: 'import-1',
        ...row,
    };
}

export function yearCsv(year: string, rows: CsvRow[]): YearCsv {
    return {
        year,
        text: stringify(rows, {
            header: true,
            columns: [...CSV_COLUMNS],
        }),
    };
}

/** Two years with the values that a careless conversion would change. */
export function trickyYears(): YearCsv[] {
    return [
        yearCsv('2021', [
            // The same payment twice in one statement: both rows are real.
            csvRow({
                source_page: '1',
                source_record: '3',
                description: 'Metro',
            }),
            csvRow({
                source_page: '1',
                source_record: '2',
                description: 'Metro',
                agent_comment: ' two\nlines, "quoted" ',
            }),
            csvRow({
                transaction_datetime: '2021-05-01T10:20',
                source_page: '1',
                source_record: '1',
                description: ' spaces kept ',
                amount: '-0.05',
                balance: '0.00',
                card_last4: '0042',
                original_amount: '-1234567.80',
                original_currency: 'TRY',
            }),
        ]),
        yearCsv('2022', [
            csvRow({
                // Booked in the next year; the occurrence date decides the file.
                transaction_datetime: '2023-01-02',
                occurred_datetime: '2022-12-31T23:59:58',
                source_excel_row: '7',
                amount: '1000.00',
                category: 'Еда',
                agent_comment: 'проверено',
            }),
        ]),
    ];
}
