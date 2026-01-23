import { z } from "zod";

/**
 * Schema for the scan manifest created by the Scan Engineer
 */
export const ScanManifestSchema = z.object({
  detected_stack: z
    .array(z.string())
    .describe("Array of detected technologies (e.g., 'nodejs', 'python', 'go')"),
  tools_run: z
    .array(z.string())
    .describe("Array of security tools that were executed"),
  tools_failed: z
    .array(z.string())
    .describe("Array of tools that failed to install or run"),
  scan_paths: z
    .array(z.string())
    .describe("Directories that were scanned"),
  timestamp: z.string().describe("ISO timestamp of scan completion"),
});

/**
 * Schema for a single security finding
 */
export const FindingSchema = z.object({
  id: z.string().describe("Unique identifier for this finding"),
  source: z.string().describe("Tool that detected this finding (e.g., 'gitleaks', 'semgrep', 'npm-audit', 'manual')"),
  category: z
    .enum([
      "secret",
      "vulnerability",
      "code-quality",
      "dependency",
      "configuration",
      "injection",
      "authentication",
      "authorization",
      "other",
    ])
    .describe("Category of the security issue"),
  severity: z
    .enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"])
    .describe("Severity based on business risk"),
  triage: z
    .enum(["CONFIRMED", "FALSE_POSITIVE", "NEEDS_REVIEW"])
    .describe("Triage status after analysis"),
  title: z.string().describe("Short title describing the issue"),
  description: z.string().describe("Detailed description of the vulnerability"),
  path: z.string().optional().describe("File path where the issue was found"),
  line: z.number().int().positive().optional().describe("Line number in the file"),
  code_snippet: z.string().optional().describe("Relevant code snippet"),
  suggested_fix: z.string().optional().describe("Code snippet showing the fix"),
  references: z
    .array(z.string())
    .optional()
    .describe("Links to relevant security documentation"),
  triage_reason: z
    .string()
    .optional()
    .describe("Explanation for the triage decision"),
});

/**
 * Schema for Scan Engineer output
 */
export const ScanResultSchema = z.object({
  manifest: ScanManifestSchema,
  cost_usd: z.number().describe("LLM cost in USD"),
});

/**
 * Schema for count of findings by severity
 */
export const FindingsCountSchema = z.object({
  critical: z.number().int().min(0).default(0),
  high: z.number().int().min(0).default(0),
  medium: z.number().int().min(0).default(0),
  low: z.number().int().min(0).default(0),
});

/**
 * Schema for Security Analyst output
 */
export const AnalysisResultSchema = z.object({
  summary: z.string().describe("Brief overview of findings"),
  total_findings: FindingsCountSchema.describe("Count by severity"),
  confirmed_count: z.number().int().min(0).describe("Number of confirmed issues"),
  false_positive_count: z.number().int().min(0).describe("Number of false positives"),
  needs_review_count: z.number().int().min(0).describe("Number needing human review"),
  findings: z.array(FindingSchema).describe("Array of detailed findings with fixes"),
  cost_usd: z.number().describe("LLM cost in USD"),
});

/**
 * Schema for Slack message payload
 */
export const SlackMessageSchema = z.object({
  repo: z.string().describe("Repository full name"),
  branch: z.string().describe("Branch that was scanned"),
  summary: z.string().describe("Brief overview"),
  total_findings: FindingsCountSchema,
  confirmed_count: z.number().int().min(0),
  findings: z.array(FindingSchema),
  scan_timestamp: z.string().describe("ISO timestamp of scan"),
});

// Export types inferred from schemas
export type ScanManifest = z.infer<typeof ScanManifestSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type ScanResult = z.infer<typeof ScanResultSchema>;
export type FindingsCount = z.infer<typeof FindingsCountSchema>;
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;
export type SlackMessage = z.infer<typeof SlackMessageSchema>;
