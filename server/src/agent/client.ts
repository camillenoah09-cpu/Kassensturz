import os from "node:os";

/**
 * Two ways to reach Claude for the agent (phase 5 + phase 6).
 *
 * `runAgent()` picks one at call time, based on whether `ANTHROPIC_API_KEY`
 * is set:
 *
 *   - **Unset (Noah's Mac, local dev):** the Claude Agent SDK spawns his local
 *     Claude Code installation and rides its OAuth login — billed against his
 *     subscription, never a per-token API charge. No secret involved; this is
 *     the original phase-5 design (decisions.md 2026-08-10).
 *   - **Set (the public portfolio deploy only):** the official Anthropic SDK
 *     calls the real Messages API directly, billed against the API key's own
 *     Console credits. This is the project's first-ever secret, scoped
 *     deliberately to the deployed demo — Noah's local machine never sets it,
 *     so his own usage keeps running on the subscription path unchanged
 *     (decisions.md 2026-08-11).
 *
 * Both paths return the same `AgentRunResult` shape, so routes.ts and every
 * caller above this file are oblivious to which one ran.
 */

/** Pinned per Noah's decision; overridable for isolated verification runs. */
const DEFAULT_MODEL = "claude-sonnet-5";
const TIMEOUT_MS = 120_000;

/**
 * Sonnet 5 standard pricing (claude-api skill, cached 2026-06-24): $3 / $15
 * per million input/output tokens. Used only to ESTIMATE cost_usd_micros for
 * display — the real invoice lives in the Anthropic Console. Deliberately not
 * the $2/$10 introductory rate (expires 2026-08-31): a price that quietly
 * goes stale the day after that date is worse than a slightly conservative
 * estimate that stays honest.
 */
const SONNET_5_INPUT_USD_PER_MTOK = 3;
const SONNET_5_OUTPUT_USD_PER_MTOK = 15;

export interface AgentRunResult {
  output: unknown;
  model: string;
  costUsdMicros: number;
}

export interface AgentRunParams {
  systemPrompt: string;
  userPrompt: string;
  schema: Record<string, unknown>;
}

/** Login expired or missing — the user must re-authenticate. Maps to 503. */
export class AgentAuthError extends Error {
  constructor() {
    super(
      "Die Claude-Anmeldung ist abgelaufen. Bitte im Terminal `claude` starten, neu anmelden und den Bericht erneut erzeugen."
    );
    this.name = "AgentAuthError";
  }
}

/** SDK missing, subprocess failed to start, model errored. Maps to 503. */
export class AgentUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentUnavailableError";
  }
}

/** Ran past TIMEOUT_MS. Maps to 504. */
export class AgentTimeoutError extends Error {
  constructor() {
    super("Die Analyse hat zu lange gedauert und wurde abgebrochen.");
    this.name = "AgentTimeoutError";
  }
}

export function agentModel(): string {
  const override = process.env.KASSENSTURZ_AGENT_MODEL;
  return override !== undefined && override !== "" ? override : DEFAULT_MODEL;
}

/**
 * True when the deployed-demo path (real API key, real money) runs instead of
 * the subscription. Exported so routes.ts can decide whether the daily call
 * cap applies — Noah's own subscription usage was never the cost this cap
 * protects against.
 */
export function usingApiKey(): boolean {
  const key = process.env.ANTHROPIC_API_KEY;
  return key !== undefined && key.trim() !== "";
}

/**
 * The auth failure surfaces as a plain error result, not a typed error, so it
 * has to be recognised by text. Matched loosely (both halves must appear) so a
 * reworded SDK message still lands on the actionable hint rather than a 500.
 */
function isAuthFailure(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    (lower.includes("authenticate") || lower.includes("oauth")) &&
    (lower.includes("expired") || lower.includes("refresh") || lower.includes("log in"))
  );
}

/** USD float -> integer millionths. Non-finite input degrades to 0, never NaN. */
function toCostMicros(usd: number): number {
  if (!Number.isFinite(usd) || usd < 0) return 0;
  const micros = Math.round(usd * 1_000_000);
  return Number.isSafeInteger(micros) ? micros : 0;
}

export async function runAgent(params: AgentRunParams): Promise<AgentRunResult> {
  return usingApiKey() ? runViaApiKey(params) : runViaSubscription(params);
}

// --- Path 1: the public demo — real Anthropic API, billed to the API key ---

async function runViaApiKey(params: AgentRunParams): Promise<AgentRunResult> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const model = agentModel();
  const client = new Anthropic({ timeout: TIMEOUT_MS });

  let response: Awaited<ReturnType<InstanceType<typeof Anthropic>["messages"]["create"]>>;
  try {
    response = await client.messages.create({
      model,
      max_tokens: 4096,
      system: params.systemPrompt,
      // Guarantees the first content block is text containing valid JSON
      // matching the schema — see claude-api skill, Structured Outputs.
      output_config: { format: { type: "json_schema", schema: params.schema } },
      messages: [{ role: "user", content: params.userPrompt }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      throw new AgentUnavailableError(
        "Der API-Key ist ungültig oder wurde widerrufen. ANTHROPIC_API_KEY in der Deploy-Konfiguration prüfen."
      );
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AgentUnavailableError("Die Anthropic-API ist gerade ausgelastet. Bitte gleich erneut versuchen.");
    }
    if (err instanceof Anthropic.APIError) {
      throw new AgentUnavailableError(`Claude meldet einen Fehler: ${err.message}`);
    }
    throw new AgentUnavailableError(
      `Claude ist nicht erreichbar: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (response.stop_reason === "refusal") {
    throw new AgentUnavailableError("Claude hat die Anfrage aus Sicherheitsgründen abgelehnt.");
  }
  const textBlock = response.content.find((b) => b.type === "text");
  if (textBlock === undefined || textBlock.type !== "text") {
    throw new AgentUnavailableError("Claude hat keine strukturierte Antwort geliefert.");
  }

  let output: unknown;
  try {
    output = JSON.parse(textBlock.text);
  } catch {
    throw new AgentUnavailableError("Claude hat kein gültiges JSON geliefert.");
  }

  const inputCost = (response.usage.input_tokens / 1_000_000) * SONNET_5_INPUT_USD_PER_MTOK;
  const outputCost = (response.usage.output_tokens / 1_000_000) * SONNET_5_OUTPUT_USD_PER_MTOK;

  return { output, model, costUsdMicros: toCostMicros(inputCost + outputCost) };
}

// --- Path 2: Noah's Mac — Claude Agent SDK over his subscription -----------

/**
 * THE SUBPROCESS RUNS ON THE SAME MAC AS data/kassensturz.db, so it is locked
 * down deliberately rather than by default:
 *
 *   tools: []            no Bash, no Read, no Write — no built-in tool at all.
 *                        The agent cannot reach the database; it only ever
 *                        sees the JSON payload we put in the prompt.
 *   settingSources: []   neither ~/.claude nor the project's CLAUDE.md is
 *                        loaded. The agent gets exactly the prompt prompt.ts
 *                        built, with nothing appended behind our back.
 *   maxTurns: 1          one request, one answer. No agentic loop.
 *   permissionMode       'dontAsk': deny anything not pre-approved and never
 *                        prompt — there is no terminal to answer a prompt here.
 *   cwd                  a temp dir, not the project. Belt and braces: with an
 *                        empty tool list there is nothing to read a path with.
 *   env                  ANTHROPIC_API_KEY is REMOVED. A key that happens to
 *                        be set in the environment would silently move billing
 *                        from the subscription to pay-per-token — the same
 *                        reason runAgent() branches on that variable at all.
 *
 * The SDK import is dynamic so that context/prompt/schema tests can import the
 * app without pulling a process-spawning dependency into the test run.
 */
async function runViaSubscription(params: AgentRunParams): Promise<AgentRunResult> {
  let query: typeof import("@anthropic-ai/claude-agent-sdk").query;
  try {
    ({ query } = await import("@anthropic-ai/claude-agent-sdk"));
  } catch {
    throw new AgentUnavailableError(
      "Das Agent-SDK ist nicht installiert. Bitte `npm install` im Projektordner ausführen."
    );
  }

  const model = agentModel();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);

  // Replaces the subprocess environment wholesale (documented SDK behaviour),
  // so process.env is spread in first — PATH and HOME must survive.
  const env: Record<string, string | undefined> = {
    ...process.env,
    CLAUDE_AGENT_SDK_CLIENT_APP: "kassensturz/0.5",
  };
  delete env.ANTHROPIC_API_KEY;

  try {
    const run = query({
      prompt: params.userPrompt,
      options: {
        model,
        systemPrompt: params.systemPrompt,
        outputFormat: { type: "json_schema", schema: params.schema },
        tools: [],
        settingSources: [],
        maxTurns: 1,
        permissionMode: "dontAsk",
        cwd: os.tmpdir(),
        env,
        abortController: abort,
      },
    });

    for await (const message of run) {
      if (message.type !== "result") continue;
      if (message.subtype !== "success" || message.is_error) {
        const detail =
          message.subtype === "success" ? message.result : "Die Anfrage wurde nicht abgeschlossen.";
        if (isAuthFailure(detail)) throw new AgentAuthError();
        throw new AgentUnavailableError(`Claude meldet einen Fehler: ${detail}`);
      }
      if (message.structured_output === undefined) {
        throw new AgentUnavailableError("Claude hat keine strukturierte Antwort geliefert.");
      }
      return {
        output: message.structured_output,
        model,
        costUsdMicros: toCostMicros(
          typeof message.total_cost_usd === "number" ? message.total_cost_usd : 0
        ),
      };
    }
    throw new AgentUnavailableError("Claude hat keine Antwort geliefert.");
  } catch (err) {
    if (
      err instanceof AgentAuthError ||
      err instanceof AgentUnavailableError ||
      err instanceof AgentTimeoutError
    ) {
      throw err;
    }
    if (abort.signal.aborted) throw new AgentTimeoutError();
    const message = err instanceof Error ? err.message : String(err);
    // The SDK also reports auth failure by throwing, not only via the result
    // message — both paths must reach the same actionable hint.
    if (isAuthFailure(message)) throw new AgentAuthError();
    throw new AgentUnavailableError(`Claude ist nicht erreichbar: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}
