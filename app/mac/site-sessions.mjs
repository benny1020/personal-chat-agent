import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
const exec = promisify(execFile);
const service = "dev.personalagent.jjokji.site-keys";
async function keychain(create) {
  const read = async () => {
    const { stdout } = await exec(
      "/usr/bin/security",
      ["find-generic-password", "-s", service, "-a", "browser", "-w"],
      { timeout: 12000 },
    );
    if (!/^[a-f0-9]{64}$/.test(stdout.trim()))
      throw Error("사이트 키 형식을 확인해 주세요.");
    return Buffer.from(stdout.trim(), "hex");
  };
  try {
    return await read();
  } catch (error) {
    if (!create || error.code !== 44)
      throw Error("맥 Keychain의 사이트 키를 열 수 없어요.");
  }
  const child = spawn("/usr/bin/security", ["-i"], {
    stdio: ["pipe", "ignore", "ignore"],
    timeout: 12000,
  });
  const done = once(child, "close");
  child.stdin.on("error", () => {});
  child.stdin.end(
    "add-generic-password -s " +
      service +
      " -a browser -w " +
      randomBytes(32).toString("hex") +
      "\n",
  );
  await done;
  return read();
}
export function siteSessions(db, getKey = keychain) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS site_sessions(origin TEXT PRIMARY KEY,cipher BLOB NOT NULL)",
  );
  return {
    origins: () =>
      db
        .prepare("SELECT origin FROM site_sessions ORDER BY origin")
        .all()
        .map((r) => r.origin),
    remove: (origin) =>
      db.prepare("DELETE FROM site_sessions WHERE origin=?").run(origin),
    async save(origin, input) {
      const host = new URL(origin).hostname;
      const cookies = input
        .filter(
          (c) =>
            c.domain.replace(/^\./, "") === host &&
            !c.partitionKey &&
            c.secure &&
            (c.expires === -1 || c.expires > Date.now() / 1000),
        )
        .map((c) => ({ ...c, domain: host }));
      if (!cookies.length)
        throw Error("이 HTTPS 사이트에 저장할 로그인 쿠키가 없어요.");
      const raw = Buffer.from(JSON.stringify(cookies));
      if (raw.length > 256 * 1024) throw Error("사이트 세션이 너무 커요.");
      const key = await getKey(true),
        iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(origin));
      const encrypted = Buffer.concat([cipher.update(raw), cipher.final()]);
      db.prepare("INSERT OR REPLACE INTO site_sessions VALUES(?,?)").run(
        origin,
        Buffer.concat([iv, cipher.getAuthTag(), encrypted]),
      );
    },
    async read(origin) {
      const row = db
        .prepare("SELECT cipher FROM site_sessions WHERE origin=?")
        .get(origin);
      if (!row) return [];
      const data = Buffer.from(row.cipher),
        key = await getKey(false),
        dec = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
      dec.setAAD(Buffer.from(origin));
      dec.setAuthTag(data.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([dec.update(data.subarray(28)), dec.final()]),
      ).filter((c) => c.expires === -1 || c.expires > Date.now() / 1000);
    },
  };
}
