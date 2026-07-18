import {
  AnthropicAdapter,
  CopilotRuntime,
  copilotKitEndpoint,
  copilotRuntimeNextJSAppRouterEndpoint,
  EmptyAdapter,
} from "@copilotkit/runtime";
import Anthropic from "@anthropic-ai/sdk";

export const runtime = "nodejs";
// Reaches Anthropic + the backend at request time; never prerender/evaluate at
// build (where the key/backend are absent).
export const dynamic = "force-dynamic";

// The DualBeat backend now runs CareGuard-enabled on :8001 by default.
const DEFAULT_API_BASE = "http://localhost:8000";
const ROUTE_PATH = "/api/copilotkit";

function backendOriginFrom(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.pathname === "/" || url.pathname === "") return url.origin;
    const pathname = url.pathname.replace(/\/$/, "");
    if (pathname === "/api/v1") return url.origin;
    url.pathname = pathname;
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return value.replace(/\/$/, "");
  }
}

const apiBase =
  backendOriginFrom(process.env.API_BASE) ??
  backendOriginFrom(process.env.NEXT_PUBLIC_API_BASE) ??
  DEFAULT_API_BASE;

const copilotRuntime = new CopilotRuntime({
  remoteEndpoints: [copilotKitEndpoint({ url: `${apiBase}/copilotkit` })],
});

type RouteHandler = ReturnType<
  typeof copilotRuntimeNextJSAppRouterEndpoint
>["handleRequest"];

let cachedHandler: RouteHandler | undefined;

function getHandler(): RouteHandler {
  if (!cachedHandler) {
    // Reasoning brain that drives the chat and calls the remote DualBeat actions.
    // OpenAI was removed from this project; use Anthropic when a key is present,
    // otherwise fall back to EmptyAdapter so the runtime NEVER 500s — the remote
    // Python actions still work (they are deterministic).
    const key = process.env.ANTHROPIC_API_KEY;
    const serviceAdapter = key
      ? new AnthropicAdapter({
          anthropic: new Anthropic({ apiKey: key }),
          model: process.env.CAREGUARD_MODEL_FALLBACK ?? "claude-sonnet-5",
        })
      : new EmptyAdapter();

    cachedHandler = copilotRuntimeNextJSAppRouterEndpoint({
      runtime: copilotRuntime,
      serviceAdapter,
      endpoint: ROUTE_PATH,
    }).handleRequest;
  }
  return cachedHandler;
}

export const GET: RouteHandler = (req) => getHandler()(req);
export const POST: RouteHandler = (req) => getHandler()(req);
export const OPTIONS: RouteHandler = (req) => getHandler()(req);
