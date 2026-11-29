import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdirSync,
  linkSync,
  writeFileSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
export const dataDirectory = () =>
  process.env.JJOKJI_DATA_DIR ||
  join(homedir(), "Library", "Application Support", "Jjokji");
export function pairingKey(directory, configured = process.env.CHAT_APP_TOKEN) {
  if (configured) {
    if (configured.length < 32)
      throw Error("연결 키는 32자 이상이어야 합니다.");
    return configured;
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, "connection-key");
  const load = () => {
    const value = readFileSync(path, "utf8").trim();
    if (!/^[a-f0-9]{64}$/.test(value))
      throw Error("저장된 맥 연결 키를 확인해 주세요.");
    return value;
  };
  try {
    return load();
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, randomBytes(32).toString("hex"), {
    flag: "wx",
    mode: 0o600,
  });
  try {
    linkSync(tmp, path);
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
  } finally {
    unlinkSync(tmp);
  }
  return load();
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(pairingKey(dataDirectory()));
