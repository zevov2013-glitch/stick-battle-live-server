
import express from "express";
import cors from "cors";
import { WebcastPushConnection } from "tiktok-live-connector/legacy";

const app = express();
app.use(cors());
app.use(express.json());

const clients = new Set();
const teams = new Map();

let connection = null;
let username = "";
let reconnectTimer = null;
let reconnectDelay = 3000;
let generation = 0;
let connecting = false;

const MAX_RECONNECT_DELAY = 30000;

function broadcast(data) {
  const message = `data: ${JSON.stringify(data)}\n\n`;

  for (const client of clients) {
    try {
      client.write(message);
    } catch {
      clients.delete(client);
    }
  }
}

function status(state, message) {
  broadcast({
    type: "connection",
    status: state,
    message
  });
}

function giftPower(name) {
  const n = (name || "").toLowerCase();

  if (n.includes("universe")) return 30;
  if (n.includes("lion")) return 15;
  if (n.includes("galaxy")) return 8;
  if (n.includes("heart")) return 3;

  return 1;
}

function scheduleReconnect(myGeneration) {
  if (myGeneration !== generation || !username) return;
  if (reconnectTimer || connecting) return;

  const delay = reconnectDelay;

  status(
    "reconnecting",
    `Újracsatlakozás ${Math.round(delay / 1000)} másodperc múlva...`
  );

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectTikTok(myGeneration);
  }, delay);

  reconnectDelay = Math.min(
    reconnectDelay * 2,
    MAX_RECONNECT_DELAY
  );
}

async function connectTikTok(myGeneration) {
  if (myGeneration !== generation || !username || connecting) return;

  connecting = true;
  status("connecting", "Kapcsolódás a TikTok LIVE-hoz...");

  let currentConnection = null;

  try {
    currentConnection = new WebcastPushConnection(username);
    connection = currentConnection;

    currentConnection.on("disconnected", () => {
      if (myGeneration !== generation) return;

      connection = null;
      connecting = false;

      status("offline", "A TikTok kapcsolat megszakadt.");
      scheduleReconnect(myGeneration);
    });

    currentConnection.on("error", error => {
      if (myGeneration !== generation) return;

      console.error("TikTok hiba:", error.message);
      status("error", "TikTok kapcsolati hiba.");
    });

    currentConnection.on("chat", data => {
      if (myGeneration !== generation) return;

      const user = data.uniqueId || "Néző";
      const msg = (data.comment || "").toLowerCase().trim();

      if (msg === "!piros") teams.set(user, "red");
      if (msg === "!kek" || msg === "!kék") teams.set(user, "blue");

      broadcast({
        type: "notice",
        message: user + " csatlakozott!"
      });
    });

    currentConnection.on("gift", data => {
      if (myGeneration !== generation) return;

      // A sorozatos ajándékot csak a lezárásakor dolgozzuk fel.
      if (
        data.giftType === 1 &&
        data.repeatEnd === false
      ) {
        return;
      }

      const user = data.uniqueId || "Néző";

      broadcast({
        type: "gift",
        username: user,
        giftName: data.giftName || "Ajándék",
        power: giftPower(data.giftName),
        team: teams.get(user) || "red"
      });
    });

    await currentConnection.connect();

    if (myGeneration !== generation) {
      try {
        await currentConnection.disconnect();
      } catch {}
      return;
    }

    reconnectDelay = 3000;
    status("connected", "TikTok LIVE kapcsolódva!");

  } catch (error) {
    console.error("Kapcsolódási hiba:", error.message);

    if (myGeneration === generation) {
      connection = null;
      status("offline", "Nem sikerült kapcsolódni a TikTok LIVE-hoz.");
      scheduleReconnect(myGeneration);
    }
  } finally {
    connecting = false;
  }
}

// Főoldal
app.get("/", (req, res) => {
  res.send("Stick Battle LIVE szerver működik!");
});

// Kapcsolat állapota
app.get("/status", (req, res) => {
  res.json({
    connected: !!connection,
    username: username || null,
    reconnecting: !!reconnectTimer || connecting
  });
});

// SSE események
app.get("/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  clients.add(res);

  res.write(`data: ${JSON.stringify({
    type: "connection",
    status: connection ? "connected" : "offline",
    message: connection ? "TikTok kapcsolódva!" : "Várakozás a TikTok kapcsolatra..."
  })}\n\n`);

  req.on("close", () => {
    clients.delete(res);
  });
});

// TikTok kapcsolódás
app.post("/connect", async (req, res) => {
  const newUsername = (req.body.username || "")
    .replace("@", "")
    .trim();

  if (!newUsername) {
    return res.status(400).json({
      ok: false,
      message: "Hiányzó TikTok név!"
    });
  }

  generation++;
  const myGeneration = generation;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  const oldConnection = connection;
  connection = null;
  username = newUsername;
  connecting = false;

  if (oldConnection) {
    try {
      await oldConnection.disconnect();
    } catch {}
  }

  reconnectDelay = 3000;

  connectTikTok(myGeneration);

  res.json({
    ok: true,
    message: "TikTok kapcsolódás elindítva!"
  });
});

// SSE életjel
setInterval(() => {
  for (const client of clients) {
    try {
      client.write(": heartbeat\n\n");
    } catch {
      clients.delete(client);
    }
  }
}, 20000);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Stick Battle LIVE fut: " + PORT);
});
