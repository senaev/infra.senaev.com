import { DIARY_EVENING_STARTS_AT_HOUR } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import {
    describe, expect, it,
} from 'vitest';

import workflow from '../../../provisioning/helm/senaev-com/config/n8n/workflows/diary-tracking-items-reminder.json';

describe('the n8n diary-tracking-items-reminder workflow', () => {
    it('runs when the evening starts in the owner\'s time zone, so the message asks for the evening scores', () => {
        const trigger = workflow.nodes.find((node) => node.type === 'n8n-nodes-base.scheduleTrigger');
        const expression = trigger?.parameters.rule?.interval[0]?.expression;

        expect(workflow.settings.timezone).toBe(REMINDERS_TIME_ZONE);
        expect(expression).toBe(`0 ${DIARY_EVENING_STARTS_AT_HOUR} * * *`);
    });

    it('calls the route that sends the message', () => {
        const request = workflow.nodes.find((node) => node.type === 'n8n-nodes-base.httpRequest');

        expect(request?.parameters.method).toBe('POST');
        expect(request?.parameters.url).toBe('https://cluster-helper.senaev-com.svc.cluster.local:8443/diary-tracking-items/send');
    });

    it('sends today in the workflow time zone as the date', () => {
        const request = workflow.nodes.find((node) => node.type === 'n8n-nodes-base.httpRequest');

        expect(request?.parameters.jsonBody).toBe('={\n  "date": "{{ $now.toFormat(\'yyyy-MM-dd\') }}"\n}');
    });
});
