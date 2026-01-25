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
  path: z.string().nullable().optional().describe("File path where the issue was found"),
  line: z.number().int().positive().nullable().optional().describe("Line number in the file"),
  code_snippet: z.string().nullable().optional().describe("Relevant code snippet"),
  suggested_fix: z.string().nullable().optional().describe("Code snippet showing the fix"),
  references: z
    .array(z.string())
    .nullable()
    .optional()
    .describe("Links to relevant security documentation"),
  triage_reason: z
    .string()
    .nullable()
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

/**
 * Schema for a reaction to add to a Slack message
 */
export const SlackReactionSchema = z.object({
  message_ts: z.string().describe("The timestamp of the message to react to"),
  reaction: z.string().describe("The emoji name without colons (e.g., 'thumbsup', 'eyes', 'white_check_mark')"),
});

/**
 * Schema for Slack thread response
 */
export const SlackResponseSchema = z.object({
  should_respond: z.boolean().describe("Whether a response is warranted. Skip for acknowledgments like 'thanks', emoji-only messages, or simple confirmations."),
  response: z.string().optional().describe("The response text to post to the thread. Keep under 500 characters for Slack readability."),
  reactions: z.array(SlackReactionSchema).optional().describe("Optional reactions to add to messages. Use sparingly - only when appropriate (e.g., acknowledge a thank you with thumbsup)."),
});

// Export types inferred from schemas
export type Finding = z.infer<typeof FindingSchema>;
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;
export type SlackReaction = z.infer<typeof SlackReactionSchema>;
export type SlackResponse = z.infer<typeof SlackResponseSchema>;
