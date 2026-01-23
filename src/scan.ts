import { query } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { ScanManifestSchema, type ScanManifest } from "./schemas.js";

// Environment variables passed from workflow
const PROMPT = process.env.PROMPT!;
const REPO = process.env.REPO!;
const BRANCH = process.env.BRANCH || "main";

// Convert Zod schema to JSON Schema (draft-07 for SDK compatibility)
function toJsonSchema(zodSchema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(zodSchema, { target: "draft-07" });
}

async function main() {
  console.error(`Starting security scan for ${REPO} on branch ${BRANCH}`);
  console.error(`Prompt length: ${PROMPT?.length ?? "undefined"} chars`);

  let manifest: ScanManifest | null = null;
  let totalCostUsd = 0;

  console.error("Running Claude Agent SDK for security scanning...");

  // Run Claude Agent SDK query with shell access
  for await (const message of query({
    prompt: PROMPT,
    options: {
      allowDangerouslySkipPermissions: true,
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: toJsonSchema(ScanManifestSchema),
      },
    },
  })) {
    console.error(JSON.stringify(message));

    // Capture the final structured output
    if (message.type === "result") {
      // Extract cost metric
      totalCostUsd = message.total_cost_usd;

      if (message.subtype === "success" && message.structured_output) {
        const parsed = ScanManifestSchema.safeParse(message.structured_output);
        if (parsed.success) {
          manifest = parsed.data;
          console.error(`Scan completed:`);
          console.error(`  Detected stack: ${manifest.detected_stack.join(", ") || "none"}`);
          console.error(`  Tools run: ${manifest.tools_run.join(", ")}`);
          console.error(`  Tools failed: ${manifest.tools_failed.join(", ") || "none"}`);
        } else {
          console.error("Failed to parse scan manifest:", parsed.error.issues);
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

  if (!manifest) {
    console.error("No scan manifest generated");
    process.exit(1);
  }

  // Output JSON with scan results for workflow
  console.log(
    JSON.stringify({
      detected_stack: manifest.detected_stack,
      tools_run: manifest.tools_run,
      tools_failed: manifest.tools_failed,
      scan_paths: manifest.scan_paths,
      timestamp: manifest.timestamp,
      cost_usd: totalCostUsd,
    })
  );
}

main().catch((error) => {
  console.error("Scan failed:", error);
  process.exit(1);
});
