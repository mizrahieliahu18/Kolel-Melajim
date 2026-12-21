CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY,url TEXT NOT NULL UNIQUE,secret_box TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','assigned')),claim_hash TEXT UNIQUE,slug TEXT UNIQUE,name TEXT,assigned_at INTEGER);
CREATE INDEX IF NOT EXISTS available_spaces ON spaces(status,id);
CREATE TABLE IF NOT EXISTS rate_limits(key TEXT NOT NULL,bucket INTEGER NOT NULL,hits INTEGER NOT NULL,PRIMARY KEY(key,bucket));
CREATE TABLE IF NOT EXISTS turnstile_uses(token_hash TEXT PRIMARY KEY,expires INTEGER NOT NULL);
