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
   - `requirements.txt`, `pyproject.toml` → Python (pip-audit, bandit)
   - `go.mod` → Go (gosec, govulncheck)
   - `Cargo.toml` → Rust (cargo-audit)
   - `Gemfile` → Ruby (bundler-audit, brakeman)
   - `pom.xml`, `build.gradle` → Java/Kotlin (OWASP)
   - `Dockerfile` → Containers (trivy)
   - `*.tf` → Terraform (checkov)

3. **Saves scan results** to `./reports/` directory (JSON or text format)

4. **Outputs a text summary** describing what was scanned and any issues found

### Phase 2: Security Analyst

The Security Analyst receives the scan summary and:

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

6. **Outputs structured JSON** with summary and findings array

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

- `FindingSchema` - Individual security finding with triage and fix
- `AnalysisResultSchema` - Security Analyst output (summary + findings array)

Counts (critical/high/medium/low, confirmed/false_positive/needs_review) are calculated programmatically from the findings array rather than requiring the LLM to output them.

### `src/scan.ts`

Runs the Scan Engineer:

1. Receives prompt via `PROMPT` env var
2. Runs Claude Agent SDK with shell access (no structured output)
3. Outputs JSON with `summary` (text) and `cost_usd`

### `src/analyze.ts`

Runs the Security Analyst:

1. Receives prompt via `PROMPT` env var
2. Runs Claude Agent SDK with structured output (`AnalysisResultSchema`)
3. Calculates severity/triage counts from findings array
4. Outputs JSON with summary, findings, counts, and cost

### `src/slack.ts`

Posts findings to Slack using `@slack/web-api` SDK:

1. Creates compact summary message with severity breakdown
2. Posts each finding as a separate thread reply
3. Uses `slackify-markdown` to convert LLM markdown to Slack mrkdwn format
4. Disables link previews for cleaner messages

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

### Summary Message

```
🚨 Security Scan Complete — 3 Critical
`owner/repo` on `main`
────────────────────────────────────────
14 findings: 🚨 3 critical · ⚠️ 2 high · 🟡 6 medium · ℹ️ 3 low

✅ 11 confirmed · 👀 1 needs review · ❌ 2 false positives
────────────────────────────────────────
Summary
[LLM-generated summary with markdown formatting]
```

### Finding Messages (Thread Replies)

Each finding is posted as a separate message:

```
🚨 Next.js RCE via React Flight Protocol

CRITICAL · vulnerability · npm-audit · `package.json:15`

The application uses Next.js 15.5.3 which contains a critical
Remote Code Execution vulnerability...

Current:
┌──────────────────────┐
│ "next": "15.5.3"     │
└──────────────────────┘

Suggestion:
┌──────────────────────┐
│ "next": "15.5.9"     │
└──────────────────────┘

📚 1 · 2 · 3 · 4  (numbered reference links)

💭 Triage reason explanation...

Finding 1 of 12
```

## Credentials Required

| Name | Fields | Purpose |
|------|--------|---------|
| `github-app-oauth` | `access_token` | Clone repositories |
| `anthropic-api` | `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL` | Claude API |
| `slack` | `access_token` | Post to Slack (Bot Token) |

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
| cost | `llm_cost_usd` | gauge | Total LLM cost |

## Dependencies

| Package | Purpose |
|---------|---------|
| `@anthropic-ai/claude-agent-sdk` | Run Claude agents with shell access |
| `@slack/web-api` | Official Slack Web API client |
| `slackify-markdown` | Convert standard markdown to Slack mrkdwn |
| `zod` | Schema validation for structured outputs |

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

Add tool instructions to the scan-engineer prompt. Tools can output JSON or plain text - the analyst LLM can read either format:

```markdown
**New Tool** (detection_file):
\`\`\`bash
# Install
command to install
# Run
command to run > ./reports/tool-name.txt || true
\`\`\`
```

### Changing Slack Channel

Update the `channel` param in the `post-to-slack` step, or use a different Slack Bot Token credential.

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
2. **Flexible scan output** - Scan engineer outputs text summary; tools can save JSON or plain text
3. **Simplified schemas** - Only require LLM to output what it can know; counts calculated programmatically
4. **Report-only mode** - No automatic PRs/issues; humans review and decide on fixes
5. **Universal baseline** - Always run gitleaks + semgrep regardless of stack
6. **Graceful degradation** - Tools that fail to install are skipped, scan continues
7. **Conservative triage** - Only mark FALSE_POSITIVE when confident
8. **One message per finding** - Easier to reference, react to, and discuss individual issues
9. **No link previews** - Cleaner Slack messages with `unfurl_links: false`

## Debugging

- Step outputs are logged to workflow execution logs
- Use `console.error()` for debug logs (not captured as output)
- Check `./reports/` directory for raw scan results
- Validate JSON output with `| jq -c .`

## Common Issues

### Tool Installation Failures

If security tools fail to install:
1. Tools are run with `|| true` so failures don't stop the workflow
2. The scan summary will note which tools failed
3. Check workflow logs for installation errors

### Empty Findings

If no findings are reported:
1. Check that scans actually ran (look for files in `./reports/`)
2. Check raw scan output in `./reports/`
3. The analyst may have triaged all findings as FALSE_POSITIVE

### Slack Posting Failures

If Slack messages fail:
1. Verify `slack` credential has valid `access_token`
2. Ensure bot has permissions to post to the channel
3. Check that channel ID/name is correct

### Timeout Issues

If scans timeout:
1. Increase `timeout` value in workflow.json
2. Large repositories may need longer scan times
3. Consider excluding large binary/vendor directories
