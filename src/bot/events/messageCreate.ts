import { Message, TextChannel } from 'discord.js';
import { config } from '../../config';
import { parseMapTapMessage, normalizeGameDate } from '../../services/scoreParser';
import { insertScore, getCurrentTopScore, insertRecord } from '../../database/queries';
import { getKrillionTopScores, insertKrillionScores } from '../../database/krillionQueries';
import { getRngdleTopRolls, insertRngdleRolls } from '../../database/rngdleQueries';
import { areRecordAnnouncementsReady } from '../../services/channelImport';
import { parseKrillionMessage } from '../../services/krillion';
import { parseRngdleMessage } from '../../services/rngdle';
import { formatNumber } from '../../utils/embeds';
import { ensureChallengeSyncedForDate } from '../../services/challengeSync';

// Mentions are restricted so usernames cannot trigger @everyone or role pings
async function announceRecord(message: Message, text: string): Promise<void> {
    await (message.channel as TextChannel)
        .send({ content: text, allowedMentions: { users: [message.author.id], parse: [] } })
        .catch(sendErr => {
            console.error('Failed to send record announcement:', sendErr);
        });
}

async function acknowledge(message: Message, emoji: string): Promise<void> {
    await message.react(emoji).catch(reactErr => {
        console.warn('Failed to react to score message:', reactErr);
    });
}

async function recordRngdleRoll(message: Message): Promise<void> {
    const parsed = parseRngdleMessage(message.content ?? '', message.createdAt);
    if (!parsed) return;

    const [previousBest] = getRngdleTopRolls(1);
    const { imported } = insertRngdleRolls([
        { userId: message.author.id, username: message.author.username, messageId: message.id, ...parsed },
    ]);
    if (imported === 0) return;

    if (areRecordAnnouncementsReady('rngdle') && previousBest && parsed.ep > previousBest.ep) {
        await announceRecord(
            message,
            `🎲 **NEW RNGDLE RECORD!** <@${message.author.id}> just rolled an all-time high of **${formatNumber(parsed.ep)} EP**! (previous: ${formatNumber(previousBest.ep)} EP by ${previousBest.username})`
        );
    }
    await acknowledge(message, '🎲');
}

async function recordKrillionScore(message: Message): Promise<void> {
    const parsed = parseKrillionMessage(message.content ?? '', message.createdAt);
    if (!parsed) return;

    const [previousBest] = getKrillionTopScores(1);
    const { imported } = insertKrillionScores([
        { userId: message.author.id, username: message.author.username, messageId: message.id, ...parsed },
    ]);
    if (imported === 0) return;

    if (areRecordAnnouncementsReady('krillion') && previousBest && parsed.score > previousBest.score) {
        await announceRecord(
            message,
            `🦐 **NEW KRILLION RECORD!** <@${message.author.id}> just set a new all-time high score of **${parsed.score}** points! (previous: ${previousBest.score} by ${previousBest.username})`
        );
    }
    await acknowledge(message, '🦐');
}

export async function handleMessage(message: Message): Promise<void> {
    try {
        // Ignore bots
        if (message.author?.bot) return;

        // Only process messages in the configured channel
        if (message.channelId !== config.discord.channelId) return;

        await recordKrillionScore(message);
        await recordRngdleRoll(message);

        // Try to parse as MapTap score
        const parsed = parseMapTapMessage(message.content ?? '');
        if (!parsed) return;

        const normalizedDate = normalizeGameDate(parsed.gameDate, config.timezone, message.createdAt);
        if (!normalizedDate) return;

        // Check current record before inserting
        const currentRecord = getCurrentTopScore();

        // Insert the score
        const inserted = insertScore(
            message.author.id,
            message.author.username,
            parsed.finalScore,
            parsed.roundScores,
            normalizedDate,
            message.id
        );

        if (!inserted) {
            // Score already exists (duplicate message or user already played today)
            return;
        }

        // Background-sync challenge locations for this game date if not yet cached
        void ensureChallengeSyncedForDate(normalizedDate).catch(err => {
            console.warn(`Background challenge sync failed for ${normalizedDate}:`, err);
        });

        // Check if this is a new record (only after initial backfill has completed cleanly)
        if (areRecordAnnouncementsReady('maptap') && (!currentRecord || parsed.finalScore > currentRecord.score)) {
            insertRecord(
                'top_score',
                message.author.id,
                message.author.username,
                parsed.finalScore,
                currentRecord?.score ?? null,
                currentRecord?.user_id ?? null,
                currentRecord?.username ?? null,
                normalizedDate
            );

            const previousText = currentRecord
                ? ` (previous: ${currentRecord.score} by ${currentRecord.username})`
                : '';
            await announceRecord(
                message,
                `🎉 **NEW RECORD!** <@${message.author.id}> just set a new all-time high score of **${parsed.finalScore}** points!${previousText}`
            );
        }

        // React to acknowledge the score was recorded
        await acknowledge(message, '✅');
    } catch (error) {
        console.error('Unhandled error in handleMessage:', error);
    }
}
