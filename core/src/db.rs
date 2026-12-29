use rusqlite::{Connection, Result};
use std::sync::{Arc, Mutex};

pub type Db = Arc<Mutex<Connection>>;

pub fn open(path: &str) -> Db {
    let conn = Connection::open(path).expect("open db");
    ensure_schema(&conn).expect("schema");
    Arc::new(Mutex::new(conn))
}

pub fn ensure_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS jobs (
          id TEXT PRIMARY KEY,
          prompt TEXT NOT NULL,
          negative TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          image_file TEXT,
          error TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_jobs_status_created ON jobs (status, created_at);
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          login TEXT NOT NULL,
          ip TEXT,
          user_agent TEXT,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER,
          revoked INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          name TEXT,
          fingerprint TEXT,
          last_seen INTEGER,
          blocked INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT
        );
    ")?;
    Ok(())
}
