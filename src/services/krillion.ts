import { formatUtcDate, getTodayDate } from '../utils/dates';

// A new dive opens at midnight New York time, so Krillion days never follow config.timezone.
export const KRILLION_TIMEZONE = 'America/New_York';
export const KRILLION_EPOCH_MS = Date.UTC(2026, 6, 16); // Dive #1

const DAY_MS = 86_400_000;
const ROUNDS_PER_DIVE = 7;

export const KRILLION_TIERS: ReadonlyMap<string, { name: string; score: number }> = new Map([
    ['🌟', { name: 'One in a Krillion', score: 100 }],
    ['🏮', { name: 'Deep Cut', score: 85 }],
    ['🦑', { name: 'Rare', score: 60 }],
    ['🐟', { name: 'Schooler', score: 30 }],
    ['🤡', { name: 'Too Clever', score: 15 }],
    ['🫧', { name: 'Plankton', score: 10 }],
    ['⬛', { name: 'Miss', score: 0 }],
]);

export interface ParsedKrillionScore {
    diveNumber: number;
    score: number;
    tiers: string;
}

export function diveNumberForDate(date: string): number {
    return Math.round((Date.parse(`${date}T00:00:00Z`) - KRILLION_EPOCH_MS) / DAY_MS) + 1;
}

export function dateForDiveNumber(diveNumber: number): string {
    return formatUtcDate(new Date(KRILLION_EPOCH_MS + (diveNumber - 1) * DAY_MS));
}

export function getCurrentDiveNumber(now: Date = new Date()): number {
    return diveNumberForDate(getTodayDate(KRILLION_TIMEZONE, now));
}

/**
 * Parses the official daily share text:
 *
 *   Krillion #157 🦐
 *   315
 *
 *   🫧🐟🦑🏮🦑🫧🦑
 *
 * Archive ("Krillion ⟲ #12"), Unlimited and pack ("Krillion ∞ #3") and Shuffle shares have
 * different headers and are ignored, because only the daily dive is the same for everyone.
 */
export function parseKrillionMessage(content: string, postedAt: Date): ParsedKrillionScore | null {
    const lines = content
        .replace(/\uFE0F/g, '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0);

    const headerIndex = lines.findIndex(line => /^Krillion #\d{1,6}(?: 🦐)?$/u.test(line));
    if (headerIndex === -1 || lines.length < headerIndex + 3) {
        return null;
    }

    const diveNumber = Number(lines[headerIndex].match(/\d+/)![0]);
    if (diveNumber < 1 || diveNumber > getCurrentDiveNumber(postedAt)) {
        return null;
    }

    if (!/^\d{1,3}$/.test(lines[headerIndex + 1])) {
        return null;
    }
    const score = Number(lines[headerIndex + 1]);

    const tiers = lines[headerIndex + 2];
    const rounds = [...tiers].map(emoji => KRILLION_TIERS.get(emoji));
    if (rounds.length !== ROUNDS_PER_DIVE || rounds.includes(undefined)) {
        return null;
    }
    if (rounds.reduce((sum, tier) => sum + tier!.score, 0) !== score) {
        return null;
    }

    return { diveNumber, score, tiers };
}
