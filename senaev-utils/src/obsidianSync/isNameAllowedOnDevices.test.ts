import { expect, it } from 'vitest';

import { isNameAllowedOnAndroid, isNameAllowedOnDevices } from './isNameAllowedOnDevices';

it('allows a dot at the end only on Android', () => {
    const isAllowedOnAndroid = isNameAllowedOnAndroid('Acme Inc.');
    const isAllowedOnDevices = isNameAllowedOnDevices('Acme Inc.');

    expect(isAllowedOnAndroid).toBe(true);
    expect(isAllowedOnDevices).toBe(false);
});

it.each([
    'Note.md',
    '🤝 2024-09-30 Встреча (succession), $crypto_TON & @senaev.md',
    '.obsidian',
    'What\'s new #1 [draft]^.md',
])('allows %j', (name) => {
    const isAllowed = isNameAllowedOnDevices(name);

    expect(isAllowed).toBe(true);
});

it.each([
    'Training "How to grow".md',
    'What?.md',
    '10:30.md',
    'a*b.md',
    'a<b.md',
    'a>b.md',
    'a|b.md',
    'a\\b.md',
    'a\nb.md',
    'a\u007Fb.md',
    'folder.',
    'folder ',
])('refuses %j', (name) => {
    const isAllowed = isNameAllowedOnDevices(name);

    expect(isAllowed).toBe(false);
});
