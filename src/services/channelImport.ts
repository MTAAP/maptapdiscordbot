import { Client, Collection, Message, TextChannel } from 'discord.js';
import { config } from '../config';
import { checkpointDatabase } from '../database';
import {
    ensureBaselineTopRecord,
    getMetaValue,
    getScoreCount,
    insertScoresBatch,
    ScoreBatchInput,
    setMetaValue,
} from '../database/queries';
import { insertKrillionScores, type KrillionScoreInput } from '../database/krillionQueries';
import { insertRngdleRolls, type RngdleRollInput } from '../database/rngdleQueries';
import { KRILLION_EPOCH_MS, parseKrillionMessage } from './krillion';
import { parseRngdleMessage, RNGDLE_EPOCH_MS } from './rngdle';
import { normalizeGameDate, parseMapTapMessage } from './scoreParser';

export const DEFAULT_IMPORT_CUTOFF_MS = Date.UTC(2024, 0, 1);

export type Game = 'maptap' | 'krillion' | 'rngdle';

const BACKFILLS: Record<Game, { metaKey: string; cutoffMs: number }> = {
    maptap: { metaKey: 'initial_backfill_complete', cutoffMs: DEFAULT_IMPORT_CUTOFF_MS },
    krillion: { metaKey: 'krillion_backfill_complete', cutoffMs: KRILLION_EPOCH_MS },
    rngdle: { metaKey: 'rngdle_backfill_complete', cutoffMs: RNGDLE_EPOCH_MS },
};
const GAMES = Object.keys(BACKFILLS) as Game[];

function isBackfilled(game: Game): boolean {
    return getMetaValue(BACKFILLS[game].metaKey) === '1';
}

let activeImport = false;
let initialBackfillRunning = false;

export class ChannelImportBusyError extends Error {
    constructor() {
        super('A channel history import is already in progress.');
        this.name = 'ChannelImportBusyError';
    }
}

export function isImportInProgress(): boolean {
    return activeImport;
}

export function isInitialBackfillRunning(): boolean {
    return initialBackfillRunning;
}

export function areRecordAnnouncementsReady(game: Game): boolean {
    return !initialBackfillRunning && isBackfilled(game);
}

export interface ChannelImportResult {
    totalProcessed: number;
    imported: number;
    skipped: number;
}

export interface ChannelImportOptions {
    stopBeforeTimestampMs?: number;
    onProgress?: (stats: ChannelImportResult) => Promise<void> | void;
}

export async function importChannelHistory(
    client: Client,
    options: ChannelImportOptions = {}
): Promise<ChannelImportResult> {
    if (activeImport) {
        throw new ChannelImportBusyError();
    }
    activeImport = true;

    try {
        const channel = await client.channels.fetch(config.discord.channelId);
        if (!channel || !(channel instanceof TextChannel)) {
            throw new Error(`Configured channel ${config.discord.channelId} not found or not a text channel`);
        }

        const cutoffMs = options.stopBeforeTimestampMs ?? DEFAULT_IMPORT_CUTOFF_MS;
        const importedByGame: Record<Game, number> = { maptap: 0, krillion: 0, rngdle: 0 };
        let imported = 0;
        let skipped = 0;
        let totalProcessed = 0;
        let lastProgressReportedAt = 0;
        let lastMessageId: string | undefined;

        while (true) {
            const fetchOptions: { limit: number; before?: string; cache: boolean } = {
                limit: 100,
                cache: false,
            };
            if (lastMessageId) {
                fetchOptions.before = lastMessageId;
            }

            const messages: Collection<string, Message> = await channel.messages.fetch(fetchOptions);
            if (messages.size === 0) {
                break;
            }

            let reachedCutoff = false;
            const pageRows: ScoreBatchInput[] = [];
            const krillionRows: KrillionScoreInput[] = [];
            const rngdleRows: RngdleRollInput[] = [];

            for (const message of messages.values()) {
                if (message.createdTimestamp < cutoffMs) {
                    reachedCutoff = true;
                    break;
                }

                totalProcessed++;
                if (message.author.bot) continue;

                const source = {
                    userId: message.author.id,
                    username: message.author.username,
                    messageId: message.id,
                };
                const krillion = parseKrillionMessage(message.content, message.createdAt);
                if (krillion) krillionRows.push({ ...source, ...krillion });
                const rngdle = parseRngdleMessage(message.content, message.createdAt);
                if (rngdle) rngdleRows.push({ ...source, ...rngdle });

                const parsed = parseMapTapMessage(message.content);
                if (!parsed) continue;

                const normalizedDate = normalizeGameDate(parsed.gameDate, config.timezone, message.createdAt);
                if (!normalizedDate) continue;

                pageRows.push({
                    ...source,
                    score: parsed.finalScore,
                    roundScores: parsed.roundScores,
                    gameDate: normalizedDate,
                });
            }

            const results = {
                maptap: insertScoresBatch(pageRows),
                krillion: insertKrillionScores(krillionRows),
                rngdle: insertRngdleRolls(rngdleRows),
            };
            for (const game of GAMES) {
                importedByGame[game] += results[game].imported;
                imported += results[game].imported;
                skipped += results[game].skipped;
            }

            if (reachedCutoff) {
                break;
            }

            lastMessageId = messages.last()?.id;

            if (options.onProgress && totalProcessed - lastProgressReportedAt >= 500) {
                lastProgressReportedAt = totalProcessed;
                await options.onProgress({ totalProcessed, imported, skipped });
            }

            await new Promise(resolve => setTimeout(resolve, 100));
        }

        for (const game of GAMES) {
            if (cutoffMs <= BACKFILLS[game].cutoffMs) {
                setMetaValue(BACKFILLS[game].metaKey, '1');
            }
        }
        ensureBaselineTopRecord();
        checkpointDatabase();
        console.log(
            `Imported history from #${channel.name}: ${GAMES.map(game => `${game}=${importedByGame[game]}`).join(' ')}`
        );

        return { totalProcessed, imported, skipped };
    } finally {
        activeImport = false;
    }
}

export async function backfillMissingHistory(client: Client): Promise<void> {
    const missing = GAMES.filter(game => !isBackfilled(game) || (game === 'maptap' && getScoreCount() === 0));
    if (missing.length === 0) {
        ensureBaselineTopRecord();
        console.log('History backfill already complete; skipping.');
        return;
    }

    console.log(`Starting channel history backfill for ${missing.join(', ')}...`);

    initialBackfillRunning = true;
    try {
        const result = await importChannelHistory(client, {
            stopBeforeTimestampMs: Math.min(...missing.map(game => BACKFILLS[game].cutoffMs)),
            onProgress: ({ totalProcessed, imported }) => {
                console.log(`Backfill progress: scanned=${totalProcessed} imported=${imported}`);
            },
        });
        console.log(
            `Channel backfill complete: scanned=${result.totalProcessed} imported=${result.imported} skipped=${result.skipped}`
        );
    } catch (error) {
        console.error('Channel history backfill failed:', error);
    } finally {
        initialBackfillRunning = false;
    }
}
