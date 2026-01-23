import type { Finding, AnalysisResult } from "./schemas.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";
const ANALYSIS_OUTPUT = process.env.ANALYSIS_OUTPUT!;
const SCAN_OUTPUT = process.env.SCAN_OUTPUT!;

interface SlackBlock {
  type: string;
  text?: {
    type: string;
    text: string;
    emoji?: boolean;
  };
  elements?: Array<{
    type: string;
    text?: string;
    emoji?: boolean;
  }>;
  accessory?: unknown;
}

interface SlackResponse {
  ok: boolean;
  ts?: string;
  error?: string;
}

/**
 * Get severity emoji
 */
function getSeverityEmoji(severity: string): string {
  switch (severity) {
    case "CRITICAL":
      return ":rotating_light:";
    case "HIGH":
      return ":warning:";
    case "MEDIUM":
      return ":large_yellow_circle:";
    case "LOW":
      return ":information_source:";
    default:
      return ":grey_question:";
  }
}

/**
 * Get triage emoji
 */
function getTriageEmoji(triage: string): string {
  switch (triage) {
    case "CONFIRMED":
      return ":white_check_mark:";
    case "FALSE_POSITIVE":
      return ":x:";
    case "NEEDS_REVIEW":
      return ":eyes:";
    default:
      return ":grey_question:";
  }
}

/**
 * Post a message to Slack using the Web API
 */
async function postToSlack(payload: {
  blocks?: SlackBlock[];
  text: string;
  thread_ts?: string;
}): Promise<SlackResponse> {
  const response = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SLACK_BOT_TOKEN}`,
    },
    body: JSON.stringify({
      channel: SLACK_CHANNEL,
      text: payload.text,
      blocks: payload.blocks,
      thread_ts: payload.thread_ts,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to post to Slack: ${response.status} - ${error}`);
  }

  const result: SlackResponse = await response.json();
  if (!result.ok) {
    throw new Error(`Slack API error: ${result.error}`);
  }

  return result;
}

/**
 * Format finding for Slack
 */
function formatFinding(finding: Finding, index: number): string {
  const parts: string[] = [];

  parts.push(`*${index + 1}. ${finding.title}*`);
  parts.push(
    `${getSeverityEmoji(finding.severity)} *Severity:* ${finding.severity} | ${getTriageEmoji(finding.triage)} *Status:* ${finding.triage}`
  );
  parts.push(`*Source:* ${finding.source} | *Category:* ${finding.category}`);

  if (finding.path) {
    const location = finding.line
      ? `${finding.path}:${finding.line}`
      : finding.path;
    parts.push(`*Location:* \`${location}\``);
  }

  parts.push(`\n${finding.description}`);

  if (finding.code_snippet) {
    parts.push(`\n*Vulnerable code:*\n\`\`\`${finding.code_snippet}\`\`\``);
  }

  if (finding.suggested_fix) {
    parts.push(`\n*Suggested fix:*\n\`\`\`${finding.suggested_fix}\`\`\``);
  }

  if (finding.references && finding.references.length > 0) {
    parts.push(`\n*References:* ${finding.references.join(", ")}`);
  }

  if (finding.triage_reason) {
    parts.push(`\n_Triage reason: ${finding.triage_reason}_`);
  }

  return parts.join("\n");
}

/**
 * Create summary blocks for Slack
 */
function createSummaryBlocks(
  analysis: AnalysisResult,
  scanOutput: { tools_run: string[]; timestamp: string }
): SlackBlock[] {
  const {
    total_findings,
    confirmed_count,
    false_positive_count,
    needs_review_count,
    summary,
  } = analysis;

  const hasFindings = confirmed_count > 0 || needs_review_count > 0;
  const headerEmoji =
    total_findings.critical > 0
      ? ":rotating_light:"
      : total_findings.high > 0
        ? ":warning:"
        : hasFindings
          ? ":mag:"
          : ":white_check_mark:";

  const blocks: SlackBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: `${headerEmoji} Security Scan Results`,
        emoji: true,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Repository:* \`${REPO}\`\n*Branch:* \`${BRANCH}\`\n*Scanned:* ${new Date(scanOutput.timestamp).toLocaleString()}`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Summary:* ${summary}`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: [
          "*Findings by Severity:*",
          `:rotating_light: Critical: ${total_findings.critical}`,
          `:warning: High: ${total_findings.high}`,
          `:large_yellow_circle: Medium: ${total_findings.medium}`,
          `:information_source: Low: ${total_findings.low}`,
        ].join("\n"),
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: [
          "*Triage Status:*",
          `:white_check_mark: Confirmed: ${confirmed_count}`,
          `:x: False Positives: ${false_positive_count}`,
          `:eyes: Needs Review: ${needs_review_count}`,
        ].join("\n"),
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `*Tools used:* ${scanOutput.tools_run.join(", ") || "none"}`,
        },
      ],
    },
  ];

  return blocks;
}

async function main() {
  console.error(`Posting security findings to Slack for ${REPO}`);

  // Parse the analysis and scan outputs
  let analysis: AnalysisResult;
  let scanOutput: { tools_run: string[]; timestamp: string };

  try {
    analysis = JSON.parse(ANALYSIS_OUTPUT);
    scanOutput = JSON.parse(SCAN_OUTPUT);
  } catch (error) {
    console.error("Failed to parse outputs:", error);
    process.exit(1);
  }

  // Create summary blocks
  const blocks = createSummaryBlocks(analysis, scanOutput);

  // Determine summary text based on findings
  const totalConfirmedAndReview =
    analysis.confirmed_count + analysis.needs_review_count;
  let summaryText: string;

  if (totalConfirmedAndReview === 0) {
    summaryText = `:white_check_mark: Security scan completed for \`${REPO}\` - No issues found!`;
  } else if (analysis.total_findings.critical > 0) {
    summaryText = `:rotating_light: Security scan for \`${REPO}\` found ${analysis.total_findings.critical} CRITICAL issue(s)!`;
  } else if (analysis.total_findings.high > 0) {
    summaryText = `:warning: Security scan for \`${REPO}\` found ${analysis.total_findings.high} HIGH severity issue(s)`;
  } else {
    summaryText = `:mag: Security scan for \`${REPO}\` found ${totalConfirmedAndReview} issue(s) to review`;
  }

  // Post summary message
  console.error("Posting summary to Slack...");
  let threadTs: string | undefined;

  try {
    const result = await postToSlack({
      blocks,
      text: summaryText,
    });
    threadTs = result.ts;
    console.error("Summary posted successfully");
  } catch (error) {
    console.error("Failed to post summary:", error);
    // Continue to try posting findings even if summary fails
  }

  // Post detailed findings as thread replies (only CONFIRMED and NEEDS_REVIEW)
  const relevantFindings = analysis.findings.filter(
    (f) => f.triage === "CONFIRMED" || f.triage === "NEEDS_REVIEW"
  );

  if (relevantFindings.length > 0 && threadTs) {
    console.error(`Posting ${relevantFindings.length} detailed findings as thread replies...`);

    // Group findings into messages (Slack has message size limits)
    const MAX_FINDINGS_PER_MESSAGE = 3;

    for (let i = 0; i < relevantFindings.length; i += MAX_FINDINGS_PER_MESSAGE) {
      const batch = relevantFindings.slice(i, i + MAX_FINDINGS_PER_MESSAGE);
      const findingsText = batch
        .map((f, idx) => formatFinding(f, i + idx))
        .join("\n\n---\n\n");

      try {
        await postToSlack({
          text: findingsText,
          thread_ts: threadTs,
        });
        console.error(`Posted findings ${i + 1}-${i + batch.length}`);
      } catch (error) {
        console.error(`Failed to post findings batch:`, error);
      }
    }
  }

  // Output success
  console.log(
    JSON.stringify({
      status: "posted",
      repo: REPO,
      branch: BRANCH,
      channel: SLACK_CHANNEL,
      findings_posted: relevantFindings.length,
      thread_ts: threadTs,
      timestamp: new Date().toISOString(),
    })
  );
}

main().catch((error) => {
  console.error("Slack posting failed:", error);
  process.exit(1);
});
