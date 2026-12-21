const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dbDir = path.join(__dirname, '..', 'src', 'main', 'db');
const schema = fs.readFileSync(path.join(dbDir, 'identity-schema.sql'), 'utf-8');
const dedupe = require(path.join(dbDir, 'migrations', 'identity', '003-dedupe-servers.js'));

let current;
require.cache[require.resolve(path.join(dbDir, 'database.js'))] = {
  id: 'database-stub',
  loaded: true,
  exports: { getIdentityDb: () => current },
};
const repo = require(path.join(dbDir, 'servers-repo.js'));

/**
 * @param {boolean} [migrated]
 * @returns {import('better-sqlite3').Database}
 */
function freshDb(migrated = true) {
  const d = new Database(':memory:');
  d.exec(schema);
  if (migrated) {
    dedupe(d);
  }
  return d;
}

/**
 * @param {import('better-sqlite3').Database} d
 * @param {string} id
 * @param {string} address
 * @param {number} position
 */
function insertRaw(d, id, address, position) {
  d.prepare('INSERT INTO servers (id, group_id, address, nickname, auto_connect, position, created_at) VALUES (?, NULL, ?, ?, 0, ?, ?)').run(id, address, 'nick', position, 1000 + position);
}

beforeEach(() => {
  current = freshDb();
});

test('migration removes duplicate servers and keeps the first in sidebar order', () => {
  const d = freshDb(false);
  insertRaw(d, 'b', 'chat.example.com:6833', 1);
  insertRaw(d, 'a', 'chat.example.com:6833', 0);
  insertRaw(d, 'c', '192.0.2.10:6833', 2);
  dedupe(d);
  const rows = d
    .prepare('SELECT id FROM servers ORDER BY position')
    .all()
    .map((r) => r.id);
  assert.deepStrictEqual(rows, ['a', 'c']);
  assert.throws(() => insertRaw(d, 'd', 'chat.example.com:6833', 3), /UNIQUE/);
});

test('adding a server without id twice does not create a duplicate', () => {
  const first = repo.addServer({ address: 'chat.example.com:6833', nickname: 'nick' });
  const second = repo.addServer({ address: 'chat.example.com:6833', nickname: 'nick', name: 'Chat' });
  assert.strictEqual(second.id, first.id);
  assert.strictEqual(second.name, 'Chat');
  assert.strictEqual(repo.listServers().length, 1);
});

test('editing a server address keeps its id and does not add a second entry', () => {
  const server = repo.addServer({ address: '192.0.2.10:6833', nickname: 'nick' });
  repo.updateServer(server.id, { address: '198.51.100.20:6833', nickname: 'nick' });
  const rows = repo.listServers();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].id, server.id);
  assert.strictEqual(rows[0].address, '198.51.100.20:6833');
});

test('editing a server onto an existing address + nickname is rejected', () => {
  repo.addServer({ address: '192.0.2.10:6833', nickname: 'nick' });
  const other = repo.addServer({ address: '198.51.100.20:6833', nickname: 'nick' });
  assert.throws(() => repo.updateServer(other.id, { address: '192.0.2.10:6833' }), /UNIQUE/);
});

test('removing a server by id deletes it for good', () => {
  const server = repo.addServer({ address: '192.0.2.10:6833', nickname: 'nick' });
  repo.removeServer(server.id);
  assert.strictEqual(repo.listServers().length, 0);
});

test('saving the grouped list keeps ids and drops duplicates', () => {
  const a = repo.addServer({ address: '192.0.2.10:6833', nickname: 'nick' });
  const items = repo.listGrouped();
  repo.saveGrouped([...items, { ...a, id: 'other-id' }, { type: 'group', name: 'G', servers: [{ address: '198.51.100.20:6833', nickname: 'nick' }] }]);
  const rows = repo.listServers();
  assert.deepStrictEqual(
    rows.map((r) => r.address),
    ['192.0.2.10:6833', '198.51.100.20:6833'],
  );
  assert.strictEqual(rows[0].id, a.id);
});
