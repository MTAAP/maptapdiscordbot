import { ChatInputCommandInteraction, SlashCommandBuilder } from 'discord.js';
import {
    getRngdleRollsForDate,
    getRngdleTopRolls,
    getRngdleTotals,
    getRngdleUserStats,
} from '../../database/rngdleQueries';
import { RNGDLE_TIMEZONE } from '../../services/rngdle';
import { getCurrentWeekDateRange, getTodayDate } from '../../utils/dates';
import {
    createRngdleDailyEmbed,
    createRngdleLeaderboardEmbed,
    createRngdleStatsEmbed,
    createRngdleWeeklyEmbed,
} from '../../utils/rngdleEmbeds';

export async function handleRngdleDaily(interaction: ChatInputCommandInteraction): Promise<void> {
    const today = getTodayDate(RNGDLE_TIMEZONE);
    await interaction.reply({ embeds: [createRngdleDailyEmbed(today, getRngdleRollsForDate(today))] });
}

export async function handleRngdleWeekly(interaction: ChatInputCommandInteraction): Promise<void> {
    const { startDate, endDate } = getCurrentWeekDateRange(RNGDLE_TIMEZONE);
    await interaction.reply({
        embeds: [createRngdleWeeklyEmbed(startDate, endDate, getRngdleTotals(startDate, endDate))],
    });
}

export async function handleRngdleLeaderboard(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.reply({ embeds: [createRngdleLeaderboardEmbed(getRngdleTotals(), getRngdleTopRolls(3))] });
}

export async function handleRngdleStats(interaction: ChatInputCommandInteraction): Promise<void> {
    const user = interaction.options.getUser('user') || interaction.user;
    await interaction.reply({ embeds: [createRngdleStatsEmbed(user.username, getRngdleUserStats(user.id))] });
}

export const rngdleCommand = new SlashCommandBuilder()
    .setName('rngdle')
    .setDescription('RNGdle roll tracking commands')
    .addSubcommand(sub => sub.setName('daily').setDescription('Show today\'s rolls'))
    .addSubcommand(sub => sub.setName('weekly').setDescription('Show current week\'s standings by total EP'))
    .addSubcommand(sub => sub.setName('leaderboard').setDescription('Show the all-time leaderboard'))
    .addSubcommand(sub =>
        sub.setName('stats')
            .setDescription('Show RNGdle stats for a user')
            .addUserOption(opt =>
                opt.setName('user')
                    .setDescription('The user to show stats for (defaults to you)')
                    .setRequired(false)
            )
    );
