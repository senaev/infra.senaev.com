// Runs `tsc --noEmit --incremental` for every package at once. A package is a top-level folder with a
// tsconfig.json, so a new package is checked without editing this script. A package with its
// own `typecheck` script (obsidian-personal-tools) checks itself and is skipped; a package
// with a `typegen` script (nextjs-app) generates its types before tsc.
import {
    existsSync,
    readdirSync,
    readFileSync,
} from 'node:fs';
import { join } from 'node:path';

import concurrently from 'concurrently';

type PackageScripts = Partial<Record<string, string>>;

const REPO_ROOT = join(import.meta.dirname, '..');

function readPackageScripts(directory: string): PackageScripts {
    const manifestPath = join(REPO_ROOT, directory, 'package.json');

    if (!existsSync(manifestPath)) {
        return {};
    }

    const manifestText = readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(manifestText) as { scripts?: PackageScripts };

    return manifest.scripts ?? {};
}

function isPackageDirectory(directory: string): boolean {
    const tsconfigPath = join(REPO_ROOT, directory, 'tsconfig.json');

    return existsSync(tsconfigPath);
}

// tsc keeps what it checked in a build info file per package, and the next run checks only what
// changed. The files are in node_modules, which git ignores; a fresh clone checks everything.
const BUILD_INFO_FOLDER = 'node_modules/.cache/typecheck';

function createTypecheckCommand(directory: string, scripts: PackageScripts): { name: string; command: string } {
    const tsc = `tsc -p ${directory} --noEmit --incremental --tsBuildInfoFile ${BUILD_INFO_FOLDER}/${directory}.tsbuildinfo`;
    const command = scripts.typegen === undefined
        ? tsc
        : `npm run typegen --prefix ${directory} && ${tsc}`;

    return {
        name: directory,
        command,
    };
}

const commands = readdirSync(REPO_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isPackageDirectory(entry.name))
    .map((entry) => {
        return {
            directory: entry.name,
            scripts: readPackageScripts(entry.name),
        };
    })
    .filter(({ scripts }) => scripts.typecheck === undefined)
    .map(({ directory, scripts }) => createTypecheckCommand(directory, scripts));

try {
    await concurrently(commands, {
        group: true,
        cwd: REPO_ROOT,
    }).result;
} catch {
    process.exitCode = 1;
}
