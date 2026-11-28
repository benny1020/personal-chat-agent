import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import ipaddr from "ipaddr.js";

export function webURL(raw, localOrigins = []) {
  const url = new URL(raw);
  const local =
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    localOrigins.includes(url.origin);
  if (
    url.username ||
    url.password ||
    (!local && url.protocol !== "https:") ||
    (!local &&
      (url.hostname === "localhost" || url.hostname.endsWith(".localhost")))
  ) {
    throw Error("공개 HTTPS 주소를 입력해 주세요.");
  }
  return url;
}

// The browser uses this per-task loopback proxy even for redirects. DNS answers
// are checked once and sockets connect to the selected IP, not a second lookup.
export async function createSiteProxy(origins, localOrigins = []) {
  const targets = new Map();
  for (const origin of origins) {
    const url = webURL(origin, localOrigins);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = await lookup(host, { all: true, order: "ipv4first" });
    const local = localOrigins.includes(url.origin) && host === "127.0.0.1";
    const address = addresses.find(
      ({ address }) => local || ipaddr.process(address).range() === "unicast",
    );
    if (!address)
      throw Error("샌드박스에서 이 네트워크 주소에 접근할 수 없어요.");
    targets.set(url.origin, {
      host: address.address,
      port: Number(url.port || (url.protocol === "https:" ? 443 : 80)),
    });
  }
  const sockets = new Set();
  function track(socket) {
    sockets.add(socket);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => sockets.delete(socket));
    return socket;
  }
  const server = createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const target = targets.get(url.origin);
    if (url.protocol !== "http:" || !target || url.username || url.password) {
      res.writeHead(403).end();
      return;
    }
    const headers = { ...req.headers, host: url.host };
    delete headers["proxy-authorization"];
    delete headers["proxy-connection"];
    const upstream = httpRequest(
      {
        ...target,
        method: req.method,
        path: url.pathname + url.search,
        headers,
        agent: false,
      },
      (incoming) => {
        res.writeHead(incoming.statusCode, incoming.headers);
        incoming.pipe(res);
      },
    );
    upstream.on("socket", track);
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  server.on("connection", track);
  server.on("connect", (req, socket, head) => {
    let url;
    try {
      url = new URL("https://" + req.url);
    } catch {
      socket.destroy();
      return;
    }
    const target = targets.get(url.origin);
    if (
      !target ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const upstream = track(connect(target));
    socket.once("close", () => upstream.destroy());
    upstream.once("close", () => socket.destroy());
    upstream.once("connect", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port,
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
