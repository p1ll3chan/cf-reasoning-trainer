// C6: the one OpenRouter call the app makes. Structured JSON output, provider-reported cost, no retries
// (a retry could pay twice). The key stays server-side; nothing that identifies a student is sent.
import { z } from "zod";

export type ChatResult =
  | { ok: true; content: string; costUsd: number | null; promptTokens: number | null; completionTokens: number | null }
  /** sent: false means OpenRouter rejected the request before any generation (nothing was charged). */
  | { ok: false; sent: boolean; reason: string };

export type OpenRouterChat = (req: { model: string; system: string; user: string; schema: Record<string, unknown>; maxTokens: number }) => Promise<ChatResult>;

const response = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ cost: z.number().nonnegative().optional(), prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).partial().optional(),
});

export function createOpenRouterChat(apiKey: string, fetchImpl: typeof fetch = fetch, timeoutMs = 30_000): OpenRouterChat {
  return async ({ model, system, user, schema, maxTokens }) => {
    let res: Response;
    try {
      res = await fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(timeoutMs),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "Let's GO CPTeam" },
        body: JSON.stringify({
          model, max_tokens: maxTokens, usage: { include: true },
          // No temperature: Claude Haiku 5.5 rejects it, and with require_parameters that filters out every provider (404).
          provider: { require_parameters: true, data_collection: "deny" },
          response_format: { type: "json_schema", json_schema: { name: "recommendations", strict: true, schema } },
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
      });
    } catch {
      // Timeout or network failure after sending: the call may have run and been charged.
      return { ok: false, sent: true, reason: "OpenRouter did not answer in time" };
    }
    if (!res.ok) {
      // 4xx is rejected before generation (bad key, no credit, unsupported parameters); 5xx may have run.
      return { ok: false, sent: res.status >= 500, reason: `OpenRouter answered ${res.status}` };
    }
    const parsed = response.safeParse(await res.json().catch(() => null));
    if (!parsed.success || !parsed.data.choices[0].message.content) return { ok: false, sent: true, reason: "OpenRouter returned an unexpected response" };
    const u = parsed.data.usage ?? {};
    return { ok: true, content: parsed.data.choices[0].message.content, costUsd: u.cost ?? null, promptTokens: u.prompt_tokens ?? null, completionTokens: u.completion_tokens ?? null };
  };
}
