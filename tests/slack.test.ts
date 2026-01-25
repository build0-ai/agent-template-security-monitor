import { describe, it, expect } from "vitest";
import { createFindingBlocks, createSummaryBlocks } from "../src/slack.js";
import type { Finding, AnalysisResult } from "../src/schemas.js";
import type { KnownBlock, SectionBlock, ContextBlock } from "@slack/web-api";

describe("createFindingBlocks", () => {
  const baseFinding: Finding = {
    id: "finding-001",
    source: "gitleaks",
    category: "secret",
    severity: "CRITICAL",
    triage: "CONFIRMED",
    title: "Exposed API Key",
    description: "An API key was found hardcoded in the source code.",
  };

  it("should create blocks for a minimal finding", () => {
    const blocks = createFindingBlocks(baseFinding, 0, 1);

    expect(blocks.length).toBeGreaterThan(0);

    // Check header has severity emoji and title
    const headerBlock = blocks[0] as SectionBlock;
    expect(headerBlock.type).toBe("section");
    expect(headerBlock.text?.text).toContain(":rotating_light:");
    expect(headerBlock.text?.text).toContain("Exposed API Key");
  });

  describe("severity badges", () => {
    it("should use rotating_light for CRITICAL", () => {
      const blocks = createFindingBlocks({ ...baseFinding, severity: "CRITICAL" }, 0, 1);
      const headerBlock = blocks[0] as SectionBlock;
      expect(headerBlock.text?.text).toContain(":rotating_light:");
    });

    it("should use warning for HIGH", () => {
      const blocks = createFindingBlocks({ ...baseFinding, severity: "HIGH" }, 0, 1);
      const headerBlock = blocks[0] as SectionBlock;
      expect(headerBlock.text?.text).toContain(":warning:");
    });

    it("should use large_yellow_circle for MEDIUM", () => {
      const blocks = createFindingBlocks({ ...baseFinding, severity: "MEDIUM" }, 0, 1);
      const headerBlock = blocks[0] as SectionBlock;
      expect(headerBlock.text?.text).toContain(":large_yellow_circle:");
    });

    it("should use information_source for LOW", () => {
      const blocks = createFindingBlocks({ ...baseFinding, severity: "LOW" }, 0, 1);
      const headerBlock = blocks[0] as SectionBlock;
      expect(headerBlock.text?.text).toContain(":information_source:");
    });
  });

  it("should include file path and line when provided", () => {
    const finding: Finding = {
      ...baseFinding,
      path: "src/config.ts",
      line: 42,
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    // Find context block with metadata
    const contextBlock = blocks.find(
      (b): b is ContextBlock => b.type === "context" && JSON.stringify(b).includes("src/config.ts")
    );
    expect(contextBlock).toBeDefined();

    const contextText = (contextBlock?.elements?.[0] as { text: string })?.text;
    expect(contextText).toContain("`src/config.ts:42`");
  });

  it("should include file path without line when line is not provided", () => {
    const finding: Finding = {
      ...baseFinding,
      path: "src/config.ts",
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    const contextBlock = blocks.find(
      (b): b is ContextBlock => b.type === "context" && JSON.stringify(b).includes("src/config.ts")
    );
    const contextText = (contextBlock?.elements?.[0] as { text: string })?.text;
    expect(contextText).toContain("`src/config.ts`");
    expect(contextText).not.toContain(":");
  });

  it("should include code snippet when provided", () => {
    const finding: Finding = {
      ...baseFinding,
      code_snippet: 'const API_KEY = "secret123";',
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    const codeBlock = blocks.find(
      (b): b is SectionBlock => b.type === "section" && (b.text?.text?.includes("*Code:*") ?? false)
    );
    expect(codeBlock).toBeDefined();
    expect(codeBlock?.text?.text).toContain("secret123");
  });

  it("should include suggested fix when provided", () => {
    const finding: Finding = {
      ...baseFinding,
      suggested_fix: "const API_KEY = process.env.API_KEY;",
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    const fixBlock = blocks.find(
      (b): b is SectionBlock => b.type === "section" && (b.text?.text?.includes("*Suggestion:*") ?? false)
    );
    expect(fixBlock).toBeDefined();
    expect(fixBlock?.text?.text).toContain("process.env.API_KEY");
  });

  it("should show both current and suggestion when both are provided", () => {
    const finding: Finding = {
      ...baseFinding,
      code_snippet: 'const API_KEY = "secret123";',
      suggested_fix: "const API_KEY = process.env.API_KEY;",
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    const currentBlock = blocks.find(
      (b): b is SectionBlock => b.type === "section" && (b.text?.text?.includes("*Current:*") ?? false)
    );
    const suggestionBlock = blocks.find(
      (b): b is SectionBlock => b.type === "section" && (b.text?.text?.includes("*Suggestion:*") ?? false)
    );

    expect(currentBlock).toBeDefined();
    expect(suggestionBlock).toBeDefined();
  });

  it("should include references as numbered links", () => {
    const finding: Finding = {
      ...baseFinding,
      references: ["https://owasp.org/secrets", "https://cwe.mitre.org/798"],
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    const refBlock = blocks.find(
      (b): b is ContextBlock => b.type === "context" && JSON.stringify(b).includes("📚")
    );
    expect(refBlock).toBeDefined();

    const refText = (refBlock?.elements?.[0] as { text: string })?.text;
    expect(refText).toContain("<https://owasp.org/secrets|1>");
    expect(refText).toContain("<https://cwe.mitre.org/798|2>");
  });

  it("should include triage reason when provided", () => {
    const finding: Finding = {
      ...baseFinding,
      triage_reason: "The API key grants access to production systems.",
    };
    const blocks = createFindingBlocks(finding, 0, 1);

    const reasonBlock = blocks.find(
      (b): b is ContextBlock => b.type === "context" && JSON.stringify(b).includes("💭")
    );
    expect(reasonBlock).toBeDefined();

    const reasonText = (reasonBlock?.elements?.[0] as { text: string })?.text;
    expect(reasonText).toContain("grants access to production");
  });

  it("should include finding number in footer", () => {
    const blocks = createFindingBlocks(baseFinding, 2, 10);

    const footerBlock = blocks[blocks.length - 1] as ContextBlock;
    expect(footerBlock.type).toBe("context");

    const footerText = (footerBlock.elements?.[0] as { text: string })?.text;
    expect(footerText).toBe("Finding 3 of 10");
  });
});

describe("createSummaryBlocks", () => {
  const baseAnalysis: AnalysisResult = {
    summary: "Security scan completed successfully.",
    findings: [],
  };

  const baseCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    confirmed: 0,
    false_positive: 0,
    needs_review: 0,
  };

  it("should create blocks for clean scan", () => {
    const blocks = createSummaryBlocks(baseAnalysis, baseCounts, "owner/repo", "main");

    expect(blocks.length).toBeGreaterThan(0);

    const headerBlock = blocks[0] as SectionBlock;
    expect(headerBlock.text?.text).toContain(":white_check_mark:");
    expect(headerBlock.text?.text).toContain("Clean");
    expect(headerBlock.text?.text).toContain("`owner/repo`");
    expect(headerBlock.text?.text).toContain("`main`");
  });

  it("should show critical badge when critical findings exist", () => {
    const counts = { ...baseCounts, critical: 3 };
    const blocks = createSummaryBlocks(baseAnalysis, counts, "owner/repo", "main");

    const headerBlock = blocks[0] as SectionBlock;
    expect(headerBlock.text?.text).toContain(":rotating_light:");
    expect(headerBlock.text?.text).toContain("3 Critical");
  });

  it("should show high badge when high findings exist but no critical", () => {
    const counts = { ...baseCounts, high: 5 };
    const blocks = createSummaryBlocks(baseAnalysis, counts, "owner/repo", "main");

    const headerBlock = blocks[0] as SectionBlock;
    expect(headerBlock.text?.text).toContain(":warning:");
    expect(headerBlock.text?.text).toContain("5 High");
  });

  it("should show issues count when only medium/low findings exist", () => {
    const counts = { ...baseCounts, medium: 3, low: 2 };
    const blocks = createSummaryBlocks(baseAnalysis, counts, "owner/repo", "main");

    const headerBlock = blocks[0] as SectionBlock;
    expect(headerBlock.text?.text).toContain(":mag:");
    expect(headerBlock.text?.text).toContain("5 Issues");
  });

  it("should prioritize critical over high in status", () => {
    const counts = { ...baseCounts, critical: 1, high: 10 };
    const blocks = createSummaryBlocks(baseAnalysis, counts, "owner/repo", "main");

    const headerBlock = blocks[0] as SectionBlock;
    expect(headerBlock.text?.text).toContain(":rotating_light:");
    expect(headerBlock.text?.text).toContain("1 Critical");
  });

  it("should include findings breakdown", () => {
    const counts = { ...baseCounts, critical: 1, high: 2, medium: 3, low: 4 };
    const blocks = createSummaryBlocks(baseAnalysis, counts, "owner/repo", "main");

    const findingsBlock = blocks.find(
      (b): b is SectionBlock => b.type === "section" && (b.text?.text?.includes("findings:") ?? false)
    );
    expect(findingsBlock).toBeDefined();
    expect(findingsBlock?.text?.text).toContain("10 findings:");
    expect(findingsBlock?.text?.text).toContain("1 critical");
    expect(findingsBlock?.text?.text).toContain("2 high");
    expect(findingsBlock?.text?.text).toContain("3 medium");
    expect(findingsBlock?.text?.text).toContain("4 low");
  });

  it("should include triage breakdown", () => {
    const counts = { ...baseCounts, confirmed: 5, needs_review: 3, false_positive: 2 };
    const blocks = createSummaryBlocks(baseAnalysis, counts, "owner/repo", "main");

    const triageBlock = blocks.find(
      (b): b is ContextBlock => b.type === "context" && JSON.stringify(b).includes("confirmed")
    );
    expect(triageBlock).toBeDefined();

    const triageText = (triageBlock?.elements?.[0] as { text: string })?.text;
    expect(triageText).toContain("5 confirmed");
    expect(triageText).toContain("3 needs review");
    expect(triageText).toContain("2 false positives");
  });

  it("should include summary text", () => {
    const analysis: AnalysisResult = {
      summary: "Found several security issues that need attention.",
      findings: [],
    };
    const blocks = createSummaryBlocks(analysis, baseCounts, "owner/repo", "main");

    const summaryBlock = blocks.find(
      (b): b is SectionBlock => b.type === "section" && (b.text?.text?.includes("*Summary*") ?? false)
    );
    expect(summaryBlock).toBeDefined();
    expect(summaryBlock?.text?.text).toContain("security issues");
  });

  it("should have dividers for visual separation", () => {
    const blocks = createSummaryBlocks(baseAnalysis, baseCounts, "owner/repo", "main");

    const dividers = blocks.filter((b) => b.type === "divider");
    expect(dividers.length).toBeGreaterThan(0);
  });
});
