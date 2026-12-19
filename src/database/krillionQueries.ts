import { db } from './index';

export interface KrillionScoreInput {
    userId: string;
    username: string;
    diveNumber: number;
    score: number;
    tiers: string;
    messageId: string;
}

export interface KrillionScore {
    user_id: string;
    username: string;
    dive_number: number;
    score: number;
    tiers: string;
}

export interface KrillionPlayerAverage {
    user_id: string;
    username: string;
    average: number;
    games: number;
}

export interface KrillionUserStats {
    games: number;
    average: number;
    best: KrillionScore;
    worst: KrillionScore;
    tierCounts: Map<string, number>;
}

export function insertKrillionScores(rows: KrillionScoreInput[]): { imported: number; skipped: number } {
    const stmt = db.prepare(`
        INSERT OR IGNORE INTO krillion_scores (user_id, username, dive_number, score, tiers, message_id, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const recordedAt = new Date().toISOString();
    const imported = db.transaction(() =>
        rows.reduce(
            (count, row) =>
                count +
                stmt.run(row.userId, row.username, row.diveNumber, row.score, row.tiers, row.messageId, recordedAt)
                    .changes,
            0
        )
    )();
    return { imported, skipped: rows.length - imported };
}

export function getKrillionScoresForDive(diveNumber: number): KrillionScore[] {
    return db
        .prepare('SELECT * FROM krillion_scores WHERE dive_number = ? ORDER BY score DESC, id')
        .all(diveNumber) as KrillionScore[];
}

export function getKrillionTopScores(limit: number): KrillionScore[] {
    return db
        .prepare('SELECT * FROM krillion_scores ORDER BY score DESC, dive_number, id LIMIT ?')
        .all(limit) as KrillionScore[];
}

export function getKrillionAverages(
    firstDive: number = 1,
    lastDive: number = Number.MAX_SAFE_INTEGER
): KrillionPlayerAverage[] {
    return db
        .prepare(`
            SELECT user_id, username, AVG(score) AS average, COUNT(*) AS games
            FROM krillion_scores
            WHERE dive_number BETWEEN ? AND ?
            GROUP BY user_id
            ORDER BY average DESC, games DESC
        `)
        .all(firstDive, lastDive) as KrillionPlayerAverage[];
}

export function getKrillionUserStats(userId: string): KrillionUserStats | null {
    const scores = db
        .prepare('SELECT * FROM krillion_scores WHERE user_id = ? ORDER BY score DESC, dive_number')
        .all(userId) as KrillionScore[];
    if (scores.length === 0) {
        return null;
    }

    const tierCounts = new Map<string, number>();
    for (const emoji of scores.flatMap(s => [...s.tiers])) {
        tierCounts.set(emoji, (tierCounts.get(emoji) ?? 0) + 1);
    }

    return {
        games: scores.length,
        average: scores.reduce((sum, s) => sum + s.score, 0) / scores.length,
        best: scores[0],
        worst: scores[scores.length - 1],
        tierCounts,
    };
}
