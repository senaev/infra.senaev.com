import {
    mkdirSync, mkdtempDisposableSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
    afterAll, beforeAll, expect, it,
} from 'vitest';

import { planDeployment } from './deployment-plan.mts';

const REPOSITORY = 'Example/infra';
const WEB_BUILD = {
    name: 'web',
    context: '.',
    dockerfile: 'web/Dockerfile',
    repository: 'ghcr.io/example/web',
};
const PROBE_BUILD = {
    name: 'probe',
    context: 'probe',
    dockerfile: 'probe/Dockerfile',
    repository: 'ghcr.io/example/custom-probe',
};
const APP_CHARTS = {
    namespace: 'senaev-com',
    charts: ['senaev-com'],
};
const CHARTS = [
    APP_CHARTS,
    {
        namespace: 'telemetry',
        charts: [
            'telemetry/vm-operator',
            'telemetry/vm-stack',
        ],
    },
    {
        namespace: 'vault',
        charts: ['external-secrets'],
    },
];

const tempDir = tmpdir();
const fixturePrefix = join(tempDir, 'deployment-plan-');
const checkout = mkdtempDisposableSync(fixturePrefix);
const fixtures = {
    '.github/deploy-config.json': JSON.stringify({
        charts: { 'external-secrets': { namespace: 'vault' } },
        services: {
            probe: {
                chart: 'telemetry/vm-stack',
                context: 'probe',
                repository: 'ghcr.io/example/custom-probe',
            },
            web: { paths: ['tsconfig.base.json'] },
        },
    }),
    'web/Dockerfile': '',
    'web/package.json': JSON.stringify({ dependencies: { 'senaev-utils': 'file:../senaev-utils' } }),
    'probe/Dockerfile': '',
    'probe/package.json': JSON.stringify({ dependencies: { 'senaev-utils': '1.0.0' } }),
    'senaev-utils/package.json': '{}',
    'provisioning/helm/telemetry/vm-stack/Chart.yaml': '',
    'provisioning/helm/telemetry/vm-operator/Chart.yaml': '',
    'provisioning/helm/senaev-com/Chart.yaml': '',
    'provisioning/helm/external-secrets/Chart.yaml': '',
    'invalid/.hidden/Dockerfile': '',
};

beforeAll(() => {
    for (const [
        file,
        contents,
    ] of Object.entries(fixtures)) {
        const path = join(checkout.path, file);
        const directory = dirname(path);

        mkdirSync(directory, { recursive: true });
        writeFileSync(path, contents);
    }
});

afterAll(() => checkout.remove());

it('plans all builds and ordered releases when the base is unavailable or the planner changes', () => {
    const fullPlan = {
        builds: [
            PROBE_BUILD,
            WEB_BUILD,
        ],
        charts: CHARTS,
    };

    const missingBasePlan = planDeployment(checkout.path, undefined, REPOSITORY);
    const plannerChangePlan = planDeployment(checkout.path, ['scripts/deployment-plan.mts'], REPOSITORY);

    expect(missingBasePlan).toEqual(fullPlan);
    expect(plannerChangePlan).toEqual(fullPlan);
});

it('plans nothing for an empty diff', () => {
    const plan = planDeployment(checkout.path, [], REPOSITORY);

    expect(plan).toEqual({
        builds: [],
        charts: [],
    });
});

it.each([
    'senaev-utils/src/index.ts',
    'tsconfig.base.json',
])('selects only the consuming service for %s', (file) => {
    const plan = planDeployment(checkout.path, [file], REPOSITORY);

    expect(plan).toEqual({
        builds: [WEB_BUILD],
        charts: [APP_CHARTS],
    });
});

it('applies all charts for shared chart changes', () => {
    const plan = planDeployment(checkout.path, ['provisioning/helm/global-values.yaml'], REPOSITORY);

    expect(plan).toEqual({
        builds: [],
        charts: CHARTS,
    });
});

it('applies a changed chart in its configured namespace', () => {
    const plan = planDeployment(checkout.path, ['provisioning/helm/external-secrets/values.yaml'], REPOSITORY);

    expect(plan).toEqual({
        builds: [],
        charts: [
            {
                namespace: 'vault',
                charts: ['external-secrets'],
            },
        ],
    });
});

it('rejects invalid service identifiers discovered in the checkout', () => {
    const path = join(checkout.path, 'invalid');

    expect(() => planDeployment(path, undefined, REPOSITORY)).toThrow('Invalid deployment identifier: .hidden');
});
