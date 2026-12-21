/**
 * Removes duplicate server entries (same address + nickname) that older
 * clients created when a server was edited, keeping the first one in sidebar
 * order, and prevents new duplicates with a unique index.
 * @param {import('better-sqlite3').Database} db
 */
module.exports = function migrate(db) {
    db.transaction(() => {
        db.exec(`
            DELETE FROM servers
            WHERE id NOT IN (
                SELECT id FROM (
                    SELECT id, ROW_NUMBER() OVER (
                        PARTITION BY address, nickname ORDER BY position, created_at, id
                    ) AS rn
                    FROM servers
                ) WHERE rn = 1
            )
        `);
        db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_servers_address_nickname ON servers (address, nickname)');
    })();
};
