/**
 * Hermes Bridge — emulates the OpenClaw gateway protocol but delegates to the
 * `hermes` CLI for actual agent execution.
 *
 * Handles WebSocket upgrades, the connect/challenge handshake, chat send/abort,
 * session listing, and model listing by spawning `hermes` child processes.
 */

import { type IncomingMessage } from "http";
import type { Duplex } from "stream";
import { spawn, type ChildProcess } from "child_process";
import { WebSocket, WebSocketServer } from "ws";
import { createLogger } from "./logger";

const log = createLogger("Hermes Bridge");

let runCounter = 0;

interface WorkerInfo {
  seatId: string;
  label: string;
  roleTitle?: string;
  profile?: string; // Hermes profile to use for this seat
}

let activeClientState: ClientState | null = null;
let workerRoster: WorkerInfo[] = [];

interface GatewayFrame {
  type: "req" | "res" | "event";
  id?: string;
  method?: string;
  params?: Record<string, unknown>;
  ok?: boolean;
  payload?: Record<string, unknown>;
  error?: { code: string; message: string; retryable?: boolean };
  event?: string;
  seq?: number;
}

interface ClientState {
  ws: WebSocket;
  seq: number;
  runningProcesses: Map<string, ChildProcess>;
  sessionMap: Map<string, string>;
}

// ── Helpers ─────────────────────────────────────────────

function cleanHermesOutput(text: string): string {
  let cleaned = text;
  // Remove the query echo line
  cleaned = cleaned.replace(/^Query: .*\n?/m, "");
  // Remove everything from "Initializing agent" through the banner lines
  cleaned = cleaned.replace(/Initializing agent[^]*?(?:\n[╭─╰][─╮╯])/g, "\n");
  // Remove Hermes banner blocks (╭─...╯ and ╰─...╮ style)
  cleaned = cleaned.replace(/[╭╰][─╮╯][^]*?[╰╮][─╭╯]/g, "");
  // Remove horizontal line artifacts
  cleaned = cleaned.replace(/[─╮╯]+\n/g, "");
  // Remove "Resume this session" and everything after
  const resumeIdx = cleaned.indexOf("Resume this session");
  if (resumeIdx !== -1) cleaned = cleaned.substring(0, resumeIdx);
  // Remove session summary
  cleaned = cleaned.replace(/Session:\s+\S+\s+\d+.*/g, "");
  // Remove empty lines at start
  cleaned = cleaned.replace(/^\s*\n+/, "");
  // Trim whitespace
  cleaned = cleaned.trim();
  return cleaned || text.trim();
}

function sendFrame(state: ClientState, frame: GatewayFrame) {
  if (state.ws.readyState !== WebSocket.OPEN) return;
  try {
    state.ws.send(JSON.stringify(frame));
  } catch (err) {
    log.error("sendFrame failed:", (err as Error).message);
  }
}

function sendEvent(state: ClientState, event: string, payload: Record<string, unknown>) {
  sendFrame(state, { type: "event", event, payload, seq: state.seq++ });
}

function sendResponse(
  state: ClientState,
  id: string,
  ok: boolean,
  payloadOrError: Record<string, unknown>,
) {
  const frame: GatewayFrame = { type: "res", id, ok };
  if (ok) {
    frame.payload = payloadOrError;
  } else {
    frame.error = payloadOrError as GatewayFrame["error"];
  }
  sendFrame(state, frame);
}

// ── Origin check ─────────────────────────

function checkOrigin(req: IncomingMessage, socket: Duplex): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        log.warn(`Rejected WS upgrade: origin ${origin} does not match host ${host}`);
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return false;
      }
    } catch {
      log.warn(`Rejected WS upgrade: invalid origin ${origin}`);
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return false;
    }
  }
  return true;
}

// ── Chat send handler ──────────────────────────────────

function buildPersonalityPrefix(params: Record<string, unknown>): string {
  const label = params.seatLabel as string | undefined;
  const role = params.seatRole as string | undefined;
  if (!label && !role) return "";
  const parts: string[] = [];
  if (label) parts.push(`Eres "${label}".`);
  if (role) parts.push(`Tu rol es ${role}.`);
  parts.push("Mantén el personaje al responder.");
  return `[${parts.join(" ")}]\n\n`;
}

function buildHermesArgs(message: string, seatLabel?: string): string[] {
  const args: string[] = [];

  // Find matching profile for this seat
  const seat = workerRoster.find((w) => w.label === seatLabel);
  const profile = seat?.profile;
  if (profile) {
    args.push("-p", profile);
  }

  // Build the query
  args.push("chat", "-q", message, "--quiet");

  return args;
}

function handleChatSend(state: ClientState, id: string, params: Record<string, unknown>) {
  const sessionKey = (params.sessionKey as string) ?? "default";
  const rawMessage = (params.message as string) ?? "";
  const runId = `hermes_${Date.now()}_${++runCounter}`;

  // Inject personality context
  const message = buildPersonalityPrefix(params) + rawMessage;

  // Extract seat label for profile routing
  const seatLabel = params.seatLabel as string | undefined;

  // Immediate response with runId
  sendResponse(state, id, true, { runId, status: "accepted" });

  // Lifecycle start
  sendEvent(state, "agent", { runId, sessionKey, stream: "lifecycle", data: { phase: "start" } });

  // Send assistant delta start
  sendEvent(state, "agent", {
    runId,
    sessionKey,
    stream: "assistant",
    data: { delta: "🚀 Pensando..." },
  });

  // Build hermes command
  const hermesArgs = buildHermesArgs(message, seatLabel);
  const hermesCmd = "hermes";

  log.info(`Spawning hermes for run ${runId}:`, [hermesCmd, ...hermesArgs].join(" "));

  let child: ChildProcess;
  try {
    child = spawn(hermesCmd, hermesArgs, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, HERMES_HOME: process.env.HERMES_HOME },
    });
  } catch (err) {
    const errMsg = `Error al lanzar hermes: ${(err as Error).message}`;
    log.error(errMsg);
    sendEvent(state, "agent", {
      runId,
      sessionKey,
      stream: "lifecycle",
      data: { phase: "error", error: errMsg },
    });
    sendEvent(state, "chat", { runId, sessionKey, state: "error" });
    return;
  }

  state.runningProcesses.set(runId, child);

  let stdout = "";
  let stderr = "";

  child.stdout!.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });

  child.stderr!.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  child.on("error", (err) => {
    log.error(`hermes process error for run ${runId}:`, err.message);
    state.runningProcesses.delete(runId);
    sendEvent(state, "agent", {
      runId,
      sessionKey,
      stream: "lifecycle",
      data: { phase: "error", error: err.message },
    });
    sendEvent(state, "chat", { runId, sessionKey, state: "error" });
  });

  child.on("close", (code) => {
    state.runningProcesses.delete(runId);

    if (code === null || code !== 0) {
      const errMsg = stderr.trim() || `hermes terminó con código ${code}`;
      log.error(`hermes failed for run ${runId}:`, errMsg);
      sendEvent(state, "agent", {
        runId,
        sessionKey,
        stream: "lifecycle",
        data: { phase: "error", error: errMsg },
      });
      sendEvent(state, "chat", { runId, sessionKey, state: "error" });
      return;
    }

    // Extract response from stdout
    const responseText = cleanHermesOutput(stdout) || "Sin respuesta";

    // Stream assistant delta with the result
    sendEvent(state, "agent", {
      runId,
      sessionKey,
      stream: "assistant",
      data: { delta: responseText },
    });

    // Lifecycle end
    sendEvent(state, "agent", {
      runId,
      sessionKey,
      stream: "lifecycle",
      data: { phase: "end" },
    });

    // Final chat message
    sendEvent(state, "chat", {
      runId,
      sessionKey,
      state: "final",
      message: { content: [{ type: "text", text: responseText }] },
    });

    log.info(`Run ${runId} completed successfully`);
  });
}

// ── Chat abort handler ─────────────────────────────────

function handleChatAbort(state: ClientState, id: string, params: Record<string, unknown>) {
  const runId = params.runId as string | undefined;
  const sessionKey = (params.sessionKey as string) ?? "default";

  if (runId && state.runningProcesses.has(runId)) {
    const child = state.runningProcesses.get(runId)!;
    child.kill("SIGTERM");
    state.runningProcesses.delete(runId);
    log.info(`Aborted run ${runId}`);
  }

  sendResponse(state, id, true, {});
  if (runId) {
    sendEvent(state, "chat", { runId, sessionKey, state: "aborted" });
  }
}

// ── Models list handler ────────────────────────────────

function handleModelsList(state: ClientState, id: string) {
  // Return a static list of models available via Hermes
  sendResponse(state, id, true, {
    models: [
      { id: "deepseek-v4-flash", provider: "deepseek", contextWindow: 128000 },
      { id: "deepseek-reasoner", provider: "deepseek", contextWindow: 128000 },
      { id: "default", provider: "hermes", contextWindow: 128000 },
    ],
  });
}

// ── Client message router ──────────────────────────────

function handleMessage(state: ClientState, raw: string) {
  let frame: GatewayFrame;
  try {
    frame = JSON.parse(raw) as GatewayFrame;
  } catch {
    log.warn("Received non-JSON message, ignoring");
    return;
  }

  if (frame.type !== "req") {
    log.debug("Ignoring non-request frame:", frame.type);
    return;
  }

  const { id, method, params } = frame;
  if (!id || !method) {
    log.warn("Request frame missing id or method");
    return;
  }

  log.debug(`Request: ${method} (id=${id})`);

  switch (method) {
    case "connect":
      // Respond with hello-ok
      sendResponse(state, id, true, {
        type: "hello-ok",
        scopes: ["operator.read", "operator.write"],
      });
      break;

    case "chat.send":
      handleChatSend(state, id, params ?? {});
      break;

    case "chat.abort":
      handleChatAbort(state, id, params ?? {});
      break;

    case "sessions.list":
      sendResponse(state, id, true, { sessions: [] });
      break;

    case "sessions.preview":
      sendResponse(state, id, true, { previews: [] });
      break;

    case "models.list":
      handleModelsList(state, id);
      break;

    default:
      log.warn(`Unknown method: ${method}`);
      sendResponse(state, id, false, {
        code: "unknown_method",
        message: `Unknown method: ${method}`,
      });
      break;
  }
}

// ── Dispatch handler ──────────────────────

export function dispatchToWorker(
  seatId: string,
  task: string,
): Promise<{ result: string; error?: string }> {
  return new Promise((resolve) => {
    const state = activeClientState;
    const seat = workerRoster.find((w) => w.seatId === seatId);
    if (!state || state.ws.readyState !== WebSocket.OPEN) {
      resolve({ result: "", error: "No active WebSocket client" });
      return;
    }
    if (!seat) {
      resolve({ result: "", error: `Unknown seatId: ${seatId}` });
      return;
    }

    const runId = `hermes_sub_${Date.now()}_${++runCounter}`;
    const sessionKey = `subagent:dispatch:${seatId}:${runId}`;

    const message =
      buildPersonalityPrefix({ seatLabel: seat.label, seatRole: seat.roleTitle }) + task;

    // Emit lifecycle start
    sendEvent(state, "agent", {
      runId,
      sessionKey,
      stream: "lifecycle",
      data: { phase: "start", label: `${seat.label}: ${task.slice(0, 40)}`, seatId },
    });

    const hermesArgs = buildHermesArgs(message, seat.label);
    const hermesCmd = "hermes";

    log.info(`Dispatching to ${seat.label} (${seatId}), run ${runId}`);

    let child: ChildProcess;
    try {
      child = spawn(hermesCmd, hermesArgs, {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, HERMES_HOME: process.env.HERMES_HOME },
      });
    } catch (err) {
      const errMsg = `Error spawning hermes for dispatch: ${(err as Error).message}`;
      log.error(errMsg);
      sendEvent(state, "agent", {
        runId,
        sessionKey,
        stream: "lifecycle",
        data: { phase: "error", error: errMsg },
      });
      resolve({ result: "", error: errMsg });
      return;
    }

    let stdout = "";
    let stderr = "";

    child.stdout!.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("error", (err) => {
      log.error(`dispatch process error for run ${runId}:`, err.message);
      sendEvent(state, "agent", {
        runId,
        sessionKey,
        stream: "lifecycle",
        data: { phase: "error", error: err.message },
      });
      resolve({ result: "", error: err.message });
    });

    child.on("close", (code) => {
      if (code !== 0) {
        const errMsg = stderr.trim() || `hermes exited with code ${code}`;
        log.error(`dispatch failed for run ${runId}:`, errMsg);
        sendEvent(state, "agent", {
          runId,
          sessionKey,
          stream: "lifecycle",
          data: { phase: "error", error: errMsg },
        });
        resolve({ result: "", error: errMsg });
        return;
      }

      const responseText = cleanHermesOutput(stdout);

      sendEvent(state, "agent", {
        runId,
        sessionKey,
        stream: "lifecycle",
        data: { phase: "end" },
      });
      sendEvent(state, "chat", {
        runId,
        sessionKey,
        state: "final",
        message: { content: [{ type: "text", text: responseText }] },
      });

      log.info(`Dispatch to ${seat.label} completed (run ${runId})`);
      resolve({ result: responseText });
    });
  });
}

/** Update the worker roster (called when seat configs change). */
export function setWorkerRoster(seats: WorkerInfo[]) {
  workerRoster = seats;
  log.debug(`Worker roster updated: ${seats.length} workers`);
}

// ── Cleanup ────────────────────────────

function cleanupClient(state: ClientState) {
  if (activeClientState === state) activeClientState = null;
  for (const [runId, child] of state.runningProcesses) {
    log.info(`Killing orphaned process for run ${runId}`);
    child.kill("SIGTERM");
  }
  state.runningProcesses.clear();
}

// ── Public API ─────────────────────────

/**
 * Attach the Hermes bridge WebSocket handler to an HTTP server.
 */
export function attachHermesBridge(server: import("http").Server, path = "/api/gateway") {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (req.url !== path) return;
    if (!checkOrigin(req, socket)) return;

    wss.handleUpgrade(req, socket, head, (ws) => {
      const state: ClientState = {
        ws,
        seq: 0,
        runningProcesses: new Map(),
        sessionMap: new Map(),
      };

      activeClientState = state;
      log.info("Cliente Hermes conectado");

      // Send connect challenge immediately
      sendEvent(state, "connect.challenge", {});

      ws.on("message", (data) => {
        handleMessage(state, data.toString());
      });

      ws.on("close", () => {
        log.info("Cliente Hermes desconectado");
        cleanupClient(state);
      });

      ws.on("error", (err) => {
        log.error("Client WS error:", err.message);
        cleanupClient(state);
      });
    });
  });

  wss.on("error", (err) => {
    log.error("WebSocketServer error:", err.message);
  });

  log.info(`Hermes bridge attached on ${path}`);
}
