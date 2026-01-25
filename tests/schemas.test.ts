import { describe, it, expect } from "vitest";
import { FindingSchema, AnalysisResultSchema, type Finding, type AnalysisResult } from "../src/schemas.js";

describe("FindingSchema", () => {
  const validFinding: Finding = {
    id: "finding-001",
    source: "gitleaks",
    category: "secret",
    severity: "CRITICAL",
    triage: "CONFIRMED",
    title: "Exposed API Key",
    description: "An API key was found hardcoded in the source code.",
  };

  it("should validate a minimal valid finding", () => {
    const result = FindingSchema.safeParse(validFinding);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(validFinding);
    }
  });

  it("should validate a finding with all optional fields", () => {
    const fullFinding: Finding = {
      ...validFinding,
      path: "src/config.ts",
      line: 42,
      code_snippet: 'const API_KEY = "sk-1234567890";',
      suggested_fix: 'const API_KEY = process.env.API_KEY;',
      references: ["https://owasp.org/secrets", "https://cwe.mitre.org/data/definitions/798.html"],
      triage_reason: "The API key is valid and can be used to access the production API.",
    };

    const result = FindingSchema.safeParse(fullFinding);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.path).toBe("src/config.ts");
      expect(result.data.line).toBe(42);
      expect(result.data.references).toHaveLength(2);
    }
  });

  describe("severity validation", () => {
    it.each(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const)("should accept severity %s", (severity) => {
      const result = FindingSchema.safeParse({ ...validFinding, severity });
      expect(result.success).toBe(true);
    });

    it("should reject invalid severity", () => {
      const result = FindingSchema.safeParse({ ...validFinding, severity: "UNKNOWN" });
      expect(result.success).toBe(false);
    });
  });

  describe("triage validation", () => {
    it.each(["CONFIRMED", "FALSE_POSITIVE", "NEEDS_REVIEW"] as const)("should accept triage %s", (triage) => {
      const result = FindingSchema.safeParse({ ...validFinding, triage });
      expect(result.success).toBe(true);
    });

    it("should reject invalid triage", () => {
      const result = FindingSchema.safeParse({ ...validFinding, triage: "UNKNOWN" });
      expect(result.success).toBe(false);
    });
  });

  describe("category validation", () => {
    const validCategories = [
      "secret",
      "vulnerability",
      "code-quality",
      "dependency",
      "configuration",
      "injection",
      "authentication",
      "authorization",
      "other",
    ] as const;

    it.each(validCategories)("should accept category %s", (category) => {
      const result = FindingSchema.safeParse({ ...validFinding, category });
      expect(result.success).toBe(true);
    });

    it("should reject invalid category", () => {
      const result = FindingSchema.safeParse({ ...validFinding, category: "unknown-category" });
      expect(result.success).toBe(false);
    });
  });

  it("should require id field", () => {
    const { id: _id, ...findingWithoutId } = validFinding;
    const result = FindingSchema.safeParse(findingWithoutId);
    expect(result.success).toBe(false);
  });

  it("should require source field", () => {
    const { source: _source, ...findingWithoutSource } = validFinding;
    const result = FindingSchema.safeParse(findingWithoutSource);
    expect(result.success).toBe(false);
  });

  it("should require title field", () => {
    const { title: _title, ...findingWithoutTitle } = validFinding;
    const result = FindingSchema.safeParse(findingWithoutTitle);
    expect(result.success).toBe(false);
  });

  it("should require description field", () => {
    const { description: _desc, ...findingWithoutDesc } = validFinding;
    const result = FindingSchema.safeParse(findingWithoutDesc);
    expect(result.success).toBe(false);
  });

  it("should accept line as positive integer only", () => {
    const result1 = FindingSchema.safeParse({ ...validFinding, line: 1 });
    expect(result1.success).toBe(true);

    const result2 = FindingSchema.safeParse({ ...validFinding, line: 0 });
    expect(result2.success).toBe(false);

    const result3 = FindingSchema.safeParse({ ...validFinding, line: -5 });
    expect(result3.success).toBe(false);

    const result4 = FindingSchema.safeParse({ ...validFinding, line: 1.5 });
    expect(result4.success).toBe(false);
  });
});

describe("AnalysisResultSchema", () => {
  const validAnalysis: AnalysisResult = {
    summary: "Security scan found 2 issues.",
    findings: [
      {
        id: "finding-001",
        source: "gitleaks",
        category: "secret",
        severity: "CRITICAL",
        triage: "CONFIRMED",
        title: "Exposed API Key",
        description: "An API key was found.",
      },
      {
        id: "finding-002",
        source: "npm-audit",
        category: "dependency",
        severity: "HIGH",
        triage: "NEEDS_REVIEW",
        title: "Vulnerable dependency",
        description: "lodash has a known vulnerability.",
      },
    ],
  };

  it("should validate a valid analysis result", () => {
    const result = AnalysisResultSchema.safeParse(validAnalysis);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.summary).toBe("Security scan found 2 issues.");
      expect(result.data.findings).toHaveLength(2);
    }
  });

  it("should accept empty findings array", () => {
    const result = AnalysisResultSchema.safeParse({
      summary: "No issues found.",
      findings: [],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.findings).toHaveLength(0);
    }
  });

  it("should require summary field", () => {
    const result = AnalysisResultSchema.safeParse({
      findings: [],
    });
    expect(result.success).toBe(false);
  });

  it("should require findings field", () => {
    const result = AnalysisResultSchema.safeParse({
      summary: "Test summary",
    });
    expect(result.success).toBe(false);
  });

  it("should reject invalid findings in array", () => {
    const result = AnalysisResultSchema.safeParse({
      summary: "Test",
      findings: [{ invalid: "finding" }],
    });
    expect(result.success).toBe(false);
  });
});
