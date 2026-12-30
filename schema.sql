CREATE TABLE members (id TEXT PRIMARY KEY, name TEXT NOT NULL, grp TEXT NOT NULL, team TEXT NOT NULL, roles TEXT NOT NULL, active INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE entries (uid TEXT NOT NULL, day TEXT NOT NULL, vals TEXT NOT NULL, PRIMARY KEY(uid,day));
--> statement-breakpoint
CREATE TABLE tasks (id TEXT PRIMARY KEY, uid TEXT NOT NULL, author TEXT NOT NULL, name TEXT NOT NULL, due TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE filters (id TEXT PRIMARY KEY, uid TEXT NOT NULL, rule TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE albums (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL);


CREATE TABLE profiles (uid TEXT PRIMARY KEY, phone TEXT NOT NULL, email TEXT NOT NULL, photo TEXT NOT NULL);


CREATE TABLE reporting (uid TEXT PRIMARY KEY, authority TEXT NOT NULL, facilitator TEXT NOT NULL, guide TEXT NOT NULL, status TEXT NOT NULL);


CREATE TABLE member_keys (uid TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE);


CREATE TABLE devices (endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE reminder_runs (slot TEXT PRIMARY KEY);


CREATE TABLE IF NOT EXISTS access_identities (email TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS firebase_identities (project_id TEXT NOT NULL, firebase_uid TEXT NOT NULL, uid TEXT NOT NULL UNIQUE, verified_email TEXT NOT NULL, PRIMARY KEY (project_id, firebase_uid), FOREIGN KEY (uid) REFERENCES members(id));


CREATE TABLE outbox (endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, created INTEGER NOT NULL);

