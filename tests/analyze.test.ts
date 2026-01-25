import { describe, it, expect } from "vitest";
import { z } from "zod";
import { toJsonSchema, calculateFindingCounts } from "../src/analyze.js";
import { AnalysisResultSchema, FindingSchema, type Finding } from "../src/schemas.js";

describe("toJsonSchema", () => {
  it("should convert a simple Zod schema to JSON Schema", () => {
    const simpleSchema = z.object({
      name: z.string(),
      age: z.number(),
    });

    const jsonSchema = toJsonSchema(simpleSchema);

    expect(jsonSchema).toHaveProperty("type", "object");
    expect(jsonSchema).toHaveProperty("properties");
    expect((jsonSchema as { properties: Record<string, unknown> }).properties).toHaveProperty("name");
    expect((jsonSchema as { properties: Record<string, unknown> }).properties).toHaveProperty("age");
  });

  it("should convert FindingSchema to valid JSON Schema", () => {
    const jsonSchema = toJsonSchema(FindingSchema);

    expect(jsonSchema).toHaveProperty("type", "object");
    expect(jsonSchema).toHaveProperty("properties");
    expect(jsonSchema).toHaveProperty("required");

    const props = (jsonSchema as { properties: Record<string, unknown> }).properties;
    expect(props).toHaveProperty("id");
    expect(props).toHaveProperty("severity");
    expect(props).toHaveProperty("triage");
  });

  it("should convert AnalysisResultSchema to valid JSON Schema", () => {
    const jsonSchema = toJsonSchema(AnalysisResultSchema);

    expect(jsonSchema).toHaveProperty("type", "object");
    expect(jsonSchema).toHaveProperty("properties");

    const props = (jsonSchema as { properties: Record<string, unknown> }).properties;
    expect(props).toHaveProperty("summary");
    expect(props).toHaveProperty("findings");
  });

  it("should include enum values for severity", () => {
    const jsonSchema = toJsonSchema(FindingSchema);
    const props = (jsonSchema as { properties: Record<string, { enum?: string[] }> }).properties;

    expect(props.severity).toHaveProperty("enum");
    expect(props.severity.enum).toContain("CRITICAL");
    expect(props.severity.enum).toContain("HIGH");
    expect(props.severity.enum).toContain("MEDIUM");
    expect(props.severity.enum).toContain("LOW");
  });

  it("should mark optional fields correctly", () => {
    const jsonSchema = toJsonSchema(FindingSchema);
    const required = (jsonSchema as { required?: string[] }).required || [];

    // Required fields
    expect(required).toContain("id");
    expect(required).toContain("source");
    expect(required).toContain("category");
    expect(required).toContain("severity");
    expect(required).toContain("triage");
    expect(required).toContain("title");
    expect(required).toContain("description");

    // Optional fields should not be in required
    expect(required).not.toContain("path");
    expect(required).not.toContain("line");
    expect(required).not.toContain("code_snippet");
    expect(required).not.toContain("suggested_fix");
    expect(required).not.toContain("references");
    expect(required).not.toContain("triage_reason");
  });
});

describe("calculateFindingCounts", () => {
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

  it("should return zeros for empty findings array", () => {
    const counts = calculateFindingCounts([]);

    expect(counts.total_findings).toEqual({
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    });
    expect(counts.confirmed_count).toBe(0);
    expect(counts.false_positive_count).toBe(0);
    expect(counts.needs_review_count).toBe(0);
  });

  it("should count findings by severity", () => {
    const findings: Finding[] = [
      createFinding({ id: "1", severity: "CRITICAL" }),
      createFinding({ id: "2", severity: "CRITICAL" }),
      createFinding({ id: "3", severity: "HIGH" }),
      createFinding({ id: "4", severity: "MEDIUM" }),
      createFinding({ id: "5", severity: "MEDIUM" }),
      createFinding({ id: "6", severity: "MEDIUM" }),
      createFinding({ id: "7", severity: "LOW" }),
    ];

    const counts = calculateFindingCounts(findings);

    expect(counts.total_findings).toEqual({
      critical: 2,
      high: 1,
      medium: 3,
      low: 1,
    });
  });

  it("should count findings by triage status", () => {
    const findings: Finding[] = [
      createFinding({ id: "1", triage: "CONFIRMED" }),
      createFinding({ id: "2", triage: "CONFIRMED" }),
      createFinding({ id: "3", triage: "CONFIRMED" }),
      createFinding({ id: "4", triage: "FALSE_POSITIVE" }),
      createFinding({ id: "5", triage: "FALSE_POSITIVE" }),
      createFinding({ id: "6", triage: "NEEDS_REVIEW" }),
    ];

    const counts = calculateFindingCounts(findings);

    expect(counts.confirmed_count).toBe(3);
    expect(counts.false_positive_count).toBe(2);
    expect(counts.needs_review_count).toBe(1);
  });

  it("should handle mixed severity and triage", () => {
    const findings: Finding[] = [
      createFinding({ id: "1", severity: "CRITICAL", triage: "CONFIRMED" }),
      createFinding({ id: "2", severity: "HIGH", triage: "NEEDS_REVIEW" }),
      createFinding({ id: "3", severity: "MEDIUM", triage: "FALSE_POSITIVE" }),
      createFinding({ id: "4", severity: "LOW", triage: "CONFIRMED" }),
    ];

    const counts = calculateFindingCounts(findings);

    expect(counts.total_findings).toEqual({
      critical: 1,
      high: 1,
      medium: 1,
      low: 1,
    });
    expect(counts.confirmed_count).toBe(2);
    expect(counts.false_positive_count).toBe(1);
    expect(counts.needs_review_count).toBe(1);
  });

  it("should handle single finding", () => {
    const findings: Finding[] = [createFinding({ severity: "CRITICAL", triage: "CONFIRMED" })];

    const counts = calculateFindingCounts(findings);

    expect(counts.total_findings.critical).toBe(1);
    expect(counts.total_findings.high).toBe(0);
    expect(counts.confirmed_count).toBe(1);
    expect(counts.false_positive_count).toBe(0);
    expect(counts.needs_review_count).toBe(0);
  });

  it("should handle all findings of same severity", () => {
    const findings: Finding[] = [
      createFinding({ id: "1", severity: "HIGH" }),
      createFinding({ id: "2", severity: "HIGH" }),
      createFinding({ id: "3", severity: "HIGH" }),
    ];

    const counts = calculateFindingCounts(findings);

    expect(counts.total_findings).toEqual({
      critical: 0,
      high: 3,
      medium: 0,
      low: 0,
    });
  });
});
