import { sha256Hex } from 'senaev-utils/src/utils/crypto/sha256/sha256';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { escapeTelegramMarkdown, telegramCode } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import type { CodexPairing } from './codex';
import {
    type CodexRemoteControl, describeDaemonError, type PairedCodexDevice,
} from './codexRemoteControl';
import { logger } from './logger';

export type CodexPairingDependencies = {
    remoteControl: CodexRemoteControl;
    isLoggedIn(): Promise<boolean>;
    startPairing(): Promise<CodexPairing>;
    readLastConnectionError(): Promise<string | undefined>;
    sendMarkdown(markdown: string, replyMarkup?: InlineKeyboardMarkup): Promise<void>;
    editMarkdown(messageId: number, markdown: string, replyMarkup?: InlineKeyboardMarkup): Promise<void>;
};

export type CodexPairingActions = {
    handlePairCommand(): Promise<void>;
    handlePairingButton(data: string, messageId: number | undefined): Promise<string>;
};

export const ADD_CODEX_DEVICE_BUTTON_DATA = 'codex:pair:add';
const UNPAIR_BUTTON_PREFIX = 'codex:unpair:';
const LOGIN_REQUIRED = 'Codex is logged out. Send /codex_auth first, then /codex_pair.';
const DEVICES_PER_MESSAGE = 20;

export function isCodexPairingButton(data: string): boolean {
    return data === ADD_CODEX_DEVICE_BUTTON_DATA || data.startsWith(UNPAIR_BUTTON_PREFIX);
}

function unpairButtonData(device: PairedCodexDevice): string {
    // The fingerprint fits Telegram's 64-byte limit and scopes the button to this environment.
    const identity = JSON.stringify([
        device.environmentId,
        device.clientId,
    ]);
    const fingerprint = sha256Hex(identity).slice(0, 40);

    return `${UNPAIR_BUTTON_PREFIX}${fingerprint}`;
}

function deviceLabel(device: PairedCodexDevice): string {
    return [...device.name].slice(0, 60).join('');
}

export function createCodexPairing(dependencies: CodexPairingDependencies): CodexPairingActions {
    async function sendPairingCode(heading: string): Promise<boolean> {
        let pairing: CodexPairing;

        try {
            pairing = await dependencies.startPairing();
        } catch (error) {
            const reason = stringifyUnknownError(error);
            const lines = [`❌ Could not create a pairing code: ${reason}`];

            if (reason.includes('app-server-control.sock')) {
                lines.push('The helper cannot reach the Codex daemon. The shared login is present. Retry /codex_pair in 30 seconds while the daemon starts. If it still fails, check the daemon logs and shared socket.');
            }

            const connectionError = await dependencies.readLastConnectionError().catch(() => undefined);

            if (connectionError !== undefined) {
                lines.push(`The last error of the remote control connection: ${connectionError}`);
            }

            logger.warn('⚠️ Could not create a Codex pairing code');
            const text = lines.join('\n\n');
            const markdown = escapeTelegramMarkdown(text);

            await dependencies.sendMarkdown(markdown);

            return false;
        }

        logger.info({ expiresAt: pairing.expiresAt.toISOString() }, '👉 Sending a Codex pairing code');
        const markdown = [
            escapeTelegramMarkdown(heading),
            telegramCode(pairing.code),
            escapeTelegramMarkdown(`In the ChatGPT app: Codex → Connect computer → Start pairing → Pair manually. The code is valid until ${pairing.expiresAt.toISOString().slice(11, 16)} UTC.`),
        ].join('\n\n');

        await dependencies.sendMarkdown(markdown);

        return true;
    }

    async function showDevices({
        devices, messageId, unpairedDevice,
    }: {
        devices: PairedCodexDevice[];
        messageId: number | undefined;
        unpairedDevice: PairedCodexDevice | undefined;
    }): Promise<void> {
        const heading = devices.length === 0 ? 'No Codex devices are paired.' : 'Paired Codex devices';
        const intro = unpairedDevice === undefined ? heading : `✅ Unpaired ${deviceLabel(unpairedDevice)}.\n\n${heading}`;

        for (let offset = 0; offset < Math.max(devices.length, 1); offset += DEVICES_PER_MESSAGE) {
            const page = devices.slice(offset, offset + DEVICES_PER_MESSAGE);
            const inlineKeyboard = page.map((device) => [
                {
                    text: `Unpair ${deviceLabel(device)}`,
                    callback_data: unpairButtonData(device),
                },
            ]);

            if (offset + DEVICES_PER_MESSAGE >= devices.length) {
                inlineKeyboard.push([
                    {
                        text: devices.length === 0 ? 'Pair a device' : 'Pair another device',
                        callback_data: ADD_CODEX_DEVICE_BUTTON_DATA,
                    },
                ]);
            }

            const markdown = escapeTelegramMarkdown(offset === 0 ? intro : heading);
            const keyboard = { inline_keyboard: inlineKeyboard };

            if (messageId !== undefined && offset === 0) {
                await dependencies.editMarkdown(messageId, markdown, keyboard);
            } else {
                await dependencies.sendMarkdown(markdown, keyboard);
            }
        }
    }

    return {
        async handlePairCommand() {
            if (!await dependencies.isLoggedIn()) {
                const markdown = escapeTelegramMarkdown(LOGIN_REQUIRED);

                await dependencies.sendMarkdown(markdown);

                return;
            }

            let devices: PairedCodexDevice[];

            try {
                devices = await dependencies.remoteControl.listPairedDevices();
            } catch (error) {
                const reason = describeDaemonError(error);

                logger.warn({ reason }, '⚠️ Could not list paired Codex devices');
                const text = '❌ Could not check paired Codex devices. Retry /codex_pair when Codex Remote Control is connected.';
                const markdown = escapeTelegramMarkdown(text);

                await dependencies.sendMarkdown(markdown);

                return;
            }

            if (devices.length === 0) {
                await sendPairingCode('No Codex devices are paired. Use this code to pair your first device.');

                return;
            }

            await showDevices({
                devices,
                messageId: undefined,
                unpairedDevice: undefined,
            });
        },

        async handlePairingButton(data, messageId) {
            if (!await dependencies.isLoggedIn()) {
                return LOGIN_REQUIRED;
            }

            if (data === ADD_CODEX_DEVICE_BUTTON_DATA) {
                const sent = await sendPairingCode('🔗 Pairing code for a Codex device');

                if (sent) {
                    return 'Pairing code sent';
                }

                return 'Could not create a pairing code';
            }

            let remaining: PairedCodexDevice[];
            let device: PairedCodexDevice;

            try {
                const devices = await dependencies.remoteControl.listPairedDevices();
                const selected = devices.find((candidate) => unpairButtonData(candidate) === data);

                if (selected === undefined) {
                    return 'Device is no longer paired here. Send /codex_pair to refresh.';
                }

                await dependencies.remoteControl.unpairDevice(selected);
                device = selected;
                remaining = devices.filter((candidate) => candidate !== selected);
            } catch {
                logger.warn('⚠️ Could not unpair a Codex device');

                return 'Could not unpair this device. Send /codex_pair to check its status.';
            }

            try {
                await showDevices({
                    devices: remaining,
                    messageId,
                    unpairedDevice: device,
                });
            } catch {
                logger.warn('⚠️ Could not update the paired Codex devices message');

                return 'Device unpaired. Send /codex_pair to refresh.';
            }

            return 'Device unpaired';
        },
    };
}
