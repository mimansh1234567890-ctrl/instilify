# Agents for this repository

Five reviewers, each carrying what it actually took a full audit to learn about
this codebase. They exist so the next session does not re-derive it.

Invoke by asking — "run the money-path reviewer over this diff", "use the
vacuity auditor on that test". There is no wizard.

| Agent | Use it when |
|---|---|
| `money-path-reviewer` | A change touches escrow, ledger, wallet, payouts, refunds, disputes, cancellations, commissions or withdrawals |
| `concurrency-race-hunter` | Looking for races, or after finding one — it turns a single find into a repository-wide answer |
| `input-boundary-auditor` | Adding or reviewing a controller, a DTO, or anything taking a number, a date or free text |
| `test-vacuity-auditor` | After writing a regression test for a security or money fix |
| `release-verifier` | Before calling work done, or when asked what the current state actually is |

## The sequence that worked

```
input-boundary-auditor   find a defect in one place
        ↓
concurrency-race-hunter  is it isolated or systemic
        ↓
money-path-reviewer      does the fix hold where money moves
        ↓
test-vacuity-auditor     break the fix, watch the test fail, restore
        ↓
release-verifier         real numbers, real exit codes
```

Most of the twenty-six findings came from one habit: **find a bug, turn its
shape into a scan, validate the scan against the known bug before believing its
silence, then run it over everything.** A scan that returns zero because its
regex is broken looks exactly like a clean codebase.

## Three traps that cost real time

- `cmd | head; echo $?` reports **head's** exit status. Several "typecheck
  passed" readings meant nothing until this was noticed. Redirect to a file.
- The e2e database is **a different database** and migrations do not reach it on
  a local run. A full suite once went green against a schema missing two indexes
  added that same day.
- **Never edit the tree while e2e runs.** ts-jest compiles suites as it reaches
  them, so a mid-run edit fails suites for reasons that stop existing afterwards.

## What they will not do

They do not touch the UI. That freeze is deliberate and predates them. If a UI
change is genuinely required to reproduce a backend defect, say so and stop —
do not make it.
