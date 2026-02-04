const PORT = parseInt(Deno.env.get("PORT") || "8080");

async function findTmux(): Promise<string> {
  const envBin = Deno.env.get("TMUX_BIN");
  if (envBin) return envBin;
  try {
    const cmd = new Deno.Command("tmux", {
      args: ["list-sessions"],
      stdout: "piped",
      stderr: "piped",
    });
    const result = await cmd.output();
    if (result.success || result.code === 1) return "tmux";
  } catch { /* pass */ }

  const candidates = [
    "/etc/profiles/per-user/" + (Deno.env.get("USER") || "divy") + "/bin/tmux",
    "/run/current-system/sw/bin/tmux",
    "/opt/homebrew/bin/tmux",
    "/usr/local/bin/tmux",
    "/usr/bin/tmux",
  ];
  for (const p of candidates) {
    try {
      await Deno.stat(p);
      return p;
    } catch { /* pass */ }
  }

  try {
    const cmd = new Deno.Command("nix-shell", {
      args: ["-p", "tmux", "--run", "which tmux"],
      stdout: "piped",
      stderr: "piped",
    });
    const result = await cmd.output();
    if (result.success) {
      return new TextDecoder().decode(result.stdout).trim();
    }
  } catch { /* pass */ }

  return "tmux";
}

const TMUX_BIN = await findTmux();

async function tmux(...args: string[]): Promise<string> {
  const cmd = new Deno.Command(TMUX_BIN, {
    args,
    stdout: "piped",
    stderr: "piped",
  });
  const result = await cmd.output();
  if (!result.success) {
    throw new Error(new TextDecoder().decode(result.stderr).trim());
  }
  return new TextDecoder().decode(result.stdout);
}

interface Pane {
  session: string;
  windowIndex: number;
  windowName: string;
  paneIndex: number;
  width: number;
  height: number;
  command: string;
  pid: number;
  target: string;
}

async function listPanes(): Promise<Pane[]> {
  try {
    const out = await tmux(
      "list-panes",
      "-a",
      "-F",
      "#{session_name}\t#{window_index}\t#{window_name}\t#{pane_index}\t#{pane_width}\t#{pane_height}\t#{pane_current_command}\t#{pane_pid}",
    );
    return out
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [session, wi, wn, pi, w, h, cmd, pid] = line.split("\t");
        return {
          session,
          windowIndex: parseInt(wi),
          windowName: wn,
          paneIndex: parseInt(pi),
          width: parseInt(w),
          height: parseInt(h),
          command: cmd,
          pid: parseInt(pid),
          target: `${session}:${wi}.${pi}`,
        };
      });
  } catch {
    return [];
  }
}

async function capturePane(target: string): Promise<string> {
  return await tmux("capture-pane", "-p", "-e", "-t", target);
}

async function capturePanePlain(target: string): Promise<string> {
  return await tmux("capture-pane", "-p", "-t", target);
}

async function sendKeys(target: string, data: string): Promise<void> {
  await tmux("send-keys", "-l", "-t", target, "--", data);
}

async function killSession(session: string): Promise<void> {
  await tmux("kill-session", "-t", session);
}

async function killPane(target: string): Promise<void> {
  await tmux("kill-pane", "-t", target);
}

function handleWebSocket(req: Request): Response {
  const { socket, response } = Deno.upgradeWebSocket(req);

  const watchers = new Map<
    string,
    { intervalId: number; lastContent: string }
  >();
  let gridInterval: number | null = null;
  const gridLastContents = new Map<string, string>();
  let sessionInterval: number | null = null;

  function safeSend(data: string) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(data);
    }
  }

  async function sendSessions() {
    try {
      const panes = await listPanes();
      safeSend(JSON.stringify({ type: "sessions", data: panes }));
    } catch {
      // pass
    }
  }

  socket.onopen = () => {
    sendSessions();
    // Refresh session list every 3s
    sessionInterval = setInterval(sendSessions, 3000);
  };

  socket.onmessage = async (event) => {
    try {
      const msg = JSON.parse(event.data);

      switch (msg.type) {
        case "watch": {
          const target: string = msg.target;
          if (watchers.has(target)) break;

          let lastContent = "";
          // Send initial content immediately
          try {
            const content = await capturePane(target);
            lastContent = content;
            const panes = await listPanes();
            const pane = panes.find((p) => p.target === target);
            safeSend(
              JSON.stringify({
                type: "content",
                target,
                data: content,
                cols: pane?.width ?? 80,
                rows: pane?.height ?? 24,
              }),
            );
          } catch {
            /* pane gone */
          }

          const intervalId = setInterval(async () => {
            try {
              const content = await capturePane(target);
              if (content !== lastContent) {
                lastContent = content;
                safeSend(
                  JSON.stringify({ type: "content", target, data: content }),
                );
              }
            } catch {
              /* pane gone */
            }
          }, 100);
          watchers.set(target, { intervalId, lastContent });
          break;
        }

        case "unwatch": {
          const w = watchers.get(msg.target);
          if (w) {
            clearInterval(w.intervalId);
            watchers.delete(msg.target);
          }
          break;
        }

        case "watch_grid": {
          if (gridInterval) break;

          // Send initial content for all panes
          try {
            const panes = await listPanes();
            await Promise.all(
              panes.map(async (pane) => {
                try {
                  const content = await capturePanePlain(pane.target);
                  gridLastContents.set(pane.target, content);
                  safeSend(
                    JSON.stringify({
                      type: "grid_content",
                      target: pane.target,
                      data: content,
                    }),
                  );
                } catch {
                  /* pane gone */
                }
              }),
            );
          } catch {
            /* no tmux */
          }

          gridInterval = setInterval(async () => {
            try {
              const panes = await listPanes();
              const updates: { target: string; data: string }[] = [];
              await Promise.all(
                panes.map(async (pane) => {
                  try {
                    const content = await capturePanePlain(pane.target);
                    if (content !== gridLastContents.get(pane.target)) {
                      gridLastContents.set(pane.target, content);
                      updates.push({ target: pane.target, data: content });
                    }
                  } catch {
                    /* pane gone */
                  }
                }),
              );
              if (updates.length > 0) {
                safeSend(
                  JSON.stringify({ type: "grid_batch", updates }),
                );
              }
            } catch {
              /* no tmux */
            }
          }, 300);
          break;
        }

        case "unwatch_grid": {
          if (gridInterval) {
            clearInterval(gridInterval);
            gridInterval = null;
            gridLastContents.clear();
          }
          break;
        }

        case "input": {
          try {
            await sendKeys(msg.target, msg.data);
          } catch {
            /* pane gone */
          }
          break;
        }

        case "kill_session": {
          try {
            await killSession(msg.session);
            safeSend(JSON.stringify({ type: "killed", session: msg.session }));
            await sendSessions();
          } catch (e) {
            safeSend(
              JSON.stringify({
                type: "error",
                message: (e as Error).message,
              }),
            );
          }
          break;
        }

        case "kill_pane": {
          try {
            await killPane(msg.target);
            await sendSessions();
          } catch {
            /* already gone */
          }
          break;
        }
      }
    } catch (e) {
      console.error("ws message error:", e);
    }
  };

  socket.onclose = () => {
    for (const w of watchers.values()) clearInterval(w.intervalId);
    watchers.clear();
    if (gridInterval) clearInterval(gridInterval);
    if (sessionInterval) clearInterval(sessionInterval);
  };

  return response;
}

const indexHtml = await Deno.readTextFile(
  new URL("./static/index.html", import.meta.url),
);

function handler(req: Request): Response {
  const url = new URL(req.url);

  if (url.pathname === "/ws") {
    if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
      return handleWebSocket(req);
    }
    return new Response("Expected WebSocket", { status: 400 });
  }

  if (url.pathname === "/" || url.pathname === "/index.html") {
    return new Response(indexHtml, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  return new Response("Not Found", { status: 404 });
}

Deno.serve({ port: PORT }, handler);
