import { query } from "@anthropic-ai/claude-agent-sdk";
import { zodToJsonSchema } from "zod-to-json-schema";
import { AnalysisResultSchema, type AnalysisResult } from "./schemas.js";

// Environment variables passed from workflow
const PROMPT = process.env.PROMPT!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";

async function main() {
  console.error(`Starting security analysis for ${REPO} on branch ${BRANCH}`);
  console.error(`Prompt length: ${PROMPT?.length ?? "undefined"} chars`);

  // Convert Zod schema to JSON Schema for structured output
  const schema = zodToJsonSchema(AnalysisResultSchema, { $refStrategy: "none" });

  let analysisResult: AnalysisResult | null = null;
  let totalCostUsd = 0;

  console.error("Running Claude Agent SDK for security analysis...");

  // Run Claude Agent SDK query with continue: true to preserve context from scan
  for await (const message of query({
    prompt: PROMPT,
    options: {
      continue: true,
      allowDangerouslySkipPermissions: true,
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: schema as Record<string, unknown>,
      },
    },
  })) {
    console.error(JSON.stringify(message));

    // Capture the final structured output
    if (message.type === "result") {
      // Extract cost metric
      totalCostUsd = message.total_cost_usd;

      if (message.subtype === "success" && message.structured_output) {
        const parsed = AnalysisResultSchema.safeParse(message.structured_output);
        if (parsed.success) {
          analysisResult = parsed.data;
          console.error(`Analysis completed:`);
          console.error(`  Summary: ${analysisResult.summary.slice(0, 100)}...`);
          console.error(`  Critical: ${analysisResult.total_findings.critical}`);
          console.error(`  High: ${analysisResult.total_findings.high}`);
          console.error(`  Medium: ${analysisResult.total_findings.medium}`);
          console.error(`  Low: ${analysisResult.total_findings.low}`);
          console.error(`  Confirmed: ${analysisResult.confirmed_count}`);
          console.error(`  False Positives: ${analysisResult.false_positive_count}`);
          console.error(`  Needs Review: ${analysisResult.needs_review_count}`);
        } else {
          console.error("Failed to parse analysis result:", parsed.error.errors);
        }
      } else if (message.subtype === "error_max_structured_output_retries") {
        console.error("Failed to generate valid structured output after retries");
        process.exit(1);
      } else if (message.subtype === "error_during_execution") {
        console.error("Error during execution:", message.errors);
        process.exit(1);
      }
    }
  }

  console.error(`LLM cost: $${totalCostUsd.toFixed(4)}`);

  if (!analysisResult) {
    console.error("No analysis result generated");
    process.exit(1);
  }

  // Output JSON with analysis results for workflow
  console.log(
    JSON.stringify({
      summary: analysisResult.summary,
      total_findings: analysisResult.total_findings,
      confirmed_count: analysisResult.confirmed_count,
      false_positive_count: analysisResult.false_positive_count,
      needs_review_count: analysisResult.needs_review_count,
      findings: analysisResult.findings,
      cost_usd: totalCostUsd,
    })
  );
}

main().catch((error) => {
  console.error("Analysis failed:", error);
  process.exit(1);
});
