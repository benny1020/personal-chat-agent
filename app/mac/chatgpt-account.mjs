import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { createServer } from "node:http";
import { chmodSync, closeSync, mkdirSync, openSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createRemoteJWKSet, jwtVerify } from "jose";
const issuer = "https://auth.openai.com",
  resource = "https://api.openai.com/v1";
const tokenEndpoint = issuer + "/api/accounts/oauth/token",
  direct = "chatgpt.tokens.use.direct";
const scopes = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  direct,
];
const random = () => randomBytes(32).toString("base64url");
const directory = () =>
  process.env.JJOKJI_DATA_DIR ||
  join(homedir(), "Library", "Application Support", "Jjokji");
export function hasChatGPTAccount() {
  if (!existsSync(join(directory(), "chatgpt.sqlite"))) return false;
  const db = new DatabaseSync(join(directory(), "chatgpt.sqlite"), {
    readOnly: true,
  });
  try {
    return Boolean(record(db).refresh);
  } finally {
    db.close();
  }
}
function vault() {
  const dir = directory();
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const file = join(dir, "chatgpt.sqlite");
  closeSync(openSync(file, "a", 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS account(id INTEGER PRIMARY KEY, host TEXT NOT NULL, record TEXT)",
  );
  db.prepare("INSERT OR IGNORE INTO account VALUES(1,?,NULL)").run(
    "urn:uuid:" + randomUUID(),
  );
  return db;
}
function record(db) {
  const row = db.prepare("SELECT * FROM account WHERE id=1").get();
  return { host: row.host, ...JSON.parse(row.record || "{}") };
}
function save(db, data) {
  db.prepare("UPDATE account SET record=? WHERE id=1").run(
    JSON.stringify(data),
  );
}
async function post(url, fields) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(18000),
  });
  if (!res.ok)
    throw Error("ChatGPT 세션을 확인해 주세요 (" + res.status + ").");
  return res;
}
async function discovery() {
  const meta = await (
    await fetch(issuer + "/.well-known/openid-configuration", {
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    })
  ).json();
  if (
    meta.issuer !== issuer ||
    new URL(meta.jwks_uri).origin !== issuer ||
    new URL(meta.revocation_endpoint).origin !== issuer
  )
    throw Error("ChatGPT 인증 서버를 확인할 수 없어요.");
  return meta;
}
async function locked(fn) {
  const db = vault();
  try {
    db.exec("BEGIN IMMEDIATE");
    const value = await fn(db, record(db));
    db.exec("COMMIT");
    return value;
  } finally {
    db.close();
  }
}
function session(old, tokens) {
  const granted = tokens.scope?.split(/\s+/) ?? old.scopes;
  if (
    !granted?.includes(direct) ||
    !tokens.access_token ||
    !Number.isFinite(tokens.expires_in)
  )
    throw Error("ChatGPT 구독 사용 권한을 확인해 주세요.");
  const refresh = tokens.refresh_token || old.refresh;
  if (!refresh) throw Error("ChatGPT 재연결이 필요해요.");
  return {
    ...old,
    access: tokens.access_token,
    refresh,
    identity: tokens.id_token || old.identity,
    scopes: granted,
    expires: Date.now() + tokens.expires_in * 1000,
  };
}
// The SQLite writer lock also serializes refresh-token rotation with sign-in and sign-out.
export function chatGPTAccess() {
  let pending;
  return () =>
    (pending ??= locked(async (db, old) => {
      if (!old.refresh)
        throw Error("맥에서 npm run chatgpt:connect로 루프리에 로그인해 주세요.");
      if (old.expires > Date.now() + 60000) return old.access;
      const response = await post(tokenEndpoint, {
        grant_type: "refresh_token",
        refresh_token: old.refresh,
        client_id: old.client,
        resource,
      });
      const next = session(old, await response.json());
      save(db, next);
      return next.access;
    }).finally(() => {
      pending = undefined;
    }));
}
async function signIn() {
  return locked(async (db, old) => {
    const state = random(),
      nonce = random(),
      verifier = random(),
      callback = Promise.withResolvers();
    const server = createServer((req, res) => {
      const u = new URL(req.url, "http://127.0.0.1");
      if (
        req.method !== "GET" ||
        u.pathname !== "/auth/callback" ||
        u.searchParams.get("state") !== state
      ) {
        res.writeHead(400).end();
        return;
      }
      res
        .writeHead(200, {
          "content-type": "text/plain;charset=utf-8",
          "cache-control": "no-store",
        })
        .end("루프리의 맥 터미널에서 연결 결과를 확인하세요.");
      const code = u.searchParams.get("code"),
        issued = u.searchParams.get("client_id");
      if (
        !code ||
        u.searchParams.has("error") ||
        (old.client && issued && issued !== old.client) ||
        !(issued || old.client) ||
        (issued || old.client) === "dynamic_agent_client"
      )
        callback.reject(Error("ChatGPT 연결을 완료하지 않았어요."));
      else callback.resolve({ code, client: issued || old.client });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const redirect =
      "http://127.0.0.1:" + server.address().port + "/auth/callback";
    const timeout = setTimeout(
      () => callback.reject(Error("ChatGPT 로그인 시간이 끝났어요.")),
      180000,
    );
    try {
      const url = new URL(issuer + "/api/accounts/authorize");
      url.search = new URLSearchParams({
        client_id: old.client || "dynamic_agent_client",
        ...(!old.client
          ? { agent_name_hint: "루프리" }
          : old.identity
            ? { id_token_hint: old.identity }
            : {}),
        ext_agent_host_id: old.host,
        response_type: "code",
        redirect_uri: redirect,
        scope: scopes.join(" "),
        resource,
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
      const [{ code, client }] = await Promise.all([
        callback.promise,
        promisify(execFile)("/usr/bin/open", [url.href]),
      ]);
      const tokens = await (
        await post(tokenEndpoint, {
          grant_type: "authorization_code",
          client_id: client,
          code,
          code_verifier: verifier,
          redirect_uri: redirect,
          resource,
        })
      ).json();
      const meta = await discovery();
      const { payload } = await jwtVerify(
        tokens.id_token,
        createRemoteJWKSet(new URL(meta.jwks_uri)),
        { issuer, audience: client, requiredClaims: ["exp", "sub", "nonce"] },
      );
      if (payload.nonce !== nonce || (old.sub && payload.sub !== old.sub))
        throw Error("ChatGPT 계정을 확인해 주세요.");
      save(db, session({ client, sub: payload.sub }, tokens));
    } finally {
      clearTimeout(timeout);
      server.closeAllConnections();
      server.close();
    }
  });
}
async function signOut() {
  await locked(async (db, old) => {
    if (old.refresh) {
      const meta = await discovery();
      await post(meta.revocation_endpoint, {
        token: old.refresh,
        token_type_hint: "refresh_token",
        client_id: old.client,
      });
    }
    save(db, { client: old.client, sub: old.sub });
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv[2] === "models") {
      const res = await fetch(resource + "/models", {
        headers: { authorization: "Bearer " + (await chatGPTAccess()()) },
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) throw Error("모델 목록을 읽을 수 없어요.");
      for (const model of (await res.json()).data) console.log(model.id);
    } else if (process.argv[2] === "disconnect") {
      await signOut();
      console.log("ChatGPT 연결을 끊었어요.");
    } else {
      await signIn();
      console.log("루프리의 ChatGPT 구독 연결을 마쳤어요.");
    }
  } catch {
    console.error(
      "ChatGPT 연결을 마치지 못했어요. 네트워크·계정 동의를 확인하고 다시 시도해 주세요.",
    );
    process.exitCode = 1;
  }
}
