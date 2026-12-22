import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { runTransactionsConversion } from './runTransactionsConversion';

const USAGE = 'Usage: tsx src/transactions-conversion/cli.ts check [year] | save';

/** One-time conversion of the yearly transaction CSVs, run by hand in the obsidian-sync pod. */
async function main() {
    const [
        mode,
        year,
    ] = process.argv.slice(2);

    if (mode !== 'check' && mode !== 'save') {
        throw new Error(USAGE);
    }

    const root = requireEnv('OBSIDIAN_VAULT_PATH');
    const report = await runTransactionsConversion({
        config: createVaultToolsConfig(root),
        mode,
        year: year ?? null,
    });
    const reportJson = JSON.stringify(report, null, 2);

    process.stdout.write(`${reportJson}\n`);
}

void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown error';

    process.stderr.write(`Conversion failed: ${message}\n`);
    process.exitCode = 1;
});
