# Backup lifecycle

[Setup, limits and recovery](../README.md) live in the README. Notion's browser work is shown
in [Notion export and login](notion-export-flow.md).

## Definition Of Done

What must be true when a monthly backup is done on the normal path. A job can also finish at once
by adopting a verified backup of the period already in Drive (`backup.adopted`), with no export.
The sections below show how each step works.

```mermaid
flowchart TD
  subgraph Export["1 · Export"]
    direction LR
    Start([backup_start or<br/>the daily cron]) --> Job[One job for the<br/>period, YYYY-MM]
    Job --> Click[Export clicked once,<br/>private pages included]
    Click --> Email[Notion's email found:<br/>sender, DKIM, DMARC, one link]
  end
  subgraph Store["2 · Store"]
    direction LR
    Zip[ZIP downloaded,<br/>every entry checked] --> Upload[Uploaded to the<br/>Drive year folder]
    Upload --> Hash[Drive's SHA-256 equals<br/>the local SHA-256]
    Hash --> Sidecar[.zip.sha256 sidecar<br/>beside the ZIP, by default]
  end
  subgraph Report["3 · Report"]
    direction LR
    Size[Size compared with the<br/>last complete backup] --> Complete([COMPLETE,<br/>no more wakeups])
    Complete --> Notice[✅ in Telegram with<br/>Open in Drive, if set up]
  end
  Export --> Store --> Report
```

To check a backup by hand:

| Done when                      | Where to look                       | Expected                                                                                                                                                                                                        |
| ------------------------------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The period's job is `COMPLETE` | `backup_list`, then `backup_status` | Kind `scheduled` for an automatic month; at most one `export.click` (saved just before the click; none when Notion already showed a running export), or `backup.adopted`                                        |
| The ZIP is in Drive            | `<root>/<YYYY>/`                    | `notion-workspace-<YYYY-MM-DD>.zip`; its `.zip.sha256` too, unless the sidecar is off or was not written (`drive.sidecar_failed`)                                                                               |
| The checksum matches           | The ZIP, and the sidecar if present | `shasum -a 256 -c <name>.zip.sha256` prints `OK`; without a sidecar, `shasum -a 256 <name>.zip` prints `result.sha256`                                                                                          |
| The size is normal             | The size event in `backup_status`   | `export.size` with a comparison to the last backup. `no earlier backup` or `not compared` means none was made, and `export.shrunk` means much smaller: open the ZIP in both cases                               |
| You were told                  | Telegram, when configured           | "✅ Notion backup stored" with the size (an adopted backup has no file count), folder and duration; after `export.shrunk`, "⚠️ Backup stored, but much smaller than the last one". A failed send is only logged |
| Nothing runs afterwards        | `backup_health`, the QStash console | The next day's `lastCron.ok`; no message for the job                                                                                                                                                            |

`backup_status` shows a job's last 10 events; the Redis list `{nba:<APP_ENV>}:events:<jobId>`
keeps the newest 200.

In production jobs so far, the export email arrived 9.5 min to 8 h 21 min after the click. Past
45 min the job sends a ⏳ notice and keeps checking; with no email within the timeout (default
48 h) it needs attention. Reference run: `2026-12`, the first month that started by itself,
stored 196 files (10.6 MB) in 21 min.

## One Backup — Call Sequence

A `backup_start` on the normal path, with no backup of the period in Drive yet. Each `QStash →
Worker` arrow is a separate delivery and Vercel invocation (a tick).

```mermaid
sequenceDiagram
  autonumber
  actor You as You (MCP client)
  participant Ctl as /mcp
  participant R as Redis
  participant Q as QStash
  participant W as Worker
  participant N as Notion
  participant G as Gmail
  participant D as Drive
  participant H as Telegram hub

  You->>Ctl: backup_start
  Ctl->>R: create job YYYY-MM: CREATED, token T1
  Ctl->>Q: publish wakeup T1, delay 0
  Ctl-->>You: job created

  Note over Q,W: Tick 1, light: begin_trigger
  Q->>W: signed POST with T1
  W->>R: take the lease, reload, is T1 current?
  W->>R: CREATED → TRIGGERING_EXPORT
  W->>Q: publish wakeup T2, delay 0
  W->>R: save T2, release the lease

  Note over Q,D: Tick 2, heavy: trigger_export. Every tick checks its lease and token<br/>first, and publishes the next wakeup before saving its token.
  Q->>W: signed POST with T2
  W->>D: verified backup of this period?
  D-->>W: none
  W->>N: Playwright: session gate, Settings, Workspace content
  alt an export is already running
    N-->>W: already_in_progress, nothing clicked
  else no export running
    W->>N: set the export dialog, find its Export button
    W->>R: save exportClickAt (write-ahead marker)
    W->>N: click Export once
    N-->>W: confirmed, or in_doubt without confirmation
  end
  W->>R: TRIGGERING_EXPORT → WAITING_FOR_EMAIL
  W->>Q: next wakeup, +5 min

  loop check_email ticks, light: +5 min, +15 min, then every 30 min
    Q->>W: signed POST
    W->>G: newest trusted export email, from 10 min before the request
    alt no email yet
      W->>R: count the check
      W->>Q: next wakeup
    else email found
      W->>R: claim the email for this job
      W->>R: WAITING_FOR_EMAIL → EMAIL_FOUND
      W->>Q: next wakeup, delay 0
    end
  end

  Note over Q,D: Transfer tick, heavy: download, verify and upload in one invocation
  Q->>W: signed POST
  W->>D: verified backup of this period?
  D-->>W: none
  W->>G: read the download link from the claimed email
  W->>R: EMAIL_FOUND → DOWNLOADING
  W->>N: download the ZIP to /tmp, hashing as it streams
  W->>R: DOWNLOADING → VERIFYING
  W->>W: verify every ZIP entry
  W->>R: VERIFYING → UPLOADING
  W->>D: resumable upload to the year folder
  D-->>W: Drive's size and SHA-256 match
  W->>R: UPLOADING → COMPLETE, with the shrink check
  opt NOTIFIERS includes telegram
    W->>H: backup stored report
  end
```

- `backup_start` saves the job with its first token before publishing, so the first wakeup
  never arrives early. The daily cron's auto-start creates jobs the same way.
- Tick 1 shows the envelope every tick follows; [one tick](#one-tick--processjobusecaseexecute)
  and [schedule token](#schedule-token--publish-then-save) cover leases, stale tokens and failed
  publishes. Notifications go out after the step's save and before the next wakeup.
- A verified Drive backup found before the export or the transfer completes the job at once.
  A crash after `exportClickAt` is saved makes the next tick record `in_doubt` and wait for Gmail.
- The search starts 10 min before the request, so an earlier unclaimed export email can be
  claimed; one another job has claimed is skipped. A late email gets a daily notice after
  45 min; no email within 48 h needs attention.
- The link is a Mailgun redirect, checked for expiry before the download, which uses the saved
  session's `file_token` cookie. With `WRITE_SHA256_SIDECAR` on (the default), Drive also gets
  a `.sha256` sidecar; a sidecar failure does not fail the backup.
- An expired link spends the email: a new export starts while attempts remain, otherwise the
  job needs attention.
- Each transfer marker is saved before its work starts. Once `DOWNLOADING` is saved, an invalid
  ZIP, checksum mismatch, time-out or dead worker rolls the transfer back to `EMAIL_FOUND` for a
  second run with the same email. After that, an invalid ZIP starts a new export while attempts
  remain; the rest need attention. A time-out before `DOWNLOADING` needs attention at once. See
  [job states](#job-states) and [failures](#failures-and-incidents).
- An upload Drive cannot verify (checksum mismatch or no checksum), ZIP or `.sha256` sidecar,
  is deleted. If that fails, the worker logs `drive.upload.delete_failed` with the unverified
  file's `driveFileId`; check that file before deleting it by hand. Job status and events show
  only the error code.

Source: [backup-service.ts](../src/application/backup-service.ts),
[process-job.ts](../src/application/process-job.ts), [job steps](../src/application/job-steps/)
and [export-transfer.ts](../src/adapters/transfer/export-transfer.ts).

## Job States

The normal path, including transfer progress markers. `DOWNLOADING`, `VERIFYING` and `UPLOADING`
run inside one invocation, not separate ticks.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> CREATED
  CREATED --> TRIGGERING_EXPORT
  TRIGGERING_EXPORT --> WAITING_FOR_EMAIL: export requested
  WAITING_FOR_EMAIL --> EMAIL_FOUND: trusted email claimed
  WAITING_FOR_EMAIL --> NEEDS_ATTENTION: email timeout (default 48 h)
  EMAIL_FOUND --> DOWNLOADING
  DOWNLOADING --> VERIFYING
  VERIFYING --> UPLOADING
  UPLOADING --> COMPLETE
  VERIFYING --> TRIGGERING_EXPORT: ZIP invalid twice
  EMAIL_FOUND --> TRIGGERING_EXPORT: link expired
  TRIGGERING_EXPORT --> COMPLETE: Drive already has it
  EMAIL_FOUND --> COMPLETE: Drive already has it
  COMPLETE --> [*]
```

A verified Drive backup can complete the job before export or transfer. Forced jobs only adopt
their own job ID. Link expiry or two invalid transfers can start another export only while
attempts remain. See [job rules](../src/domain/job-lifecycle.ts) and
[transitions](../src/domain/transitions.ts).

## Failures And Incidents

```mermaid
flowchart LR
  Fail[A step fails<br/>with a code] --> Budget{Retryable and<br/>budget left?}
  Budget -->|yes| Retryable[RETRYABLE_FAILURE]
  Retryable -->|backoff 5 m … 6 h| Resume[Back to the<br/>stage's entry status]
  Budget -->|no| Attention[NEEDS_ATTENTION]
  Attention --> Supervised{Supervised code?}
  Supervised -->|yes| Supervisor[Supervisor decision<br/>after 1 min]
  Supervised -->|no| User[Notify you]
  Supervisor -->|retry stage or new export| Resume
  Supervisor -->|inspect, check, search, wait| Supervisor
  Supervisor -->|handover or budget spent| User
  User -->|backup_retry, Telegram Retry,<br/>or a fixed login| Resume
  User -->|backup_cancel| Cancelled([CANCELLED])
  Lifetime[Job lifetime exceeded<br/>default 168 h] --> Failed([FAILED])
```

Supervised incidents make one decision per wakeup, within the
[supervisor's limits](../README.md#supervisor). Once handed to an operator, they have no scheduled
polling; a login fix can also resume them. Lifetime expiry is checked at the next tick, including
when the daily watchdog wakes an expired job.

## One Tick — `ProcessJobUseCase.execute`

```mermaid
flowchart TD
  Wakeup([Wakeup: job ID + token]) --> Load{Job stored<br/>and not ended?}
  Load -->|no| Gone([not_found, or terminal:<br/>send an unsent final notification])
  Load -->|yes| Idle{Waiting for you<br/>with this token?}
  Idle -->|yes| Noop([done: no lease needed])
  Idle -->|no| Lease{Lease free?<br/>60 s light, 330 s heavy}
  Lease -->|no| Held([lease_held: 503 + Retry-After])
  Lease -->|yes| Token{Token still current<br/>after reload?}
  Token -->|no| Stale([stale: do nothing])
  Token -->|yes| Step["nextStep: cancel → lifetime →<br/>orphan rollback → status step"]
  Step --> Notify[Save with compare-and-set,<br/>then notify]
  Notify --> Next[Publish the next wakeup with a new token,<br/>then save it; or clear the token]
  Next --> Done([Release the lease])
```

The lease is released in `finally`, including stale deliveries and failures. Heavy steps have
270 s to start work inside the 300 s function limit; light steps have 45 s. Redis writes use
compare-and-set. Source: [process-job.ts](../src/application/process-job.ts) and
[next-step.ts](../src/domain/next-step.ts).

## Schedule Token — Publish, Then Save

Only a wakeup matching the job's current schedule token can advance it.

```mermaid
flowchart TD
  Msg([QStash delivers a wakeup<br/>carrying token T1]) --> Check{Does T1 match the<br/>job's current token?}
  Check -->|no| Stale([Stale: do nothing, 200])
  Check -->|yes| Run[Run one step, save the job]
  Run --> Pub{Publish the next wakeup<br/>with a new token T2}
  Pub -->|fails| Retry1([500: QStash redelivers T1.<br/>T1 still matches, so the tick runs again])
  Pub -->|ok| Save{Save T2 as the<br/>job's current token}
  Save -->|fails| Retry2([500: QStash redelivers T1, which still matches.<br/>T2 will arrive stale and do nothing])
  Save -->|another call changed<br/>the token first| Other([200: T2 will arrive stale.<br/>The other call's wakeup is the live one])
  Save -->|ok| Done([200: T2 wakes the job when due])
```

- Publishing first prevents a saved schedule with no message. A published token never saved is stale.
- When no work remains scheduled, the token is cleared.
- Redis or publish failures return 500 so QStash retries. The daily watchdog re-arms missing
  or overdue wakeups.

## Daily Cron — `DailyMaintenance.run`

```mermaid
flowchart TD
  Cron([Vercel Cron, Bearer CRON_SECRET]) --> Touch[Record the run in health]
  Touch --> Start[Auto-start this month's job<br/>if enabled, due and idle]
  Start --> Watch[Watchdog: re-arm a wakeup over an hour late,<br/>wake a job past its lifetime]
  Watch --> Probes["Probe Google and Drive daily;<br/>Notion on Mondays, 2 days before the backup day,<br/>or while a job waits for its login"]
  Probes -->|probe passes| Resume[Resume a job waiting<br/>for that login]
  Probes -->|access newly lost| Lost[🔑 access is gone]
  Probes -->|Notion signed out,<br/>auto-login on| Queue[Queue _notion-login]
  Resume --> Warn
  Lost --> Warn
  Queue --> Warn
  Warn["Warn 30, 7, 1 days before the Notion session expires<br/>(auto-login on: renew first, warn only if that fails)"] --> Beat{Any sub-step threw?}
  Beat -->|no| Ok([Heartbeat ping])
  Beat -->|yes| Fail([Heartbeat /fail])
```

Thrown sub-step failures produce HTTP 500 and a `/fail` heartbeat. A failed access probe is a
recorded result and does not necessarily fail the cron. A passing probe resumes only the matching
login incident, rechecked under the job's lease. Settings are in
[daily maintenance and login renewal](../README.md#daily-maintenance-and-login-renewal).
