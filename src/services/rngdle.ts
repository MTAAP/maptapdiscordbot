import { getTodayDate } from '../utils/dates';

// Everyone's daily roll resets at midnight UTC.
export const RNGDLE_TIMEZONE = 'UTC';
export const RNGDLE_EPOCH_MS = Date.UTC(2025, 9, 22); // rngdle.com domain registration

const MAX_ROLL = 1_000_000;

export interface ParsedRngdleRoll {
    gameDate: string;
    roll: number;
    ep: number;
    rarity: string;
}

/**
 * Parses the official share text:
 *
 *   RNGdle 🎲 535579
 *
 *   🟩 UNCOMMON • Top 30%
 *
 *   🟩 🎨 Flush
 *   +13 more
 *
 *   8,491 EP
 *   https://rngdle.com
 *
 * The share has no date, so a roll counts for the UTC day it was posted. The site also
 * shares in German ("8.491 EP"), so rarity is read from its square and EP from its digits.
 */
export function parseRngdleMessage(content: string, postedAt: Date): ParsedRngdleRoll | null {
    const lines = content
        .replace(/\uFE0F/g, '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0);

    const headerIndex = lines.findIndex(line => /^RNGdle 🎲 \d{1,7}$/u.test(line));
    if (headerIndex === -1) {
        return null;
    }
    const roll = Number(lines[headerIndex].match(/\d+$/)![0]);
    const rarity = lines[headerIndex + 1]?.match(/^[🟫⬜🟩🟦🟪🟧🟥](?= )/u)?.[0];
    const epDigits = lines
        .slice(headerIndex + 2)
        .map(line => line.match(/^(\d{1,3}(?:[.,]?\d{3})*) EP$/)?.[1])
        .find(match => match !== undefined);
    if (roll > MAX_ROLL || !rarity || !epDigits) {
        return null;
    }

    const ep = Number(epDigits.replace(/\D/g, ''));
    if (!Number.isSafeInteger(ep)) {
        return null;
    }

    return { gameDate: getTodayDate(RNGDLE_TIMEZONE, postedAt), roll, ep, rarity };
}
