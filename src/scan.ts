import { query } from "@anthropic-ai/claude-agent-sdk";
import { writeFileSync, mkdirSync } from "fs";
import { join } from "path";

// Environment variables passed from workflow
const PROMPT = process.env.PROMPT!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";
const MODEL = process.env.MODEL || "sonnet";

async function main() {
  const reportsDir = "./reports";
  mkdirSync(reportsDir, { recursive: true });

  console.error(`Starting security scan for ${REPO} on branch ${BRANCH}`);
  console.error(`Prompt length: ${PROMPT?.length ?? "undefined"} chars`);

  let summary = "";
  let totalCostUsd = 0;

  console.error("Running Claude Agent SDK for security scanning...");

  for await (const message of query({
    prompt: PROMPT,
    options: {
      model: MODEL,
      allowDangerouslySkipPermissions: true,
      permissionMode: "bypassPermissions",
    },
  })) {
    console.error(JSON.stringify(message));

    if (message.type === "result") {
      totalCostUsd = message.total_cost_usd;

      if (message.subtype === "success") {
        summary = message.result;
        console.error("Scan completed successfully");
      } else if (message.subtype === "error_during_execution") {
        console.error("Error during execution:", message.errors);
        process.exit(1);
      }
    }
  }

  console.error(`LLM cost: $${totalCostUsd.toFixed(4)}`);

  if (!summary) {
    console.error("No scan summary generated");
    process.exit(1);
  }

  // Write summary to file for the security analyst to read
  const summaryPath = join(reportsDir, "SUMMARY.md");
  writeFileSync(summaryPath, summary, "utf-8");
  console.error(`Summary written to ${summaryPath}`);

  // Output JSON with summary for next step
  console.log(
    JSON.stringify({
      summary,
      cost_usd: totalCostUsd,
    })
  );
}

// Only run main when executed directly (not when imported for testing)
if (process.argv[1]?.includes("scan")) {
  main().catch((error) => {
    console.error("Scan failed:", error);
    process.exit(1);
  });
}
