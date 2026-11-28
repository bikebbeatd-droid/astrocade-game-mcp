import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { chromium } from "playwright";

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.MCP_API_KEY || "";
let browser;
let page;

async function getPage() {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]
    });
    page = undefined;
  }
  if (!page || page.isClosed()) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1
    });
    page = await context.newPage();
  }
  return page;
}

function createMcpServer() {
  const server = new McpServer({
    name: "astrocade-game-controller",
    version: "1.0.0"
  });

  server.tool(
    "open_game",
    "Open a browser game URL in a headless Chromium browser.",
    { url: z.string().url() },
    async ({ url }) => {
      const target = new URL(url);
      if (target.protocol !== "https:" && target.protocol !== "http:") {
        throw new Error("Only HTTP and HTTPS game URLs are supported.");
      }
      const p = await getPage();
      await p.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await p.waitForTimeout(3000);
      return { content: [{ type: "text", text: JSON.stringify({
        title: await p.title(),
        url: p.url(),
        viewport: p.viewportSize()
      }, null, 2) }] };
    }
  );

  server.tool(
    "get_game_status",
    "Get the current page title, URL, visible text summary, and browser errors.",
    {},
    async () => {
      const p = await getPage();
      const info = await p.evaluate(() => ({
        title: document.title,
        url: location.href,
        readyState: document.readyState,
        text: (document.body?.innerText || "").slice(0, 5000)
      }));
      return { content: [{ type: "text", text: JSON.stringify(info, null, 2) }] };
    }
  );

  server.tool(
    "press_key",
    "Press a keyboard key in the game, for example w, a, s, d, Space, ArrowUp.",
    { key: z.string().min(1).max(30), duration_ms: z.number().int().min(0).max(5000).default(250) },
    async ({ key, duration_ms }) => {
      const p = await getPage();
      await p.keyboard.down(key);
      await p.waitForTimeout(duration_ms);
      await p.keyboard.up(key);
      return { content: [{ type: "text", text: `Pressed ${key} for ${duration_ms}ms.` }] };
    }
  );

  server.tool(
    "click_screen",
    "Click a coordinate in the game viewport.",
    { x: z.number().int().min(0).max(5000), y: z.number().int().min(0).max(5000), button: z.enum(["left", "right", "middle"]).default("left") },
    async ({ x, y, button }) => {
      const p = await getPage();
      await p.mouse.click(x, y, { button });
      return { content: [{ type: "text", text: `Clicked at (${x}, ${y}).` }] };
    }
  );

  server.tool(
    "move_mouse",
    "Move the mouse pointer, useful for camera-look controls.",
    { x: z.number().int().min(0).max(5000), y: z.number().int().min(0).max(5000), steps: z.number().int().min(1).max(50).default(10) },
    async ({ x, y, steps }) => {
      const p = await getPage();
      await p.mouse.move(x, y, { steps });
      return { content: [{ type: "text", text: `Moved mouse to (${x}, ${y}).` }] };
    }
  );

  server.tool(
    "take_screenshot",
    "Capture the current game viewport and return it as an image.",
    {},
    async () => {
      const p = await getPage();
      const image = await p.screenshot({ type: "png" });
      return { content: [
        { type: "image", data: image.toString("base64"), mimeType: "image/png" },
        { type: "text", text: `Screenshot captured: ${p.url()}` }
      ] };
    }
  );

  server.tool(
    "inspect_page",
    "Inspect visible buttons, links, canvas elements, and basic page dimensions.",
    {},
    async () => {
      const p = await getPage();
      const details = await p.evaluate(() => ({
        title: document.title,
        url: location.href,
        viewport: { width: innerWidth, height: innerHeight },
        canvases: [...document.querySelectorAll("canvas")].map((c, i) => ({
          index: i, width: c.width, height: c.height,
          rect: (() => { const r = c.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; })()
        })),
        buttons: [...document.querySelectorAll("button,[role=button]")].slice(0, 80).map((e) => ({
          text: (e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 120),
          disabled: !!e.disabled
        })),
        links: [...document.querySelectorAll("a")].slice(0, 50).map((a) => ({
          text: (a.innerText || "").trim().slice(0, 100), href: a.href
        }))
      }));
      return { content: [{ type: "text", text: JSON.stringify(details, null, 2) }] };
    }
  );

  return server;
}

const httpServer = http.createServer(async (req, res) => {
  if (req.url === "/health" && req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "astrocade-game-mcp" }));
    return;
  }

  if (req.url !== "/mcp") {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  if (API_KEY && req.headers.authorization !== `Bearer ${API_KEY}`) {
    res.writeHead(401);
    res.end("Unauthorized");
    return;
  }

  const mcp = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined
  });

  res.on("close", () => {
    transport.close().catch(() => {});
    mcp.close().catch(() => {});
  });

  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  } catch (error) {
    console.error("MCP request failed:", error);
    if (!res.headersSent) {
      res.writeHead(500);
      res.end("MCP request failed");
    }
  }
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Astrocade Game MCP listening on port ${PORT}`);
});

process.on("SIGTERM", async () => {
  if (browser) await browser.close().catch(() => {});
  httpServer.close(() => process.exit(0));
});