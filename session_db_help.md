## Full Session Transcript
### Get all messages in a session with role and timestamps
opencode db "
  SELECT 
    id,
    json_extract(data, '$.role') as role,
    datetime(time_created/1000, 'unixepoch') as time,
    data
  FROM message 
  WHERE session_id = 'ses_28dd6deb6ffeIpQ5DMIOs0MzSo'
  ORDER BY time_created
" --format json
Get Specific Message Context (Previous + Next Assistant)
For a message ID, get the user message plus surrounding assistant responses:
opencode db "
  WITH target AS (
    SELECT session_id, time_created
    FROM message 
    WHERE id = 'msg_d7229214c001MCSQiwnfChedrB'
  )
  SELECT 
    m.id,
    json_extract(m.data, '$.role') as role,
    datetime(m.time_created/1000, 'unixepoch') as time,
    m.data
  FROM message m
  JOIN target t ON m.session_id = t.session_id
  WHERE 
    m.id = 'msg_d7229214c001MCSQiwnfChedrB'
    OR (
      m.time_created <= t.time_created 
      AND json_extract(m.data, '$.role') = 'assistant'
      AND m.time_created = (
        SELECT MAX(time_created) 
        FROM message 
        WHERE session_id = t.session_id 
        AND time_created < t.time_created
        AND json_extract(data, '$.role') = 'assistant'
      )
    )
    OR (
      m.time_created >= t.time_created 
      AND json_extract(m.data, '$.role') = 'assistant'
      AND m.time_created = (
        SELECT MIN(time_created) 
        FROM message 
        WHERE session_id = t.session_id 
        AND time_created > t.time_created
        AND json_extract(data, '$.role') = 'assistant'
      )
    )
  ORDER BY m.time_created
" --format json
Simpler: Get Message with All Session Context
## Get the target message details + all messages in that session
opencode db "
  SELECT 
    m.id,
    json_extract(m.data, '$.role') as role,
    CASE 
      WHEN json_extract(m.data, '$.role') = 'user' THEN 'User'
      ELSE 'Assistant'
    END as speaker,
    json_extract(m.data, '$.agent') as agent,
    m.time_created,
    m.session_id,
    s.title as session_title,
    s.directory
  FROM message m
  JOIN session s ON m.session_id = s.id
  WHERE m.session_id = (
    SELECT session_id FROM message WHERE id = 'msg_d7229214c001MCSQiwnfChedrB'
  )
  ORDER BY m.time_created
" --format json
Get Parts (Actual Message Content)
Messages store their content in the part table:
### Get text parts for a specific message
opencode db "
  SELECT 
    p.id,
    json_extract(p.data, '$.type') as type,
    json_extract(p.data, '$.text') as text
  FROM part p
  WHERE p.message_id = 'msg_d7229214c001MCSQiwnfChedrB'
    AND json_extract(p.data, '$.type') = 'text'
" --format json
Quick Session Info
### Get session metadata
opencode db "
  SELECT id, title, directory, slug, 
    datetime(time_created/1000, 'unixepoch') as created,
    datetime(time_updated/1000, 'unixepoch') as updated
  FROM session 
  WHERE id = 'ses_28dd6deb6ffeIpQ5DMIOs0MzSo'
" --format json
### Count messages in session
opencode db "
  SELECT 
    json_extract(data, '$.role') as role,
    COUNT(*) as count
  FROM message 
  WHERE session_id = 'ses_28dd6deb6ffeIpQ5DMIOs0MzSo'
  GROUP BY json_extract(data, '$.role')
"
