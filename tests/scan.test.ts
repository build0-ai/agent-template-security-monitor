import { describe, it, expect } from "vitest";
import { z } from "zod";

/**
 * These tests document the expected output format of the scan script.
 * The actual scan functionality requires the Claude Agent SDK and can't be
 * easily unit tested, but we can verify the output schema contract.
 */

// Schema for the scan output (what the script outputs to stdout)
const ScanOutputSchema = z.object({
  summary: z.string().describe("Text summary from the scan engineer"),
  cost_usd: z.number().describe("LLM cost in USD"),
});

type ScanOutput = z.infer<typeof ScanOutputSchema>;

describe("Scan Output Schema", () => {
  it("should validate a valid scan output", () => {
    const validOutput: ScanOutput = {
      summary: "Scanned repository for security issues. Found 3 potential vulnerabilities.",
      cost_usd: 0.0234,
    };

    const result = ScanOutputSchema.safeParse(validOutput);
    expect(result.success).toBe(true);
  });

  it("should require summary field", () => {
    const result = ScanOutputSchema.safeParse({
      cost_usd: 0.01,
    });
    expect(result.success).toBe(false);
  });

  it("should require cost_usd field", () => {
    const result = ScanOutputSchema.safeParse({
      summary: "Test summary",
    });
    expect(result.success).toBe(false);
  });

  it("should accept zero cost", () => {
    const result = ScanOutputSchema.safeParse({
      summary: "Test",
      cost_usd: 0,
    });
    expect(result.success).toBe(true);
  });

  it("should parse JSON output correctly", () => {
    const jsonString = JSON.stringify({
      summary: "Security scan completed. Found issues in dependencies.",
      cost_usd: 0.0567,
    });

    const parsed = ScanOutputSchema.safeParse(JSON.parse(jsonString));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.summary).toContain("Security scan completed");
      expect(parsed.data.cost_usd).toBe(0.0567);
    }
  });
});

describe("Scan Integration Contract", () => {
  it("should produce output parseable by the analyze step", () => {
    // The scan output is consumed by the analyze step via PROMPT env var
    // This test documents that contract
    const scanOutput: ScanOutput = {
      summary: `
## Security Scan Results

### Tools Run:
- gitleaks: Found 2 secrets
- semgrep: Found 5 issues
- npm audit: Found 3 vulnerabilities

### Reports Generated:
- ./reports/gitleaks.json
- ./reports/semgrep.json
- ./reports/npm-audit.json

### Summary:
Found 10 total issues across 3 scanning tools.
      `.trim(),
      cost_usd: 0.0123,
    };

    // The analyze step will receive this as part of its prompt
    const analyzePromptFragment = `
Previous scan results:
${scanOutput.summary}
    `.trim();

    expect(analyzePromptFragment).toContain("gitleaks");
    expect(analyzePromptFragment).toContain("semgrep");
    expect(analyzePromptFragment).toContain("npm audit");
  });
});
