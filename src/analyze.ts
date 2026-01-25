import { query } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { AnalysisResultSchema, type AnalysisResult } from "./schemas.js";

// Environment variables passed from workflow
const PROMPT = process.env.PROMPT!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";
const MODEL = process.env.MODEL || "sonnet";

// Convert Zod schema to JSON Schema (draft-07 for SDK compatibility)
export function toJsonSchema(zodSchema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(zodSchema, { target: "draft-07" });
}

/**
 * Calculate finding counts by severity and triage status
 */
export function calculateFindingCounts(findings: AnalysisResult["findings"]) {
  return {
    total_findings: {
      critical: findings.filter((f) => f.severity === "CRITICAL").length,
      high: findings.filter((f) => f.severity === "HIGH").length,
      medium: findings.filter((f) => f.severity === "MEDIUM").length,
      low: findings.filter((f) => f.severity === "LOW").length,
    },
    confirmed_count: findings.filter((f) => f.triage === "CONFIRMED").length,
    false_positive_count: findings.filter((f) => f.triage === "FALSE_POSITIVE").length,
    needs_review_count: findings.filter((f) => f.triage === "NEEDS_REVIEW").length,
  };
}

async function main() {
  console.error(`Starting security analysis for ${REPO} on branch ${BRANCH}`);
  console.error(`Prompt length: ${PROMPT?.length ?? "undefined"} chars`);

  let analysisResult: AnalysisResult | null = null;
  let totalCostUsd = 0;

  console.error("Running Claude Agent SDK for security analysis...");

  // Run Claude Agent SDK query
  for await (const message of query({
    prompt: PROMPT,
    options: {
      model: MODEL,
      allowDangerouslySkipPermissions: true,
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: toJsonSchema(AnalysisResultSchema),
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
          console.error(`  Findings: ${analysisResult.findings.length}`);
        } else {
          console.error("Failed to parse analysis result:", parsed.error.issues);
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

  // Calculate counts from findings
  const counts = calculateFindingCounts(analysisResult.findings);

  // Output JSON with analysis results for workflow
  console.log(
    JSON.stringify({
      summary: analysisResult.summary,
      ...counts,
      findings: analysisResult.findings,
      cost_usd: totalCostUsd,
    })
  );
}

// Only run main when executed directly (not when imported for testing)
if (process.argv[1]?.includes("analyze")) {
  main().catch((error) => {
    console.error("Analysis failed:", error);
    process.exit(1);
  });
}
