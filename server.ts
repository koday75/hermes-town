/**
 * Custom Next.js dev server with WebSocket proxy.
 *
 * Supports multiple agent providers:
 *   - openclaw (default): proxies to an OpenClaw gateway
 *   - auggie: bridges via the auggie CLI
 *   - hermes: bridges via the hermes CLI
 */

import { createServer, type IncomingMessage, type ServerResponse } from "http";
import next from "next";
import { createLogger } from "./lib/logger";
import { attachWsProxy } from "./lib/ws-proxy";
import {
  attachAuggieBridge,
  dispatchToWorker as auggieDispatch,
  validateDispatchSecret as auggieValidateSecret,
  setWorkerRoster as auggieSetRoster,
} from "./lib/auggie-bridge";
import {
  attachHermesBridge,
  dispatchToWorker as hermesDispatch,
  setWorkerRoster as hermesSetRoster,
} from "./lib/hermes-bridge";

const log = createLogger("Server");

const dev = process.env.NODE_ENV !== "production";
const port = parseInt(process.env.PORT ?? "3000", 10);
const GATEWAY_URL = process.env.GATEWAY_URL ?? "ws://127.0.0.1:18789/";
const AGENT_PROVIDER = process.env.AGENT_PROVIDER ?? "openclaw";
// Expose provider to Next.js client code (compiled on-demand in dev)
process.env.NEXT_PUBLIC_AGENT_PROVIDER = AGENT_PROVIDER;

const app = next({ dev });
const handle = app.getRequestHandler();

// ── Seat config sync for worker roster ──

function handleSeatSync(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") {
    res.writeHead(405);
    res.end();
    return;
  }
  let body = "";
  req.on("data", (chunk: Buffer) => {
    body += chunk.toString();
  });
  req.on("end", () => {
    try {
      const { seats } = JSON.parse(body);
      if (Array.isArray(seats)) {
        const mapped = seats
          .filter((s: { assigned?: boolean }) => s.assigned)
          .map((s: { seatId: string; label: string; roleTitle?: string; profile?: string }) => ({
            seatId: s.seatId,
            label: s.label,
            roleTitle: s.roleTitle,
            profile: s.profile,
          }));
        if (AGENT_PROVIDER === "auggie") auggieSetRoster(mapped);
        if (AGENT_PROVIDER === "hermes") hermesSetRoster(mapped);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
}

app
  .prepare()
  .then(() => {
    const server = createServer((req, res) => {
      if (req.url === "/api/internal/seat-sync") {
        handleSeatSync(req, res);
        return;
      }
      handle(req, res);
    });

    if (AGENT_PROVIDER === "auggie") {
      attachAuggieBridge(server);
      log.info(`Ready on http://localhost:${port}`);
      log.info(`Provider: Auggie (bridging via auggie CLI)`);
    } else if (AGENT_PROVIDER === "hermes") {
      attachHermesBridge(server);
      log.info(`Ready on http://localhost:${port}`);
      log.info(`Provider: Hermes (bridging via hermes CLI)`);
    } else {
      attachWsProxy(server, GATEWAY_URL);
      log.info(`Ready on http://localhost:${port}`);
      log.info(`Gateway proxy: ws://localhost:${port}/api/gateway → ${GATEWAY_URL}`);
    }

    server.listen(port);
  })
  .catch((err) => {
    log.error("Failed to prepare Next.js:", err);
    process.exit(1);
  });
