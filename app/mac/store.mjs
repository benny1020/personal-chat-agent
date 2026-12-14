import { siteSessions } from "./site-sessions.mjs";
import { webCheckoutCatalog } from "./web-checkout.mjs";
import { placeCatalog } from "./places.mjs";
import { peerSpec, peerMessageSpec } from "./peers.mjs";
import { pdfCatalog } from "./documents.mjs";
import { artifactCatalog } from "./artifacts.mjs";
import { webSearchCatalog } from "./web-search.mjs";
import { memoryCatalog } from "./memory-files.mjs";
import { skillCatalog } from "./skills.mjs";
import { openOrganizer, organizeTool } from "./organizer.mjs";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const catalog = [
  {
    id: "checkout_delegated",
    title: "위임한 예산으로 결제",
    scope: "설정한 매장·통화·건별 한도·남은 예산 안에서만 실행",
    initial: "auto",
  },
  ...pdfCatalog,
  ...artifactCatalog,
  ...placeCatalog,
  ...webSearchCatalog,
  ...memoryCatalog,
  ...skillCatalog,
  ...webCheckoutCatalog,
  peerSpec,
  peerMessageSpec,
  {
    id: "schedule_action",
    title: "나중에 실행",
    scope: "승인한 계정 작업을 정해진 시간에 실행",
    initial: "ask",
    mustConfirm: true,
  },
  ...organizeTool.map((t) => ({
    id: t.name,
    title: t.title,
    scope: t.description,
    initial: t.initial,
  })),
  {
    id: "list_notes",
    title: "기억 검색",
    scope: "보관함 · 최대 20개",
    initial: "auto",
  },
  {
    id: "save_note",
    title: "기억 저장",
    scope: "보관함에 메모 한 개 추가",
    initial: "ask",
  },
  {
    id: "analyze_text",
    title: "격리 텍스트 분석",
    scope: "입력한 글 · 외부 통신 없음",
    initial: "ask",
  },
  {
    id: "browser_handoff",
    mustConfirm: true,
    title: "사용자에게 작업 넘기기",
    scope: "맥에서 직접 입력 후 작업 재개",
    initial: "ask",
  },
  {
    id: "browser_receipt",
    title: "예약 결과 보관",
    scope: "작업 사이트의 확인 문구·예약번호",
    initial: "auto",
  },
  {
    id: "browser_open",
    title: "작업 사이트 열기",
    scope: "사용자가 지정한 주소 · 새 Chrome 창",
    initial: "auto",
  },
  {
    id: "browser_read",
    title: "작업 화면 확인",
    scope: "열린 사이트의 내용과 조작 항목",
    initial: "auto",
  },
  {
    id: "browser_act",
    title: "브라우저 조작",
    scope: "한 화면의 입력·선택·클릭",
    initial: "ask",
  },
];

export function openStore(path = ":memory:", extensions = []) {
  const registered = [...catalog, ...extensions];
  const db = new DatabaseSync(path);
  const sql = (query) => db.prepare(query);
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  db.exec(`PRAGMA busy_timeout=1500; PRAGMA locking_mode=EXCLUSIVE; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, text TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS submitted_orders(digest TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS policies (id TEXT PRIMARY KEY, mode TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, role TEXT, text TEXT);
    CREATE TABLE IF NOT EXISTS turns (question TEXT, answer TEXT);
    CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, hash TEXT, at INTEGER, error TEXT);
    CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, at TEXT, tool TEXT, outcome TEXT);
    CREATE TABLE IF NOT EXISTS runtime (id INTEGER PRIMARY KEY CHECK(id=1), phase TEXT);`);
  const receiptColumns = sql("PRAGMA table_info(receipts)").all();
  if (!receiptColumns.some((column) => column.name === "error"))
    db.exec("ALTER TABLE receipts ADD COLUMN error TEXT");
  const columns = new Set(
    sql("PRAGMA table_info(notes)")
      .all()
      .map((x) => x.name),
  );
  transaction(() => {
    if (!columns.has("updatedAt"))
      db.exec("ALTER TABLE notes ADD COLUMN updatedAt TEXT");
    if (!columns.has("source"))
      db.exec("ALTER TABLE notes ADD COLUMN source TEXT DEFAULT 'legacy'");
  });
  if (!sql("PRAGMA table_info(entries)").all().some((c) => c.name === "read_at"))
    db.exec("ALTER TABLE entries ADD COLUMN read_at TEXT");
  const organizer = openOrganizer(db);
  for (const table of ["entries", "turns"]) {
    if (
      !sql("PRAGMA table_info(" + table + ")")
        .all()
        .some((c) => c.name === "from_google")
    )
      db.exec(
        "ALTER TABLE " +
          table +
          " ADD COLUMN from_google INTEGER NOT NULL DEFAULT 0",
      );
  }
  const mode = (name) =>
    sql("SELECT mode FROM policies WHERE id=?").get(name)?.mode ??
    registered.find((x) => x.id === name)?.initial ??
    "off";
  function event(tool, outcome) {
    sql("INSERT INTO audit VALUES(?,?,?,?)").run(
      randomUUID(),
      new Date().toISOString(),
      tool,
      outcome,
    );
    db.exec(
      "DELETE FROM audit WHERE rowid NOT IN (SELECT rowid FROM audit ORDER BY rowid DESC LIMIT 500)",
    );
  }
  function entry(role, text, space = organizer.active(), fromGoogle = false) {
    const id = randomUUID();
    sql(
      "INSERT INTO entries(id,role,text,space,from_google) VALUES(?,?,?,?,?)",
    ).run(id, role, text, space, Number(fromGoogle));
    sql(
      "DELETE FROM entries WHERE space=? AND rowid NOT IN (SELECT rowid FROM entries WHERE space=? ORDER BY rowid DESC LIMIT 200)",
    ).run(space, space);
    return id;
  }
  if (sql("SELECT phase FROM runtime").get())
    transaction(() => {
      entry(
        "status",
        "맥이 재시작되어 이전 작업이 중단됐어요. 보관함과 실행 기록에서 결과를 확인해 주세요.",
      );
      event("runtime", "interrupted");
      db.exec("DELETE FROM runtime");
    });
  return {
    close: () => db.close(),
    claimCheckout(digest) {
      if (
        !sql("INSERT OR IGNORE INTO submitted_orders VALUES(?)").run(digest)
          .changes
      )
        throw Error(
          "이 주문은 이미 제출을 시도했어요. 매장 내역을 확인해 주세요.",
        );
    },
    organizer,
    siteSessions: siteSessions(db),
    transaction,
    mode,
    event,
    entry,
    markRead(id) {
      sql("UPDATE entries SET read_at=? WHERE id=? AND role='user' AND read_at IS NULL")
        .run(new Date().toISOString(), id);
    },
    tools: () =>
      registered.map(({ id, title, scope, mustConfirm }) => ({
        id,
        title,
        scope,
        mode: mode(id),
        mustConfirm: Boolean(mustConfirm),
      })),
    preset(level) {
      for (const item of registered) {
        const current = mode(item.id);
        if (current === "off") continue;
        const next =
          item.mustConfirm || level === "low"
            ? "ask"
            : level === "high" && item.id === "browser_act"
              ? "auto"
              : item.initial;
        sql("INSERT OR REPLACE INTO policies VALUES(?,?)").run(item.id, next);
      }
      organizer.set("preset", level);
      event("runtime", "autonomy_" + level);
    },
    policy(name, value) {
      if (
        registered.find((t) => t.id === name)?.mustConfirm &&
        value === "auto"
      )
        throw Error("이 작업은 건별 승인이 필요해요.");
      if (
        !registered.some((tool) => tool.id === name) ||
        !["off", "ask", "auto"].includes(value)
      )
        throw Error("지원하지 않는 도구 설정이에요.");
      sql("INSERT OR REPLACE INTO policies VALUES(?,?)").run(name, value);
      if (name === "list_notes" && value !== "auto")
        db.exec("DELETE FROM turns");
      organizer.set("preset", "custom");
      event(name, "policy_" + value);
    },
    messages: () =>
      sql("SELECT id,role,text,read_at AS readAt FROM entries WHERE space=? ORDER BY rowid").all(
        organizer.active(),
      ),
    history: () =>
      sql("SELECT question,answer FROM turns WHERE space=? ORDER BY rowid")
        .all(organizer.active())
        .flatMap(({ question, answer }) => [
          { role: "user", content: question },
          { role: "assistant", content: answer },
        ]),
    historyUsesGoogle: () =>
      Boolean(
        sql("SELECT 1 FROM turns WHERE space=? AND from_google=1 LIMIT 1").get(
          organizer.active(),
        ),
      ),
    googleItem: (id) =>
      Boolean(sql("SELECT 1 FROM google_items WHERE id=?").get(id)),
    tagGoogle(id) {
      sql("INSERT OR IGNORE INTO google_items VALUES(?)").run(id);
    },
    forgetGoogle() {
      db.exec(
        "DELETE FROM notes WHERE source='google'; DELETE FROM entries WHERE from_google=1; DELETE FROM turns WHERE from_google=1; DELETE FROM files WHERE id IN (SELECT id FROM google_items); DELETE FROM library WHERE id IN (SELECT id FROM google_items); DELETE FROM jobs WHERE id IN (SELECT id FROM google_items) OR tool IN ('mail_send','calendar_add'); DELETE FROM google_items",
      );
      event("memory", "google_forgotten");
    },
    finish(question, answer, fromGoogle = false) {
      sql(
        "INSERT INTO turns(question,answer,space,from_google) VALUES(?,?,?,?)",
      ).run(
        question.slice(0, 2000),
        answer.slice(0, 2000),
        organizer.active(),
        Number(fromGoogle),
      );
      sql(
        "DELETE FROM turns WHERE space=? AND rowid NOT IN (SELECT rowid FROM turns WHERE space=? ORDER BY rowid DESC LIMIT 12)",
      ).run(organizer.active(), organizer.active());
    },
    clearChat() {
      for (const table of ["entries", "turns"])
        sql("DELETE FROM " + table + " WHERE space=?").run(organizer.active());
      event("memory", "cleared");
    },
    phase(value) {
      if (value) sql("INSERT OR REPLACE INTO runtime VALUES(1,?)").run(value);
      else db.exec("DELETE FROM runtime");
    },
    receipt: (id) => sql("SELECT hash,error FROM receipts WHERE id=?").get(id),
    setReceiptError: (id, error) =>
      sql("UPDATE receipts SET error=? WHERE id=?").run(error, id),
    claim(id, hash) {
      sql("DELETE FROM receipts WHERE at < ?").run(Date.now() - 30 * 86400000);
      sql("INSERT INTO receipts(id,hash,at) VALUES(?,?,?)").run(
        id,
        hash,
        Date.now(),
      );
    },
    audit: () => sql("SELECT * FROM audit ORDER BY rowid DESC LIMIT 40").all(),
    list: () =>
      sql(
        "SELECT id,text,source,updatedAt FROM notes ORDER BY rowid DESC",
      ).all(),
    search: (query = "") =>
      sql(
        "SELECT id,text,source FROM notes WHERE instr(lower(text), lower(?)) > 0 ORDER BY rowid DESC LIMIT 20",
      ).all(query),
    save(text, source = "chat") {
      const id = randomUUID();
      sql("INSERT INTO notes(id,text,source,updatedAt) VALUES(?,?,?,?)").run(
        id,
        text,
        source,
        new Date().toISOString(),
      );
      return { id, text };
    },
    revise(id, expected, text) {
      const result =
        text === undefined
          ? sql("DELETE FROM notes WHERE id=? AND text=?").run(id, expected)
          : sql(
              "UPDATE notes SET text=?, source='owner', updatedAt=? WHERE id=? AND text=?",
            ).run(text, new Date().toISOString(), id, expected);
      if (!result.changes)
        throw Error("다른 기기에서 변경한 기억이에요. 새로고침해 주세요.");
      db.exec("DELETE FROM turns");
      event("memory", text === undefined ? "forgotten" : "edited");
    },
  };
}
