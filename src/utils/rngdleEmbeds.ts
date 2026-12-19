import { EmbedBuilder } from 'discord.js';
import type { RngdlePlayerTotal, RngdleRoll, RngdleUserStats } from '../database/rngdleQueries';
import { addRanking, formatDate, formatNumber, rank } from './embeds';

const NO_ROLLS = 'No rolls recorded yet. Roll at https://rngdle.com';

function createEmbed(title: string): EmbedBuilder {
    return new EmbedBuilder().setTitle(`🎲 ${title}`).setColor(0x10b981).setTimestamp();
}

function formatRoll(roll: RngdleRoll): string {
    return `${roll.rarity} **${formatNumber(roll.ep)} EP** (rolled ${roll.roll})`;
}

function formatTotalEntry(player: RngdlePlayerTotal, index: number): string {
    const rolls = `${player.rolls} ${player.rolls === 1 ? 'roll' : 'rolls'}`;
    return `${rank(index)} ${player.username} - **${formatNumber(player.total)} EP** (${rolls})`;
}

export function createRngdleDailyEmbed(gameDate: string, rolls: RngdleRoll[]): EmbedBuilder {
    const embed = createEmbed('RNGdle').setDescription(
        `**${formatDate(gameDate)}**${rolls.length === 0 ? `\n${NO_ROLLS}` : ''}`
    );
    addRanking(
        embed,
        '🏆 Luckiest Rolls',
        rolls.map((r, i) => `${rank(i)} ${r.username} - ${formatRoll(r)}`)
    );
    return embed;
}

export function createRngdleWeeklyEmbed(
    startDate: string,
    endDate: string,
    players: RngdlePlayerTotal[]
): EmbedBuilder {
    const embed = createEmbed('RNGdle Weekly Summary').setDescription(
        `**${formatDate(startDate)} - ${formatDate(endDate)}**${players.length === 0 ? '\nNo rolls recorded this week.' : ''}`
    );
    addRanking(embed, '🏆 Total EP', players.map(formatTotalEntry));
    return embed;
}

export function createRngdleLeaderboardEmbed(players: RngdlePlayerTotal[], topRolls: RngdleRoll[]): EmbedBuilder {
    const embed = createEmbed('RNGdle All-Time Leaderboard');
    if (players.length === 0) {
        return embed.setDescription(NO_ROLLS);
    }
    addRanking(
        embed,
        '⭐ Luckiest Rolls',
        topRolls.map((r, i) => `${rank(i)} ${r.username} - ${formatRoll(r)}, ${formatDate(r.game_date)}`)
    );
    addRanking(embed, '👑 Total EP', players.map(formatTotalEntry));
    return embed;
}

export function createRngdleStatsEmbed(username: string, stats: RngdleUserStats | null): EmbedBuilder {
    const embed = createEmbed(`RNGdle stats for ${username}`);
    if (!stats) {
        return embed.setDescription('No RNGdle rolls recorded yet.');
    }
    return embed.addFields(
        { name: 'Rolls', value: `**${stats.rolls}**`, inline: true },
        { name: 'Total EP', value: `**${formatNumber(stats.total)}**`, inline: true },
        { name: 'Average EP', value: `**${formatNumber(stats.total / stats.rolls)}**`, inline: true },
        { name: 'Best Roll', value: `${formatRoll(stats.best)}, ${formatDate(stats.best.game_date)}` },
        { name: 'Worst Roll', value: `${formatRoll(stats.worst)}, ${formatDate(stats.worst.game_date)}` }
    );
}
