import { match } from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
    existsSync, globSync, readFileSync, realpathSync,
} from 'node:fs';
import {
    basename, dirname, isAbsolute, join, resolve, sep,
} from 'node:path';

const CONFIG_FILE = '.github/deploy-config.json';
const HELM_PATH = 'provisioning/helm';
const SHARED_UTILS_PATH = 'senaev-utils';
const LOCAL_DEPENDENCY_PREFIXES = [
    'file:',
    './',
    '../',
    '/',
];
const PIPELINE_FILES = new Set([
    '.github/workflows/deploy.yml',
    '.github/workflows/build-service.yml',
    CONFIG_FILE,
    'scripts/deployment-plan.mts',
    // Older deployment bases can still report changes to the previous planner.
    'scripts/deployment_plan.py',
]);
const SHARED_CHART_FILES = new Set([
    `${HELM_PATH}/global-values.yaml`,
    'provisioning/control-plane/upgrade-namespace.sh',
]);

interface DeploymentConfig {
    charts?: Record<string, { namespace?: string }>;
    services: Record<string, {
        chart?: string;
        context?: string;
        paths?: string[];
        repository?: string;
    }>;
}

interface ImageBuild {
    name: string;
    context: string;
    dockerfile: string;
    repository: string;
}

function identifier(value: string): string {
    match(value, /^[a-z0-9][a-z0-9-]*$/, `Invalid deployment identifier: ${value}`);

    return value;
}

function canonicalPath(path: string): string {
    return existsSync(path) ? realpathSync.native(path) : resolve(path);
}

function discoverCharts(root: string, options: NonNullable<DeploymentConfig['charts']>) {
    const charts = new Map<string, string>();
    const manifests = globSync([
        '{*,.*}/Chart.yaml',
        '{*,.*}/{*,.*}/Chart.yaml',
    ], { cwd: join(root, HELM_PATH) });

    for (const manifest of manifests) {
        const parts = dirname(manifest).split(sep).map(identifier);
        const path = parts.join('/');
        const [defaultNamespace = ''] = parts;
        const chartOptions = options[path];
        const { namespace = defaultNamespace } = chartOptions === undefined ? {} : chartOptions;
        const validNamespace = identifier(namespace);

        charts.set(path, validNamespace);
    }

    const unknownCharts = Object.keys(options).filter((path) => !charts.has(path)).sort();

    if (unknownCharts.length > 0) {
        throw new Error(`deploy-config.json references missing charts: ${unknownCharts.join(', ')}`);
    }

    return charts;
}

export function planDeployment(root: string, changed: readonly string[] | undefined, repository: string) {
    const configPath = join(root, CONFIG_FILE);
    const configSource = existsSync(configPath) ? readFileSync(configPath, 'utf8') : undefined;
    const config = configSource === undefined
        ? { services: {} } satisfies DeploymentConfig
        : JSON.parse(configSource) as DeploymentConfig;
    const { charts: chartOptions = {}, services } = config;
    const charts = discoverCharts(root, chartOptions);
    const full = changed === undefined || changed.some((path) => PIPELINE_FILES.has(path));
    const allCharts = full || changed?.some((path) => SHARED_CHART_FILES.has(path));
    const selectedCharts = new Set<string>();
    const builds: ImageBuild[] = [];
    const sharedUtilsPath = join(root, SHARED_UTILS_PATH);
    const sharedUtils = canonicalPath(sharedUtilsPath);

    const [owner = ''] = repository.toLowerCase().split('/', 1);
    const dockerfiles = globSync('{*,.*}/Dockerfile', { cwd: root }).sort();

    for (const dockerfile of dockerfiles) {
        const directory = dirname(dockerfile);
        const service = basename(directory);
        const name = identifier(service);
        const serviceOptions = services[name];
        const {
            chart = 'senaev-com',
            context = '.',
            paths = [],
            repository: image = `ghcr.io/${owner}/${name}`,
        } = serviceOptions === undefined ? {} : serviceOptions;

        if (!charts.has(chart)) {
            throw new Error(`Service ${name} references missing chart ${chart}`);
        }

        const inputs = [
            `${name}/`,
            ...paths,
        ];
        const servicePath = join(root, name);
        const packagePath = join(servicePath, 'package.json');

        if (existsSync(packagePath)) {
            const source = readFileSync(packagePath, 'utf8');
            const { dependencies = {} } = JSON.parse(source) as {
                dependencies?: Record<string, string>;
            };
            const utilsSpec = dependencies[SHARED_UTILS_PATH] ?? '';

            if (LOCAL_DEPENDENCY_PREFIXES.some((prefix) => utilsSpec.startsWith(prefix))) {
                const localPath = utilsSpec.startsWith('file:') ? utilsSpec.slice('file:'.length) : utilsSpec;
                const dependencyPath = isAbsolute(localPath) ? localPath : `${servicePath}${sep}${localPath}`;

                if (canonicalPath(dependencyPath) === sharedUtils) {
                    inputs.push(`${SHARED_UTILS_PATH}/`);
                }
            }
        }

        if (!full && !changed?.some((path) => path === '.dockerignore' || inputs.some((input) => path.startsWith(input)))) {
            continue;
        }

        match(image, /^ghcr\.io\/[a-z0-9._/-]+$/, `Invalid image repository: ${image}`);

        if (context !== '.' && context !== name) {
            throw new Error(`Service ${name} context must be '.' or its service directory`);
        }

        builds.push({
            name,
            context,
            dockerfile: `${name}/Dockerfile`,
            repository: image,
        });
        selectedCharts.add(chart);
    }

    const namespaces = new Map<string, string[]>();

    for (const [
        path,
        namespace,
    ] of charts) {
        if (!allCharts && !selectedCharts.has(path) && !changed?.some((file) => file.startsWith(`${HELM_PATH}/${path}/`))) {
            continue;
        }

        const paths = namespaces.get(namespace) ?? [];

        paths.push(path);
        namespaces.set(namespace, paths);
    }

    // Keep releases in path order within each namespace so operators apply before their stacks.
    return {
        builds,
        charts: [...namespaces]
            .sort(([a], [b]) => {
                if (a === b) {
                    return 0;
                }

                return a < b ? -1 : 1;
            })
            .map(([
                namespace,
                paths,
            ]) => {
                return {
                    namespace,
                    charts: paths.sort(),
                };
            }),
    };
}

function changedFiles(base: string): string[] | undefined {
    if (base === '') {
        return undefined;
    }

    const commit = spawnSync('git', [
        'cat-file',
        '-e',
        `${base}^{commit}`,
    ], { stdio: 'ignore' });

    if (commit.error) {
        throw commit.error;
    }

    if (commit.status !== 0) {
        return undefined;
    }

    return execFileSync('git', [
        'diff',
        '--no-renames',
        '--name-only',
        '-z',
        base,
        'HEAD',
        '--',
    ], {
        encoding: 'utf8',
        maxBuffer: Infinity,
    }).split('\0').slice(0, -1);
}

if (import.meta.main) {
    const [
        base,
        repository,
    ] = process.argv.slice(2);

    if (base === undefined || repository === undefined || process.argv.length !== 4) {
        throw new Error('Usage: node scripts/deployment-plan.mts <base> <owner/repository>');
    }

    const root = process.cwd();
    const changed = changedFiles(base);
    const plan = planDeployment(root, changed, repository);

    process.stdout.write(`${JSON.stringify(plan)}\n`);
}
