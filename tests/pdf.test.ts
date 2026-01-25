import { describe, it, expect } from "vitest";
import { generateReport } from "../src/pdf.js";
import type { Finding, AnalysisResult } from "../src/schemas.js";

const createFinding = (overrides: Partial<Finding>): Finding => ({
  id: "test-001",
  source: "test",
  category: "vulnerability",
  severity: "MEDIUM",
  triage: "CONFIRMED",
  title: "Test Finding",
  description: "Test description",
  ...overrides,
});

describe("generateReport", () => {
  const baseAnalysis: AnalysisResult = {
    summary: "Security scan completed with 2 findings.",
    findings: [],
  };

  it("should generate a valid PDF document definition", () => {
    const doc = generateReport(baseAnalysis, "owner/repo", "main");

    expect(doc).toHaveProperty("pageSize", "A4");
    expect(doc).toHaveProperty("pageMargins");
    expect(doc).toHaveProperty("content");
    expect(doc).toHaveProperty("styles");
    expect(doc).toHaveProperty("defaultStyle");
  });

  it("should include repository and branch in content", () => {
    const doc = generateReport(baseAnalysis, "owner/repo", "feature-branch");
    const content = doc.content as Array<{ text?: string }>;

    const repoInfo = content.find((c) => c.text?.includes("owner/repo"));
    expect(repoInfo).toBeDefined();
    expect(repoInfo?.text).toContain("feature-branch");
  });

  it("should include summary in content", () => {
    const analysis: AnalysisResult = {
      summary: "Found critical vulnerabilities in dependencies.",
      findings: [],
    };
    const doc = generateReport(analysis, "repo", "main");
    const content = doc.content as Array<{ text?: string }>;

    const summary = content.find((c) => c.text === "Found critical vulnerabilities in dependencies.");
    expect(summary).toBeDefined();
  });

  describe("severity counts", () => {
    it("should calculate correct severity counts", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({ id: "1", severity: "CRITICAL" }),
          createFinding({ id: "2", severity: "CRITICAL" }),
          createFinding({ id: "3", severity: "HIGH" }),
          createFinding({ id: "4", severity: "MEDIUM" }),
          createFinding({ id: "5", severity: "LOW" }),
          createFinding({ id: "6", severity: "LOW" }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");
      const content = doc.content as Array<{ text?: string; table?: { body: Array<Array<{ text: string }>> } }>;

      // Find the severity table (has 4 columns: Critical, High, Medium, Low)
      const severityTable = content.find(
        (c) => c.table?.body?.[0]?.length === 4 && c.table?.body?.[0]?.[0]?.text === "Critical"
      );
      expect(severityTable).toBeDefined();

      const counts = severityTable?.table?.body[1];
      expect(counts?.[0]?.text).toBe("2"); // Critical
      expect(counts?.[1]?.text).toBe("1"); // High
      expect(counts?.[2]?.text).toBe("1"); // Medium
      expect(counts?.[3]?.text).toBe("2"); // Low
    });

    it("should show total findings count", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({ id: "1", severity: "HIGH" }),
          createFinding({ id: "2", severity: "MEDIUM" }),
          createFinding({ id: "3", severity: "LOW" }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");
      const content = doc.content as Array<{ text?: string }>;

      const totalLabel = content.find((c) => typeof c.text === "string" && c.text.includes("3 Findings"));
      expect(totalLabel).toBeDefined();
    });
  });

  describe("triage filtering", () => {
    it("should only include CONFIRMED and NEEDS_REVIEW findings in details", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({ id: "1", title: "Confirmed Issue", triage: "CONFIRMED" }),
          createFinding({ id: "2", title: "Needs Review Issue", triage: "NEEDS_REVIEW" }),
          createFinding({ id: "3", title: "False Positive", triage: "FALSE_POSITIVE" }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");
      const content = doc.content as Array<{ ol?: Array<{ text: string }> }>;

      // Find the ordered list of findings
      const findingsList = content.find((c) => Array.isArray(c.ol));
      expect(findingsList?.ol).toHaveLength(2);
      expect(findingsList?.ol?.[0]?.text).toBe("Confirmed Issue");
      expect(findingsList?.ol?.[1]?.text).toBe("Needs Review Issue");
    });

    it("should show triage counts in summary", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({ id: "1", triage: "CONFIRMED" }),
          createFinding({ id: "2", triage: "CONFIRMED" }),
          createFinding({ id: "3", triage: "NEEDS_REVIEW" }),
          createFinding({ id: "4", triage: "FALSE_POSITIVE" }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");
      const content = doc.content as Array<{ text?: Array<{ text: string }> | string }>;

      // Find the triage status text
      const triageText = content.find(
        (c) => Array.isArray(c.text) && c.text.some((t) => t.text === "Triage: ")
      );
      expect(triageText).toBeDefined();

      const textArray = triageText?.text as Array<{ text: string }>;
      expect(textArray.some((t) => t.text === "2 confirmed")).toBe(true);
      expect(textArray.some((t) => t.text === "1 needs review")).toBe(true);
      expect(textArray.some((t) => t.text === "1 false positives")).toBe(true);
    });
  });

  describe("finding content", () => {
    it("should include finding title with index", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [createFinding({ title: "SQL Injection Vulnerability", triage: "CONFIRMED" })],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("1. SQL Injection Vulnerability");
    });

    it("should include finding metadata", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({
            severity: "CRITICAL",
            triage: "CONFIRMED",
            category: "injection",
            source: "semgrep",
          }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("CRITICAL");
      expect(contentStr).toContain("CONFIRMED");
      expect(contentStr).toContain("injection");
      expect(contentStr).toContain("semgrep");
    });

    it("should include location when path is provided", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [createFinding({ path: "src/api.ts", line: 42, triage: "CONFIRMED" })],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("src/api.ts:42");
    });

    it("should include path without line when line is not provided", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [createFinding({ path: "src/config.ts", triage: "CONFIRMED" })],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("src/config.ts");
    });

    it("should include code snippet when provided", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({
            code_snippet: 'const password = "hardcoded123";',
            triage: "CONFIRMED",
          }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("Current Code");
      expect(contentStr).toContain("hardcoded123");
    });

    it("should include suggested fix when provided", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({
            suggested_fix: "const password = process.env.PASSWORD;",
            triage: "CONFIRMED",
          }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("Suggested Fix");
      expect(contentStr).toContain("process.env.PASSWORD");
    });

    it("should include references when provided", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({
            references: ["https://owasp.org/sql-injection", "https://cwe.mitre.org/89"],
            triage: "CONFIRMED",
          }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("References");
      expect(contentStr).toContain("https://owasp.org/sql-injection");
      expect(contentStr).toContain("https://cwe.mitre.org/89");
    });

    it("should include triage reason when provided", () => {
      const analysis: AnalysisResult = {
        summary: "Test",
        findings: [
          createFinding({
            triage_reason: "This is a real vulnerability that can be exploited.",
            triage: "CONFIRMED",
          }),
        ],
      };
      const doc = generateReport(analysis, "repo", "main");

      const contentStr = JSON.stringify(doc.content);
      expect(contentStr).toContain("This is a real vulnerability");
    });
  });

  describe("styles", () => {
    it("should define required styles", () => {
      const doc = generateReport(baseAnalysis, "repo", "main");

      expect(doc.styles).toHaveProperty("title");
      expect(doc.styles).toHaveProperty("subtitle");
      expect(doc.styles).toHaveProperty("sectionTitle");
      expect(doc.styles).toHaveProperty("findingTitle");
      expect(doc.styles).toHaveProperty("body");
      expect(doc.styles).toHaveProperty("code");
      expect(doc.styles).toHaveProperty("link");
    });

    it("should use Geist as default font", () => {
      const doc = generateReport(baseAnalysis, "repo", "main");

      expect(doc.defaultStyle).toHaveProperty("font", "Geist");
    });

    it("should use JetBrainsMono for code", () => {
      const doc = generateReport(baseAnalysis, "repo", "main");

      expect(doc.styles.code).toHaveProperty("font", "JetBrainsMono");
    });
  });

  describe("page layout", () => {
    it("should use A4 page size", () => {
      const doc = generateReport(baseAnalysis, "repo", "main");
      expect(doc.pageSize).toBe("A4");
    });

    it("should have header and footer", () => {
      const doc = generateReport(baseAnalysis, "repo", "main");

      expect(doc.header).toBeDefined();
      expect(doc.footer).toBeDefined();
    });

    it("should have page margins", () => {
      const doc = generateReport(baseAnalysis, "repo", "main");

      expect(doc.pageMargins).toEqual([40, 60, 40, 60]);
    });
  });
});
