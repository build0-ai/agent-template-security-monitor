import { query } from "@anthropic-ai/claude-agent-sdk";
import { WebClient } from "@slack/web-api";
import { slackifyMarkdown } from "slackify-markdown";
import { z } from "zod";
import { SlackResponseSchema, type SlackResponse } from "./schemas.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const THREAD_TS = process.env.THREAD_TS!;
const PREV_STATE = process.env.PREV_STATE || "{}";
const PROMPT = process.env.PROMPT!;
const MODEL = process.env.MODEL || "sonnet";

// 24 hours in milliseconds
const TIMEOUT_MS = 24 * 60 * 60 * 1000;

export interface SlackMessage {
  user: string;
  text: string;
  ts: string;
}

export interface PollResult {
  // Core state (persists across iterations)
  start_time: string;
  last_activity_ts: string | null;
  // Accumulated totals
  total_cost_usd: number;
  total_reactions_added: number;
  total_replies_posted: number;
  // Per-iteration results
  should_exit: boolean;
  exit_reason: "timeout" | "no_thread" | null;
  responded: boolean;
  response_text: string | null;
}

// Convert Zod schema to JSON Schema (draft-07 for SDK compatibility)
export function toJsonSchema(zodSchema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(zodSchema, { target: "draft-07" });
}

/**
 * Parse a Slack timestamp (e.g., "1234567890.123456") to a Date
 */
function parseSlackTs(ts: string): Date {
  const [seconds] = ts.split(".");
  return new Date(parseInt(seconds, 10) * 1000);
}

/**
 * Check for new messages in a Slack thread and respond if needed
 */
export async function pollSlack(
  slack: WebClient,
  channel: string,
  threadTs: string,
  prevState: Partial<PollResult>,
  prompt: string
): Promise<PollResult> {
  const now = new Date();
  const startTime = prevState.start_time || now.toISOString();
  let lastActivityTs: string | null = prevState.last_activity_ts ?? null;

  // Initialize accumulated totals from previous state
  let totalCostUsd = prevState.total_cost_usd ?? 0;
  let totalReactionsAdded = prevState.total_reactions_added ?? 0;
  let totalRepliesPosted = prevState.total_replies_posted ?? 0;

  // Check if 24 hours have passed since last activity (or start if no activity)
  const lastActivityTime = lastActivityTs
    ? parseSlackTs(lastActivityTs)
    : new Date(startTime);
  const timeSinceActivity = now.getTime() - lastActivityTime.getTime();

  if (timeSinceActivity >= TIMEOUT_MS) {
    console.error("24 hour timeout reached, exiting");
    return {
      should_exit: true,
      exit_reason: "timeout",
      responded: false,
      response_text: null,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_reactions_added: totalReactionsAdded,
      total_replies_posted: totalRepliesPosted,
    };
  }

  // Get bot's user ID to filter out own messages
  let botUserId: string | undefined;
  try {
    const authResult = await slack.auth.test();
    botUserId = authResult.user_id;
    console.error(`Bot user ID: ${botUserId}`);
  } catch (error) {
    console.error("Failed to get bot user ID:", error);
  }

  // Fetch thread replies
  console.error(`Fetching replies with oldest: ${lastActivityTs || "0"}`);
  let newMessages: SlackMessage[] = [];
  try {
    const result = await slack.conversations.replies({
      channel,
      ts: threadTs,
      oldest: lastActivityTs || "0",
      inclusive: false,
    });

    if (!result.messages || result.messages.length === 0) {
      console.error("No messages found in thread");
    } else {
      newMessages = result.messages
        .filter((msg) => {
          if (msg.ts === threadTs) return false;
          if (botUserId && msg.user === botUserId) return false;
          if (msg.bot_id) return false;
          return true;
        })
        .map((msg) => ({
          user: msg.user || "unknown",
          text: msg.text || "",
          ts: msg.ts || "",
        }));

      console.error(`Found ${newMessages.length} new user messages`);
    }
  } catch (error: unknown) {
    const slackError = error as { data?: { error?: string } };
    if (slackError.data?.error === "thread_not_found") {
      console.error("Thread not found, exiting");
      return {
        should_exit: true,
        exit_reason: "no_thread",
        responded: false,
        response_text: null,
        last_activity_ts: lastActivityTs,
        start_time: startTime,
        total_cost_usd: totalCostUsd,
        total_reactions_added: totalReactionsAdded,
        total_replies_posted: totalRepliesPosted,
      };
    }
    console.error("Failed to fetch thread replies:", error);
  }

  // Update last activity timestamp to newest user message
  if (newMessages.length > 0) {
    lastActivityTs = newMessages[newMessages.length - 1].ts;
  }

  // If no new messages, return early
  if (newMessages.length === 0) {
    return {
      should_exit: false,
      exit_reason: null,
      responded: false,
      response_text: null,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_reactions_added: totalReactionsAdded,
      total_replies_posted: totalRepliesPosted,
    };
  }

  // Build prompt with new messages
  const fullPrompt = `${prompt}\n\n## New Messages\n${JSON.stringify(newMessages)}`;

  // Call Claude to generate response
  const schema = toJsonSchema(SlackResponseSchema);
  let response: SlackResponse | null = null;
  let iterationCostUsd = 0;

  console.error("Running Claude Agent SDK to formulate response...");

  for await (const message of query({
    prompt: fullPrompt,
    options: {
      model: MODEL,
      allowDangerouslySkipPermissions: true,
      continue: true,
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: schema as Record<string, unknown>,
      },
    },
  })) {
    console.error(JSON.stringify(message));

    if (message.type === "result") {
      iterationCostUsd = message.total_cost_usd;

      if (message.subtype === "success" && message.structured_output) {
        const parsed = SlackResponseSchema.safeParse(message.structured_output);
        if (parsed.success) {
          response = parsed.data;
          console.error(`Response generated:`);
          console.error(`  Should respond: ${response.should_respond}`);
          console.error(`  Response length: ${response.response?.length || 0}`);
          console.error(`  Reactions: ${response.reactions?.length || 0}`);
        } else {
          console.error("Failed to parse response:", parsed.error.issues);
        }
      } else if (message.subtype === "error_max_structured_output_retries") {
        console.error("Failed to generate valid structured output after retries");
      } else if (message.subtype === "error_during_execution") {
        console.error("Error during execution:", message.errors);
      }
    }
  }

  // Add this iteration's cost to the running total
  totalCostUsd += iterationCostUsd;
  console.error(`LLM cost this iteration: $${iterationCostUsd.toFixed(4)} (total: $${totalCostUsd.toFixed(4)})`);

  if (!response) {
    return {
      should_exit: false,
      exit_reason: null,
      responded: false,
      response_text: null,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_reactions_added: totalReactionsAdded,
      total_replies_posted: totalRepliesPosted,
    };
  }

  // Post response if needed
  let didRespond = false;
  if (response.should_respond && response.response) {
    console.error("Posting response to thread...");
    try {
      const postResult = await slack.chat.postMessage({
        channel,
        thread_ts: threadTs,
        text: slackifyMarkdown(response.response),
        unfurl_links: false,
        unfurl_media: false,
      });
      // Update lastActivityTs to our response's timestamp so we don't see earlier messages again
      if (postResult.ts) {
        lastActivityTs = postResult.ts;
      }
      didRespond = true;
      totalRepliesPosted++;
      console.error(`Response posted successfully (total replies: ${totalRepliesPosted})`);
    } catch (error) {
      console.error("Failed to post response:", error);
    }
  }

  // Add reactions if any
  if (response.reactions && response.reactions.length > 0) {
    console.error(`Adding ${response.reactions.length} reactions...`);
    for (const reaction of response.reactions) {
      try {
        await slack.reactions.add({
          channel,
          timestamp: reaction.message_ts,
          name: reaction.reaction,
        });
        console.error(`Added reaction :${reaction.reaction}: to ${reaction.message_ts}`);
        totalReactionsAdded++;
      } catch (error) {
        console.error(`Failed to add reaction:`, error);
      }
    }
  }

  return {
    should_exit: false,
    exit_reason: null,
    responded: didRespond,
    response_text: response.response || null,
    last_activity_ts: lastActivityTs,
    start_time: startTime,
    total_cost_usd: totalCostUsd,
    total_reactions_added: totalReactionsAdded,
    total_replies_posted: totalRepliesPosted,
  };
}

async function main() {
  console.error(`Polling Slack thread ${THREAD_TS} in ${SLACK_CHANNEL}`);

  const slack = new WebClient(SLACK_BOT_TOKEN);

  let prevState: Partial<PollResult>;
  try {
    prevState = JSON.parse(PREV_STATE);
  } catch {
    prevState = {};
  }

  const result = await pollSlack(slack, SLACK_CHANNEL, THREAD_TS, prevState, PROMPT);

  console.log(JSON.stringify(result));
}

// Only run main when executed directly
if (process.argv[1]?.includes("poll-slack")) {
  main().catch((error) => {
    console.error("Poll failed:", error);
    process.exit(1);
  });
}
