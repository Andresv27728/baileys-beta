import { proto } from '../../WAProto/index.js';
import { initAuthCreds } from './auth-utils.js';
import { BufferJSON } from './generics.js';
const CREDS_ROW_KEY = '__creds__';
const SCHEMA = `
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS creds (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS signal_keys (
  type TEXT NOT NULL,
  id TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (type, id)
) WITHOUT ROWID;
DROP INDEX IF EXISTS signal_keys_type_idx;
`;
const loadDriver = async () => {
    if (process.versions.bun)
        return (await import('bun:sqlite')).Database;
    try {
        return (await import('node:sqlite')).DatabaseSync;
    }
    catch { }
    try {
        const mod = await import('better-sqlite3');
        return mod.default ?? mod;
    }
    catch (cause) {
        throw new Error('No SQLite driver found. Use Bun, Node >= 22.13, or install "better-sqlite3".', { cause });
    }
};
async function useSqliteAuthState(opts, ownedDatabase) {
    const dbPath = typeof opts === 'string' ? opts : opts?.dbPath;
    const suppliedDb = typeof opts === 'string' ? ownedDatabase : opts?.database;
    const owned = !suppliedDb;
    let db = suppliedDb;
    if (owned) {
        const Database = await loadDriver();
        db = new Database(dbPath);
    }
    db.exec(SCHEMA);
    const acts = {
        credsGet: db.prepare('SELECT value FROM creds WHERE key = ?'),
        credsSet: db.prepare('INSERT OR REPLACE INTO creds (key, value) VALUES (?, ?)'),
        keyGet: db.prepare('SELECT value FROM signal_keys WHERE type = ? AND id = ?'),
        keySet: db.prepare('INSERT OR REPLACE INTO signal_keys (type, id, value) VALUES (?, ?, ?)'),
        keyDel: db.prepare('DELETE FROM signal_keys WHERE type = ? AND id = ?'),
        clearKeys: db.prepare('DELETE FROM signal_keys'),
        begin: db.prepare('BEGIN IMMEDIATE'),
        commit: db.prepare('COMMIT'),
        rollback: db.prepare('ROLLBACK')
    };
    const row = acts.credsGet.get(CREDS_ROW_KEY);
    const creds = row ? JSON.parse(row.value, BufferJSON.reviver) : initAuthCreds();
    let lastCreds = row?.value;
    return {
        state: {
            creds,
            keys: {
                get: async (type, ids) => {
                    const data = {};
                    for (const id of ids) {
                        const r = acts.keyGet.get(type, id);
                        if (!r)
                            continue;
                        let value = JSON.parse(r.value, BufferJSON.reviver);
                        if (type === 'app-state-sync-key' && value) {
                            value = proto.Message.AppStateSyncKeyData.fromObject(value);
                        }
                        data[id] = value;
                    }
                    return data;
                },
                set: async (data) => {
                    acts.begin.run();
                    try {
                        for (const type in data) {
                            const items = data[type];
                            for (const id in items) {
                                const value = items[id];
                                if (value)
                                    acts.keySet.run(type, id, JSON.stringify(value, BufferJSON.replacer));
                                else
                                    acts.keyDel.run(type, id);
                            }
                        }
                        acts.commit.run();
                    }
                    catch (err) {
                        try {
                            acts.rollback.run();
                        }
                        catch { }
                        throw err;
                    }
                }
            }
        },
        saveCreds: () => {
            const json = JSON.stringify(creds, BufferJSON.replacer);
            if (json === lastCreds)
                return;
            acts.credsSet.run(CREDS_ROW_KEY, json);
            lastCreds = json;
        },
        clearKeys: () => acts.clearKeys.run(),
        close: () => owned && db.close()
    };
}
export { useSqliteAuthState, BufferJSON };
