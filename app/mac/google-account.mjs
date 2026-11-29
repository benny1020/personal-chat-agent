import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
const exec = promisify(execFile);
const service = "dev.personalagent.jjokji.google";
function config() {
  const id = process.env.JJOKJI_GOOGLE_CLIENT_ID,
    secret = process.env.JJOKJI_GOOGLE_CLIENT_SECRET;
  if (!id || !secret)
    throw Error(
      "맥에 Google 데스크톱 OAuth 앱의 ID와 비밀 키를 설정해 주세요.",
    );
  return { client_id: id, client_secret: secret };
}
async function tokenRequest(fields) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ ...config(), ...fields }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Google 계정 연결을 확인해 주세요.");
  return response.json();
}
async function saved() {
  try {
    return (
      await exec(
        "/usr/bin/security",
        [
          "find-generic-password",
          "-s",
          service,
          "-a",
          config().client_id,
          "-w",
        ],
        { timeout: 15000 },
      )
    ).stdout.trim();
  } catch {
    throw Error("맥에서 npm run google:connect로 계정을 연결해 주세요.");
  }
}
export function googleAccess() {
  let cached,
    expires = 0;
  return async () => {
    // Check the Keychain entry on every action so disconnect takes effect immediately.
    const refresh = await saved(),
      digest = createHash("sha256").update(refresh).digest("hex");
    if (cached?.digest === digest && Date.now() < expires) return cached.token;
    const result = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: refresh,
    });
    cached = { digest, token: result.access_token };
    expires = Date.now() + (result.expires_in - 60) * 1000;
    return cached.token;
  };
}
async function link() {
  const settings = config(),
    state = randomBytes(32).toString("hex"),
    verifier = randomBytes(48).toString("base64url");
  const completion = Promise.withResolvers();
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/callback") {
      res.writeHead(404).end();
      return;
    }
    if (url.searchParams.get("state") !== state) {
      res.writeHead(400).end();
      return;
    }
    res
      .writeHead(200, {
        "content-type": "text/plain;charset=utf-8",
        "cache-control": "no-store",
      })
      .end("맥 터미널에서 연결 결과를 확인한 뒤 이 창을 닫으세요.");
    if (url.searchParams.has("code"))
      completion.resolve(url.searchParams.get("code"));
    else completion.reject(Error("Google 연결을 취소했어요."));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const redirect = "http://127.0.0.1:" + server.address().port + "/callback";
  const timer = setTimeout(
    () => completion.reject(Error("Google 연결 시간이 끝났어요.")),
    180000,
  );
  try {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: settings.client_id,
      redirect_uri: redirect,
      response_type: "code",
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      access_type: "offline",
      prompt: "consent",
      scope: [
        "gmail.readonly",
        "gmail.send",
        "calendar.events",
        "drive.readonly",
      ]
        .map((s) => "https://www.googleapis.com/auth/" + s)
        .join(" "),
    }).toString();
    const [code] = await Promise.all([
      completion.promise,
      exec("/usr/bin/open", [url.href]),
    ]);
    const { refresh_token: refresh } = await tokenRequest({
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
      grant_type: "authorization_code",
    });
    if (
      !/^[\w./~-]+$/.test(refresh ?? "") ||
      !/^[\w.-]+$/.test(settings.client_id)
    )
      throw Error("Google이 반환한 계정 키를 저장할 수 없어요.");
    const child = spawn("/usr/bin/security", ["-i"], {
      stdio: ["pipe", "ignore", "ignore"],
    });
    const finished = once(child, "close");
    child.stdin.end(
      "add-generic-password -U -s " +
        service +
        " -a " +
        settings.client_id +
        ' -w "' +
        refresh +
        '"\n',
    );
    if ((await finished)[0] !== 0 || (await saved()) !== refresh)
      throw Error("Keychain에 계정을 저장하지 못했어요.");
    console.log("Google 계정을 연결했어요.");
  } finally {
    clearTimeout(timer);
    server.closeAllConnections();
    server.close();
  }
}
async function disconnect() {
  const refresh = await saved();
  const response = await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    body: new URLSearchParams({ token: refresh }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok && response.status !== 400)
    throw Error("Google 권한 철회를 확인할 수 없어요.");
  await exec("/usr/bin/security", [
    "delete-generic-password",
    "-s",
    service,
    "-a",
    config().client_id,
  ]);
  console.log("Google 연결을 해제했어요.");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv[2] === "disconnect") await disconnect();
    else await link();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
