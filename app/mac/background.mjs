import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDirectory } from "./pairing.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const label = "dev.personalagent.jjokji.host",
  domain = "gui/" + process.getuid(),
  job = domain + "/" + label;
const plist = join(homedir(), "Library", "LaunchAgents", label + ".plist");
const dir = dataDirectory(),
  config = join(dir, "host.env");
const xml = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const argv = [
  process.execPath,
  "--env-file-if-exists=" + config,
  join(root, "app/mac/start.mjs"),
];
const content =
  '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>' +
  "<key>Label</key><string>" +
  label +
  "</string><key>ProgramArguments</key><array>" +
  argv.map((s) => "<string>" + xml(s) + "</string>").join("") +
  "</array>" +
  "<key>WorkingDirectory</key><string>" +
  xml(root) +
  "</string><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>30</integer>" +
  "<key>EnvironmentVariables</key><dict><key>PATH</key><string>" +
  xml(
    [
      dirname(process.execPath),
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
    ].join(":"),
  ) +
  "</string><key>JJOKJI_DATA_DIR</key><string>" +
  xml(dir) +
  "</string></dict>" +
  "<key>StandardOutPath</key><string>/dev/null</string><key>StandardErrorPath</key><string>" +
  xml(join(dir, "host-error.log")) +
  "</string></dict></plist>\n";
function launch(...args) {
  return execFileSync("/bin/launchctl", args, { stdio: "pipe" });
}
function loaded() {
  try {
    launch("print", job);
    return true;
  } catch {
    return false;
  }
}
try {
  if (process.argv.includes("--print")) process.stdout.write(content);
  else if (process.platform !== "darwin")
    throw Error("macOS에서 실행해 주세요.");
  else if (process.argv.includes("--stop")) {
    if (loaded()) launch("bootout", job);
    if (existsSync(plist)) unlinkSync(plist);
    console.log("루프리의 백그라운드 실행을 껐어요.");
  } else {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!existsSync(config))
      writeFileSync(config, "# 루프리 호스트 설정\n", {
        mode: 0o600,
        flag: "wx",
      });
    mkdirSync(dirname(plist), { recursive: true });
    const changed =
      !existsSync(plist) || readFileSync(plist, "utf8") !== content;
    if (changed && loaded())
      throw Error(
        "실행 중인 루프리 작업이 끝나면 npm run sandbox:stop 후 다시 등록해 주세요.",
      );
    if (changed) {
      writeFileSync(plist + ".new", content, { mode: 0o600 });
      renameSync(plist + ".new", plist);
    }
    if (!loaded()) launch("bootstrap", domain, plist);
    console.log(
      "루프리의 맥 로그인 시 자동 시작을 설정했어요. 포트와 모델 연결은 앱에서 확인하세요.",
    );
  }
} catch (e) {
  console.error(
    e.status
      ? "launchd 설정을 적용하지 못했어요. 맥 로그인 세션과 서비스 상태를 확인해 주세요."
      : e.message,
  );
  process.exitCode = 1;
}
