// Safe Markdown rendering for assistant replies, matching the observable
// Muse contract that a reply body is formatted (headings, lists, tables,
// code, links) instead of shown as raw markers. Parsing is pure and golden
// tested; rendering only ever creates elements and text nodes, never
// innerHTML, so markup inside a reply stays inert text. Only http, https
// and mailto links become anchors.

const SAFE_HREF = /^(?:https?:\/\/|mailto:)[^\s<>"']+$/i;

export function parseInline(text) {
  const tokens = [];
  let rest = String(text ?? "");
  const pushText = (value) => {
    if (!value) return;
    const last = tokens.at(-1);
    if (last?.type === "text") last.text += value;
    else tokens.push({ type: "text", text: value });
  };
  while (rest) {
    // Find the earliest inline construct; plain text before it is literal.
    const candidates = [
      { kind: "escape", re: /\\([\\`*_{}[\]()#+\-.!|~>])/ },
      { kind: "code", re: /`([^`\n]+)`/ },
      { kind: "link", re: /\[([^\]\n]+)\]\(([^)\s]+)\)/ },
      { kind: "strong", re: /\*\*([^*\n]+)\*\*|__([^_\n]+)__/ },
      { kind: "del", re: /~~([^~\n]+)~~/ },
      { kind: "em", re: /\*([^*\n]+)\*|(?<![\w])_([^_\n]+)_(?![\w])/ },
      { kind: "autolink", re: /https?:\/\/[^\s<>"')\]]+/ },
    ];
    let best = null;
    for (const candidate of candidates) {
      const found = candidate.re.exec(rest);
      if (found && (!best || found.index < best.found.index))
        best = { ...candidate, found };
    }
    if (!best) {
      pushText(rest);
      break;
    }
    pushText(rest.slice(0, best.found.index));
    const [whole, first, second] = best.found;
    if (best.kind === "escape") pushText(first);
    else if (best.kind === "code") tokens.push({ type: "code", text: first });
    else if (best.kind === "link") {
      if (SAFE_HREF.test(second))
        tokens.push({ type: "link", href: second, children: parseInline(first) });
      else pushText(whole);
    } else if (best.kind === "autolink") {
      const href = whole.replace(/[.,;:!?]+$/, "");
      tokens.push({ type: "link", href, children: [{ type: "text", text: href }] });
      pushText(whole.slice(href.length));
    } else
      tokens.push({ type: best.kind, children: parseInline(first ?? second) });
    rest = rest.slice(best.found.index + whole.length);
  }
  return tokens;
}

const splitRow = (line) =>
  line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
const isTableDivider = (line) =>
  /^\|?[\s:|-]+\|?$/.test(line.trim()) &&
  splitRow(line).every((cell) => /^:?-{3,}:?$/.test(cell));

export function parseMarkdown(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  const startsBlock = (line, next) =>
    /^```/.test(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line) ||
    /^>\s?/.test(line) ||
    /^\s*(?:[-*+]|\d+[.)])\s+/.test(line) ||
    (line.includes("|") && next !== undefined && isTableDivider(next));
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++; // closing fence, or end of input for an unterminated block
      blocks.push({ type: "code", language: fence[1] || "", text: body.join("\n") });
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push({ type: "rule" });
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const header = splitRow(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        const cells = splitRow(lines[i++]);
        rows.push(header.map((_, index) => cells[index] ?? ""));
      }
      blocks.push({ type: "table", header, rows });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const body = [];
      while (i < lines.length && /^>\s?/.test(lines[i]))
        body.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push({ type: "quote", text: body.join("\n") });
      continue;
    }
    const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/.exec(line);
    if (item) {
      const ordered = item[2] !== undefined;
      const items = [];
      while (i < lines.length) {
        const next = /^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/.exec(lines[i]);
        if (!next || (next[2] !== undefined) !== ordered) break;
        const task = /^\[([ xX])\]\s+(.+)$/.exec(next[3]);
        items.push(task
          ? { text: task[2], checked: task[1].toLowerCase() === "x" }
          : { text: next[3] });
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    const body = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1]))
      body.push(lines[i++]);
    blocks.push({ type: "paragraph", text: body.join("\n") });
  }
  return blocks;
}

function renderInline(doc, parent, text) {
  for (const token of parseInline(text)) renderToken(doc, parent, token);
}

function renderToken(doc, parent, token) {
  if (token.type === "text") {
    parent.append(doc.createTextNode(token.text));
    return;
  }
  const tag = { code: "code", strong: "strong", em: "em", del: "del", link: "a" }[token.type];
  const el = doc.createElement(tag);
  if (token.type === "code") el.textContent = token.text;
  for (const child of token.children ?? []) renderToken(doc, el, child);
  if (token.type === "link") {
    el.setAttribute("href", token.href);
    el.setAttribute("target", "_blank");
    el.setAttribute("rel", "noopener noreferrer");
  }
  parent.append(el);
}

export function renderMarkdown(doc, text, parent) {
  for (const block of parseMarkdown(text)) {
    if (block.type === "paragraph" || block.type === "heading" || block.type === "quote") {
      const el = doc.createElement(
        block.type === "paragraph" ? "p" : block.type === "quote" ? "blockquote" : "h" + block.level);
      renderInline(doc, el, block.text);
      parent.append(el);
    } else if (block.type === "rule") {
      parent.append(doc.createElement("hr"));
    } else if (block.type === "code") {
      const pre = doc.createElement("pre");
      pre.className = "agent-md-code";
      const code = doc.createElement("code");
      if (block.language) code.setAttribute("data-language", block.language);
      code.textContent = block.text;
      pre.append(code);
      parent.append(pre);
    } else if (block.type === "list") {
      const list = doc.createElement(block.ordered ? "ol" : "ul");
      for (const item of block.items) {
        const li = doc.createElement("li");
        if (item.checked !== undefined) {
          const box = doc.createElement("input");
          box.setAttribute("type", "checkbox");
          box.setAttribute("disabled", "");
          if (item.checked) box.setAttribute("checked", "");
          li.append(box, doc.createTextNode(" "));
        }
        renderInline(doc, li, item.text);
        list.append(li);
      }
      parent.append(list);
    } else if (block.type === "table") {
      const wrap = doc.createElement("div");
      wrap.className = "agent-md-table";
      const table = doc.createElement("table");
      const head = doc.createElement("thead");
      const headRow = doc.createElement("tr");
      for (const cell of block.header) {
        const th = doc.createElement("th");
        renderInline(doc, th, cell);
        headRow.append(th);
      }
      head.append(headRow);
      const body = doc.createElement("tbody");
      for (const row of block.rows) {
        const tr = doc.createElement("tr");
        for (const cell of row) {
          const td = doc.createElement("td");
          renderInline(doc, td, cell);
          tr.append(td);
        }
        body.append(tr);
      }
      table.append(head, body);
      wrap.append(table);
      parent.append(wrap);
    }
  }
}
