import { EmbedBuilder } from 'discord.js';
import type { KrillionPlayerAverage, KrillionScore, KrillionUserStats } from '../database/krillionQueries';
import { dateForDiveNumber, KRILLION_TIERS } from '../services/krillion';
import { chunkEntriesForFields, formatAverage, formatDate, formatNumber } from './embeds';

const KRILLION_COLOR = 0xff6f4e;
const MEDALS = ['🥇', '🥈', '🥉'];

function rank(index: number): string {
    return MEDALS[index] ?? `**${index + 1}.**`;
}

function formatDive(diveNumber: number): string {
    return `#${diveNumber}, ${formatDate(dateForDiveNumber(diveNumber))}`;
}

function addRanking(embed: EmbedBuilder, title: string, entries: string[]): void {
    chunkEntriesForFields(entries, { maxFields: 18, overflowLabel: 'player' }).forEach((value, i) => {
        embed.addFields({ name: i === 0 ? title : '\u200b', value });
    });
}

function formatAverageEntry(player: KrillionPlayerAverage, index: number): string {
    const games = `${player.games} ${player.games === 1 ? 'dive' : 'dives'}`;
    return `${rank(index)} ${player.username} - **${formatAverage(player.average)}** avg (${games})`;
}

export function createKrillionDailyEmbed(diveNumber: number, scores: KrillionScore[]): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setTitle(`🦐 Krillion #${diveNumber}`)
        .setColor(KRILLION_COLOR)
        .setTimestamp();

    if (scores.length === 0) {
        return embed.setDescription(
            `**${formatDate(dateForDiveNumber(diveNumber))}**\nNo dives recorded yet. Play at https://krillion.io`
        );
    }

    const average = scores.reduce((sum, s) => sum + s.score, 0) / scores.length;
    embed.setDescription(
        `**${formatDate(dateForDiveNumber(diveNumber))}**\n` +
            `Divers: **${scores.length}** | Average: **${formatAverage(average)}** (${formatNumber(average * 10)} m deep)`
    );
    addRanking(
        embed,
        '🏆 Rankings',
        scores.map((s, i) => `${rank(i)} **${s.score}** - ${s.username} ${s.tiers}`)
    );
    return embed;
}

export function createKrillionWeeklyEmbed(
    startDate: string,
    endDate: string,
    players: KrillionPlayerAverage[]
): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setTitle('🦐 Krillion Weekly Summary')
        .setColor(KRILLION_COLOR)
        .setTimestamp();
    const range = `**${formatDate(startDate)} - ${formatDate(endDate)}**`;

    if (players.length === 0) {
        return embed.setDescription(`${range}\nNo dives recorded this week.`);
    }

    embed.setDescription(range);
    addRanking(embed, '🏆 Player Rankings', players.map(formatAverageEntry));
    return embed;
}

export function createKrillionLeaderboardEmbed(
    players: KrillionPlayerAverage[],
    topScores: KrillionScore[]
): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setTitle('🦐 Krillion All-Time Leaderboard')
        .setColor(KRILLION_COLOR)
        .setTimestamp();

    if (players.length === 0) {
        return embed.setDescription('No dives recorded yet. Play at https://krillion.io');
    }

    embed.addFields({
        name: '⭐ Deepest Dives',
        value: topScores
            .map((s, i) => `${rank(i)} **${s.score}** - ${s.username} (${formatDive(s.dive_number)})`)
            .join('\n'),
    });
    addRanking(embed, '👑 Average Score', players.map(formatAverageEntry));
    return embed;
}

export function createKrillionStatsEmbed(username: string, stats: KrillionUserStats | null): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setTitle(`🦐 Krillion stats for ${username}`)
        .setColor(KRILLION_COLOR)
        .setTimestamp();

    if (!stats) {
        return embed.setDescription('No Krillion dives recorded yet.');
    }

    return embed.addFields(
        { name: 'Dives', value: `**${stats.games}**`, inline: true },
        { name: 'Average', value: `**${formatAverage(stats.average)}**`, inline: true },
        { name: 'Best', value: `**${stats.best.score}** (${formatDive(stats.best.dive_number)})`, inline: true },
        { name: 'Worst', value: `**${stats.worst.score}** (${formatDive(stats.worst.dive_number)})`, inline: true },
        {
            name: 'Answers by tier',
            value: [...KRILLION_TIERS]
                .map(([emoji, tier]) => `${emoji} ${tier.name}: **${stats.tierCounts.get(emoji) ?? 0}**`)
                .join('\n'),
        }
    );
}
