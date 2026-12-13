import { validatePDF, fileLimit } from "./documents.mjs";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
const id = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  address = z.email().max(254);
const header = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[^\r\n]+$/);
const when = z.iso.datetime({ offset: true });
const api = "https://www.googleapis.com";
const encode = (value) => Buffer.from(value).toString("base64");
const fold = (buf) =>
  buf
    .toString("base64")
    .match(/.{1,76}/g)
    ?.join("\r\n") ?? "";
const mailRoot = "/gmail/v1/users/me";
function attachments(part) {
  return [
    ...(part.filename && part.body?.attachmentId
      ? [
          {
            id: part.body.attachmentId,
            name: part.filename,
            type: part.mimeType,
            size: part.body.size,
          },
        ]
      : []),
    ...(part.parts ?? []).flatMap(attachments),
  ];
}
function plainBody(part) {
  if (part.mimeType === "text/plain" && part.body?.data)
    return Buffer.from(part.body.data, "base64url")
      .toString("utf8")
      .slice(0, 10000);
  return (part.parts ?? []).map(plainBody).join("").slice(0, 10000);
}
async function limited(response, limit) {
  const parts = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error("첨부 파일은 8MB 이하로 선택해 주세요.");
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
export function googleTools(getToken, transport = fetch) {
  async function request(path, params = {}, body, method, headers = {}) {
    const url = new URL(api + path);
    for (const [k, v] of Object.entries(params))
      if (v != null) url.searchParams.set(k, v);
    const response = await transport(url, {
      method: method ?? (body ? "POST" : "GET"),
      redirect: "error",
      headers: {
        ...headers,
        authorization: "Bearer " + (await getToken()),
        "content-type": "application/json",
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok)
      throw Error(
        "Google 요청을 확인하지 못했어요 (" +
          response.status +
          "). 변경 작업은 계정의 결과를 먼저 확인해 주세요.",
      );
    return response;
  }
  const json = async (...args) => (await request(...args)).json();
  const read = (name, title, parameters, run) => ({
    name,
    title,
    scope: "연결한 Google 계정",
    description: title,
    initial: "ask",
    parameters: z.object(parameters),
    run,
  });
  const write = (name, title, parameters, run, summary) => ({
    ...read(name, title, parameters, run),
    mustConfirm: true,
    summary,
  });
  async function attachment(ref) {
    const file = ref.id;
    const meta = await json("/drive/v3/files/" + file, {
      fields: "id,name,mimeType,size,version",
    });
    if (meta.version !== ref.version || meta.name !== ref.name)
      throw Error("첨부 파일이 바뀌었어요. 다시 확인해 주세요.");
    const native = meta.mimeType.startsWith("application/vnd.google-apps.");
    if (Number(meta.size) > 8 * 1024 * 1024)
      throw Error("첨부 파일은 8MB 이하로 선택해 주세요.");
    const path = "/drive/v3/files/" + file;
    const data = await limited(
      await request(
        native ? path + "/export" : path,
        native ? { mimeType: "application/pdf" } : { alt: "media" },
      ),
      8 * 1024 * 1024,
    );
    const latest = await json(path, { fields: "version" });
    if (latest.version !== ref.version)
      throw Error("첨부 파일이 바뀌었어요. 다시 확인해 주세요.");
    return { name: meta.name + (native ? ".pdf" : ""), data };
  }
  const definitions = [
    read(
      "mail_search",
      "메일 검색",
      { query: z.string().max(300) },
      async ({ query }) =>
        (await json(mailRoot + "/messages", { q: query, maxResults: 15 }))
          .messages ?? [],
    ),
    read("mail_read", "메일 내용 읽기", { id }, async ({ id }) => {
      const msg = await json(mailRoot + "/messages/" + id, { format: "full" });
      const headers = msg.payload.headers ?? [];
      return {
        id: msg.id,
        thread: msg.threadId,
        replyTo: headers.find((h) => h.name.toLowerCase() === "reply-to")
          ?.value,
        from: headers.find((h) => h.name.toLowerCase() === "from")?.value,
        subject: headers.find((h) => h.name.toLowerCase() === "subject")?.value,
        attachments: attachments(msg.payload),
        text: plainBody(msg.payload) || msg.snippet,
      };
    }),
    write(
      "mail_import_pdf",
      "메일 PDF 보관",
      {
        message: id,
        attachment: z.string().regex(/^[A-Za-z0-9_-]{1,2048}$/),
        name: header,
      },
      async (a, _owner, { files, space }) => {
        const msg = await json(mailRoot + "/messages/" + a.message, {
          format: "full",
        });
        const file = attachments(msg.payload).find(
          (f) =>
            f.id === a.attachment &&
            f.name === a.name &&
            f.type === "application/pdf",
        );
        if (!file || !Number.isSafeInteger(file.size) || file.size > fileLimit)
          throw Error("메일 첨부 PDF를 확인해 주세요.");
        const data = await json(
          mailRoot + "/messages/" + a.message + "/attachments/" + file.id,
        );
        if (
          data.size !== file.size ||
          typeof data.data !== "string" ||
          data.data.length > Math.ceil((fileLimit * 4) / 3) + 4
        )
          throw Error("PDF 크기를 확인해 주세요.");
        const bytes = Buffer.from(data.data, "base64url");
        await validatePDF(bytes);
        return files.saveFile(file.name, bytes, space);
      },
      (a) => [a.name, "메일 " + a.message].join("\n"),
    ),
    read(
      "drive_find",
      "드라이브 파일 찾기",
      { name: z.string().max(150) },
      async ({ name }) =>
        (
          await json("/drive/v3/files", {
            q:
              "trashed = false and name contains '" +
              name.replaceAll("\\", "\\\\").replaceAll("'", "\\'") +
              "'",
            fields: "files(id,name,mimeType,size,version,webViewLink)",
            pageSize: 25,
          })
        ).files,
    ),
    read(
      "calendar_list",
      "일정 조회",
      { from: when, to: when },
      async ({ from, to }) =>
        (
          await json("/calendar/v3/calendars/primary/events", {
            timeMin: from,
            timeMax: to,
            singleEvents: true,
            orderBy: "startTime",
            maxResults: 50,
            fields: "items(id,summary,start,end,location,htmlLink,etag)",
          })
        ).items ?? [],
    ),
    write(
      "calendar_add",
      "일정·초대 추가",
      {
        title: header,
        start: when,
        end: when,
        attendees: z.array(address).max(10),
        location: z.string().max(250),
      },
      async (args) => {
        if (Date.parse(args.start) >= Date.parse(args.end))
          throw Error("종료 시각은 시작 시각 이후여야 해요.");
        const event = await json(
          "/calendar/v3/calendars/primary/events",
          { sendUpdates: args.attendees.length ? "all" : "none" },
          {
            id: createHash("sha256")
              .update(JSON.stringify(args))
              .digest("hex")
              .slice(0, 48),
            summary: args.title,
            start: { dateTime: args.start },
            end: { dateTime: args.end },
            location: args.location,
            attendees: args.attendees.map((email) => ({ email })),
          },
        );
        return { id: event.id, status: event.status, link: event.htmlLink };
      },
      (a) =>
        [a.title, a.start + " ~ " + a.end, a.location, ...a.attendees]
          .filter(Boolean)
          .join("\n"),
    ),
    write(
      "calendar_change",
      "일정 변경",
      {
        id,
        etag: header,
        title: header,
        start: when,
        end: when,
        location: z.string().max(250),
      },
      async (a) => {
        if (Date.parse(a.start) >= Date.parse(a.end))
          throw Error("종료 시각을 확인해 주세요.");
        const r = await json(
          "/calendar/v3/calendars/primary/events/" + a.id,
          { sendUpdates: "all" },
          {
            summary: a.title,
            start: { dateTime: a.start },
            end: { dateTime: a.end },
            location: a.location,
          },
          "PATCH",
          { "if-match": a.etag },
        );
        return { id: r.id, status: r.status, start: r.start, link: r.htmlLink };
      },
      (a) =>
        [
          a.title,
          a.start + " ~ " + a.end,
          a.location,
          "기존 참석자에게도 변경이 전달됩니다.",
          "일정 " + a.id,
        ].join("\n"),
    ),
    write(
      "calendar_cancel",
      "일정 취소",
      { id, etag: header, title: header },
      async (a) => {
        const path = "/calendar/v3/calendars/primary/events/" + a.id,
          current = await json(path, { fields: "id,etag,summary" });
        if (current.etag !== a.etag || current.summary !== a.title)
          throw Error("일정이 바뀌었어요. 다시 확인해 주세요.");
        await request(path, { sendUpdates: "all" }, undefined, "DELETE", {
          "if-match": a.etag,
        });
        return { id: a.id, status: "cancelled" };
      },
      (a) =>
        [a.title, "일정 " + a.id, "기존 참석자에게도 취소가 전달됩니다."].join(
          "\n",
        ),
    ),
    write(
      "mail_send",
      "메일 보내기",
      {
        to: address,
        subject: header,
        text: z.string().min(1).max(16000),
        attachment: z
          .discriminatedUnion("source", [
            z.object({
              source: z.literal("drive"),
              id,
              name: header,
              version: z.string().regex(/^\d+$/),
            }),
            z.object({
              source: z.literal("library"),
              id: z.uuid(),
              name: header,
            }),
          ])
          .nullable(),
      },
      async ({ to, subject, text, attachment: ref }, _owner, context) => {
        const boundary = "jjokji-" + randomUUID();
        const lines = [
          "To: " + to,
          "Subject: =?UTF-8?B?" + encode(subject) + "?=",
          ...(context?.reply
            ? [
                "In-Reply-To: " + context.reply.message,
                "References: " + context.reply.references,
              ]
            : []),
          "MIME-Version: 1.0",
          "Content-Type: multipart/mixed; boundary=" + boundary,
          "",
          "--" + boundary,
          "Content-Type: text/plain; charset=UTF-8",
          "Content-Transfer-Encoding: base64",
          "",
          fold(Buffer.from(text)),
        ];
        if (ref) {
          let file;
          if (ref.source === "drive") file = await attachment(ref);
          else {
            const saved = context.files.file(ref.id, context.space);
            if (saved.title !== ref.name)
              throw Error("첨부 문서의 이름을 확인해 주세요.");
            file = {
              name:
                saved.mime !== "application/pdf" || saved.title.endsWith(".pdf")
                  ? saved.title
                  : saved.title + ".pdf",
              data: Buffer.from(saved.bytes),
            };
          }
          lines.push(
            "--" + boundary,
            "Content-Type: application/octet-stream",
            "Content-Disposition: attachment; filename*=UTF-8''" +
              encodeURIComponent(file.name),
            "Content-Transfer-Encoding: base64",
            "",
            fold(file.data),
          );
        }
        lines.push("--" + boundary + "--", "");
        const sent = await json(
          mailRoot + "/messages/send",
          {},
          {
            raw: Buffer.from(lines.join("\r\n")).toString("base64url"),
            ...(context?.reply ? { threadId: context.reply.thread } : {}),
          },
        );
        return { messageId: sent.id, thread: sent.threadId };
      },
      (a) =>
        [
          a.to,
          a.subject,
          a.text,
          a.attachment
            ? "첨부 · " + a.attachment.name + " (" + a.attachment.id + ")"
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
    ),
  ];
  const outbound = definitions.find((d) => d.name === "mail_send");
  return [
    ...definitions,
    {
      ...outbound,
      name: "mail_reply",
      title: "메일 회신",
      description:
        "읽은 Gmail의 같은 대화에 회신한다. 원문의 제목과 Reply-To 또는 보낸 사람을 확인한다.",
      parameters: outbound.parameters.extend({ original: id }),
      summary: (a) => outbound.summary(a) + "\n원문 " + a.original,
      async run(a, owner, context) {
        const original = await json(mailRoot + "/messages/" + a.original, {
          format: "metadata",
        });
        const get = (name) =>
          (original.payload.headers ?? [])
            .find((h) => h.name.toLowerCase() === name)
            ?.value?.trim() ?? "";
        const sender = get("reply-to") || get("from"),
          addr = sender.match(/^[^<>]*<([^<>]+)>$/)?.[1] || sender;
        const message = get("message-id"),
          subject = get("subject");
        if (
          !id.safeParse(original.threadId).success ||
          !/^<[^\s<>]+@[^\s<>]+>$/.test(message) ||
          address.safeParse(addr).success === false ||
          addr.toLowerCase() !== a.to.toLowerCase() ||
          a.subject.replace(/^(re: *|답장: *)/i, "") !==
            subject.replace(/^(re: *|답장: *)/i, "")
        )
          throw Error("회신할 원문의 제목과 수신자를 확인해 주세요.");
        const previous = (
          get("references").match(/<[^\s<>]+@[^\s<>]+>/g) ?? []
        ).slice(-8);
        return outbound.run(a, owner, {
          ...context,
          reply: {
            thread: original.threadId,
            message,
            references: [...previous, message].join(" "),
          },
        });
      },
    },
  ];
}

// --- Proactive signal polling -------------------------------------------
// Read-only snapshots for the proactive pipeline (app/mac/proactive.mjs).
// Heuristics are deliberately conservative: automated senders never count
// as "needs reply", and only preparation-worthy events surface a day
// ahead. Anything uncertain stays quiet.

const automatedSender =
  /no-?reply|do-?not-?reply|newsletter|notification|automated|mailer-daemon|postmaster/i;
const replyCue =
  /[?？]|부탁|확인|회신|답장|검토|승인|please|reply|review|confirm|approve/i;
const prepCue =
  /발표|면접|회의|시험|병원|출장|presentation|interview|meeting|exam|deadline/i;

export function mailNeedsReply({ from = "", subject = "", snippet = "" } = {}) {
  if (automatedSender.test(from)) return false;
  return replyCue.test(`${subject} ${snippet}`);
}

export function eventNeedsPrep({ title = "", location = "", description = "" } = {}) {
  return Boolean(location) || prepCue.test(`${title} ${description}`);
}

/**
 * Returns an async fetchSignals(now) => { mail, events } in the shape
 * collectProactiveCandidates() consumes. Mail and calendar fail
 * independently: one broken source returns [] instead of sinking both.
 */
export function googleProactiveSignals(getToken, transport = fetch) {
  async function json(path, params = {}) {
    const url = new URL(api + path);
    for (const [k, v] of Object.entries(params))
      for (const value of Array.isArray(v) ? v : [v])
        if (value != null) url.searchParams.append(k, value);
    const response = await transport(url, {
      method: "GET",
      redirect: "error",
      headers: {
        authorization: "Bearer " + (await getToken()),
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok)
      throw Error("Google 요청을 확인하지 못했어요 (" + response.status + ").");
    return response.json();
  }
  async function mailSignals() {
    const list = await json(mailRoot + "/messages", {
      q: "in:inbox is:unread newer_than:7d",
      maxResults: 10,
    });
    const messages = await Promise.all(
      (list.messages ?? []).slice(0, 10).map(async ({ id }) => {
        const msg = await json(mailRoot + "/messages/" + id, {
          format: "metadata",
          metadataHeaders: ["From", "Subject"],
        });
        const headers = msg.payload?.headers ?? [];
        const header = (name) =>
          headers.find((h) => h.name.toLowerCase() === name)?.value ?? "";
        const from = header("from").replace(/\s*<[^>]*>\s*$/, "").trim();
        const subject = header("subject");
        return {
          id: msg.id,
          from,
          subject,
          receivedAt: Number(msg.internalDate),
          unread: (msg.labelIds ?? []).includes("UNREAD"),
          needsReply: mailNeedsReply({ from, subject, snippet: msg.snippet }),
        };
      }),
    );
    return messages.filter(
      (m) => m.id && m.from && m.subject && Number.isFinite(m.receivedAt),
    );
  }
  async function calendarSignals(now) {
    const list = await json("/calendar/v3/calendars/primary/events", {
      timeMin: new Date(now).toISOString(),
      timeMax: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
      singleEvents: true,
      orderBy: "startTime",
      maxResults: 20,
      fields: "items(id,summary,start,location,description)",
    });
    return (list.items ?? [])
      .map((event) => ({
        id: event.id,
        title: event.summary,
        // All-day events (start.date) have no moment to prepare for.
        startsAt: event.start?.dateTime
          ? Date.parse(event.start.dateTime)
          : NaN,
        location: event.location,
        prepNeeded: eventNeedsPrep({
          title: event.summary,
          location: event.location,
          description: event.description,
        }),
      }))
      .filter((e) => e.id && e.title && Number.isFinite(e.startsAt));
  }
  return async (now = Date.now()) => {
    const [mail, events] = await Promise.allSettled([
      mailSignals(),
      calendarSignals(now),
    ]);
    return {
      mail: mail.status === "fulfilled" ? mail.value : [],
      events: events.status === "fulfilled" ? events.value : [],
    };
  };
}
