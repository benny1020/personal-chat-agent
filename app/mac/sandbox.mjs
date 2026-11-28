import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const exec = promisify(execFile);
export const image =
  "busybox@sha256:f6a95d611e0a8780fabdb2aec43e31275b2720dfefa3e41b16835bfc42454478";
const docker = [
  "/usr/local/bin/docker",
  "/opt/homebrew/bin/docker",
  "/usr/bin/docker",
].find(existsSync);
const socket = [
  join(homedir(), ".docker/run/docker.sock"),
  "/var/run/docker.sock",
].find(existsSync);
const limits = {
  network: "없음",
  filesystem: "읽기 전용 · 맥 폴더 공유 없음",
  memory: "32 MiB",
  timeout: "10초",
};

// Only stdin contains user data. The command, program, image, daemon and flags are fixed.
const program = "{lines++; words+=NF} END {print lines+0, words+0}";
export function containerArgs(name) {
  return [
    "--name",
    name,
    "--rm",
    "--pull=never",
    "--network=none",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--user=65534:65534",
    "--pids-limit=8",
    "--memory=32m",
    "--memory-swap=32m",
    "--cpus=0.25",
    "--ipc=none",
    "--log-driver=none",
    "--ulimit",
    "nofile=32:32",
    "-i",
    "--entrypoint=/bin/timeout",
    image,
    "-s",
    "KILL",
    "8",
    "/bin/awk",
    program,
  ];
}
export function sandboxInfo() {
  return { engine: "Docker", ...limits };
}
export async function analyzeText(text) {
  const bytes = Buffer.byteLength(text);
  if (!bytes || bytes > 32768)
    throw Error("분석할 글은 UTF-8 기준 1~32768바이트여야 해요.");
  if (!docker || !socket)
    throw Error("맥의 Docker를 시작하고 샌드박스 이미지를 준비해 주세요.");
  const host = ["--host", "unix://" + socket];
  const name = "jjokji-text-" + randomUUID();
  const options = {
    env: { PATH: "/usr/bin:/bin", HOME: homedir(), LC_ALL: "C" },
  };
  const args = [...host, "run", ...containerArgs(name)];
  const proc = spawn(docker, args, {
    ...options,
    stdio: ["pipe", "pipe", "ignore"],
  });
  let result = "";
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill("SIGKILL");
  }, 10000);
  proc.stdout.setEncoding("utf8").on("data", (part) => {
    result = (result + part).slice(-128);
  });
  proc.stdin.on("error", () => {});
  proc.stdin.end(text);
  try {
    const code = await new Promise((resolve, reject) => {
      proc.once("error", reject);
      proc.once("close", resolve);
    });
    const match = /^(\d+) (\d+)\n$/.exec(result);
    if (code !== 0 || !match || timedOut)
      throw Error(
        "격리 실행을 완료하지 못했어요. Docker와 설치된 이미지를 확인해 주세요.",
      );
    return { lines: Number(match[1]), words: Number(match[2]), bytes };
  } finally {
    clearTimeout(timer);
    if (proc.exitCode !== 0 || timedOut) {
      // The client can exit before the daemon stops the container.
      await exec(docker, [...host, "rm", "-f", name], {
        ...options,
        timeout: 4000,
      }).catch(() => {});
    }
  }
}
