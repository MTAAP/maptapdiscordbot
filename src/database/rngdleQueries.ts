import { db } from './index';

export interface RngdleRollInput {
    userId: string;
    username: string;
    gameDate: string;
    roll: number;
    ep: number;
    rarity: string;
    messageId: string;
}

export interface RngdleRoll {
    user_id: string;
    username: string;
    game_date: string;
    roll: number;
    ep: number;
    rarity: string;
}

export interface RngdlePlayerTotal {
    user_id: string;
    username: string;
    total: number;
    rolls: number;
}

export interface RngdleUserStats {
    rolls: number;
    total: number;
    best: RngdleRoll;
    worst: RngdleRoll;
}

export function insertRngdleRolls(rows: RngdleRollInput[]): { imported: number; skipped: number } {
    const stmt = db.prepare(`
        INSERT OR IGNORE INTO rngdle_rolls (user_id, username, game_date, roll, ep, rarity, message_id, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const recordedAt = new Date().toISOString();
    const imported = db.transaction(() =>
        rows.reduce(
            (count, row) =>
                count +
                stmt.run(row.userId, row.username, row.gameDate, row.roll, row.ep, row.rarity, row.messageId, recordedAt)
                    .changes,
            0
        )
    )();
    return { imported, skipped: rows.length - imported };
}

export function getRngdleRollsForDate(gameDate: string): RngdleRoll[] {
    return db
        .prepare('SELECT * FROM rngdle_rolls WHERE game_date = ? ORDER BY ep DESC, id')
        .all(gameDate) as RngdleRoll[];
}

export function getRngdleTopRolls(limit: number): RngdleRoll[] {
    return db
        .prepare('SELECT * FROM rngdle_rolls ORDER BY ep DESC, game_date, id LIMIT ?')
        .all(limit) as RngdleRoll[];
}

export function getRngdleTotals(startDate: string = '', endDate: string = '9999-12-31'): RngdlePlayerTotal[] {
    return db
        .prepare(`
            SELECT user_id, username, SUM(ep) AS total, COUNT(*) AS rolls
            FROM rngdle_rolls
            WHERE game_date BETWEEN ? AND ?
            GROUP BY user_id
            ORDER BY total DESC
        `)
        .all(startDate, endDate) as RngdlePlayerTotal[];
}

export function getRngdleUserStats(userId: string): RngdleUserStats | null {
    const rolls = db
        .prepare('SELECT * FROM rngdle_rolls WHERE user_id = ? ORDER BY ep DESC, game_date')
        .all(userId) as RngdleRoll[];
    if (rolls.length === 0) {
        return null;
    }
    return {
        rolls: rolls.length,
        total: rolls.reduce((sum, r) => sum + r.ep, 0),
        best: rolls[0],
        worst: rolls[rolls.length - 1],
    };
}
