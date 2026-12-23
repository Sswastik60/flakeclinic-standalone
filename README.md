# FlakeClinic

> **Flaky tests cured while you sleep — with proof, never `.skip`.**

[![SonarQube Cloud Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=Sswastik60_flakeclinic-standalone&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=Sswastik60_flakeclinic-standalone&branch=main)
[![Node 24 ESM](https://img.shields.io/badge/Node.js-24_ESM-339933?logo=node.js&logoColor=white)](package.json)
[![Omega Core 1.5.0](https://img.shields.io/badge/Omega_Core-1.5.0-0ea5e9)](package.json)
[![Tests](https://img.shields.io/badge/npm_test-14%2F14_passing-22c55e)](test/workflow.test.mjs)
[![Live App](https://img.shields.io/badge/Live_App-Open_Now-ff6f59)](https://app-1ab4-5173.prg1.zerops.app)

Built for the **WeMakeDevs Night Shift Hackathon** using **Tirion** as the primary development tool and **@future-agi/omega-core 1.5.0** for checkpointed, crash-resumable agent execution.

**Quick links:** [Live Web App](https://app-1ab4-5173.prg1.zerops.app) · [SonarQube Cloud (`main` — Passed)](https://sonarcloud.io/summary/new_code?id=Sswastik60_flakeclinic-standalone&branch=main) · [Companion Platform Repo](https://github.com/Sswastik60/NightShiftHackathon)

---

## 1. The Problem

Modern CI pipelines lose massive engineering time to **flaky tests** — tests that pass and fail non-deterministically on the exact same commit. Teams usually react in one of two broken ways: blindly re-running CI until it turns green, or silencing the failure with `.skip` — burying real bugs.

Published industry data and software-engineering research quantify how severe this is:

| Source | Key Finding |
|---|---|
| **[Atlassian Engineering — Flakinator](https://www.atlassian.com/blog/atlassian-engineering/taming-test-flakiness-how-we-built-a-scalable-tool-to-detect-and-manage-flaky-tests)** | Ingests **350M+ daily test executions**. In major repositories (Jira backend & frontend), flaky tests drove **15%–21% of master branch build failures** and wasted **150,000+ developer hours per year** in a single major repo scope. Automated detection & quarantine surfaced **7,000 unique flaky tests** across 12 products and saved **22,000+ builds per quarter**. |
| **[Google Testing Blog](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html)** *(John Micco, May 2016)* | Roughly **1.5% of all test runs** produce a flaky result, and almost **16% of all tests** exhibit some level of flakiness — more than **1 in 7 tests**. |
| **[Microsoft / ICSE 2020](https://doi.org/10.1145/3377811.3381749)** *(Lam et al., "A Study on the Lifecycle of Flaky Tests")* | **Asynchronous calls and timing dependencies** are a leading root cause of flakiness in large-scale industrial projects — and empirical checks revealed a **"false fix" phenomenon**, where edits developers believed fixed a flake failed to reduce flakiness at all. |

**The takeaway:** Simply retrying hides bugs. Simply patching without repeated proof creates false fixes. Flaky tests need **isolated reproduction, root-cause separation, minimal sandboxed fixes, repeated deterministic proof, and crash-safe overnight execution**.

---

## 2. Our Proposed Solution

**FlakeClinic** is an autonomous, process-isolated flaky-test clinic that treats intermittent failures as evidence instead of noise:

1. **Separates timing flakes from real bugs.** It never auto-patches deterministic failures — it honestly flags them `QUARANTINE` for human attention.
2. **Never mutates your source code.** Candidate fixes are written only inside an isolated `runDir/candidate/` directory, leaving `sample/` and `src/` untouched.
3. **Never uses `.skip`, `.todo`, or weakened assertions.** Patches fix the root synchronization flaw (for example, replacing `await delay(50)` with `await payment.done`).
4. **Proves determinism across repeated isolated processes.** Every candidate is re-run across **20 latency sweeps (`0–120 ms`)** in fresh child processes before earning a `REVIEW` status.
5. **Survives hard crashes (`SIGKILL`).** Built on **Omega 1.5.0** with atomic JSON state, append-only JSONL logs, and strict `ESRCH`-only stale lock reclamation. Kill the worker mid-flight, restart, and it resumes from the saved checkpoint without re-running completed steps.

### Two Connected Parts
- **This repository (`FlakeClinic-Standalone`)** — the minimal, **Tirion-built Node 24 ESM core engine** with reproducible recovery tests, `Tirion-Session:` commit trailers, and a passing SonarQube Cloud gate on `main`.
- **Hosted Web Platform ([Open Live Web App](https://app-1ab4-5173.prg1.zerops.app) · [NightShiftHackathon](https://github.com/Sswastik60/NightShiftHackathon))** — the companion full-stack web app where judges can connect any public GitHub repository (`#connect`) and review reports (`#report`).

---

## 3. System Architecture

```mermaid
flowchart LR
  REPO["Your Repo<br/>with flaky tests"] --> SCOUT["1. Scout<br/>Runs tests many times<br/>in fresh processes"]
  SCOUT --> DIAG["2. Diagnose<br/>Timing flake or real bug?"]
  DIAG -- "Real bug" --> QUAR["Quarantine<br/>Flag for humans<br/>(never auto-patched)"]
  DIAG -- "Timing flake" --> PREP["3. Prepare<br/>Copy to safe folder<br/>& fix timing wait"]
  PREP --> VERIFY["4. Verify<br/>Re-run 20 times<br/>at 0–120 ms delays"]
  VERIFY -- "20/20 pass" --> REVIEW["Ready for Review<br/>Diff + proof"]
  VERIFY -- "Any fail" --> HOLD["Hold<br/>Do not trust patch"]

  OMEGA["Omega Checkpoints<br/>Saves every step to disk"] -. "If killed (SIGKILL),<br/>resumes where it stopped" .-> VERIFY
  TIRION["Tirion<br/>Built the engine &<br/>helps fix code"] -.-> PREP
  SONAR["SonarQube Cloud<br/>Quality gate on main:<br/>Passed"] -.-> REVIEW
```

**In plain English:**
1. **Scout** runs every test repeatedly in clean, separate processes to catch tests that flip between pass and fail.
2. **Diagnose** checks *why* it failed — **real bugs** are sent straight to **Quarantine** (never touched); **timing flakes** move forward.
3. **Prepare** copies the test into a safe temporary folder (your original code is never edited) and fixes the bad wait — never using `.skip`.
4. **Verify** runs the fixed copy **20 times** across different delays (`0–120 ms`). Only `20/20` passes are marked **Ready for Review**.
5. **Omega** saves a checkpoint after every step, so even if the process is hard-killed (`SIGKILL`), it restarts and picks up right where it left off.
6. **Tirion** built the core engine, and **SonarQube Cloud** verifies code quality (`Passed` on `main`).

### Repository Layout
```text
src/
├─ bench.mjs      # Isolated child-process probe (minimal env, no shell) & classification
├─ agents.mjs     # Four core agents: scout, diagnose, prepare, verify
├─ workflow.mjs   # @future-agi/omega-core 1.5.0 checkpointed workflow driver
├─ shift.mjs      # Durable shift loop, wx lockfile, ESRCH-only crash recovery
└─ cli.mjs        # CLI wrapper: run / resume / status
sample/
├─ payments.mjs / payments.test.mjs   # Latency race fixture (isolated fix -> REVIEW)
└─ invoice.mjs  / invoice.test.mjs    # Deterministic bug fixture (always QUARANTINE)
test/
├─ agents.test.mjs                    # Agent classification & patch guard tests
├─ bench.test.mjs                     # Process probe & error handling tests
└─ workflow.test.mjs                  # End-to-end Omega + real SIGKILL resume tests
docs/images/                          # Verified screenshots used in this README
```

---

## 4. How the Agents Work

| Agent | Function | Behavior |
|---|---|---|
| **Scout** | `scout(sampleDir)` | Probes `payments` across `[0, 85, 8, 95, 20, 75] ms` and `invoice` 3× in isolated Node processes (bounded concurrency: 2). |
| **Diagnose** | `diagnose(scoutResult)` | Confirms whether failures match a latency-dependent pattern (`fast ≤ 50 ms` pass, `slow > 50 ms` fail). Routes `invoice` (`deterministic`) to `QUARANTINE`. |
| **Prepare** | `prepare(sampleDir, runDir, diagnosis)` | Verifies source strictly (rejects `.skip`, `.todo`, comments, or unexpected structure), copies files to `runDir/candidate/`, and swaps `await delay(50)` for `await payment.done`. |
| **Verify** | `verify(runDir, patch, delays)` | Executes **20 independent latency probes (`0–120 ms`)** inside `runDir/candidate/`. Marks `REVIEW` only when `20/20` pass; otherwise `HOLD`. |

**Safety guarantees enforced in code:**
- Original files under `sample/` and `src/` are **never** edited at runtime.
- Blind reuse of an already-initialized `runDir` is **refused** (must use a fresh directory or explicit `resume`).
- Stale `shift.lock` files are reclaimed **only** when the OS confirms `ESRCH` (process dead).
- `src/bench.mjs` spawns Node with `shell: false`, a 10s timeout, and a minimal environment (no forwarded `TEMP` or inherited secrets).

---

## 5. Screenshots & Verified Proof

### A. Live Web Platform (Companion App)
The [live web app](https://app-1ab4-5173.prg1.zerops.app) lets judges connect any public GitHub repository directly. *(Note: web app overview cards reflect the companion platform's container/50× vision; `FlakeClinic-Standalone` runs isolated Node child processes with `--proof 20` by default.)*

| Landing Page | Agent Modules |
|---|---|
| ![FlakeClinic Landing Page](docs/images/site-showcase-hero.png) | ![FlakeClinic Agent Modules](docs/images/site-glass-modules.png) |

| Live Web App Scanning `flakeclinic-standalone` | Suites & Artifacts Outcome View |
|---|---|
| ![Live Web App scanning flakeclinic-standalone](docs/images/site-webapp-scan.png) | ![Live Web App Suites and Artifacts](docs/images/site-webapp-artifacts.png) |

### B. Built with Tirion (Primary Development Tool)
Native session exports show Tirion building the Standalone core, bench, and repairs. Commits `dce6133`, `3bd925d`, and `d27edb2` carry `Tirion-Session:` trailers linking 11 completed sessions from a private local index of 19 records *(kept out of the public repo because raw event streams contain local paths/metadata)*.

| Tirion Foundation Build Session (`sess_64e6a169644c5ae1`) | Tirion Bench Repair Verification |
|---|---|
| ![Tirion building FlakeClinic Standalone](docs/images/tirion-build-session.png) | ![Tirion bench repair verification](docs/images/tirion-bench-repair.png) |

### C. SonarQube Cloud Quality Gate — Passed on `main`
Live public project: **[sonarcloud.io — `Sswastik60_flakeclinic-standalone` (`main`)](https://sonarcloud.io/summary/new_code?id=Sswastik60_flakeclinic-standalone&branch=main)**

![SonarQube Cloud Quality Gate Passed on main](docs/images/sonarqube-quality-gate.png)

- **Quality Gate:** `Passed` (`OK`)
- **Open / New Issues:** `0` (`Reliability: A`, `Security: A`, `Maintainability: A`)
- **Duplicated Lines:** `0.0%` *(required ≤ `3.0%`)*
- **Security Hotspots:** `0`
- *(Fixed honestly in commit `2d16739`: removed forwarded `process.env.TEMP` in `src/bench.mjs` and switched `parseInt` → `Number.parseInt` in `sample/payments.mjs`.)*

### D. Real Repair & Pull-the-Plug Crash Recovery Proof
*These two evidence artifacts are kept distinct:*
1. **Left (`cache-store` real repair, from companion platform sample):** Tirion diagnosis `sess_eb4bb434ed02c42f` and repair `sess_fd92ad0ba140f2ea` separated two colliding cache paths (`.cache/session-a.json` and `.cache/session-b.json`) without weakening assertions → **`1/10` → `20/20 READY_FOR_APPROVAL`**.
2. **Right (live `SIGKILL` pull-the-plug test):** Worker `PID 27352` stalled at `dual_verify`, received a real **`SIGKILL`**, and restarted as **`PID 28520`** on the exact same shift — logging **`SCOUT_SKIPPED`** and **`OMEGA_RESUME` from superstep 2**, finishing cleanly.

| Real `cache-store` Repair Diff (`1/10 → 20/20`) | Live `SIGKILL` → `OMEGA_RESUME` Recovery |
|---|---|
| ![Real cache-store repair diff](docs/images/cache-store-diff.png) | ![Live SIGKILL and Omega checkpoint resume](docs/images/pull-the-plug-recovery.png) |

---

## 6. Hackathon Requirements Checklist

| Requirement | Status | Proof |
|---|---|---|
| **1. Public GitHub repo** started during hackathon + README explaining agents & how to run | ✅ **Ready** | This repository (`Sswastik60/flakeclinic-standalone`), Sections 3–7 |
| **2. SonarQube Cloud link** with Quality Gate **passing** on `main` | ✅ **Passed** | [SonarQube Cloud `main`](https://sonarcloud.io/summary/new_code?id=Sswastik60_flakeclinic-standalone&branch=main) — `0` issues, `0.0%` duplication |
| **3. Autonomous 6+ hour run log** during the hackathon | ✅ **Complete (`6h 0m 3s`)** | [`runs/overnight-2026-12-23/`](runs/overnight-2026-12-23/SUMMARY.md) *(mirrored at [`proof-runs/overnight-2026-12-23/`](proof-runs/overnight-2026-12-23/SUMMARY.md))* — `2026-12-22T19:20:53Z` → `2026-12-23T01:20:56Z`, single PID `9536`, **`176` cycles (`3,520` isolated probes)**, **`0` anomalies**, `0` restarts, max gap `130.71 s`. Companion backup watch also completed **`06:12:07`** (`238` batches, `4,760/4,760` passed). |
| **4. Demo video ≤ 3:00** showing Tirion building it, agents at work & pull-the-plug test | ✅ **Ready (`2:37.7`)** | `1920×1080` `30 fps` final demo covering the 50 ms hook, Tirion build + `git log`, 6-stage pipeline, seeded demo shift, 6h run log, Run A/B honest comparison, SonarQube Cloud `Passed`, and live `SIGKILL` recovery. |
| **5. Feedback form** on Tirion and Omega | ✅ **Drafted** | Grounded notes in Section 8 (submitted manually via the official hackathon form). |
| **Bonus: Morning Report** | ✅ **Ready** | [`MORNING_REPORT.md`](MORNING_REPORT.md) — honest handover covering wins, held misses, quarantined bugs, manual fixes, and crash recovery. |

---

## 7. Quick Start & Commands

**Requirements:** Node.js 24+ (`npm install` once).

```bash
# Run the full test suite (14 tests, including real SIGKILL mid-verify & Omega resume)
npm test

# Run a single isolated cycle with 20 latency verification probes (0–120 ms)
node src/cli.mjs run --hours 0 --proof 20

# Run an autonomous 6-hour overnight shift (120 s interval, 20 proof runs per cycle)
node src/cli.mjs run --dir runs/overnight-2026-12-23 --hours 6 --interval 120000 --proof 20

# Check status of a running or completed shift (positional <runDir>)
node src/cli.mjs status runs/overnight-2026-12-23

# Resume an interrupted shift from its saved Omega checkpoint (positional <runDir>)
node src/cli.mjs resume runs/overnight-2026-12-23

# Demo the stall flag for a manual pull-the-plug test
node src/cli.mjs run --dir runs/plug-demo --hours 0 --proof 4 --stall
```

---

## 8. Tirion & Omega Feedback (What Worked, Broke & Missing)

- **Tirion — What worked:** Native HTML session exports made every build step auditable; `cache-store` diagnosis linked the flake straight to shared state (`session-a.json` / `session-b.json`) without weakening assertions.
- **Tirion — What broke:** One headless session (`17-workflow-tests`) failed on Groq with `tool_use_failed` when tools were disabled; generated drafts for `workflow.mjs`, `shift.mjs`, and `cli.mjs` needed manual wiring/error-handling review (`catch` swallowing lock errors, option key mismatches, checkpoint flush ordering) before passing all 14 tests.
- **Tirion — What's missing:** A unified cross-workspace shift timeline connecting diagnosis, worktree diff, commit hash, and verification results.
- **Omega — What worked:** Atomic `omega-<cycle>.json` checkpoints enabled clean `SIGKILL` recovery in a brand-new PID while skipping already-completed steps (`scout`, `diagnose`, `prepare`).
- **Omega — What's hard / missing:** Proving skipped work required cross-checking raw checkpoints, logs, and PIDs manually; a built-in shareable recovery timeline would make recovery effortless to inspect.

---

## 9. AI Tools Used

In accordance with hackathon rules, here are all AI tools used during the project:

- **Tirion (primary development tool):** Generated the `FlakeClinic-Standalone` core bench, agents, Omega workflow, shift runner, and CLI across 11 linked recorded sessions (`dce6133`, `3bd925d`, `d27edb2`), plus live flaky-test diagnosis and repair on the seeded demo repo.
- **OpenAI Codex / Antigravity:** Assisted with orchestration, local test validation, debugging/refining generated code drafts, SonarQube fix review, README/diagram editing, and FFmpeg/HyperFrames demo video assembly.
- **Microsoft Edge TTS (`en-US-BrianNeural`):** Generated narration audio for the demo video (with `faster-whisper` used strictly for caption sync verification).
- **SonarQube Cloud:** Static code analysis and quality gate enforcement on `main` (not generative AI).

---

*FlakeClinic — built by [Sswastik60](https://github.com/Sswastik60) for the WeMakeDevs Night Shift Hackathon.*
