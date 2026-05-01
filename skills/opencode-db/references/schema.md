# opencode Database Schema

Full DDL for all tables in the opencode SQLite database.

## project

```sql
CREATE TABLE project (
  id                TEXT PRIMARY KEY,
  worktree          TEXT NOT NULL,
  vcs               TEXT,
  name              TEXT,
  icon_url          TEXT,
  icon_color        TEXT,
  time_created      INTEGER NOT NULL,
  time_updated      INTEGER NOT NULL,
  time_initialized  INTEGER,
  sandboxes         TEXT NOT NULL,
  commands          TEXT,
  icon_url_override TEXT
);
```

## session

```sql
CREATE TABLE session (
  id               TEXT PRIMARY KEY,
  project_id       TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  parent_id        TEXT,
  slug             TEXT NOT NULL,
  directory        TEXT NOT NULL,
  title            TEXT NOT NULL,
  version          TEXT NOT NULL,
  share_url        TEXT,
  summary_additions INTEGER,
  summary_deletions INTEGER,
  summary_files    INTEGER,
  summary_diffs    TEXT,
  revert           TEXT,
  permission       TEXT,
  time_created     INTEGER NOT NULL,
  time_updated     INTEGER NOT NULL,
  time_compacting  INTEGER,
  time_archived    INTEGER,
  workspace_id     TEXT
);
```

## message

```sql
CREATE TABLE message (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT NOT NULL
);
```

**data JSON shape:**
```json
{
  "role": "user" | "assistant",
  "time": { "created": MS_EPOCH, "completed": MS_EPOCH },
  "parentID": "msg_...",
  "modelID": "kimi-k2.5",
  "providerID": "opencode",
  "mode": "implement",
  "agent": "imp...",
  "summary": {
    "title": "...",
    "diffs": [{ "file": "...", "before": "...", "after": "..." }]
  }
}
```

## part

```sql
CREATE TABLE part (
  id           TEXT PRIMARY KEY,
  message_id   TEXT NOT NULL REFERENCES message(id) ON DELETE CASCADE,
  session_id   TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT NOT NULL
);
```

**data JSON shape (variant by type):**
```json
// step-start
{ "type": "step-start", "snapshot": "" }

// reasoning
{ "type": "reasoning", "text": "..." }

// tool-use
{ "type": "tool-use", "tool": "...", "input": {...} }

// tool-result
{ "type": "tool-result", "toolUseId": "...", "output": "..." }

// text
{ "type": "text", "text": "..." }
```

## todo

```sql
CREATE TABLE todo (
  session_id   TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  content      TEXT NOT NULL,
  status       TEXT NOT NULL,
  priority     TEXT NOT NULL,
  position     INTEGER NOT NULL,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  PRIMARY KEY (session_id, position)
);
```

## workspace

```sql
CREATE TABLE workspace (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL,
  name       TEXT NOT NULL DEFAULT '',
  branch     TEXT,
  directory  TEXT,
  extra      TEXT,
  project_id TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE
);
```

## session_share

```sql
CREATE TABLE session_share (
  session_id   TEXT PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
  id           TEXT NOT NULL,
  secret       TEXT NOT NULL,
  url          TEXT NOT NULL,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL
);
```

## permission

```sql
CREATE TABLE permission (
  project_id   TEXT PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT NOT NULL
);
```

## event_sequence

```sql
CREATE TABLE event_sequence (
  aggregate_id TEXT PRIMARY KEY,
  seq          INTEGER NOT NULL
);
```

## event

```sql
CREATE TABLE event (
  id           TEXT PRIMARY KEY,
  aggregate_id TEXT NOT NULL REFERENCES event_sequence(aggregate_id) ON DELETE CASCADE,
  seq          INTEGER NOT NULL,
  type         TEXT NOT NULL,
  data         TEXT NOT NULL
);
```

## account

```sql
CREATE TABLE account (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL,
  url           TEXT NOT NULL,
  access_token  TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  token_expiry  INTEGER,
  time_created  INTEGER NOT NULL,
  time_updated  INTEGER NOT NULL
);
```

## account_state

```sql
CREATE TABLE account_state (
  id               INTEGER PRIMARY KEY NOT NULL,
  active_account_id TEXT REFERENCES account(id) ON DELETE SET NULL,
  active_org_id     TEXT
);
```

## control_account

```sql
CREATE TABLE control_account (
  email         TEXT NOT NULL,
  url           TEXT NOT NULL,
  access_token  TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  token_expiry  INTEGER,
  active        INTEGER NOT NULL,
  time_created  INTEGER NOT NULL,
  time_updated  INTEGER NOT NULL,
  PRIMARY KEY (email, url)
);
```

## session_entry

```sql
CREATE TABLE session_entry (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT NOT NULL
);
```
