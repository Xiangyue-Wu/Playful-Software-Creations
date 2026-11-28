import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const maxFileBytes = 8 * 1024 * 1024;
const maxEnvelopeBytes = maxFileBytes * 2 + 16384;
const filename = "contextsense-anki-sync.json";
const folder = new URL("https://dav.jianguoyun.com/dav/ContextSense%20Anki/");
const sharedFolder = new URL(encodeURIComponent("同步共享") + "/", folder);
const backupFolder = new URL(encodeURIComponent("web备份") + "/", folder);
const backupName = /^[0-9]{2}-[0-9]{2}-[0-9]{4}-web备份(?:-[0-9]{1,4})?\.json$/u;
const listRequest = '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>';
const mime = {
  "/styles.css": "text/css",
  "/app.js": "text/javascript",
  "/sync-core.js": "text/javascript",
  "/drive-sync.js": "text/javascript",
  "/bundled-backup.js": "text/javascript",
  "/sw.js": "text/javascript",
};
const strongTag = /^(?:"[\x21\x23-\x7e]*"|[A-Za-z0-9._-]+)$/;
const port = Number(process.env.ANKI_DRIVE_PORT || 3001);
const webRoot = new URL("../Web/", import.meta.url);
const pageUrl = new URL("ContextSenseAnki.html", webRoot);

function json(output, status, value) {
  output.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  output.end(JSON.stringify(value));
}

function readLimited(stream, maxBytes) {
  if (!stream) return Promise.resolve("");
  return (async () => {
    const chunks = [];
    let total = 0;
    for await (const chunk of stream) {
      total += chunk.byteLength;
      if (total > maxBytes) throw new RangeError("body length");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  })();
}

function driveLocation(target, method, name) {
  if (typeof name !== "string") return null;
  if (target === "backup") {
    if ((method === "MKCOL" || method === "PROPFIND") && !name) return backupFolder;
    if (["GET", "PUT", "DELETE"].includes(method) && backupName.test(name)) return new URL(encodeURIComponent(name), backupFolder);
    return null;
  }
  if (name) return null;
  if (target === "root" && method === "MKCOL") return folder;
  if (target === "legacy" && method === "GET") return new URL(filename, folder);
  if (target === "shared") {
    if (method === "MKCOL") return sharedFolder;
    if (method === "GET" || method === "PUT") return new URL(filename, sharedFolder);
  }
  return null;
}

export async function exchangeDrive(input) {
  const { method, validator, body, username, password, target = "shared", name = "" } = input || {};
  const url = driveLocation(target, method, name);
  if (input?.url !== undefined || !url ||
    typeof username !== "string" || username.length > 512 || !/^[^@\s:]+@[^@\s:]+$/.test(username) ||
    typeof password !== "string" || !password || password.length > 1024 ||
    typeof validator !== "string" || typeof body !== "string" ||
    (method === "PUT" ? validator !== "*" && !strongTag.test(validator) : Boolean(validator || body))) {
    return { status: 400, etag: "", body: "" };
  }
  if (Buffer.byteLength(body) > maxFileBytes) return { status: 413, etag: "", body: "" };
  const headers = {
    Authorization: "Basic " + Buffer.from(username + ":" + password).toString("base64"),
    Accept: "application/json",
    "Cache-Control": "no-cache",
  };
  if (method === "PUT") {
    headers[validator === "*" ? "If-None-Match" : "If-Match"] = validator;
    headers["Content-Type"] = "application/json; charset=utf-8";
  }
  if (method === "PROPFIND") {
    headers.Depth = "1";
    headers.Accept = "application/xml, text/xml";
    headers["Content-Type"] = "application/xml; charset=utf-8";
  }
  try {
    const upstream = await fetch(url, {
      method, headers, body: method === "PUT" ? body : method === "PROPFIND" ? listRequest : undefined, redirect: "manual",
      signal: AbortSignal.timeout(45000),
    });
    const etag = upstream.headers.get("ETag") || "";
    if ((method === "GET" && upstream.status === 200) || (method === "PROPFIND" && upstream.status === 207)) {
      return { status: upstream.status, etag, body: await readLimited(upstream.body, maxFileBytes) };
    }
    if (upstream.body) await upstream.body.cancel();
    return { status: upstream.status, etag, body: "" };
  } catch (error) {
    return { status: error instanceof RangeError ? 413 : 0, etag: "", body: "" };
  }
}

const server = createServer(async (request, response) => {
  const host = request.headers.host;
  if (host !== "localhost:" + port && host !== "127.0.0.1:" + port) {
    response.writeHead(403).end();
    return;
  }
  const origin = "http://" + host;
  const pathname = new URL(request.url, origin).pathname;
  if (pathname === "/api/drive" && request.method === "POST" && request.headers.origin === origin &&
    String(request.headers["content-type"]).startsWith("application/json")) {
    if (Number(request.headers["content-length"]) > maxEnvelopeBytes) {
      json(response, 413, {});
      return;
    }
    try {
      const input = JSON.parse(await readLimited(request, maxEnvelopeBytes));
      json(response, 200, await exchangeDrive(input));
    } catch (error) {
      json(response, error instanceof RangeError ? 413 : 400, {});
    }
    return;
  }
  if (request.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    try {
      const page = await readFile(pageUrl);
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }).end(page);
    } catch {
      response.writeHead(404).end();
    }
  } else if (request.method === "GET" && Object.prototype.hasOwnProperty.call(mime, pathname)) {
    try {
      const bytes = await readFile(new URL(pathname.slice(1), webRoot));
      response.writeHead(200, { "Content-Type": mime[pathname] + "; charset=utf-8", "Cache-Control": "no-cache" }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  } else {
    response.writeHead(404).end();
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(port, "127.0.0.1", () => {
    const address = "http://localhost:" + port;
    console.log("Nutstore sync: " + address);
    if (process.platform === "win32" && process.argv.includes("--open")) {
      execFile("rundll32.exe", ["url.dll,FileProtocolHandler", address], { windowsHide: true });
    }
  });
}
