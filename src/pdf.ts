import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const require = createRequire(import.meta.url);
const pdfmake = require("pdfmake");
import type { Finding, AnalysisResult } from "./schemas.js";

// Load custom fonts
const __dirname = dirname(fileURLToPath(import.meta.url));
const fontsDir = join(__dirname, "..", "fonts");

pdfmake.virtualfs.storage["fonts/Geist-Regular.ttf"] = readFileSync(join(fontsDir, "Geist-Regular.ttf"));
pdfmake.virtualfs.storage["fonts/Geist-Bold.ttf"] = readFileSync(join(fontsDir, "Geist-Bold.ttf"));
pdfmake.virtualfs.storage["fonts/JetBrainsMono-Regular.ttf"] = readFileSync(join(fontsDir, "JetBrainsMono-Regular.ttf"));
pdfmake.virtualfs.storage["fonts/JetBrainsMono-Bold.ttf"] = readFileSync(join(fontsDir, "JetBrainsMono-Bold.ttf"));

pdfmake.fonts = {
  Geist: {
    normal: "fonts/Geist-Regular.ttf",
    bold: "fonts/Geist-Bold.ttf",
    italics: "fonts/Geist-Regular.ttf", // fallback
    bolditalics: "fonts/Geist-Bold.ttf", // fallback
  },
  JetBrainsMono: {
    normal: "fonts/JetBrainsMono-Regular.ttf",
    bold: "fonts/JetBrainsMono-Bold.ttf",
    italics: "fonts/JetBrainsMono-Regular.ttf", // fallback
    bolditalics: "fonts/JetBrainsMono-Bold.ttf", // fallback
  },
};

// Environment variables
const REPO = process.env.REPO || "unknown/repo";
const BRANCH = process.env.BRANCH || "main";
const ANALYSIS_OUTPUT = process.env.ANALYSIS_OUTPUT!;
const OUTPUT_PATH = process.env.OUTPUT_PATH || "./security-report.pdf";

// S3 configuration (optional - if not set, PDF is saved locally only)
const S3_ENDPOINT = process.env.S3_ENDPOINT;
const S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID;
const S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY;
const S3_BUCKET = process.env.S3_BUCKET;
const S3_REGION = process.env.S3_REGION || "auto";

// Severity colors
const severityColors: Record<string, string> = {
  CRITICAL: "#dc2626",
  HIGH: "#ea580c",
  MEDIUM: "#ca8a04",
  LOW: "#2563eb",
};

// Triage colors
const triageColors: Record<string, string> = {
  CONFIRMED: "#dc2626",
  NEEDS_REVIEW: "#ca8a04",
  FALSE_POSITIVE: "#6b7280",
};

function createCodeBlock(code: string) {
  return {
    table: {
      widths: ["*"],
      body: [[{ text: code, style: "code" }]],
    },
    layout: {
      fillColor: () => "#f3f4f6",
      hLineColor: () => "#e5e7eb",
      vLineColor: () => "#e5e7eb",
      paddingLeft: () => 8,
      paddingRight: () => 8,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
  };
}

function createFindingContent(finding: Finding, index: number) {
  const content: object[] = [];

  // Page break before each finding
  content.push({ text: "", pageBreak: "before" });

  // Finding header
  content.push({
    text: `${index + 1}. ${finding.title}`,
    style: "findingTitle",
    margin: [0, 0, 0, 12],
  });

  // Metadata table (2 columns)
  content.push({
    table: {
      widths: [80, "*"],
      body: [
        [
          { text: "Severity", style: "metaLabel" },
          { text: finding.severity, bold: true, color: severityColors[finding.severity] },
        ],
        [
          { text: "Triage", style: "metaLabel" },
          { text: finding.triage, bold: true, color: triageColors[finding.triage] },
        ],
        [
          { text: "Category", style: "metaLabel" },
          { text: finding.category, style: "metaValue" },
        ],
        [
          { text: "Method", style: "metaLabel" },
          { text: finding.source, style: "metaValue" },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => 0,
      paddingRight: () => 8,
      paddingTop: () => 3,
      paddingBottom: () => 3,
    },
    margin: [0, 0, 0, 16],
  });

  // Location
  if (finding.path) {
    const location = finding.line ? `${finding.path}:${finding.line}` : finding.path;
    content.push({
      text: [{ text: "Location: ", bold: true, color: "#374151" }, { text: location, color: "#6b7280" }],
      fontSize: 10,
      margin: [0, 0, 0, 10],
    });
  }

  // Description
  content.push({
    text: finding.description,
    style: "body",
    margin: [0, 0, 0, 16],
  });

  // Code snippet
  if (finding.code_snippet) {
    content.push({
      text: "Current Code",
      style: "label",
      margin: [0, 0, 0, 6],
    });
    content.push({
      ...createCodeBlock(finding.code_snippet),
      margin: [0, 0, 0, 16],
    });
  }

  // Suggested fix
  if (finding.suggested_fix) {
    content.push({
      text: "Suggested Fix",
      style: "label",
      margin: [0, 0, 0, 6],
    });
    content.push({
      ...createCodeBlock(finding.suggested_fix),
      margin: [0, 0, 0, 16],
    });
  }

  // References
  if (finding.references && finding.references.length > 0) {
    content.push({
      text: "References",
      style: "label",
      margin: [0, 0, 0, 6],
    });
    content.push({
      ul: finding.references.map((ref) => ({ text: ref, link: ref, style: "link" })),
      margin: [0, 0, 0, 16],
    });
  }

  // Triage reason
  if (finding.triage_reason) {
    content.push({
      table: {
        widths: ["*"],
        body: [[
          {
            text: [
              { text: "Triage: ", bold: true },
              { text: finding.triage_reason },
            ],
            fontSize: 10,
            color: "#4b5563",
          },
        ]],
      },
      layout: {
        fillColor: () => "#fafafa",
        hLineColor: () => "#e5e7eb",
        vLineColor: () => "#e5e7eb",
        paddingLeft: () => 10,
        paddingRight: () => 10,
        paddingTop: () => 8,
        paddingBottom: () => 8,
      },
      margin: [0, 4, 0, 0],
    });
  }

  return { stack: content, margin: [0, 0, 0, 10] };
}

export function generateReport(analysis: AnalysisResult, repo = REPO, branch = BRANCH) {
  const findings = analysis.findings;

  // Calculate counts
  const counts = {
    critical: findings.filter((f) => f.severity === "CRITICAL").length,
    high: findings.filter((f) => f.severity === "HIGH").length,
    medium: findings.filter((f) => f.severity === "MEDIUM").length,
    low: findings.filter((f) => f.severity === "LOW").length,
    confirmed: findings.filter((f) => f.triage === "CONFIRMED").length,
    false_positive: findings.filter((f) => f.triage === "FALSE_POSITIVE").length,
    needs_review: findings.filter((f) => f.triage === "NEEDS_REVIEW").length,
  };
  const total = counts.critical + counts.high + counts.medium + counts.low;

  // Summary table data
  const summaryTable = [
    [
      { text: "Critical", style: "tableHeader", fillColor: severityColors.CRITICAL, color: "white" },
      { text: "High", style: "tableHeader", fillColor: severityColors.HIGH, color: "white" },
      { text: "Medium", style: "tableHeader", fillColor: severityColors.MEDIUM, color: "white" },
      { text: "Low", style: "tableHeader", fillColor: severityColors.LOW, color: "white" },
    ],
    [
      { text: counts.critical.toString(), style: "tableCell", alignment: "center" },
      { text: counts.high.toString(), style: "tableCell", alignment: "center" },
      { text: counts.medium.toString(), style: "tableCell", alignment: "center" },
      { text: counts.low.toString(), style: "tableCell", alignment: "center" },
    ],
  ];

  // Filter to only confirmed and needs_review
  const relevantFindings = findings.filter(
    (f) => f.triage === "CONFIRMED" || f.triage === "NEEDS_REVIEW"
  );

  return {
    pageSize: "A4",
    pageMargins: [40, 60, 40, 60],

    header: {
      text: "Security Scan Report",
      style: "header",
      margin: [40, 20, 40, 0],
    },

    footer: (currentPage: number, pageCount: number) => ({
      text: `Page ${currentPage} of ${pageCount}`,
      alignment: "center",
      style: "small",
      margin: [0, 20, 0, 0],
    }),

    content: [
      // Title
      {
        text: "Security Scan Report",
        style: "title",
        margin: [0, 0, 0, 5],
      },
      // Repository info
      {
        text: `${repo} · ${branch}`,
        style: "subtitle",
        margin: [0, 0, 0, 5],
      },
      // Date
      {
        text: `Generated: ${new Date().toLocaleString()}`,
        style: "small",
        margin: [0, 0, 0, 20],
      },

      // Summary section
      {
        text: "Summary",
        style: "sectionTitle",
        margin: [0, 0, 0, 10],
      },
      {
        text: analysis.summary,
        style: "body",
        margin: [0, 0, 0, 15],
      },

      // Findings by severity table
      {
        text: `${total} Findings by Severity`,
        style: "label",
        margin: [0, 10, 0, 5],
      },
      {
        table: {
          headerRows: 1,
          widths: ["*", "*", "*", "*"],
          body: summaryTable,
        },
        layout: "lightHorizontalLines",
        margin: [0, 0, 0, 15],
      },

      // Triage status
      {
        text: [
          { text: "Triage: ", bold: true },
          { text: `${counts.confirmed} confirmed`, color: triageColors.CONFIRMED },
          " · ",
          { text: `${counts.needs_review} needs review`, color: triageColors.NEEDS_REVIEW },
          " · ",
          { text: `${counts.false_positive} false positives`, color: triageColors.FALSE_POSITIVE },
        ],
        style: "body",
        margin: [0, 0, 0, 25],
      },

      // Findings list
      {
        text: "Findings",
        style: "label",
        margin: [0, 0, 0, 8],
      },
      {
        ol: relevantFindings.map((f) => ({
          text: f.title,
          style: "body",
          margin: [0, 2, 0, 2],
        })),
        margin: [0, 0, 0, 0],
      },

      // Individual findings (each on new page)
      ...relevantFindings.map((finding, index) => createFindingContent(finding, index)),
    ],

    styles: {
      title: {
        fontSize: 24,
        bold: true,
        color: "#111827",
      },
      subtitle: {
        fontSize: 14,
        color: "#6b7280",
      },
      header: {
        fontSize: 10,
        color: "#9ca3af",
      },
      sectionTitle: {
        fontSize: 18,
        bold: true,
        color: "#111827",
      },
      findingTitle: {
        fontSize: 14,
        bold: true,
        color: "#111827",
      },
      body: {
        fontSize: 11,
        color: "#374151",
        lineHeight: 1.4,
      },
      small: {
        fontSize: 9,
        color: "#6b7280",
      },
      label: {
        fontSize: 11,
        bold: true,
        color: "#374151",
      },
      metadata: {
        fontSize: 10,
        color: "#6b7280",
      },
      metaLabel: {
        fontSize: 10,
        color: "#6b7280",
      },
      metaValue: {
        fontSize: 10,
        color: "#374151",
      },
      code: {
        fontSize: 9,
        font: "JetBrainsMono",
        background: "#f3f4f6",
        color: "#1f2937",
        preserveLeadingSpaces: true,
      },
      link: {
        fontSize: 10,
        color: "#2563eb",
        decoration: "underline",
      },
      tableHeader: {
        fontSize: 10,
        bold: true,
        alignment: "center",
      },
      tableCell: {
        fontSize: 14,
        bold: true,
      },
    },

    defaultStyle: {
      font: "Geist",
      characterSpacing: -0.3,
    },
  };
}

async function uploadToS3(buffer: Buffer, key: string): Promise<string> {
  const s3Client = new S3Client({
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    credentials: {
      accessKeyId: S3_ACCESS_KEY_ID!,
      secretAccessKey: S3_SECRET_ACCESS_KEY!,
    },
  });

  await s3Client.send(
    new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: "application/pdf",
    })
  );

  // Return the S3 URL
  return `${S3_ENDPOINT}/${S3_BUCKET}/${key}`;
}

async function main() {
  console.error(`Generating PDF report for ${REPO}`);

  // Parse the analysis output
  let analysis: AnalysisResult;

  try {
    analysis = JSON.parse(ANALYSIS_OUTPUT);
  } catch (error) {
    console.error("Failed to parse analysis output:", error);
    process.exit(1);
  }

  const docDefinition = generateReport(analysis);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDoc = pdfmake.createPdf(docDefinition as any);

  // Generate PDF to buffer
  const pdfBuffer = await new Promise<Buffer>((resolve) => {
    pdfDoc.getBuffer((buffer: Buffer) => resolve(buffer));
  });

  // Write to local file
  await pdfDoc.write(OUTPUT_PATH);
  console.error(`PDF generated: ${OUTPUT_PATH}`);

  // Upload to S3 if configured
  let s3Url: string | undefined;
  if (S3_ENDPOINT && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY && S3_BUCKET) {
    try {
      const repoSlug = REPO.replace(/\//g, "-");
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const s3Key = `security-reports/${repoSlug}/${timestamp}.pdf`;

      s3Url = await uploadToS3(pdfBuffer, s3Key);
      console.error(`PDF uploaded to S3: ${s3Url}`);
    } catch (error) {
      console.error("Failed to upload PDF to S3:", error);
      // Continue without S3 - local file is still available
    }
  }

  // Output result
  console.log(
    JSON.stringify({
      status: "generated",
      path: OUTPUT_PATH,
      s3_url: s3Url,
      findings_count: analysis.findings.length,
      timestamp: new Date().toISOString(),
    })
  );
}

// Only run main when executed directly
if (process.argv[1]?.includes("pdf")) {
  main().catch((error) => {
    console.error("PDF generation failed:", error);
    process.exit(1);
  });
}
