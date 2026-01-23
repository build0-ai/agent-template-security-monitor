# Security Monitor Agent Template

A Build0 workflow template for AI-powered security scanning and analysis. This agent runs on a schedule to scan repositories for security vulnerabilities, analyze findings, and post reports to Slack.

## Project Structure

```
.
├── workflow.json          # Main workflow orchestration (start here)
├── package.json           # Node.js dependencies (pnpm)
├── tsconfig.json          # TypeScript configuration
├── src/
│   ├── schemas.ts         # Zod schemas for structured AI outputs
│   ├── scan.ts            # Scan Engineer script (detects stack, runs tools)
│   ├── analyze.ts         # Security Analyst script (triages findings)
│   └── slack.ts           # Slack integration (posts reports)
└── AGENTS.md              # This file
```

## How It Works

### Workflow Steps

1. **clone-repo** - Clone repository and checkout specified branch
2. **scan-engineer** - Detect stack, install security tools, run scans
3. **security-analyst** - Analyze findings, triage, suggest fixes (report-only)
4. **post-to-slack** - Post summary and detailed findings to Slack
5. **wrap-up** - Record analytics metrics

### Flow Diagram

```
clone-repo → scan-engineer → security-analyst → post-to-slack → wrap-up
```

## Two-Phase Security Analysis

### Phase 1: Scan Engineer

The Scan Engineer is an AI agent with shell access that:

1. **Always runs universal tools** regardless of detected stack:
   - **Gitleaks** - Secret detection (API keys, tokens, passwords)
   - **Semgrep** - Code pattern analysis with auto-detect rules

2. **Detects technology stack** by checking for:
   - `package.json` → Node.js (npm audit)
   - `requirements.txt`, `pyproject.toml` → Python (pip-audit)
   - `go.mod` → Go (gosec)
   - `Cargo.toml` → Rust (cargo-audit)
   - `Gemfile` → Ruby (bundler-audit)
   - `pom.xml`, `build.gradle` → Java/Kotlin (OWASP)

3. **Creates scan manifest** with:
   - Detected technologies
   - Tools that ran successfully
   - Tools that failed to install/run
   - Scan timestamp

### Phase 2: Security Analyst

The Security Analyst continues the same Claude session (`continue: true`) and:

1. **Loads scan results** from `./reports/` directory

2. **Triages each finding**:
   - `CONFIRMED` - Real security issue
   - `FALSE_POSITIVE` - Not actually an issue (with explanation)
   - `NEEDS_REVIEW` - Requires human verification

3. **Prioritizes by business risk**:
   - `CRITICAL` - Active exploitation possible, data breach risk
   - `HIGH` - Significant vulnerability, specific conditions required
   - `MEDIUM` - Should be fixed, not immediately exploitable
   - `LOW` - Minor issue, best practice violation

4. **Hunts for additional issues** missed by scanners:
   - Auth/authz bypass patterns
   - IDOR vulnerabilities
   - Race conditions
   - Injection patterns (SQL, XSS, SSRF)

5. **Generates fix suggestions** (code snippets) but **does NOT apply them**

## Key Files

### `workflow.json`

The workflow orchestration file. Each step has:

- `id`: Unique identifier for referencing step outputs
- `type`: `command` (shell) or `analytics`
- `command`: Shell command to execute
- `params`: User-configurable values (editable in UI), available via `{{ params.key }}`
- `env`: Environment variables passed to shell (can reference `credentials`)
- `timeout`: Maximum execution time in milliseconds

Template syntax inside `{{ }}` is JavaScript-based:

```javascript
{{ input.repository.full_name }}                   // Scheduled input
{{ steps['step-id'].output }}                      // Previous step output
{{ JSON.parse(steps['step-id'].output).key }}      // Parse JSON output
{{ credentials['name'].field }}                    // Credentials (env only)
{{ params.prompt }}                                // Step params
{{ input.branch || 'main' }}                       // Default values
```

### `src/schemas.ts`

Zod schemas for structured AI outputs:

- `ScanManifestSchema` - Stack detected, tools run, scan metadata
- `FindingSchema` - Individual security finding with triage and fix
- `ScanResultSchema` - Scan Engineer output
- `AnalysisResultSchema` - Security Analyst output

### `src/scan.ts`

Runs the Scan Engineer:

1. Receives prompt via `PROMPT` env var
2. Runs Claude Agent SDK with shell access
3. Outputs scan manifest JSON

### `src/analyze.ts`

Runs the Security Analyst:

1. Receives prompt via `PROMPT` env var
2. Runs Claude Agent SDK with `continue: true` (preserves scan context)
3. Outputs analysis result JSON

### `src/slack.ts`

Posts findings to Slack:

1. Creates summary card with severity counts
2. Posts detailed findings (CONFIRMED + NEEDS_REVIEW only)
3. Always posts, even for clean scans

## Finding Schema

Each security finding includes:

| Field | Description |
|-------|-------------|
| `id` | Unique identifier |
| `source` | Tool that detected it (gitleaks, semgrep, npm-audit, manual) |
| `category` | secret, vulnerability, dependency, injection, authentication, etc. |
| `severity` | CRITICAL, HIGH, MEDIUM, LOW |
| `triage` | CONFIRMED, FALSE_POSITIVE, NEEDS_REVIEW |
| `title` | Short description |
| `description` | Detailed explanation |
| `path` | File path (optional) |
| `line` | Line number (optional) |
| `code_snippet` | Vulnerable code (optional) |
| `suggested_fix` | Fix code snippet (optional) |
| `references` | Security documentation links (optional) |
| `triage_reason` | Explanation for triage decision (optional) |

## Slack Message Format

### Summary Card

- Repository and branch info
- Scan timestamp
- Findings count by severity (Critical/High/Medium/Low)
- Triage status (Confirmed/False Positives/Needs Review)
- Tools used

### Finding Details

Each finding posted includes:
- Title and severity with emoji indicators
- Source tool and category
- File location (path:line)
- Description
- Vulnerable code snippet
- Suggested fix
- References

## Credentials Required

| Name | Fields | Purpose |
|------|--------|---------|
| `github-app-oauth` | `access_token` | Clone repositories |
| `anthropic-api` | `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL` | Claude API |
| `slack-webhook` | `webhook_url` | Post to Slack |

## Input Schema (Scheduled Trigger)

```json
{
  "repository": {
    "full_name": "owner/repo"
  },
  "branch": "main"
}
```

## Analytics Metrics

| Category | Metric | Type | Description |
|----------|--------|------|-------------|
| outcomes | `security_scans_completed` | counter | Scans that completed |
| findings | `critical_findings` | gauge | Critical severity count |
| findings | `high_findings` | gauge | High severity count |
| findings | `medium_findings` | gauge | Medium severity count |
| findings | `low_findings` | gauge | Low severity count |
| findings | `confirmed_findings` | gauge | Confirmed issues |
| findings | `false_positives` | gauge | False positive count |
| findings | `needs_review` | gauge | Needs human review |
| engagement | `tools_run` | gauge | Security tools executed |
| cost | `llm_cost_usd` | gauge | Total LLM cost |

## Customization Guide

### Modifying Prompts

Edit `params.prompt` in workflow.json for each AI step:

```json
{
  "id": "scan-engineer",
  "params": {
    "prompt": "Your custom scan instructions..."
  }
}
```

### Adding Security Tools

Add tool instructions to the scan-engineer prompt:

```markdown
**New Tool** (detection_file):
\`\`\`bash
# Install
command to install
# Run
command to run > ./reports/tool-name.json || true
\`\`\`
```

### Changing Slack Channel

The channel is determined by the webhook URL. Update the `slack-webhook` credential to point to a different channel.

### Adding Finding Categories

Edit `FindingSchema` in `src/schemas.ts`:

```typescript
category: z.enum([
  "secret",
  "vulnerability",
  // Add new categories here
])
```

### Adjusting Timeouts

Each AI step has a 10-minute timeout (600000ms). Adjust in workflow.json:

```json
{
  "id": "scan-engineer",
  "timeout": 900000
}
```

## Design Decisions

1. **Two-phase approach** - Separate scan (tool execution) from analysis (reasoning) for better results
2. **Session continuity** - Analyst uses `continue: true` to preserve full context from scanner
3. **Report-only mode** - No automatic PRs/issues; humans review and decide on fixes
4. **Universal baseline** - Always run gitleaks + semgrep regardless of stack
5. **Graceful degradation** - Tools that fail to install are noted, scan continues
6. **Conservative triage** - Only mark FALSE_POSITIVE when confident
7. **Structured outputs** - JSON schemas ensure consistent, parseable results

## Debugging

- Step outputs are logged to workflow execution logs
- Use `console.error()` for debug logs (not captured as output)
- Check `./reports/` directory for raw scan results
- Check `./reports/final-report.json` for analysis output
- Validate JSON output with `| jq -c .`

## Common Issues

### Tool Installation Failures

If security tools fail to install:
1. Check the `tools_failed` array in scan output
2. Tools are run with `|| true` so failures don't stop the workflow
3. Missing tools are noted in the scan manifest

### Empty Findings

If no findings are reported:
1. Check that scans actually ran (verify `tools_run`)
2. Check raw scan output in `./reports/`
3. The analyst may have triaged all findings as FALSE_POSITIVE

### Slack Posting Failures

If Slack messages fail:
1. Verify `SLACK_WEBHOOK_URL` credential is set
2. Check webhook URL is valid
3. Message size limits may truncate large findings

### Timeout Issues

If scans timeout:
1. Increase `timeout` value in workflow.json
2. Large repositories may need longer scan times
3. Consider excluding large binary/vendor directories
