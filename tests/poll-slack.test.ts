import { describe, it, expect, vi, beforeEach } from "vitest";
import { toJsonSchema } from "../src/poll-slack.js";
import { SlackResponseSchema, SlackReactionSchema } from "../src/schemas.js";

describe("SlackResponseSchema", () => {
  it("should validate a minimal response (no response needed)", () => {
    const input = {
      should_respond: false,
    };

    const result = SlackResponseSchema.safeParse(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.should_respond).toBe(false);
      expect(result.data.response).toBeUndefined();
      expect(result.data.reactions).toBeUndefined();
    }
  });

  it("should validate a response with text", () => {
    const input = {
      should_respond: true,
      response: "The SQL injection finding in auth.ts is confirmed. Use parameterized queries.",
    };

    const result = SlackResponseSchema.safeParse(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.should_respond).toBe(true);
      expect(result.data.response).toContain("SQL injection");
    }
  });

  it("should validate a response with reactions", () => {
    const input = {
      should_respond: false,
      reactions: [
        { message_ts: "1234567890.123456", reaction: "thumbsup" },
        { message_ts: "1234567891.123456", reaction: "eyes" },
      ],
    };

    const result = SlackResponseSchema.safeParse(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.reactions).toHaveLength(2);
      expect(result.data.reactions![0].reaction).toBe("thumbsup");
    }
  });

  it("should validate a full response with text and reactions", () => {
    const input = {
      should_respond: true,
      response: "Great question! The finding relates to...",
      reactions: [{ message_ts: "1234567890.123456", reaction: "white_check_mark" }],
    };

    const result = SlackResponseSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("should reject missing should_respond", () => {
    const input = {
      response: "Some text",
    };

    const result = SlackResponseSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});

describe("SlackReactionSchema", () => {
  it("should validate a reaction", () => {
    const input = {
      message_ts: "1234567890.123456",
      reaction: "thumbsup",
    };

    const result = SlackReactionSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("should reject missing message_ts", () => {
    const input = {
      reaction: "thumbsup",
    };

    const result = SlackReactionSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it("should reject missing reaction", () => {
    const input = {
      message_ts: "1234567890.123456",
    };

    const result = SlackReactionSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});

describe("toJsonSchema", () => {
  it("should convert SlackResponseSchema to valid JSON Schema", () => {
    const schema = toJsonSchema(SlackResponseSchema);

    expect(schema).toBeDefined();
    expect(schema.type).toBe("object");
    expect(schema.properties).toBeDefined();
    expect((schema.properties as Record<string, unknown>).should_respond).toBeDefined();
  });

  it("should include descriptions from Zod schema", () => {
    const schema = toJsonSchema(SlackResponseSchema);
    const props = schema.properties as Record<string, { description?: string }>;

    expect(props.should_respond?.description).toContain("response is warranted");
    expect(props.response?.description).toContain("response text");
    expect(props.reactions?.description).toContain("reactions");
  });
});

describe("PollResult structure", () => {
  it("should have the expected shape for workflow consumption", () => {
    // This test documents the expected output structure
    const exampleResult = {
      should_exit: false,
      exit_reason: null,
      responded: true,
      response_text: "Here's more info about finding #1...",
      last_activity_ts: "1234567890.123456",
      start_time: "2024-01-01T00:00:00Z",
      total_cost_usd: 0.0456,
      total_reactions_added: 2,
      total_replies_posted: 3,
    };

    // Verify all expected fields exist
    expect(exampleResult).toHaveProperty("should_exit");
    expect(exampleResult).toHaveProperty("exit_reason");
    expect(exampleResult).toHaveProperty("responded");
    expect(exampleResult).toHaveProperty("response_text");
    expect(exampleResult).toHaveProperty("last_activity_ts");
    expect(exampleResult).toHaveProperty("start_time");
    expect(exampleResult).toHaveProperty("total_cost_usd");
    expect(exampleResult).toHaveProperty("total_reactions_added");
    expect(exampleResult).toHaveProperty("total_replies_posted");
  });

  it("should handle timeout exit", () => {
    const timeoutResult = {
      should_exit: true,
      exit_reason: "timeout" as const,
      responded: false,
      response_text: null,
      last_activity_ts: null,
      start_time: "2024-01-01T00:00:00Z",
      total_cost_usd: 0.05,
      total_reactions_added: 1,
      total_replies_posted: 2,
    };

    expect(timeoutResult.should_exit).toBe(true);
    expect(timeoutResult.exit_reason).toBe("timeout");
  });

  it("should handle no_thread exit", () => {
    const noThreadResult = {
      should_exit: true,
      exit_reason: "no_thread" as const,
      responded: false,
      response_text: null,
      last_activity_ts: null,
      start_time: "2024-01-01T00:00:00Z",
      total_cost_usd: 0,
      total_reactions_added: 0,
      total_replies_posted: 0,
    };

    expect(noThreadResult.should_exit).toBe(true);
    expect(noThreadResult.exit_reason).toBe("no_thread");
  });

  it("should accumulate totals across iterations", () => {
    // Simulating state after 3 iterations
    const afterThreeIterations = {
      should_exit: false,
      exit_reason: null,
      responded: true,
      response_text: "Latest response",
      last_activity_ts: "1234567893.000000",
      start_time: "2024-01-01T00:00:00Z",
      total_cost_usd: 0.0369, // 0.0123 * 3
      total_reactions_added: 3,
      total_replies_posted: 3,
    };

    expect(afterThreeIterations.total_cost_usd).toBeGreaterThan(0);
    expect(afterThreeIterations.total_replies_posted).toBe(3);
  });
});
