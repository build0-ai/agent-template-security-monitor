import { z } from "zod";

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
 * Schema for Security Analyst output
 */
export const AnalysisResultSchema = z.object({
  findings: z.array(FindingSchema).describe("Array of detailed findings with fixes"),
  summary: z.string().describe("2-3 sentence executive summary. State the most critical issue and recommended immediate action. No bullet points, no headers, no detailed breakdowns."),
});

// Export types inferred from schemas
export type Finding = z.infer<typeof FindingSchema>;
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;
