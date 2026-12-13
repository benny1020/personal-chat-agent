// Artifact creation, modelled on observable Muse behaviour: the assistant
// builds a document, deck, sheet or web page as a durable library item the
// user can reopen, edit (versioned), export as a standalone file, and share
// through an expiring link. Artifacts live in the library table with
// kind='artifact' and a JSON envelope body, so listing, search and space
// scoping come from the organizer. Rendering is deterministic and safe:
// source HTML is never passed through unsanitised, and web artifacts are
// static (scripts are stripped) rather than executable apps.

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

export const artifactKinds = ["document", "deck", "sheet", "web"];
export const artifactLabels = {
  document: "문서",
  deck: "덱",
  sheet: "시트",
  web: "웹 페이지",
};
const contentLimit = 60000;

export const artifactCatalog = [
  {
    id: "artifact_create",
    title: "아티팩트 만들기",
    scope: "보관함에 문서·덱·시트·웹 페이지 아티팩트 저장",
    initial: "ask",
  },
  {
    id: "artifact_read",
    title: "아티팩트 읽기",
    scope: "현재 공간의 아티팩트 내용과 버전 확인",
    initial: "auto",
  },
  {
    id: "artifact_edit",
    title: "아티팩트 수정",
    scope: "버전을 확인하고 아티팩트 내용을 교체",
    initial: "ask",
  },
  {
    id: "artifact_export",
    title: "아티팩트 내보내기",
    scope: "독립 HTML·CSV·Markdown 파일 내용 생성",
    initial: "auto",
  },
  {
    id: "artifact_share",
    title: "아티팩트 공유 링크",
    scope: "만료되는 링크를 아는 사람이 아티팩트를 열 수 있음",
    initial: "ask",
    mustConfirm: true,
  },
  {
    id: "artifact_unshare",
    title: "아티팩트 공유 취소",
    scope: "아티팩트의 모든 공유 링크 무효화",
    initial: "ask",
  },
];

const escapeHtml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function inline(text) {
  const codes = [];
  let out = escapeHtml(text).replace(/`([^`]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = out
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
      '<a href="$2" rel="noreferrer noopener">$1</a>',
    )
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

/** Small deterministic Markdown subset: headings, lists, quotes, code. */
export function renderMarkdown(source) {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const html = [];
  let list = null;
  let fence = null;
  const closeList = () => {
    if (list) html.push(`</${list}>`);
    list = null;
  };
  for (const line of lines) {
    if (fence !== null) {
      if (/^```/.test(line)) {
        html.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
        fence = null;
      } else fence.push(line);
      continue;
    }
    if (/^```/.test(line)) {
      closeList();
      fence = [];
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
    } else if (bullet || numbered) {
      const kind = bullet ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        html.push(`<${kind}>`);
        list = kind;
      }
      html.push(`<li>${inline((bullet ?? numbered)[1].trim())}</li>`);
    } else if (/^\s*>\s?/.test(line)) {
      closeList();
      html.push(`<blockquote>${inline(line.replace(/^\s*>\s?/, ""))}</blockquote>`);
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      closeList();
      html.push("<hr>");
    } else if (line.trim()) {
      closeList();
      html.push(`<p>${inline(line.trim())}</p>`);
    } else closeList();
  }
  if (fence !== null)
    html.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
  closeList();
  return html.join("\n");
}

/** Parse CSV (quoted fields, CRLF) into rows of strings. */
export function parseCsv(source) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const text = source.replaceAll("\r\n", "\n");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (quoted) throw Error("시트 CSV의 따옴표를 확인해 주세요.");
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function splitSlides(content) {
  return content
    .replaceAll("\r\n", "\n")
    .split(/^\s*---\s*$/m)
    .map((slide) => slide.trim())
    .filter(Boolean);
}

/** Strip anything executable or embedding from a web artifact fragment. */
export function sanitizeWebHtml(source) {
  return source
    .replace(/<\s*(script|iframe|object|embed|form|link|meta|base|title)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|iframe|object|embed|form|link|meta|base|title)\b[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s(href|src|xlink:href)\s*=\s*("|')\s*(javascript|data:text\/html|vbscript):[^"']*\2/gi,
      "",
    )
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

function validateContent(kind, content) {
  if (!content.trim()) throw Error("아티팩트 내용을 입력해 주세요.");
  if (content.length > contentLimit)
    throw Error("아티팩트 내용은 60,000자 이하로 입력해 주세요.");
  if (kind === "deck" && splitSlides(content).length > 50)
    throw Error("덱은 슬라이드 50장 이하로 만들어 주세요.");
  if (kind === "sheet") {
    const rows = parseCsv(content);
    if (!rows.length) throw Error("시트에 최소 한 행이 필요해요.");
    if (rows.length > 200 || rows.some((r) => r.length > 20))
      throw Error("시트는 200행 × 20열 이하로 만들어 주세요.");
  }
  if (kind === "web" && !sanitizeWebHtml(content))
    throw Error("웹 페이지에 표시할 내용이 필요해요.");
}

function envelope(kind, content, version, now) {
  return JSON.stringify({
    artifact: 1,
    kind,
    version,
    content,
    updatedAt: new Date(now).toISOString(),
  });
}

export function parseArtifact(item) {
  let body;
  try {
    body = JSON.parse(item.body);
  } catch {
    body = null;
  }
  if (
    item.kind !== "artifact" ||
    body?.artifact !== 1 ||
    !artifactKinds.includes(body.kind) ||
    typeof body.content !== "string" ||
    !Number.isInteger(body.version)
  )
    throw Error("아티팩트를 찾을 수 없어요.");
  return {
    id: item.id,
    title: item.title,
    kind: body.kind,
    version: body.version,
    content: body.content,
    updatedAt: body.updatedAt,
  };
}

export function createArtifact(storage, { kind, title, content }, now = Date.now()) {
  validateContent(kind, content);
  const item = storage.addItem({
    kind: "artifact",
    title,
    body: envelope(kind, content.trim(), 1, now),
  });
  return { id: item.id, title, kind, version: 1 };
}

export function readArtifact(storage, id) {
  return parseArtifact(storage.item(id));
}

export function editArtifact(storage, { id, content, expectedVersion }, now = Date.now()) {
  const item = storage.item(id);
  const current = parseArtifact(item);
  if (current.version !== expectedVersion)
    throw Error(
      `아티팩트가 이미 수정됐어요. 현재 버전은 ${current.version}이에요. 다시 읽고 수정해 주세요.`,
    );
  validateContent(current.kind, content);
  storage.updateItemBody(
    id,
    envelope(current.kind, content.trim(), current.version + 1, now),
    item.updated,
  );
  return { id, title: current.title, kind: current.kind, version: current.version + 1 };
}

const pageStyle =
  "body{font-family:-apple-system,'Segoe UI',sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.6;color:#26221d;background:#faf7f2}" +
  "table{border-collapse:collapse}th,td{border:1px solid #d8d0c4;padding:6px 10px;text-align:left}" +
  ".slide{border:1px solid #d8d0c4;border-radius:12px;padding:24px;margin:0 0 20px;background:#fff}" +
  "pre{background:#f0eae0;padding:12px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,monospace}";

export function renderArtifactHtml(artifact) {
  let inner;
  if (artifact.kind === "document") inner = renderMarkdown(artifact.content);
  else if (artifact.kind === "deck")
    inner = splitSlides(artifact.content)
      .map((slide) => `<section class="slide">\n${renderMarkdown(slide)}\n</section>`)
      .join("\n");
  else if (artifact.kind === "sheet") {
    const [head, ...rows] = parseCsv(artifact.content);
    const cells = (row, tag) =>
      `<tr>${head.map((_, i) => `<${tag}>${escapeHtml(row[i] ?? "")}</${tag}>`).join("")}</tr>`;
    inner = `<table>\n<thead>${cells(head, "th")}</thead>\n<tbody>\n${rows.map((r) => cells(r, "td")).join("\n")}\n</tbody>\n</table>`;
  } else inner = sanitizeWebHtml(artifact.content);
  return (
    "<!DOCTYPE html>\n" +
    `<html lang="ko">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escapeHtml(artifact.title)}</title>\n<style>${pageStyle}</style>\n</head>\n` +
    `<body>\n${inner}\n</body>\n</html>\n`
  );
}

export function exportArtifact(storage, { id, format = "html" }) {
  const artifact = readArtifact(storage, id);
  const base = artifact.title.replace(/[\\/:*?"<>|]/g, "-").trim() || "artifact";
  if (format === "html")
    return {
      filename: `${base}.html`,
      mime: "text/html",
      content: renderArtifactHtml(artifact),
    };
  if (format === "csv" && artifact.kind === "sheet")
    return { filename: `${base}.csv`, mime: "text/csv", content: artifact.content + "\n" };
  if (format === "md" && ["document", "deck"].includes(artifact.kind))
    return {
      filename: `${base}.md`,
      mime: "text/markdown",
      content: artifact.content + "\n",
    };
  throw Error(`${artifactLabels[artifact.kind]} 아티팩트는 ${format} 형식으로 내보낼 수 없어요.`);
}

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

export function shareArtifact(storage, { id, days = 7 }, now = Date.now(), token = null) {
  const artifact = readArtifact(storage, id);
  const value = token ?? randomBytes(24).toString("base64url");
  const expiresAt = now + days * 86400000;
  storage.createArtifactShare(id, hashToken(value), expiresAt);
  return {
    id,
    title: artifact.title,
    path: `/shared/${value}`,
    expiresAt: new Date(expiresAt).toISOString(),
    note: "링크를 아는 사람은 만료 전까지 이 아티팩트를 열 수 있어요.",
  };
}

export function resolveSharedArtifact(storage, token, now = Date.now()) {
  const item = storage.resolveArtifactShare(hashToken(token), now);
  if (!item) throw Error("공유 링크가 만료됐거나 취소됐어요.");
  const artifact = parseArtifact(item);
  return { title: artifact.title, html: renderArtifactHtml(artifact) };
}

const entry = z.uuid();
const content = z.string().min(1).max(contentLimit);

export function artifactTools(storage) {
  return [
    {
      name: "artifact_create",
      title: "아티팩트 만들기",
      description:
        "문서(Markdown), 덱(---로 나눈 Markdown 슬라이드), 시트(CSV), 웹 페이지(HTML 조각) 아티팩트를 보관함에 만든다. 웹 페이지의 스크립트는 제거된다.",
      parameters: z.object({
        kind: z.enum(artifactKinds),
        title: z.string().trim().min(1).max(100),
        content,
      }),
      summary: (a) => `${artifactLabels[a.kind]} 아티팩트 · ${a.title}`,
      run: (args) => createArtifact(storage, args),
    },
    {
      name: "artifact_read",
      description: "보관함 아티팩트의 종류, 버전, 내용을 읽는다.",
      parameters: z.object({ id: entry }),
      run: ({ id }) => readArtifact(storage, id),
    },
    {
      name: "artifact_edit",
      title: "아티팩트 수정",
      description:
        "artifact_read로 확인한 expectedVersion과 일치할 때만 아티팩트 내용을 교체하고 버전을 올린다.",
      parameters: z.object({
        id: entry,
        content,
        expectedVersion: z.number().int().positive(),
      }),
      summary: (a) => `아티팩트 수정 · 버전 ${a.expectedVersion} 기준`,
      run: (args) => editArtifact(storage, args),
    },
    {
      name: "artifact_export",
      description:
        "아티팩트를 독립 파일 내용으로 내보낸다. html은 모든 종류, csv는 시트, md는 문서·덱만 된다.",
      parameters: z.object({
        id: entry,
        format: z.enum(["html", "csv", "md"]).default("html"),
      }),
      run: (args) => exportArtifact(storage, args),
    },
    {
      name: "artifact_share",
      title: "아티팩트 공유 링크",
      mustConfirm: true,
      description:
        "만료되는 공유 링크를 만든다. 링크를 아는 사람은 누구나 열 수 있으니 사용자가 공유를 원할 때만 쓴다.",
      parameters: z.object({
        id: entry,
        days: z.number().int().min(1).max(30).default(7),
      }),
      summary: (a) => `공유 링크 만들기 · ${a.days}일 후 만료`,
      run: (args) => shareArtifact(storage, args),
    },
    {
      name: "artifact_unshare",
      title: "아티팩트 공유 취소",
      description: "아티팩트의 모든 공유 링크를 무효화한다.",
      parameters: z.object({ id: entry }),
      summary: () => "공유 링크 모두 취소",
      run: ({ id }) => {
        readArtifact(storage, id);
        return { id, revoked: storage.revokeArtifactShares(id) };
      },
    },
  ];
}
