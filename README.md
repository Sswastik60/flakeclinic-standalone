# FlakeClinic Standalone

## Overview
FlakeClinic Standalone is a **minimal, process‑isolated flaky‑test clinic** built on **Node 24 ESM** and powered by **@future-agi/omega-core 1.5.0**. It discovers, isolates, and classifies flaky test failures without mutating the original source code, providing reproducible “candidate” runs that can be inspected or resumed later.

---

## Sample Fixtures
The repository ships with two illustrative flaky‑test fixtures located in `sample/`:

| Fixture | Description |
|---------|-------------|
| `sample/payments.test.mjs` | A latency‑dependent timing race that is **fixed** automatically in an isolated candidate directory by awaiting `payment.done`. |
| `sample/invoice.test.mjs` | A deterministic math error that is **quarantined** honestly; the clinic never auto‑patches it, leaving the bug visible for downstream handling. |

Both fixtures demonstrate the two core remediation strategies:
* **Isolation & patching** (payments) – safe, automatic fix in a sandboxed run directory.
* **Quarantine** (invoice) – deterministic bug is left untouched, flagged for human attention.

---

## Architecture
```
src/
├─ bench.mjs      # Isolated child‑process probe & classification logic
├─ agents.mjs     # Implements scout, diagnose, prepare, verify agents
├─ workflow.mjs   # Omega 1.5.0 4‑step checkpointed workflow driver
├─ shift.mjs      # Durable shift loop, lock management, crash recovery
└─ cli.mjs        # CLI entry point – run / resume / status commands
```

* **bench.mjs** spawns a fresh Node process for each candidate run, captures output, and classifies the result (flaky, stable, or broken).
* **agents.mjs** contains the four Omega agents that:
  1. **Scout** – discover flaky tests.
  2. **Diagnose** – analyze failure traces.
  3. **Prepare** – create a sandboxed candidate directory with any needed patches.
  4. **Verify** – re‑run the candidate to confirm remediation.
* **workflow.mjs** strings the agents together into a checkpointed, resumable workflow using Omega’s built‑in state persistence.
* **shift.mjs** runs the workflow in a durable loop, handling lock acquisition, release, and crash recovery (ESRCH lock reclamation only for dead processes).
* **cli.mjs** provides a thin command‑line wrapper exposing the primary user actions.

---

## Usage Commands

| Command | Purpose |
|---------|---------|
| `npm test` | Runs the repository's test suite (`test/*.test.mjs`). |
| `node src/cli.mjs run --hours 0 --proof 20` | Runs a single cycle with 20 deterministic verification latency runs (`0–120 ms`) on the candidate patch. |
| `node src/cli.mjs run --hours 6 --interval 120000 --proof 20` | Runs repeated cycles for 6 hours, sleeping up to 120 000 ms between cycles, with 20 verification latency runs per cycle. |
| `node src/cli.mjs resume <runDir>` | Resumes an interrupted shift from saved `state.json` and per-cycle Omega checkpoint `omega-<cycle>.json`. |
| `node src/cli.mjs status <runDir>` | Prints a JSON summary from `state.json` (id, status, hours, recoveries, cycles, lastDecision, invoiceDecision, completedAt). |

*All commands are safe: they never modify files under `sample/` or `src/` directly; any patches are written only to the run‑specific `candidate/` folder.*  

---

## Safety Notes
* **No direct mutation of source** – All fixes are applied inside the isolated `runDir/candidate` directory. Original test files remain untouched.
* **No `.skip` hacks** – The clinic never disables tests by adding `.skip` or similar shortcuts.
* **Run‑directory protection** – Blind reuse of an already‑initialized `runDir` is refused. Each run must start fresh or be explicitly resumed.
* **Lock reclamation** – Only dead ESRCH locks are reclaimed; active locks remain intact to avoid race conditions.
* **Deterministic bugs** – When a failure is deterministic (e.g., a pure math error), the clinic **quarantines** it rather than applying an automatic patch, leaving the issue visible for developers.

---

## Live Web Platform & Showcase
This repository is the minimal, Tirion-built core engine with reproducible recovery tests and a passing SonarQube Cloud gate on `main`. For the hosted web experience where you can connect any GitHub repository and inspect reports:

* **Live web app (Zerops):** [https://app-1ab4-5173.prg1.zerops.app](https://app-1ab4-5173.prg1.zerops.app) *(connect a repo at `#connect`, inspect reports at `#report`)*
* **Full platform repository:** [https://github.com/Sswastik60/NightShiftHackathon](https://github.com/Sswastik60/NightShiftHackathon)

---

## Development & Attribution
*The primary development tool for this project was **Tirion**, which generated session logs that are indexed privately outside the repository.*  

---  

*FlakeClinic Standalone — built for the Night Shift Hackathon.*