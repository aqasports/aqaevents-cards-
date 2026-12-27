import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getFlag } from "@/lib/feature-flags";
import { mcpClientFor } from "@/lib/mcp/auth";
import { createErpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** The address AI apps connect to. Setup: MCP_SETUP.md. The middleware does not cover it: every check is here. */
export async function POST(request: Request) {
  const app = mcpClientFor(request.headers.get("authorization"));
  if (!app) return refuse(401, "Unauthorized");
  if (!(await getFlag("mcp_enabled"))) return refuse(403, "AI access is turned off in the ERP settings.");

  const server = createErpServer(app);
  // No session: each request stands alone, as serverless functions do.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } finally {
    await server.close();
  }
}
