import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dataPath = join(root, "data", "crm.json");
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 4317);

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

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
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
  console.log(`http://0.0.0.0:${port}`);
});
