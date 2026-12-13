import { randomUUID } from "node:crypto";
import { z } from "zod";

const title = z.string().trim().min(1).max(100);
const text = z.string().trim().min(1).max(12000);
const kinds = z.enum(["document", "goal", "idea"]);
export const organizeTool = [
  {
    name: "library_write",
    title: "문서·목표 보관",
    description: "현재 공간에 Markdown 문서, 목표 또는 제안 하나를 보관한다.",
    parameters: z.object({ kind: kinds, title, body: text }),
    method: "addItem",
    initial: "ask",
  },
  {
    name: "library_find",
    title: "문서·목표 찾기",
    description: "현재 공간의 문서, 목표, 제안, 확인증과 예약 작업을 검색한다.",
    parameters: z.object({ query: z.string().max(250) }),
    method: "find",
    initial: "auto",
  },
  {
    name: "schedule_task",
    title: "예약 작업 만들기",
    description:
      "지정 시각에 알림을 남기거나, 사용자가 이 대화에서 준 링크를 정기적으로 열어 문구가 나타나면 알려준다. at은 시간대가 있는 ISO 시각, until은 감시 만료 시각.",
    parameters: z.object({
      title,
      at: z.iso.datetime({ offset: true }),
      url: z.string().max(2000).nullable(),
      match: z.string().trim().min(1).max(160).nullable(),
      until: z.iso.datetime({ offset: true }).nullable(),
    }),
    method: "schedule",
    initial: "ask",
  },
];
function nextDaily(time, now) {
  const date = new Date(now),
    [hour, minute] = time.split(":").map(Number);
  date.setHours(hour, minute, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}
export function openOrganizer(db) {
  const sql = (q) => db.prepare(q);
  db.exec(`CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY,title TEXT NOT NULL);
    INSERT OR IGNORE INTO spaces VALUES('main','기본 대화');
    CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,space TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,space TEXT NOT NULL,title TEXT NOT NULL,at INTEGER NOT NULL,url TEXT,phrase TEXT,until_at INTEGER,status TEXT NOT NULL,last_result TEXT);
    CREATE TABLE IF NOT EXISTS feeds(space TEXT PRIMARY KEY,preference TEXT NOT NULL,next_at INTEGER NOT NULL,revision TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spend_rules(seller TEXT PRIMARY KEY,currency TEXT NOT NULL,per_order INTEGER NOT NULL,remaining INTEGER NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS spend_orders(seller TEXT,reference TEXT,amount INTEGER NOT NULL,PRIMARY KEY(seller,reference));
    CREATE TABLE IF NOT EXISTS google_items(id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,bytes BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS peer_receipts(contact TEXT,id TEXT,hash TEXT,reply TEXT,PRIMARY KEY(contact,id));
    CREATE TABLE IF NOT EXISTS peer_times(contact TEXT,time INTEGER,PRIMARY KEY(contact,time));
    CREATE TABLE IF NOT EXISTS proactive_deliveries(space TEXT NOT NULL,dedupe_key TEXT NOT NULL,sent_at INTEGER NOT NULL,PRIMARY KEY(space,dedupe_key));
    CREATE TABLE IF NOT EXISTS proactive_feedback(space TEXT NOT NULL,dedupe_key TEXT NOT NULL,ignored INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(space,dedupe_key));
    CREATE TABLE IF NOT EXISTS artifact_shares(token_hash TEXT PRIMARY KEY,item_id TEXT NOT NULL,space TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS due_jobs ON jobs(status,at);
    SAVEPOINT rename_profile;
    UPDATE preferences SET value=json_set(value,'$.name','루프리')
      WHERE key='profile' AND json_extract(value,'$.name')='쪽지'
      AND NOT EXISTS (SELECT 1 FROM preferences WHERE key='roopreProfileRenamed');
    INSERT OR IGNORE INTO preferences VALUES('roopreProfileRenamed','1');
    RELEASE rename_profile;
`);
  if (
    !sql("PRAGMA table_info(feeds)")
      .all()
      .some((c) => c.name === "clock")
  )
    db.exec("ALTER TABLE feeds ADD COLUMN clock TEXT");
  if (!sql("PRAGMA table_info(library)").all().some((c) => c.name === "dedupe_key"))
    db.exec("ALTER TABLE library ADD COLUMN dedupe_key TEXT");
  for (const field of ["tool", "arguments"]) {
    if (
      !sql("PRAGMA table_info(jobs)")
        .all()
        .some((c) => c.name === field)
    )
      db.exec("ALTER TABLE jobs ADD COLUMN " + field + " TEXT");
  }
  db.exec(
    "UPDATE jobs SET status='uncertain',last_result='맥이 재시작됐어요. 외부 서비스에서 결과를 확인해 주세요.' WHERE status='running' AND tool IS NOT NULL",
  );
  db.exec(
    "UPDATE jobs SET status='waiting' WHERE status='running' AND tool IS NULL",
  );
  for (const table of ["entries", "turns"]) {
    if (
      !sql("PRAGMA table_info(" + table + ")")
        .all()
        .some((c) => c.name === "space")
    )
      db.exec(
        "ALTER TABLE " +
          table +
          " ADD COLUMN space TEXT NOT NULL DEFAULT 'main'",
      );
  }
  const active = () =>
    sql("SELECT value FROM preferences WHERE key='activeSpace'").get()?.value ??
    "main";
  const set = (key, value) =>
    sql("INSERT OR REPLACE INTO preferences VALUES(?,?)").run(key, value);
  function addItem({ kind, title, body }, space = active()) {
    const id = randomUUID();
    sql("INSERT INTO library(id,space,kind,title,body,status,updated) VALUES(?,?,?,?,?,'open',?)").run(
      id,
      space,
      kind,
      title,
      body,
      new Date().toISOString(),
    );
    return { id, title };
  }
  function schedule({ title, at, url, match, until }) {
    const id = randomUUID(),
      start = Date.parse(at),
      end = until ? Date.parse(until) : null;
    if (
      !Number.isFinite(start) ||
      start < Date.now() - 1000 ||
      Boolean(url) !== Boolean(match) ||
      (url && (!end || end <= start || end - start > 31 * 86400000))
    )
      throw Error("실행 시각과 감시 종료 시각을 확인해 주세요.");
    sql(
      "INSERT INTO jobs(id,space,title,at,url,phrase,until_at,status,last_result) VALUES(?,?,?,?,?,?,?,'waiting',NULL)",
    ).run(id, active(), title, start, url, match, end);
    return { id, at };
  }
  function profile() {
    return JSON.parse(
      sql("SELECT value FROM preferences WHERE key='profile'").get()?.value ??
        '{"name":"루프리","color":"leaf","shape":"seed"}',
    );
  }
  function collection() {
    return JSON.parse(
      sql("SELECT value FROM preferences WHERE key='collection'").get()
        ?.value ?? '["seed"]',
    );
  }
  function list() {
    return {
      profile: profile(),
      collection: collection(),
      active: active(),
      feedTime:
        sql("SELECT clock FROM feeds WHERE space=?").get(active())?.clock ??
        null,
      feed:
        sql("SELECT preference FROM feeds WHERE space=?").get(active())
          ?.preference ?? "",
      spaces: sql("SELECT id,title FROM spaces ORDER BY rowid").all(),
      preset:
        sql("SELECT value FROM preferences WHERE key='preset'").get()?.value ??
        "custom",
      items: sql(
        "SELECT id,kind,title,body,status,updated,dedupe_key AS dedupeKey FROM library WHERE space=? ORDER BY updated DESC LIMIT 100",
      ).all(active()),
      jobs: sql(
        "SELECT id,title,at,status,last_result AS result FROM jobs WHERE space=? ORDER BY at DESC LIMIT 100",
      ).all(active()),
    };
  }
  return {
    profile,
    roomAllows: (id) =>
      sql("SELECT value FROM preferences WHERE key=?").get("room:" + id)
        ?.value === "on",
    collect(form) {
      const forms = collection();
      if (!forms.includes(form))
        set("collection", JSON.stringify([...forms, form]));
    },
    updateProfile(body) {
      const form = body.shape ?? profile().shape ?? "seed";
      if (!collection().includes(form))
        throw Error("먼저 캐릭터를 보관해 주세요.");
      set(
        "profile",
        JSON.stringify({ name: body.name, color: body.color, shape: form }),
      );
    },
    active,
    list,
    addItem,
    schedule,
    set,
    allowance(seller) {
      return (
        sql(
          "SELECT currency,per_order AS perOrder,remaining,expires FROM spend_rules WHERE seller=? AND expires>?",
        ).get(seller, Date.now()) ?? null
      );
    },
    spending(config, perOrder, budget, expires) {
      if (
        !Number.isSafeInteger(perOrder) ||
        !Number.isSafeInteger(budget) ||
        perOrder <= 0 ||
        perOrder > config.limit ||
        budget < perOrder ||
        expires <= Date.now() ||
        expires > Date.now() + 31 * 86400000
      )
        throw Error("건별 한도·총 예산과 31일 안의 만료일을 확인해 주세요.");
      sql("INSERT OR REPLACE INTO spend_rules VALUES(?,?,?,?,?)").run(
        config.location,
        config.currency,
        perOrder,
        budget,
        expires,
      );
    },
    revokeBudget(seller) {
      sql("DELETE FROM spend_rules WHERE seller=?").run(seller);
    },
    spend(config, { order, amount }) {
      if (!Number.isSafeInteger(amount) || amount <= 0)
        throw Error("결제 금액을 확인해 주세요.");
      if (
        !sql(
          "UPDATE spend_rules SET remaining=remaining-? WHERE seller=? AND currency=? AND per_order>=? AND remaining>=? AND expires>?",
        ).run(
          amount,
          config.location,
          config.currency,
          amount,
          amount,
          Date.now(),
        ).changes
      )
        throw Error("위임한 금액이나 기한을 벗어났어요. 건별 승인이 필요해요.");
      if (
        !sql("INSERT OR IGNORE INTO spend_orders VALUES(?,?,?)").run(
          config.location,
          order,
          amount,
        ).changes
      )
        throw Error(
          "이 주문은 이미 위임 결제를 시도했어요. 결제 내역을 확인해 주세요.",
        );
    },
    share: (id) =>
      sql(
        "SELECT time FROM peer_times WHERE contact=? AND time>? ORDER BY time LIMIT 32",
      )
        .all(id, Date.now())
        .map((r) => new Date(r.time).toISOString()),
    consumeTime: (iso) =>
      sql("DELETE FROM peer_times WHERE time=?").run(Date.parse(iso)),
    shareTimes(id, times) {
      sql("DELETE FROM peer_times WHERE contact=?").run(id);
      for (const time of times)
        sql("INSERT OR IGNORE INTO peer_times VALUES(?,?)").run(
          id,
          Date.parse(time),
        );
    },
    peerRecord: (id, request) =>
      sql("SELECT hash,reply FROM peer_receipts WHERE contact=? AND id=?").get(
        id,
        request,
      ),
    recordPeer: (id, request, hash, reply) =>
      sql("INSERT INTO peer_receipts VALUES(?,?,?,?)").run(
        id,
        request,
        hash,
        JSON.stringify(reply),
      ),
    configureFeed(preference, time = null) {
      sql(
        "INSERT OR REPLACE INTO feeds(space,preference,next_at,revision,clock) VALUES(?,?,?,?,?)",
      ).run(
        active(),
        preference,
        time ? nextDaily(time, Date.now()) : Date.now(),
        randomUUID(),
        time,
      );
    },
    nextFeed(now) {
      const due = sql(
        "SELECT f.* FROM feeds f WHERE preference<>'' AND next_at<=? AND EXISTS(SELECT 1 FROM library l WHERE l.space=f.space AND kind='goal' AND status='open') ORDER BY next_at LIMIT 1",
      ).get(now);
      if (!due) return;
      sql("UPDATE feeds SET next_at=? WHERE space=?").run(
        now + 600000,
        due.space,
      );
      return {
        ...due,
        goals: sql(
          "SELECT id,title,substr(body,1,1200) AS notes FROM library WHERE space=? AND kind='goal' AND status='open' ORDER BY updated DESC LIMIT 8",
        ).all(due.space),
      };
    },
    saveIdea(due, text) {
      if (
        !sql(
          "UPDATE feeds SET next_at=? WHERE space=? AND revision=? AND preference<>''",
        ).run(
          due.clock ? nextDaily(due.clock, Date.now()) : Date.now() + 86400000,
          due.space,
          due.revision,
        ).changes
      )
        return false;
      if (
        due.goals.some(
          (g) =>
            !sql("SELECT 1 FROM library WHERE id=? AND status='open'").get(
              g.id,
            ),
        )
      )
        return false;
      const item = addItem(
        { kind: "idea", title: "오늘의 제안", body: text.slice(0, 4000) },
        due.space,
      );
      if (due.dedupeKey)
        sql("UPDATE library SET dedupe_key=? WHERE id=?").run(due.dedupeKey, item.id);
      if (
        due.goals.some((g) =>
          sql("SELECT 1 FROM google_items WHERE id=?").get(g.id),
        )
      )
        sql("INSERT OR IGNORE INTO google_items VALUES(?)").run(item.id);
      return true;
    },
    delayFeed(due) {
      sql("UPDATE feeds SET next_at=? WHERE space=? AND revision=?").run(
        Date.now() + 3600000,
        due.space,
        due.revision,
      );
    },
    proactiveHistory(space) {
      return {
        sent: new Map(
          sql("SELECT dedupe_key,sent_at FROM proactive_deliveries WHERE space=?")
            .all(space)
            .map((r) => [r.dedupe_key, r.sent_at]),
        ),
        ignored: new Map(
          sql("SELECT dedupe_key,ignored FROM proactive_feedback WHERE space=?")
            .all(space)
            .map((r) => [r.dedupe_key, r.ignored]),
        ),
      };
    },
    recordProactiveDelivery(space, dedupeKey, at = Date.now()) {
      sql(
        "INSERT OR REPLACE INTO proactive_deliveries VALUES(?,?,?)",
      ).run(space, dedupeKey, at);
    },
    recordProactiveFeedback(space, dedupeKey, action) {
      if (action === "accepted")
        sql(
          "INSERT INTO proactive_feedback VALUES(?,?,0) ON CONFLICT(space,dedupe_key) DO UPDATE SET ignored=0",
        ).run(space, dedupeKey);
      else
        sql(
          "INSERT INTO proactive_feedback VALUES(?,?,1) ON CONFLICT(space,dedupe_key) DO UPDATE SET ignored=ignored+1",
        ).run(space, dedupeKey);
    },
    unfinishedRequests(space, now = Date.now()) {
      // Jobs still waiting a day past their scheduled time, or left
      // uncertain by a restart, are requests the user made that never
      // finished. Future scheduled work is not unfinished.
      return sql(
        "SELECT id,title,at,status FROM jobs WHERE space=? AND status IN ('waiting','uncertain') AND at<=? ORDER BY at LIMIT 20",
      )
        .all(space, now - 86400000)
        .map((job) => ({
          id: job.id,
          title: job.title,
          requestedAt: job.at,
          status: job.status === "uncertain" ? "blocked" : "waiting",
        }));
    },
    saveProactiveIdea(space, candidate) {
      // One open idea per dedupe key: re-polling the same signal must
      // not stack duplicates in the library.
      if (
        sql(
          "SELECT 1 FROM library WHERE space=? AND kind='idea' AND status='open' AND dedupe_key=?",
        ).get(space, candidate.dedupeKey)
      )
        return false;
      const body = (candidate.message ?? candidate.evidence ?? "")
        .replace(/\n?\[\[options:[^\]]*\]\]\s*$/, "")
        .trim()
        .slice(0, 4000);
      const item = addItem(
        { kind: "idea", title: candidate.title, body },
        space,
      );
      sql("UPDATE library SET dedupe_key=? WHERE id=?").run(
        candidate.dedupeKey,
        item.id,
      );
      return true;
    },
    device: () =>
      sql("SELECT value FROM preferences WHERE key='phoneDevice'").get()?.value,
    scheduleAction({ title, at, tool, args, expires }) {
      const start = Date.parse(at),
        end = Date.parse(expires),
        id = randomUUID();
      if (start < Date.now() - 1000 || end <= start || end - start > 86400000)
        throw Error("실행 시각과 만료 시각을 확인해 주세요.");
      sql(
        "INSERT INTO jobs(id,space,title,at,until_at,status,tool,arguments) VALUES(?,?,?,?,?,'waiting',?,?)",
      ).run(id, active(), title, start, end, tool, JSON.stringify(args));
      return { id, at, expires };
    },
    saveFile(title, bytes, space = active(), mime = "application/pdf") {
      if (bytes.length > 8 * 1024 * 1024)
        throw Error("8MB 이하 PDF를 선택해 주세요.");
      db.exec("SAVEPOINT save_pdf");
      try {
        const result = addItem(
          {
            kind: mime === "application/pdf" ? "pdf" : "image",
            title,
            body: mime === "application/pdf" ? "PDF 문서" : mime,
          },
          space,
        );
        sql("INSERT INTO files VALUES(?,?)").run(result.id, bytes);
        db.exec("RELEASE save_pdf");
        return result;
      } catch (e) {
        db.exec("ROLLBACK TO save_pdf; RELEASE save_pdf");
        throw e;
      }
    },
    file(id, space = active()) {
      const file = sql(
        "SELECT l.title,f.bytes,CASE WHEN l.kind='image' THEN l.body ELSE 'application/pdf' END AS mime FROM library l JOIN files f ON l.id=f.id WHERE l.space=? AND l.id=?",
      ).get(space, id);
      if (!file) throw Error("현재 공간에서 파일을 찾을 수 없어요.");
      return file;
    },
    item(id, space = active()) {
      const item = sql(
        "SELECT id,kind,title,body,status,updated FROM library WHERE space=? AND id=?",
      ).get(space, id);
      if (!item) throw Error("현재 공간에서 항목을 찾을 수 없어요.");
      return item;
    },
    updateItemBody(id, body, expectedUpdated, space = active()) {
      const updated = new Date().toISOString();
      if (
        !sql(
          "UPDATE library SET body=?,updated=? WHERE id=? AND space=? AND updated=?",
        ).run(body, updated, id, space, expectedUpdated).changes
      )
        throw Error("다른 기기의 변경 내용을 먼저 확인해 주세요.");
      return updated;
    },
    createArtifactShare(id, tokenHash, expires, space = active()) {
      sql("DELETE FROM artifact_shares WHERE expires<=?").run(Date.now());
      sql("INSERT INTO artifact_shares VALUES(?,?,?,?)").run(
        tokenHash,
        id,
        space,
        expires,
      );
    },
    resolveArtifactShare(tokenHash, now = Date.now()) {
      sql("DELETE FROM artifact_shares WHERE expires<=?").run(now);
      return sql(
        "SELECT l.id,l.kind,l.title,l.body,l.status,l.updated FROM artifact_shares s JOIN library l ON l.id=s.item_id AND l.space=s.space WHERE s.token_hash=? AND s.expires>?",
      ).get(tokenHash, now);
    },
    revokeArtifactShares(id, space = active()) {
      return sql("DELETE FROM artifact_shares WHERE item_id=? AND space=?").run(
        id,
        space,
      ).changes;
    },
    find: ({ query }) =>
      sql(
        "SELECT id,kind,title,substr(body,1,2600) AS body,status FROM library WHERE space=? AND instr(lower(title||' '||body),lower(?))>0 ORDER BY updated DESC LIMIT 12",
      ).all(active(), query),
    manage(body) {
      if (body.action === "spaceCreate") {
        const id = randomUUID();
        sql("INSERT INTO spaces VALUES(?,?)").run(id, body.title);
        set("activeSpace", id);
      } else if (body.action === "spaceOpen") {
        if (!sql("SELECT id FROM spaces WHERE id=?").get(body.space))
          throw Error("공간을 찾을 수 없어요.");
        set("activeSpace", body.space);
      } else if (body.action === "jobCancel") {
        if (
          !sql(
            "UPDATE jobs SET status='cancelled' WHERE id=? AND space=? AND (status='waiting' OR (status='running' AND tool IS NULL))",
          ).run(body.job, active()).changes
        )
          throw Error("이미 끝난 작업이에요.");
      } else if (body.action === "ideaFeedback") {
        const item = sql(
          "SELECT dedupe_key FROM library WHERE id=? AND space=? AND kind='idea' AND status='open'",
        ).get(body.item, active());
        if (!item) throw Error("이미 처리한 제안이에요.");
        sql("UPDATE library SET status=?,updated=? WHERE id=?").run(
          body.feedback === "accepted" ? "done" : "dismissed",
          new Date().toISOString(),
          body.item,
        );
        if (item.dedupe_key) {
          if (body.feedback === "accepted")
            sql("INSERT INTO proactive_feedback VALUES(?,?,0) ON CONFLICT(space,dedupe_key) DO UPDATE SET ignored=0")
              .run(active(), item.dedupe_key);
          else
            sql("INSERT INTO proactive_feedback VALUES(?,?,1) ON CONFLICT(space,dedupe_key) DO UPDATE SET ignored=ignored+1")
              .run(active(), item.dedupe_key);
        }
      } else if (body.action === "itemUpdate") {
        if (
          !sql(
            "UPDATE library SET body=?,status=?,updated=? WHERE id=? AND space=? AND updated=? AND kind NOT IN ('receipt','pdf','place','image','artifact')",
          ).run(
            body.body,
            body.status,
            new Date().toISOString(),
            body.item,
            active(),
            body.expected,
          ).changes
        )
          throw Error("다른 기기의 변경 내용을 먼저 확인해 주세요.");
      }
    },
    due(now) {
      const job = sql(
        "SELECT * FROM jobs WHERE status='waiting' AND at<=? ORDER BY at LIMIT 1",
      ).get(now);
      if (
        job &&
        sql(
          "UPDATE jobs SET status='running' WHERE id=? AND status='waiting'",
        ).run(job.id).changes
      )
        return job;
    },
    settle(job, status, message, next) {
      return sql(
        "UPDATE jobs SET status=?,last_result=?,at=? WHERE id=? AND status='running'",
      ).run(status, message, next ?? job.at, job.id).changes;
    },
  };
}
