import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dataPath = join(root, "data", "crm.json");
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 4317);
const crmUser = process.env.CRM_USER || "";
const crmPassword = process.env.CRM_PASSWORD || "";
const sessionSecret = process.env.CRM_SESSION_SECRET || "";
const loginReady = Boolean(crmUser && crmPassword && sessionSecret);

const clientStatuses = ["anfrage", "angebot", "aktiv", "pause", "beendet"];
const contractStatuses = ["entwurf", "aktiv", "beendet"];
const projectStatuses = ["geplant", "laufend", "abgeschlossen"];

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function text(value, max) {
  return String(value ?? "").slice(0, max);
}

function rows(list, map) {
  if (!Array.isArray(list)) return [];
  return list.map(map);
}

function sanitizeClients(clients) {
  if (!Array.isArray(clients)) return null;
  return clients.map((client) => {
    const company = text(client.company, 200).trim();
    if (!company) {
      throw new Error("Firmenname fehlt");
    }
    return {
      id: text(client.id, 80) || crypto.randomUUID(),
      status: clientStatuses.includes(client.status) ? client.status : "anfrage",
      company,
      street: text(client.street, 200),
      zip: text(client.zip, 20),
      city: text(client.city, 120),
      website: text(client.website, 300),
      email: text(client.email, 200),
      phone: text(client.phone, 80),
      notes: text(client.notes, 4000),
      contacts: rows(client.contacts, (item) => ({
        id: text(item.id, 80) || crypto.randomUUID(),
        name: text(item.name, 200),
        role: text(item.role, 200),
        email: text(item.email, 200),
        phone: text(item.phone, 80),
      })),
      contracts: rows(client.contracts, (item) => ({
        id: text(item.id, 80) || crypto.randomUUID(),
        title: text(item.title, 200),
        started: text(item.started, 20),
        status: contractStatuses.includes(item.status) ? item.status : "entwurf",
      })),
      projects: rows(client.projects, (item) => ({
        id: text(item.id, 80) || crypto.randomUUID(),
        name: text(item.name, 200),
        status: projectStatuses.includes(item.status) ? item.status : "geplant",
        note: text(item.note, 1000),
      })),
    };
  });
}

async function readState() {
  return JSON.parse(await readFile(dataPath, "utf8"));
}

function same(left, right) {
  const a = createHash("sha256").update(String(left)).digest();
  const b = createHash("sha256").update(String(right)).digest();
  return timingSafeEqual(a, b);
}

function sessionToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + 14 * 24 * 60 * 60 * 1000 }),
  ).toString("base64url");
  const sig = createHmac("sha256", sessionSecret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function sessionValid(header) {
  if (!loginReady) return false;
  const match = String(header || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("crm="));
  if (!match) return false;
  const token = decodeURIComponent(match.slice(4));
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", sessionSecret).update(payload).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof data.exp === "number" && data.exp > Date.now();
  } catch {
    return false;
  }
}

function sessionCookie(token, req) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `crm=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`;
}

async function readLimited(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function loginPage(failed) {
  const message = !loginReady
    ? "<p class=\"error\">Anmeldung ist noch nicht eingerichtet.</p>"
    : failed
      ? "<p class=\"error\">Benutzername oder Passwort ist falsch.</p>"
      : "";
  return `<!DOCTYPE html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Anmeldung · CRM</title>
    <link rel="stylesheet" href="/app.css" />
  </head>
  <body>
    <main class="gate">
      <p class="word">CRM</p>
      <p class="by">von IVEM</p>
      <h1>Anmeldung</h1>
      <form method="post" action="/api/login">
        <label>Benutzername
          <input name="user" autocomplete="username" required />
        </label>
        <label>Passwort
          <input name="password" type="password" autocomplete="current-password" required />
        </label>
        <button class="primary" type="submit">Anmelden</button>
      </form>
      ${message}
    </main>
  </body>
</html>`;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === "/api/login" && req.method === "POST") {
      const raw = await readLimited(req, 8_000);
      const form = new URLSearchParams(raw || "");
      const accepted = loginReady
        && same(form.get("user") || "", crmUser)
        && same(form.get("password") || "", crmPassword);
      if (!accepted) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        send(res, loginReady ? 401 : 503, loginPage(true), "text/html; charset=utf-8");
        return;
      }
      res.setHeader("Set-Cookie", sessionCookie(sessionToken(), req));
      res.writeHead(303, { Location: "/" });
      res.end();
      return;
    }
    if (url.pathname === "/api/logout" && req.method === "POST") {
      res.setHeader("Set-Cookie", "crm=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
      res.writeHead(303, { Location: "/" });
      res.end();
      return;
    }
    const signedIn = sessionValid(req.headers.cookie);
    if (!signedIn && url.pathname !== "/app.css") {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        send(res, 200, loginPage(false), "text/html; charset=utf-8");
        return;
      }
      send(res, 401, JSON.stringify({ error: "Anmeldung erforderlich" }));
      return;
    }
    if (url.pathname === "/api/state" && req.method === "GET") {
      send(res, 200, JSON.stringify(await readState()));
      return;
    }
    if (url.pathname === "/api/state" && req.method === "PUT") {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1_000_000) {
          send(res, 413, JSON.stringify({ error: "Zu groß" }));
          return;
        }
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        send(res, 400, JSON.stringify({ error: "Ungültiges JSON" }));
        return;
      }
      let clients;
      try {
        clients = sanitizeClients(body.clients);
      } catch (error) {
        send(res, 400, JSON.stringify({ error: error.message }));
        return;
      }
      if (!clients) {
        send(res, 400, JSON.stringify({ error: "clients fehlt" }));
        return;
      }
      const current = await readState();
      const saved = { workspace: current.workspace, clients };
      await writeFile(dataPath, `${JSON.stringify(saved, null, 2)}\n`);
      send(res, 200, JSON.stringify(saved));
      return;
    }

    const requestPath = url.pathname === "/" ? "/index.html" : url.pathname;
    if (requestPath.includes("..")) {
      send(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    const full = join(publicDir, requestPath);
    if (!full.startsWith(publicDir)) {
      send(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    const file = await readFile(full);
    send(res, 200, file, types[extname(full)] || "application/octet-stream");
  } catch (error) {
    if (error.code === "ENOENT") {
      send(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    console.error(error);
    send(res, 500, JSON.stringify({ error: "Serverfehler" }));
  }
});

server.listen(port, "0.0.0.0", () => {
  if (!loginReady) console.error("CRM login is not configured");
  console.log(`http://0.0.0.0:${port}`);
});
