PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS staff(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','employee')),password TEXT NOT NULL,entry TEXT NOT NULL DEFAULT '09:00',weekdays TEXT NOT NULL DEFAULT '0,1,2,3,4,5',grace INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1, start_day TEXT NOT NULL DEFAULT '2026-12-15', tracking_start TEXT NOT NULL DEFAULT '2026-12-15');
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),expires INTEGER NOT NULL,last_seen INTEGER NOT NULL,credential_version TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attendance(user_id TEXT REFERENCES staff(id),day TEXT,at TEXT NOT NULL,proof TEXT NOT NULL,status TEXT NOT NULL,integrity TEXT NOT NULL,PRIMARY KEY(user_id,day));
CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor TEXT,at TEXT,action TEXT,target TEXT,detail TEXT);
CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,bucket INTEGER NOT NULL,count INTEGER NOT NULL,updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attendance_day ON attendance(day);
CREATE TABLE IF NOT EXISTS location_challenges(user_id TEXT PRIMARY KEY REFERENCES staff(id), token_hash TEXT NOT NULL, expires INTEGER NOT NULL, day TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS verification_failures(user_id TEXT REFERENCES staff(id),day TEXT NOT NULL,at TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(user_id,day));

CREATE INDEX IF NOT EXISTS audit_attendance ON audit(action,target,at);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS pay_rates(user_id TEXT NOT NULL REFERENCES staff(id),effective_day TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),PRIMARY KEY(user_id,effective_day));
CREATE TABLE IF NOT EXISTS paid_days(id TEXT PRIMARY KEY,user_id TEXT REFERENCES staff(id),start_day TEXT NOT NULL,end_day TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('Vacaciones','Festivo')),note TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS paid_days_period ON paid_days(start_day,end_day,user_id);
CREATE TABLE IF NOT EXISTS calendar_policy(effective_day TEXT PRIMARY KEY,holiday_mode TEXT NOT NULL,unverified_absence INTEGER NOT NULL CHECK(unverified_absence IN (0,1)),pay_rule TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS schedules(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),start_day TEXT NOT NULL,end_day TEXT,entry TEXT NOT NULL,grace INTEGER NOT NULL, UNIQUE(user_id,weekday,start_day));
CREATE INDEX IF NOT EXISTS schedule_lookup ON schedules(user_id,start_day,end_day);
CREATE TABLE IF NOT EXISTS incidents(user_id TEXT NOT NULL REFERENCES staff(id),day TEXT NOT NULL,reason TEXT NOT NULL,submitted_at TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('Pendiente','Aceptada','Rechazada')),review_at TEXT,review_note TEXT,period TEXT NOT NULL,PRIMARY KEY(user_id,day));
CREATE INDEX IF NOT EXISTS incidents_period ON incidents(period,status);
CREATE TABLE IF NOT EXISTS period_closures(period TEXT PRIMARY KEY,closed_at TEXT NOT NULL,snapshot TEXT NOT NULL,integrity TEXT NOT NULL,start_day TEXT NOT NULL,end_day TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS incident_closed_insert BEFORE INSERT ON incidents WHEN EXISTS(SELECT 1 FROM period_closures WHERE period=NEW.period) BEGIN SELECT RAISE(ABORT,'Periodo cerrado'); END;
CREATE TRIGGER IF NOT EXISTS incident_closed_update BEFORE UPDATE ON incidents WHEN EXISTS(SELECT 1 FROM period_closures WHERE period=OLD.period) BEGIN SELECT RAISE(ABORT,'Periodo cerrado'); END;
CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),public_key TEXT NOT NULL,counter INTEGER NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS passkey_challenges(id TEXT PRIMARY KEY,kind TEXT NOT NULL,user_id TEXT,session_id TEXT,challenge TEXT NOT NULL,expires INTEGER NOT NULL,origin TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS audit_action_time ON audit(action,at);
CREATE INDEX IF NOT EXISTS failure_day ON verification_failures(day);
CREATE INDEX IF NOT EXISTS attempts_updated ON attempts(updated);
CREATE INDEX IF NOT EXISTS passkey_owner ON passkeys(user_id);
CREATE INDEX IF NOT EXISTS passkey_expiry ON passkey_challenges(expires);
CREATE TRIGGER IF NOT EXISTS attendance_closed_insert BEFORE INSERT ON attendance WHEN EXISTS(SELECT 1 FROM period_closures WHERE NEW.day BETWEEN start_day AND end_day) BEGIN SELECT RAISE(ABORT,'Periodo cerrado'); END;
CREATE TRIGGER IF NOT EXISTS failure_closed_insert BEFORE INSERT ON verification_failures WHEN EXISTS(SELECT 1 FROM period_closures WHERE NEW.day BETWEEN start_day AND end_day) BEGIN SELECT RAISE(ABORT,'Periodo cerrado'); END;
CREATE TRIGGER IF NOT EXISTS failure_closed_update BEFORE UPDATE ON verification_failures WHEN EXISTS(SELECT 1 FROM period_closures WHERE NEW.day BETWEEN start_day AND end_day) BEGIN SELECT RAISE(ABORT,'Periodo cerrado'); END;

-- Private Sikum deliveries; existing installations also create these idempotently on first use.
CREATE TABLE IF NOT EXISTS sikum_submissions(user_id TEXT NOT NULL REFERENCES staff(id),period TEXT NOT NULL,version INTEGER NOT NULL,mutation TEXT NOT NULL,kind TEXT,filename TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'Sin entregar',bonus_cents INTEGER NOT NULL DEFAULT 0,submitted_at TEXT,review_at TEXT,review_note TEXT NOT NULL DEFAULT '',PRIMARY KEY(user_id,period));
CREATE TABLE IF NOT EXISTS sikum_parts(user_id TEXT NOT NULL,period TEXT NOT NULL,part INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(user_id,period,part),FOREIGN KEY(user_id,period) REFERENCES sikum_submissions(user_id,period));
CREATE INDEX IF NOT EXISTS sikum_by_period ON sikum_submissions(period);

-- Short-lived personal reminder delivery markers; never shown in the notice inbox.
CREATE TABLE IF NOT EXISTS reminder_dispatches(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),category TEXT NOT NULL,day TEXT NOT NULL,attempts INTEGER NOT NULL,last_attempt INTEGER NOT NULL,delivered INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS reminder_dispatch_day ON reminder_dispatches(day);
