# PLAN.md

## Architecture
FlakeClinic Standalone is a diagnostic and repair framework for managing flaky tests.
- Core Orchestrator: Manages execution flow and state.
- Inspection Agents: Identify flakiness patterns.
- Review Agents: Validate potential fixes.
- Journal: Durable, append-only log of execution and findings.

## Acceptance Checks
1. [ ] Payment module handles simulated latency correctly (pass/fail based on timing).
2. [ ] Invoice module reports deterministic product math error.

## Safety & Recovery
- All operations are idempotent where possible.
- State is preserved in JSON files to allow recovery from crashes.

## Overnight & Recovery Story
- Daily runs capture state in `journal/YYYY-MM-DD.jsonl`.
- If a run is interrupted, the orchestrator resumes from the last completed checkpoint.
