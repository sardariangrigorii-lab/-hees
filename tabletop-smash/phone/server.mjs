// [ТЗ3 TBL-05…08] Local table operator and six single-use seat invitations.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { readFile } from "node:fs/promises";
import { WebSocketServer, WebSocket } from "ws";
import QRCode from "qrcode";
const port = Number(process.env.TABLETOP_PORT || 8031);
const address =
  process.env.TABLETOP_ADDRESS ||
  Object.values(networkInterfaces())
    .flat()
    .find((n) => n.family === "IPv4" && !n.internal)?.address ||
  "127.0.0.1";
let base;
const key = () => randomBytes(20).toString("base64url"),
  operator = key();
const root = new URL("../", import.meta.url),
  game = new URL("dist/Tabletop-Smash-Arena.html", root);
const oldArt = JSON.parse(await readFile(new URL("assets.json", root)));
let seats = [],
  host;
const send = (peer, msg) => {
  if (peer?.readyState === WebSocket.OPEN) peer.send(JSON.stringify(msg));
};
function discard() {
  for (const seat of seats) seat.peer?.close(1000);
  seats = [];
}
async function invitation(seat) {
  const dest = new URL("/phone", base);
  dest.searchParams.set("s", seat.s);
  dest.hash = "k=" + seat.invite;
  return {
    s: seat.s,
    url: dest.href,
    qr: await QRCode.toDataURL(dest.href, { width: 152, margin: 3 }),
  };
}
async function release(seat) {
  if (!seat) return;
  seat.peer?.close();
  seat.peer = null;
  seat.resume = null;
  seat.invite = key();
  const invite = await invitation(seat);
  if (seats[seat.s - 1] === seat)
    send(host, { t: "invite", s: seat.s, invite });
}
const files = new Map([
  ["/", game],
  ["/phone", new URL("controller.html", import.meta.url)],
]);
for (const name of [
  "brass-halberd",
  "granite-drum",
  "raven-axe",
  "atlas-lift",
  "ash-undertow",
  "slate-vise",
])
  files.set("/art/" + name, new URL("art/" + name + ".webp", root));
const oldNames = [
  "iron-jackal",
  "glass-viper",
  "cinder-rhino",
  "volt-mantis",
  "crimson-scarab",
  "frost-bull",
];
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  try {
    if (!files.has(path) && !oldNames.includes(path.replace(/^\/art\//, ""))) {
      res.writeHead(404).end();
      return;
    }
    const picture = path.startsWith("/art/"),
      asset = files.get(path);
    const data = asset
      ? await readFile(asset)
      : Buffer.from(
          oldArt[oldNames.indexOf(path.slice(5))].tex.split(",")[1],
          "base64",
        );
    res
      .writeHead(200, {
        "content-type": picture
          ? asset
            ? "image/webp"
            : "image/png"
          : "text/html; charset=utf-8",
        "cache-control": picture ? "public, max-age=3600" : "no-store",
        "referrer-policy": "no-referrer",
      })
      .end(data);
  } catch {
    res.writeHead(503).end("Build the game with npm run build first.");
  }
});
const ws = new WebSocketServer({ noServer: true, maxPayload: 8192 });
server.on("upgrade", (req, socket, head) => {
  let origin;
  try {
    origin = new URL(req.headers.origin);
  } catch {
    socket.destroy();
    return;
  }
  if (req.url !== "/play" || origin.host !== req.headers.host) {
    socket.destroy();
    return;
  }
  ws.handleUpgrade(req, socket, head, (p) => ws.emit("connection", p));
});
ws.on("connection", (peer) => {
  let seat;
  peer.on("error", () => {});
  peer.on("message", async (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m.t !== "string") return;
    if (m.t === "host" && m.key === operator && !host) {
      host = peer;
      send(peer, { t: "online" });
      return;
    }
    if (peer === host) {
      if (m.t === "match") {
        discard();
        const current = seats;
        for (let i = 1; i <= Math.max(0, Math.min(6, Number(m.n) | 0)); i++)
          current.push({ s: i, invite: key() });
        const invitations = await Promise.all(current.map(invitation));
        if (current === seats) send(host, { t: "invitations", invitations });
      } else if (["seat", "hap", "st"].includes(m.t))
        send(seats[m.s - 1]?.peer, m);
      else if (m.t === "release") {
        await release(seats[m.s - 1]);
      }
      return;
    }
    if (m.t === "ping") {
      send(peer, { t: "pong", c: m.c });
      return;
    }
    if (m.t === "join") {
      const s = seats[Number(m.s) - 1];
      if (
        !s ||
        !host ||
        (s.peer && s.peer !== peer) ||
        !((s.invite && s.invite === m.k) || (s.resume && s.resume === m.k))
      ) {
        send(peer, {
          t: "seat",
          error: "Место занято или приглашение устарело",
        });
        return;
      }
      if (seat && seat !== s) return;
      seat = s;
      s.invite = null;
      s.peer = peer;
      s.resume ??= key();
      send(peer, { t: "session", k: s.resume });
      send(host, {
        t: "join",
        s: s.s,
        name: String(m.name || "Игрок").slice(0, 14),
      });
      return;
    }
    if (!seat || seat.peer !== peer || !host) return;
    if (m.t === "in" && [m.x, m.y, m.b, m.q].every(Number.isFinite)) {
      if (m.q <= (peer.seq ?? -1)) return;
      peer.seq = m.q;
      send(host, {
        t: "in",
        s: seat.s,
        x: Math.max(-1, Math.min(1, m.x)),
        y: Math.max(-1, Math.min(1, m.y)),
        b: m.b & 31,
      });
    } else if (m.t === "pick" && typeof m.m === "string")
      send(host, { t: "pick", s: seat.s, m: m.m.slice(0, 30) });
    else if (m.t === "ready") send(host, { t: "ready", s: seat.s });
    else if (m.t === "leave") {
      send(host, { t: "leave", s: seat.s });
      await release(seat);
    }
  });
  peer.on("close", () => {
    if (host === peer) {
      host = null;
      discard();
    } else if (seat?.peer === peer) {
      seat.peer = null;
      send(host, { t: "disconnect", s: seat.s });
    }
  });
});
server.listen(port, "0.0.0.0", () => {
  const bound = server.address().port;
  base = new URL("http://" + address + ":" + bound);
  console.log(
    "Откройте на компьютере стола http://127.0.0.1:" +
      bound +
      "/?table=1#host=" +
      operator,
  );
});
