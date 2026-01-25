# Security Monitor Agent Template

A Build0 workflow template for AI-powered security scanning and analysis. This agent runs on a schedule to scan repositories for security vulnerabilities, analyze findings, and post reports to Slack.

## Project Structure

```
.
├── workflow.json          # Main workflow orchestration (start here)
├── package.json           # Node.js dependencies (pnpm)
├── tsconfig.json          # TypeScript configuration
├── vitest.config.ts       # Test configuration
├── src/
│   ├── schemas.ts         # Zod schemas for structured AI outputs
│   ├── scan.ts            # Scan Engineer script (detects stack, runs tools)
│   ├── analyze.ts         # Security Analyst script (triages findings)
│   ├── slack.ts           # Slack integration (posts reports)
│   ├── pdf.ts             # PDF report generation
│   └── poll-slack.ts      # Poll thread and respond to questions
├── fonts/                 # Custom fonts for PDF generation
│   ├── Geist-Regular.ttf
│   ├── Geist-Bold.ttf
│   ├── JetBrainsMono-Regular.ttf
│   └── JetBrainsMono-Bold.ttf
├── tests/
│   ├── schemas.test.ts    # Schema validation tests
│   ├── slack.test.ts      # Slack block builder tests
│   ├── analyze.test.ts    # Analysis helper tests
│   ├── scan.test.ts       # Scan output contract tests
│   ├── pdf.test.ts        # PDF report generation tests
│   └── poll-slack.test.ts # Slack polling and response tests
└── AGENTS.md              # This file
```

## How It Works

### Workflow Steps

1. **clone-repo** - Clone repository and checkout specified branch
2. **scan-engineer** - Detect stack, install security tools, run scans
3. **security-analyst** - Analyze findings, triage, suggest fixes (report-only)
4. **generate-pdf** - Generate PDF report with findings
5. **post-to-slack** - Post summary and PDF attachment to Slack
6. **poll-wait** - Wait 2 minutes for Slack replies (polling loop start)
7. **poll-slack** - Check for new replies and respond if needed
8. **check-if-timeout-reached** - Exit to wrap-up if 24h timeout, else loop back
9. **wrap-up** - Record analytics metrics

### Flow Diagram

```
clone-repo → scan-engineer → security-analyst → generate-pdf → post-to-slack
                                                                      ↓
                                                              poll-wait (2 min)
                                                                      ↓
                                                                poll-slack
                                                       (check + respond if needed)
                                                                      ↓
                                                      check-if-timeout-reached
                                                                      ↓
                                              ┌───────────────────────┴───────────────────────┐
                                              │                                               │
                                        should_exit?                                   continue polling
                                              │                                               │
                                              ↓                                               ↓
                                           wrap-up                                   poll-wait (loop)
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
- `SlackReactionSchema` - Emoji reaction to add to a message
- `SlackResponseSchema` - Response to Slack thread questions

Counts (critical/high/medium/low, confirmed/false_positive/needs_review) are calculated programmatically from the findings array rather than requiring the LLM to output them.

**SlackResponseSchema fields:**

| Field | Description |
|-------|-------------|
| `should_respond` | Whether a response is warranted (skip for "thanks", emoji-only) |
| `response` | The response text to post (optional, max ~500 chars) |
| `reactions` | Array of reactions to add to messages (optional, use sparingly) |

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
2. Uploads PDF report as thread attachment (if `PDF_PATH` is set)
3. Uses `slackify-markdown` to convert LLM markdown to Slack mrkdwn format
4. Disables link previews for cleaner messages

**Environment variables:**
- `SLACK_BOT_TOKEN` - Slack Bot OAuth token
- `SLACK_CHANNEL` - Channel ID to post to
- `ANALYSIS_OUTPUT` - JSON string of analysis result

The PDF report is automatically picked up from `./security-report.pdf` (generated by `pdf.ts`).

### `src/poll-slack.ts`

Polls the Slack thread for new messages and responds if needed:

1. Calls `auth.test` to get bot's user ID (for filtering own messages)
2. Calls `conversations.replies` to get new messages since last check
3. Filters out bot messages (our own replies) and messages with `bot_id`
4. If new messages exist, calls Claude with `continue: true` to maintain context
5. Posts reply to thread if warranted
6. Optionally adds reactions to messages (used sparingly)
7. Checks if 24 hours have passed since last activity

**Environment variables:**
- `SLACK_BOT_TOKEN` - Slack API token
- `SLACK_CHANNEL` - Channel ID
- `THREAD_TS` - Thread timestamp from initial post
- `PREV_STATE` - JSON with `last_activity_ts`, `start_time`, and accumulated totals
- `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL` - Claude API
- `PROMPT` - Instructions for responding

**Output JSON:**
```json
{
  "should_exit": false,
  "exit_reason": null,
  "responded": true,
  "response_text": "The SQL injection...",
  "last_activity_ts": "1234567890.123456",
  "start_time": "2024-01-01T00:00:00Z",
  "total_cost_usd": 0.0456,
  "total_reactions_added": 2,
  "total_replies_posted": 3
}
```

### `src/pdf.ts`

Generates PDF security reports using `pdfmake`:

1. Creates professional A4 document with header/footer
2. Summary page with severity breakdown table and findings list
3. Each finding on its own page with metadata table (Severity, Triage, Category, Method)
4. Code snippets in bordered boxes
5. Hyperlinked references

**Typography:**
- **Geist** - Body text (with tightened letter spacing)
- **JetBrains Mono** - Code snippets

**Environment variables:**
- `ANALYSIS_OUTPUT` - JSON string of analysis result
- `REPO` - Repository name (e.g., "owner/repo")
- `BRANCH` - Branch name
- `OUTPUT_PATH` - Output file path (default: "./security-report.pdf")

**Usage:**
```bash
ANALYSIS_OUTPUT='{"summary":"...","findings":[...]}' REPO="owner/repo" pnpm pdf
```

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
Found critical RCE vulnerability in Next.js 15.5.3 and missing authentication on all API routes. Update Next.js to 15.5.9 immediately and add authentication middleware.
```

### PDF Attachment

The detailed findings are uploaded as a PDF attachment to the thread, providing:
- Professional formatting with custom typography (Geist + JetBrains Mono)
- One page per finding for easy navigation
- Printable/shareable format for stakeholders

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
| cost | `llm_cost_usd` | gauge | Total LLM cost (scan + analyze + respond) |
| engagement | `slack_replies_posted` | counter | Replies posted to Slack thread |

## Dependencies

| Package | Purpose |
|---------|---------|
| `@anthropic-ai/claude-agent-sdk` | Run Claude agents with shell access |
| `@slack/web-api` | Official Slack Web API client |
| `slackify-markdown` | Convert standard markdown to Slack mrkdwn |
| `pdfmake` | PDF report generation |
| `zod` | Schema validation for structured outputs |

## Testing

Run tests with Vitest:

```bash
pnpm test          # Watch mode
pnpm test:run      # Single run
pnpm test:coverage # With coverage
```

Tests cover:
- **schemas.test.ts** - Zod schema validation for findings and analysis results
- **slack.test.ts** - `createFindingBlocks` and `createSummaryBlocks` output
- **analyze.test.ts** - `toJsonSchema` conversion and `calculateFindingCounts` helper
- **scan.test.ts** - Output schema contract between scan and analyze steps
- **pdf.test.ts** - `generateReport` document structure, counts, and filtering
- **poll-slack.test.ts** - SlackResponseSchema validation, PollResult structure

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
8. **PDF attachment** - Detailed findings as downloadable PDF for easy sharing with stakeholders
9. **Custom typography** - Geist + JetBrains Mono for professional, readable reports
10. **No link previews** - Cleaner Slack messages with `unfurl_links: false`
11. **Slack thread polling** - Stay alive for 24h to answer follow-up questions
12. **2-minute polling interval** - Balance between responsiveness and API usage
13. **Continue context** - Use `continue: true` in Claude SDK to maintain analysis context when responding
14. **Sparse reactions** - Reactions are optional and should be used sparingly (e.g., thumbsup for thanks)
15. **Dynamic bot ID** - Fetch bot user ID via `auth.test` to filter own messages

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

### Slack Thread Polling

The workflow stays alive for 24 hours after posting to answer questions:
- Polls every 2 minutes for new thread replies
- Uses `continue: true` to maintain full analysis context when responding
- Automatically exits after 24 hours of no activity
- If thread is deleted, workflow exits gracefully

To disable polling, remove the steps from `poll-wait` to `loop-back` in workflow.json.
