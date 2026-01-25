import { WebClient } from "@slack/web-api";
import type { KnownBlock } from "@slack/web-api";
import { readFileSync, existsSync } from "node:fs";
import { slackifyMarkdown } from "slackify-markdown";
import type { Finding, AnalysisResult } from "./schemas.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";
const ANALYSIS_OUTPUT = process.env.ANALYSIS_OUTPUT!;
const PDF_PATH = "./security-report.pdf";

const slack = new WebClient(SLACK_BOT_TOKEN);

/**
 * Create blocks for a single finding
 */
export function createFindingBlocks(finding: Finding, index: number, total: number): KnownBlock[] {
  const blocks: KnownBlock[] = [];

  // Header: severity badge + title
  const severityBadge =
    finding.severity === "CRITICAL"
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
    ? finding.line
      ? `\`${finding.path}:${finding.line}\``
      : `\`${finding.path}\``
    : null;
  const metaParts = [`*${finding.severity}*`, finding.category, finding.source, location].filter(
    Boolean
  );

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

  // Code snippet + fix
  if (finding.code_snippet && finding.suggested_fix) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Current:*\n\`\`\`${finding.code_snippet}\`\`\``,
      },
    });
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Suggestion:*\n\`\`\`${finding.suggested_fix}\`\`\``,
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
        text: `*Suggestion:*\n\`\`\`${finding.suggested_fix}\`\`\``,
      },
    });
  }

  // References as numbered links
  if (finding.references && finding.references.length > 0) {
    const links = finding.references.map((url, i) => `<${url}|${i + 1}>`).join("  ·  ");
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `📚 ${links}` }],
    });
  }

  // Triage reason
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
export function createSummaryBlocks(
  analysis: AnalysisResult,
  counts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    confirmed: number;
    false_positive: number;
    needs_review: number;
  },
  repo: string = REPO,
  branch: string = BRANCH
): KnownBlock[] {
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

  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${statusEmoji} *Security Scan Complete* — ${statusText}\n\`${repo}\` on \`${branch}\``,
      },
    },
    { type: "divider" },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${total} findings:*  :rotating_light: ${counts.critical} critical  ·  :warning: ${counts.high} high  ·  :large_yellow_circle: ${counts.medium} medium  ·  :information_source: ${counts.low} low`,
      },
    },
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
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Summary*\n\n${slackifyMarkdown(summary)}`,
      },
    },
  ];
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

  // Determine summary text for notification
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
  let channelId: string | undefined;

  try {
    const result = await slack.chat.postMessage({
      channel: SLACK_CHANNEL,
      text: summaryText,
      blocks: createSummaryBlocks(analysis, counts),
      unfurl_links: false,
      unfurl_media: false,
    });
    threadTs = result.ts;
    channelId = result.channel; // Use resolved channel ID for file uploads
    console.error("Summary posted successfully");
  } catch (error) {
    console.error("Failed to post summary:", error);
  }

  // Upload PDF report as attachment
  const relevantFindings = findings.filter(
    (f) => f.triage === "CONFIRMED" || f.triage === "NEEDS_REVIEW"
  );

  if (existsSync(PDF_PATH) && threadTs && channelId) {
    console.error(`Uploading PDF report: ${PDF_PATH}`);

    try {
      const pdfBuffer = readFileSync(PDF_PATH);
      console.error(`PDF size: ${pdfBuffer.length} bytes`);
      const filename = `security-report-${REPO.replace("/", "-")}-${new Date().toISOString().split("T")[0]}.pdf`;

      // Use files.uploadV2 with resolved channel ID (not channel name)
      const result = await slack.filesUploadV2({
        file: pdfBuffer,
        filename,
        title: `Security Report - ${REPO}`,
        initial_comment: `📎 Full security report (${relevantFindings.length} findings)`,
        channel_id: channelId,
        thread_ts: threadTs,
      });

      console.error("PDF upload result:", JSON.stringify(result, null, 2));
      console.error("PDF uploaded successfully");
    } catch (error) {
      console.error("Failed to upload PDF:", error);
    }
  } else {
    if (!existsSync(PDF_PATH)) console.error(`PDF not found at ${PDF_PATH}, skipping upload`);
    if (!threadTs) console.error("threadTs not set, skipping PDF upload");
    if (!channelId) console.error("channelId not resolved, skipping PDF upload");
  }

  // Output success - use channelId (resolved from API) not SLACK_CHANNEL (input)
  console.log(
    JSON.stringify({
      status: "posted",
      repo: REPO,
      branch: BRANCH,
      channelId: channelId || SLACK_CHANNEL,
      findings_count: relevantFindings.length,
      pdf_attached: existsSync(PDF_PATH),
      thread_ts: threadTs,
      timestamp: new Date().toISOString(),
    })
  );
}

// Only run main when executed directly (not when imported for testing)
if (process.argv[1]?.includes("slack")) {
  main().catch((error) => {
    console.error("Slack posting failed:", error);
    process.exit(1);
  });
}
