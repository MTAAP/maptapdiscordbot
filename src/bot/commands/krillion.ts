import { ChatInputCommandInteraction, SlashCommandBuilder } from 'discord.js';
import {
    getKrillionAverages,
    getKrillionScoresForDive,
    getKrillionTopScores,
    getKrillionUserStats,
} from '../../database/krillionQueries';
import { diveNumberForDate, getCurrentDiveNumber, KRILLION_TIMEZONE } from '../../services/krillion';
import { getCurrentWeekDateRange } from '../../utils/dates';
import {
    createKrillionDailyEmbed,
    createKrillionLeaderboardEmbed,
    createKrillionStatsEmbed,
    createKrillionWeeklyEmbed,
} from '../../utils/krillionEmbeds';

export async function handleKrillionDaily(interaction: ChatInputCommandInteraction): Promise<void> {
    const dive = getCurrentDiveNumber();
    await interaction.reply({ embeds: [createKrillionDailyEmbed(dive, getKrillionScoresForDive(dive))] });
}

export async function handleKrillionWeekly(interaction: ChatInputCommandInteraction): Promise<void> {
    const { startDate, endDate } = getCurrentWeekDateRange(KRILLION_TIMEZONE);
    const players = getKrillionAverages(diveNumberForDate(startDate), diveNumberForDate(endDate));
    await interaction.reply({ embeds: [createKrillionWeeklyEmbed(startDate, endDate, players)] });
}

export async function handleKrillionLeaderboard(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.reply({
        embeds: [createKrillionLeaderboardEmbed(getKrillionAverages(), getKrillionTopScores(3))],
    });
}

export async function handleKrillionStats(interaction: ChatInputCommandInteraction): Promise<void> {
    const user = interaction.options.getUser('user') || interaction.user;
    await interaction.reply({ embeds: [createKrillionStatsEmbed(user.username, getKrillionUserStats(user.id))] });
}

export const krillionCommand = new SlashCommandBuilder()
    .setName('krillion')
    .setDescription('Krillion score tracking commands')
    .addSubcommand(sub => sub.setName('daily').setDescription('Show standings for today\'s dive'))
    .addSubcommand(sub => sub.setName('weekly').setDescription('Show current week\'s standings'))
    .addSubcommand(sub => sub.setName('leaderboard').setDescription('Show the all-time leaderboard'))
    .addSubcommand(sub =>
        sub.setName('stats')
            .setDescription('Show Krillion stats for a user')
            .addUserOption(opt =>
                opt.setName('user')
                    .setDescription('The user to show stats for (defaults to you)')
                    .setRequired(false)
            )
    );
