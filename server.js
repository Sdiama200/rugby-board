const express = require("express");
const http = require("http");
const os = require("os");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Initial kickoff layout (world coordinates 120 x 70)
function createInitialState() {
  const offenseCoords = [
    [55, 10], [55, 17], [55, 24], [55, 31], [55, 39],
    [55, 46], [55, 53], [55, 60], [49.5, 28], [49.5, 36],
    [47, 12], [46, 45], [45, 54], [43, 62], [33, 35]
  ];
  const defenseCoords = [
    [72, 12], [72, 20], [72, 28], [72, 35], [72, 42],
    [72, 50], [72, 58], [80, 15], [80, 25], [80, 35],
    [80, 45], [80, 55], [92, 18], [92, 52], [98, 35]
  ];
  const tokens = {};
  tokens["ball"] = { id: "ball", kind: "ball", num: 0, x: 51.25, y: 28.45 };
  offenseCoords.forEach((c, i) => {
    const id = "p" + (i + 1);
    tokens[id] = { id, kind: "offense", num: i + 1, x: c[0], y: c[1] };
  });
  defenseCoords.forEach((c, i) => {
    const id = "d" + i;
    tokens[id] = { id, kind: "defense", num: i + 1, x: c[0], y: c[1] };
  });
  return {
    tokens,
    ballCarrierId: "p9",
    arrows: [],
    phases: [snapshotTokens(tokens)],
    roleOwners: {} // roleKey (string: "0", "1".."15", "-1".."-15") -> clientId
  };
}

function snapshotTokens(tokens) {
  const snap = {};
  for (const id of Object.keys(tokens)) {
    snap[id] = { x: tokens[id].x, y: tokens[id].y };
  }
  return snap;
}

// Room storage (defaults to "MAIN", or use ?room=CODE in URL)
const rooms = new Map();
function getRoom(code) {
  const key = (code || "MAIN").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "MAIN";
  if (!rooms.has(key)) {
    rooms.set(key, createInitialState());
  }
  return { key, state: rooms.get(key) };
}

let nextClientId = 1;

function broadcast(roomKey, payload, excludeWs) {
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.roomKey === roomKey && client !== excludeWs) {
      client.send(msg);
    }
  }
}

function countClients(roomKey) {
  let n = 0;
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.roomKey === roomKey) n++;
  }
  return n;
}

function sendRoleUpdate(roomKey, state) {
  broadcast(roomKey, {
    type: "roles",
    roleOwners: state.roleOwners,
    playerCount: countClients(roomKey)
  });
}

function canControl(role, token) {
  if (role === null || role === undefined) return false;
  if (role === 0) return true; // Host moves ALL pieces
  if (role > 0) return token.kind === "offense" && token.num === role;
  return token.kind === "defense" && token.num === -role;
}

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const { key: roomKey, state } = getRoom(url.searchParams.get("room"));
  ws.clientId = "c" + nextClientId++;
  ws.roomKey = roomKey;
  ws.role = null;

  // Send initial full board state
  ws.send(JSON.stringify({
    type: "init",
    clientId: ws.clientId,
    room: roomKey,
    tokens: state.tokens,
    ballCarrierId: state.ballCarrierId,
    arrows: state.arrows,
    phases: state.phases,
    roleOwners: state.roleOwners,
    playerCount: countClients(roomKey)
  }));
  sendRoleUpdate(roomKey, state);

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }

    if (msg.type === "claim_role") {
      const requested = Number(msg.role);
      if (!Number.isInteger(requested) || requested < -15 || requested > 15) return;
      const roleKey = String(requested);
      const currentOwner = state.roleOwners[roleKey];
      if (currentOwner && currentOwner !== ws.clientId) {
        ws.send(JSON.stringify({ type: "error", message: "That role is already taken." }));
        return;
      }
      // Release old role if switching
      if (ws.role !== null && state.roleOwners[String(ws.role)] === ws.clientId) {
        delete state.roleOwners[String(ws.role)];
      }
      state.roleOwners[roleKey] = ws.clientId;
      ws.role = requested;
      ws.send(JSON.stringify({ type: "role_confirmed", role: requested }));
      sendRoleUpdate(roomKey, state);
      return;
    }

    if (msg.type === "move") {
      const token = state.tokens[msg.id];
      if (!token) return;
      if (!canControl(ws.role, token)) return;
      const x = Math.max(1.8, Math.min(118.2, Number(msg.x)));
      const y = Math.max(1.8, Math.min(68.2, Number(msg.y)));
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      token.x = x;
      token.y = y;

      // Host dragging the ball freely can detach it from carrier
      if (msg.id === "ball" && ws.role === 0 && msg.detachBall) {
        state.ballCarrierId = null;
      }
      // If carrier moved, keep server's ball coordinates in sync
      if (state.ballCarrierId === token.id && state.tokens.ball) {
        state.tokens.ball.x = Math.max(1.8, Math.min(118.2, token.x + 1.75));
        state.tokens.ball.y = Math.max(1.8, Math.min(68.2, token.y + 0.45));
      }
      broadcast(roomKey, {
        type: "moved",
        id: token.id,
        x: token.x,
        y: token.y,
        ballCarrierId: state.ballCarrierId
      }, ws);
      return;
    }

    if (msg.type === "stick_ball" && ws.role === 0) {
      if (msg.carrierId === null || (state.tokens[msg.carrierId] && state.tokens[msg.carrierId].kind === "offense")) {
        state.ballCarrierId = msg.carrierId;
        broadcast(roomKey, { type: "ball_carrier", carrierId: state.ballCarrierId });
      }
      return;
    }

    if (msg.type === "pass") {
      // Host (0) can pass from any player; Offense (1..15) can ONLY pass if THEY currently hold the ball
      if (ws.role === null || ws.role < 0) return;
      if (ws.role > 0 && state.ballCarrierId !== ("p" + ws.role)) {
        ws.send(JSON.stringify({ type: "error", message: "Only the current ball carrier or Host can pass." }));
        return;
      }
      const target = state.tokens[msg.toId];
      if (!target || target.kind !== "offense") return;
      const ball = state.tokens.ball;
      const fromX = ball ? ball.x : target.x;
      const fromY = ball ? ball.y : target.y;
      state.ballCarrierId = target.id;
      if (ball) {
        ball.x = Math.max(1.8, Math.min(118.2, target.x + 1.75));
        ball.y = Math.max(1.8, Math.min(68.2, target.y + 0.45));
      }
      broadcast(roomKey, {
        type: "passed",
        fromX,
        fromY,
        toId: target.id
      });
      return;
    }

    if (msg.type === "add_arrow" && msg.arrow) {
      state.arrows.push(msg.arrow);
      broadcast(roomKey, { type: "arrows", arrows: state.arrows }, ws);
      return;
    }

    if (msg.type === "undo_arrow") {
      state.arrows.pop();
      broadcast(roomKey, { type: "arrows", arrows: state.arrows });
      return;
    }

    if (msg.type === "clear_arrows") {
      state.arrows = [];
      broadcast(roomKey, { type: "arrows", arrows: state.arrows });
      return;
    }

    if (msg.type === "save_phase") {
      state.phases.push(snapshotTokens(state.tokens));
      broadcast(roomKey, { type: "phases", phases: state.phases });
      return;
    }

    if (msg.type === "reset_phases") {
      state.phases = [snapshotTokens(state.tokens)];
      broadcast(roomKey, { type: "phases", phases: state.phases });
      return;
    }

    if (msg.type === "play_phases") {
      broadcast(roomKey, { type: "play_phases", phases: state.phases });
      return;
    }

    if (msg.type === "leave_role") {
      if (ws.role !== null && state.roleOwners[String(ws.role)] === ws.clientId) {
        delete state.roleOwners[String(ws.role)];
        ws.role = null;
        ws.send(JSON.stringify({ type: "role_cleared" }));
        sendRoleUpdate(roomKey, state);
      }
      return;
    }

    if (msg.type === "reset_room") {
      // Only Host (or anyone if no Host is currently connected) can reset the whole room
      const hasHost = Boolean(state.roleOwners["0"]);
      if (hasHost && ws.role !== 0) {
        ws.send(JSON.stringify({ type: "error", message: "Only the Host can reset the room while a Host is active." }));
        return;
      }
      const fresh = createInitialState();
      state.tokens = fresh.tokens;
      state.ballCarrierId = fresh.ballCarrierId;
      state.arrows = [];
      state.phases = fresh.phases;
      state.roleOwners = {};
      for (const client of wss.clients) {
        if (client.readyState === 1 && client.roomKey === roomKey) {
          client.role = null;
        }
      }
      broadcast(roomKey, {
        type: "room_reset",
        tokens: state.tokens,
        ballCarrierId: state.ballCarrierId,
        arrows: state.arrows,
        phases: state.phases,
        roleOwners: state.roleOwners,
        playerCount: countClients(roomKey)
      });
      return;
    }
  });

  ws.on("close", () => {
    if (ws.role !== null && state.roleOwners[String(ws.role)] === ws.clientId) {
      delete state.roleOwners[String(ws.role)];
    }
    sendRoleUpdate(roomKey, state);
  });
});

function getLocalIP() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name]) {
      if (info.family === "IPv4" && !info.internal) {
        return info.address;
      }
    }
  }
  return "localhost";
}

server.listen(PORT, "0.0.0.0", () => {
  console.log("");
  console.log("==================================================");
  console.log("  Rugby 15v15 Strategy Board (31-Player Server)");
  console.log("==================================================");
  console.log(`  Open on this computer:   http://localhost:${PORT}`);
  console.log(`  Phones on same Wi-Fi:    http://${getLocalIP()}:${PORT}`);
  console.log("  Up to 31 devices: 1 Host + 15 Blue + 15 Red");
  console.log("==================================================");
  console.log("");
});
