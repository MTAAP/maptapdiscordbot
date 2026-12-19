import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Collection, TextChannel } from 'discord.js';

process.env.DISCORD_TOKEN = 'test-token';
process.env.DISCORD_CLIENT_ID = '100000000000000001';
process.env.GUILD_ID = '100000000000000002';
process.env.CHANNEL_ID = '100000000000000003';
process.env.TIMEZONE = 'Europe/Amsterdam';
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'krillion-test-')), 'test.db');

const krillion = await import('../dist/services/krillion.js');
const dbMod = await import('../dist/database/index.js');
const queries = await import('../dist/database/queries.js');
const krillionQueries = await import('../dist/database/krillionQueries.js');
const channelImport = await import('../dist/services/channelImport.js');
const scheduler = await import('../dist/services/scheduler.js');
const { handleMessage } = await import('../dist/bot/events/messageCreate.js');
const { handleInteraction, getCommandData } = await import('../dist/bot/commands/index.js');

dbMod.initializeDatabase();

const SHARE_290 = 'Krillion #157 🦐\n290\n\n🫧🦑🫧🦑🦑🐟🦑';
const SHARE_315 = 'Krillion #157 🦐\n315\n\n🫧🐟🦑🏮🦑🫧🦑';
const POSTED_AT = new Date('2026-12-19T12:25:00Z');

function reset() {
    dbMod.db.exec('DELETE FROM scores; DELETE FROM records; DELETE FROM meta; DELETE FROM krillion_scores;');
}

function fakeMessage(id, userId, content, log, createdAt = POSTED_AT) {
    return {
        id,
        author: { id: userId, username: userId, bot: false },
        channelId: process.env.CHANNEL_ID,
        content,
        createdAt,
        createdTimestamp: createdAt.getTime(),
        channel: { send: async payload => log.push(payload) },
        react: async emoji => log.push(emoji),
    };
}

async function runCommand(subcommand, user = { id: 'activity', username: 'activity' }) {
    let reply;
    await handleInteraction({
        isChatInputCommand: () => true,
        commandName: 'krillion',
        user,
        options: { getSubcommand: () => subcommand, getUser: () => null },
        reply: async payload => {
            reply = payload;
        },
    });
    return JSON.stringify(reply.embeds[0].toJSON());
}

test('parses official daily shares, including appended links and text', () => {
    assert.deepEqual(krillion.parseKrillionMessage(SHARE_290, POSTED_AT), {
        diveNumber: 157,
        score: 290,
        tiers: '🫧🦑🫧🦑🦑🐟🦑',
    });
    assert.equal(krillion.parseKrillionMessage(`${SHARE_315}\n\nhttps://krillion.io`, POSTED_AT).score, 315);
    assert.equal(krillion.parseKrillionMessage(`beat this\r\n${SHARE_315}\r\nlol`, POSTED_AT).score, 315);
    assert.equal(krillion.parseKrillionMessage('Krillion #157 🦐\n115\n\n⬛⬛⬛⬛⬛🤡🌟', POSTED_AT).score, 115);
});

test('rejects other modes, edited scores, malformed rows and dives that are not open yet', () => {
    for (const content of [
        SHARE_315.replace('#157', '⟲ #157'),
        SHARE_315.replace('#157', '∞ #157'),
        SHARE_315.replace('#157', 'Shuffle ∞'),
        SHARE_315.replace('315', '316'),
        SHARE_315.replace('🫧🐟', '🐟'),
        SHARE_315.replace('🫧🐟', '🐙🐟'),
        SHARE_315.replace('#157', '#158'),
        SHARE_315.replace('#157', '#0'),
        'do we need to make a krillion bot',
    ]) {
        assert.equal(krillion.parseKrillionMessage(content, POSTED_AT), null, content);
    }
});

test('dive numbers roll over at New York midnight across DST', () => {
    assert.equal(krillion.getCurrentDiveNumber(new Date('2026-07-16T04:00:00Z')), 1);
    assert.equal(krillion.getCurrentDiveNumber(new Date('2026-12-19T04:59:59Z')), 156);
    assert.equal(krillion.getCurrentDiveNumber(new Date('2026-12-19T05:00:00Z')), 157);
    assert.equal(krillion.dateForDiveNumber(157), '2026-12-19');
    assert.equal(krillion.diveNumberForDate('2026-12-19'), 157);
});

test('records one score per dive, announces records, and keeps MapTap scores separate', async () => {
    reset();
    queries.setMetaValue('krillion_backfill_complete', '1');
    const log = [];
    await handleMessage(fakeMessage('k1', 'peekaboo', SHARE_290, log));
    assert.deepEqual(log, ['🦐']);

    await handleMessage(fakeMessage('k2', 'activity', SHARE_315, log));
    assert.match(log[1].content, /NEW KRILLION RECORD.*315.*previous: 290 by peekaboo/);
    assert.deepEqual(log[1].allowedMentions, { users: ['activity'], parse: [] });

    const before = log.length;
    await handleMessage(fakeMessage('k3', 'activity', SHARE_315, log));
    assert.equal(log.length, before);

    assert.deepEqual(krillionQueries.getKrillionScoresForDive(157).map(s => s.score), [315, 290]);
    assert.equal(queries.getScoreCount(), 0);
});

test('records both games from one message', async () => {
    reset();
    const log = [];
    const maptap = 'www.maptap.gg December 19\n96🏅 93🏆 94🏅 96🔥 54😔\nFinal score: 827';
    await handleMessage(fakeMessage('both', 'activity', `${maptap}\n\n${SHARE_315}`, log));
    assert.equal(queries.getScoresForDate('2026-12-19').length, 1);
    assert.equal(krillionQueries.getKrillionScoresForDive(157).length, 1);
});

test('/krillion commands and recaps render stored scores', async t => {
    reset();
    t.mock.timers.enable({ apis: ['Date'], now: POSTED_AT });
    assert.deepEqual(getCommandData().map(c => c.name), ['maptap', 'krillion', 'rngdle']);
    assert.match(await runCommand('daily'), /No dives recorded yet/);
    assert.match(await runCommand('stats'), /No Krillion dives recorded yet/);

    await handleMessage(fakeMessage('k1', 'peekaboo', SHARE_290, []));
    await handleMessage(fakeMessage('k2', 'activity', SHARE_315, []));

    const daily = await runCommand('daily');
    assert.match(daily, /Krillion #157.*Average: \*\*302\.5\*\* \(3,025 m deep\).*🥇 \*\*315\*\* - activity.*🥈 \*\*290\*\* - peekaboo/);
    assert.match(await runCommand('weekly'), /Dec 14 - Dec 20.*activity - \*\*315\*\* avg \(1 dive\)/);
    assert.match(await runCommand('leaderboard'), /\*\*315\*\* - activity \(#157, Dec 19\)/);
    assert.match(await runCommand('stats'), /🏮 Deep Cut: \*\*1\*\*/);

    const sent = [];
    const channel = Object.create(TextChannel.prototype);
    channel.send = async payload => sent.push(JSON.stringify(payload.embeds[0].toJSON()));
    const client = { channels: { fetch: async () => channel } };

    // Midnight in Amsterdam: dive #157 is still open, so nothing has closed with scores yet
    t.mock.timers.setTime(Date.parse('2026-12-19T23:00:00Z'));
    await scheduler.postKrillionDailySummary(client);
    assert.equal(sent.length, 0);

    t.mock.timers.setTime(Date.parse('2026-12-20T05:00:00Z'));
    await scheduler.postKrillionDailySummary(client);
    assert.match(sent[0], /Krillion #157/);

    t.mock.timers.setTime(Date.parse('2026-12-21T05:05:00Z'));
    await scheduler.postKrillionWeeklySummary(client);
    assert.match(sent[1], /Dec 14 - Dec 20/);
});

test('startup backfills Krillion once on a database whose MapTap history is already imported', async () => {
    reset();
    queries.setMetaValue('initial_backfill_complete', '1');
    queries.insertScore('old', 'old', 800, [160, 160, 160, 160, 160], '2026-11-11', 'old1');

    let fetches = 0;
    const channel = Object.create(TextChannel.prototype);
    channel.name = 'general';
    channel.messages = {
        fetch: async () => {
            fetches++;
            const beforeLaunch = new Date('2025-10-01T12:00:00Z');
            return new Collection([
                ['k1', fakeMessage('k1', 'peekaboo', SHARE_290, [])],
                ['ancient', fakeMessage('ancient', 'old', 'hello', [], beforeLaunch)],
            ]);
        },
    };
    const client = { channels: { fetch: async () => channel } };

    await channelImport.backfillMissingHistory(client);
    assert.equal(fetches, 1);
    assert.equal(channelImport.areRecordAnnouncementsReady('rngdle'), true);
    assert.equal(krillionQueries.getKrillionScoresForDive(157).length, 1);
    assert.equal(channelImport.areRecordAnnouncementsReady('krillion'), true);

    await channelImport.backfillMissingHistory(client);
    assert.equal(fetches, 1);
});
