
import express from "express";
import cors from "cors";
import { WebcastPushConnection } from "tiktok-live-connector/legacy";
const app = express();
app.use(cors());
app.use(express.json());

const clients = new Set();
const teams = new Map();
let connection = null;

function broadcast(data) {
  for (const client of clients) {
    client.write(`data: ${JSON.stringify(data)}\n\n`);
  }
}

function giftPower(name) {
  const n = (name || "").toLowerCase();
  if (n.includes("universe")) return 30;
  if (n.includes("lion")) return 15;
  if (n.includes("galaxy")) return 8;
  if (n.includes("heart")) return 3;
  return 1;
}

app.get("/", (req, res) => {
  res.send("Stick Battle LIVE szerver működik!");
});

app.get("/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  clients.add(res);
  req.on("close", () => clients.delete(res));
});

app.post("/connect", async (req, res) => {
  const username = (req.body.username || "").replace("@", "").trim();

  if (!username) {
    return res.status(400).json({ message: "Hiányzó TikTok név!" });
  }

  try {
    if (connection) {
      try { await connection.disconnect(); } catch {}
    }

    connection = new WebcastPushConnection(username);
    await connection.connect();

    connection.on("chat", data => {
      const user = data.uniqueId || "Néző";
      const msg = (data.comment || "").toLowerCase().trim();

      if (msg === "!piros") teams.set(user, "red");
      if (msg === "!kek" || msg === "!kék") teams.set(user, "blue");

      broadcast({
        type: "notice",
        message: user + " csatlakozott!"
      });
    });

    connection.on("gift", data => {
      const user = data.uniqueId || "Néző";

      broadcast({
        type: "gift",
        username: user,
        giftName: data.giftName || "Ajándék",
        power: giftPower(data.giftName),
        team: teams.get(user) || "red"
      });
    });

    res.json({
      ok: true,
      message: "TikTok LIVE kapcsolódva!"
    });

  } catch (error) {
    res.status(500).json({
      ok: false,
      message: error.message
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Stick Battle LIVE fut: " + PORT);
});
