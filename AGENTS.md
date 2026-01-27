# Security Monitor Agent

AI-powered security scanning agent that runs on schedule to scan repositories, analyze findings, and post reports to Slack.

## Key Files

- `workflow.json` - Workflow orchestration (start here)
- `src/scan.ts` - Scan Engineer: detects stack, runs security tools
- `src/analyze.ts` - Security Analyst: triages findings, suggests fixes
- `src/slack.ts` - Posts summary and PDF to Slack
- `src/pdf.ts` - Generates PDF security report
- `src/poll-slack.ts` - Monitors thread for 24h, answers questions
- `src/schemas.ts` - Zod schemas for structured AI outputs

## Architecture

Two-phase analysis: Scan Engineer runs tools (gitleaks, semgrep, stack-specific scanners), then Security Analyst triages each finding as CONFIRMED/FALSE_POSITIVE/NEEDS_REVIEW with severity levels and fix suggestions.

## Workflow Steps

1. `clone-repo` → `scan-engineer` → `security-analyst` → `generate-pdf`
2. `check-slack` → `post-to-slack` (if Slack configured)
3. `poll-wait` → `poll-slack` → loop for 24h or until timeout

## Key Patterns

- Universal baseline: always runs gitleaks + semgrep regardless of stack
- Report-only mode: generates fixes but doesn't apply them
- Optional Slack: workflow completes without Slack credential
- Polling loop: stays alive 24h to answer follow-up questions

## Credentials Required

| Name | Purpose | Required |
|------|---------|----------|
| `github-app-oauth` | Clone repositories | Yes |
| `anthropic-api` | Claude API | Yes |
| `slack` | Post reports | No |
