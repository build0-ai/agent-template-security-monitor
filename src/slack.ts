import type { Finding, AnalysisResult } from "./schemas.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";
const ANALYSIS_OUTPUT = process.env.ANALYSIS_OUTPUT!;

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
  fields?: Array<{
    type: string;
    text: string;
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
 * Create blocks for a single finding
 */
function createFindingBlocks(finding: Finding, index: number, total: number): SlackBlock[] {
  const blocks: SlackBlock[] = [];

  // Header: severity badge + title
  const severityBadge = finding.severity === "CRITICAL"
    ? ":rotating_light:"
    : finding.severity === "HIGH"
      ? ":warning:"
      : finding.severity === "MEDIUM"
        ? ":large_yellow_circle:"
        : ":information_source:";

  blocks.push({
    type: "section",
    text: {
      type: "mrkdwn",
      text: `${severityBadge} *${finding.title}*`,
    },
  });

  // Metadata line
  const location = finding.path
    ? (finding.line ? `\`${finding.path}:${finding.line}\`` : `\`${finding.path}\``)
    : null;
  const metaParts = [
    `*${finding.severity}*`,
    finding.category,
    finding.source,
    location,
  ].filter(Boolean);

  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: metaParts.join("  ·  ") }],
  });

  // Description
  blocks.push({
    type: "section",
    text: {
      type: "mrkdwn",
      text: finding.description,
    },
  });

  // Code snippet + fix side by side if both exist, otherwise stacked
  if (finding.code_snippet && finding.suggested_fix) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Before:*\n\`\`\`${finding.code_snippet}\`\`\``,
      },
    });
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*After:*\n\`\`\`${finding.suggested_fix}\`\`\``,
      },
    });
  } else if (finding.code_snippet) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Code:*\n\`\`\`${finding.code_snippet}\`\`\``,
      },
    });
  } else if (finding.suggested_fix) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Fix:*\n\`\`\`${finding.suggested_fix}\`\`\``,
      },
    });
  }

  // References
  if (finding.references && finding.references.length > 0) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `📚 ${finding.references.join("  ·  ")}` }],
    });
  }

  // Triage reason (collapsible feel via context)
  if (finding.triage_reason) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `💭 _${finding.triage_reason}_` }],
    });
  }

  // Footer with finding number
  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: `Finding ${index + 1} of ${total}` }],
  });

  return blocks;
}

/**
 * Create summary blocks for Slack
 */
function createSummaryBlocks(
  analysis: AnalysisResult,
  counts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    confirmed: number;
    false_positive: number;
    needs_review: number;
  }
): SlackBlock[] {
  const { summary } = analysis;
  const total = counts.critical + counts.high + counts.medium + counts.low;

  // Determine status badge
  let statusText: string;
  let statusEmoji: string;
  if (counts.critical > 0) {
    statusEmoji = ":rotating_light:";
    statusText = `${counts.critical} Critical`;
  } else if (counts.high > 0) {
    statusEmoji = ":warning:";
    statusText = `${counts.high} High`;
  } else if (total > 0) {
    statusEmoji = ":mag:";
    statusText = `${total} Issues`;
  } else {
    statusEmoji = ":white_check_mark:";
    statusText = "Clean";
  }

  const blocks: SlackBlock[] = [
    // Header with status badge
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${statusEmoji} *Security Scan Complete* — ${statusText}\n\`${REPO}\` on \`${BRANCH}\``,
      },
    },
    { type: "divider" },
    // Severity counts in compact format
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${total} findings:*  :rotating_light: ${counts.critical} critical  ·  :warning: ${counts.high} high  ·  :large_yellow_circle: ${counts.medium} medium  ·  :information_source: ${counts.low} low`,
      },
    },
    // Triage status
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `:white_check_mark: ${counts.confirmed} confirmed  ·  :eyes: ${counts.needs_review} needs review  ·  :x: ${counts.false_positive} false positives`,
        },
      ],
    },
    { type: "divider" },
    // Summary
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Summary*\n${summary}`,
      },
    },
  ];

  return blocks;
}

async function main() {
  console.error(`Posting security findings to Slack for ${REPO}`);

  // Parse the analysis output
  let analysis: AnalysisResult;

  try {
    analysis = JSON.parse(ANALYSIS_OUTPUT);
  } catch (error) {
    console.error("Failed to parse analysis output:", error);
    process.exit(1);
  }

  // Calculate counts from findings
  const findings = analysis.findings;
  const counts = {
    critical: findings.filter((f) => f.severity === "CRITICAL").length,
    high: findings.filter((f) => f.severity === "HIGH").length,
    medium: findings.filter((f) => f.severity === "MEDIUM").length,
    low: findings.filter((f) => f.severity === "LOW").length,
    confirmed: findings.filter((f) => f.triage === "CONFIRMED").length,
    false_positive: findings.filter((f) => f.triage === "FALSE_POSITIVE").length,
    needs_review: findings.filter((f) => f.triage === "NEEDS_REVIEW").length,
  };

  // Create summary blocks
  const blocks = createSummaryBlocks(analysis, counts);

  // Determine summary text based on findings
  const totalConfirmedAndReview = counts.confirmed + counts.needs_review;
  let summaryText: string;

  if (totalConfirmedAndReview === 0) {
    summaryText = `:white_check_mark: Security scan completed for \`${REPO}\` - No issues found!`;
  } else if (counts.critical > 0) {
    summaryText = `:rotating_light: Security scan for \`${REPO}\` found ${counts.critical} CRITICAL issue(s)!`;
  } else if (counts.high > 0) {
    summaryText = `:warning: Security scan for \`${REPO}\` found ${counts.high} HIGH severity issue(s)`;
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
  const relevantFindings = findings.filter(
    (f) => f.triage === "CONFIRMED" || f.triage === "NEEDS_REVIEW"
  );

  if (relevantFindings.length > 0 && threadTs) {
    console.error(`Posting ${relevantFindings.length} detailed findings as thread replies...`);

    // Post one message per finding
    for (let i = 0; i < relevantFindings.length; i++) {
      const finding = relevantFindings[i];
      const blocks = createFindingBlocks(finding, i, relevantFindings.length);

      try {
        await postToSlack({
          blocks,
          text: `${finding.severity}: ${finding.title}`,
          thread_ts: threadTs,
        });
        console.error(`Posted finding ${i + 1}/${relevantFindings.length}`);
      } catch (error) {
        console.error(`Failed to post finding ${i + 1}:`, error);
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
