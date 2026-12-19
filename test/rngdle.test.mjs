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
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rngdle-test-')), 'test.db');

const { parseRngdleMessage } = await import('../dist/services/rngdle.js');
const dbMod = await import('../dist/database/index.js');
const queries = await import('../dist/database/queries.js');
const rngdleQueries = await import('../dist/database/rngdleQueries.js');
const channelImport = await import('../dist/services/channelImport.js');
const scheduler = await import('../dist/services/scheduler.js');
const { handleMessage } = await import('../dist/bot/events/messageCreate.js');
const { handleInteraction } = await import('../dist/bot/commands/index.js');

dbMod.initializeDatabase();

const SHARE = 'RNGdle 🎲 535579\n\n🟩 UNCOMMON • Top 30%\n\n🟩 🎨 Flush\n🟩 🌄 Canyon\n🟩 🕚 Eleven\n+13 more\n\n8,491 EP\nhttps://rngdle.com/';
const MYTHIC = 'RNGdle 🎲 777777\n\n🟥 MYTHIC • Top 1%\n\n🟥 🎰 Jackpot\n\n"a poem"\n\n1,234,567 EP\nhttps://rngdle.com';
const POSTED_AT = new Date('2026-12-19T11:54:00Z');

function reset() {
    dbMod.db.exec('DELETE FROM scores; DELETE FROM records; DELETE FROM meta; DELETE FROM rngdle_rolls;');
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

async function runCommand(subcommand) {
    let reply;
    await handleInteraction({
        isChatInputCommand: () => true,
        commandName: 'rngdle',
        user: { id: 'gecko', username: 'gecko' },
        options: { getSubcommand: () => subcommand, getUser: () => null },
        reply: async payload => {
            reply = payload;
        },
    });
    return JSON.stringify(reply.embeds[0].toJSON());
}

test('parses English and German shares and dates them by UTC day', () => {
    const expected = { gameDate: '2026-12-19', roll: 535579, ep: 8491, rarity: '🟩' };
    assert.deepEqual(parseRngdleMessage(SHARE, POSTED_AT), expected);
    const german = SHARE.replace('UNCOMMON', 'UNGEWÖHNLICH').replace('8,491', '8.491').replace('+13 more', '+13 weitere');
    assert.deepEqual(parseRngdleMessage(german, POSTED_AT), expected);
    assert.equal(parseRngdleMessage(MYTHIC, POSTED_AT).ep, 1234567);
    // 00:30 in Amsterdam is still the previous UTC day
    assert.equal(parseRngdleMessage(SHARE, new Date('2026-12-19T23:30:00Z')).gameDate, '2026-12-19');
});

test('rejects malformed shares', () => {
    for (const content of [
        'RNGdle 🎲 535579',
        SHARE.replace('535579', '1000001'),
        SHARE.replace('8,491 EP', ''),
        SHARE.replace('8,491', '8,49'),
        SHARE.replace('🟩 UNCOMMON', 'UNCOMMON'),
        'I got RNGdle 🎲 535579 lol',
    ]) {
        assert.equal(parseRngdleMessage(content, POSTED_AT), null, content);
    }
});

test('records one roll per day, ignores re-shared rolls, and announces records', async () => {
    reset();
    queries.setMetaValue('rngdle_backfill_complete', '1');
    const log = [];
    await handleMessage(fakeMessage('r1', 'gecko', SHARE, log));
    assert.deepEqual(log, ['🎲']);
    await handleMessage(fakeMessage('r2', 'gecko', SHARE, log, new Date('2026-12-20T09:00:00Z')));
    await handleMessage(fakeMessage('r3', 'gecko', MYTHIC, log));
    assert.deepEqual(log, ['🎲']);

    await handleMessage(fakeMessage('r4', 'peekaboo', MYTHIC, log));
    assert.match(log[1].content, /NEW RNGDLE RECORD.*1,234,567 EP.*previous: 8,491 EP by gecko/);
    assert.deepEqual(log[1].allowedMentions, { users: ['peekaboo'], parse: [] });
    assert.deepEqual(rngdleQueries.getRngdleRollsForDate('2026-12-19').map(r => r.ep), [1234567, 8491]);
});

test('/rngdle commands and recaps render stored rolls', async t => {
    reset();
    t.mock.timers.enable({ apis: ['Date'], now: POSTED_AT });
    for (const subcommand of ['daily', 'weekly', 'leaderboard', 'stats']) {
        assert.match(await runCommand(subcommand), /No .*rolls recorded/);
    }

    await handleMessage(fakeMessage('r1', 'gecko', SHARE, []));
    await handleMessage(fakeMessage('r2', 'peekaboo', MYTHIC, []));
    assert.match(await runCommand('daily'), /Dec 19.*🥇 peekaboo - 🟥 \*\*1,234,567 EP\*\* \(rolled 777777\).*🥈 gecko - 🟩/);
    assert.match(await runCommand('weekly'), /Dec 14 - Dec 20.*gecko - \*\*8,491 EP\*\* \(1 roll\)/);
    assert.match(await runCommand('leaderboard'), /Luckiest Rolls.*Total EP/);
    assert.match(await runCommand('stats'), /Average EP.*8,491/);

    const sent = [];
    const channel = Object.create(TextChannel.prototype);
    channel.send = async payload => sent.push(JSON.stringify(payload.embeds[0].toJSON()));
    const client = { channels: { fetch: async () => channel } };
    await scheduler.postRngdleDailySummary(client);
    assert.equal(sent.length, 0);
    t.mock.timers.setTime(Date.parse('2026-12-20T00:00:00Z'));
    await scheduler.postRngdleDailySummary(client);
    assert.match(sent[0], /Dec 19.*535579/);
    t.mock.timers.setTime(Date.parse('2026-12-21T00:05:00Z'));
    await scheduler.postRngdleWeeklySummary(client);
    assert.match(sent[1], /Dec 14 - Dec 20/);
});

test('startup backfills RNGdle when the other games are already imported', async () => {
    reset();
    queries.setMetaValue('initial_backfill_complete', '1');
    queries.setMetaValue('krillion_backfill_complete', '1');
    queries.insertScore('old', 'old', 800, [160, 160, 160, 160, 160], '2026-11-11', 'old1');

    const pages = [
        [fakeMessage('r1', 'gecko', SHARE, [])],
        [fakeMessage('r0', 'gecko', MYTHIC, [], new Date('2026-01-05T12:00:00Z'))],
        [fakeMessage('ancient', 'old', 'hello', [], new Date('2025-10-01T12:00:00Z'))],
    ];
    const channel = Object.create(TextChannel.prototype);
    channel.name = 'general';
    channel.messages = { fetch: async () => new Collection(pages.shift().map(m => [m.id, m])) };

    await channelImport.backfillMissingHistory({ channels: { fetch: async () => channel } });
    assert.equal(pages.length, 0);
    assert.equal(rngdleQueries.getRngdleUserStats('gecko').rolls, 2);
    assert.equal(channelImport.areRecordAnnouncementsReady('rngdle'), true);
});
