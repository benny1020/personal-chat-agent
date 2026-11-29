import { randomUUID } from "node:crypto";
import { z } from "zod";

const title = z.string().trim().min(1).max(100);
const text = z.string().trim().min(1).max(12000);
const kinds = z.enum(["document","goal","idea"]);
export const organizeTool = [
  { name:"library_write", title:"문서·목표 보관", description:"현재 공간에 Markdown 문서, 목표 또는 제안 하나를 보관한다.", parameters:z.object({kind:kinds,title,body:text}), method:"addItem", initial:"ask" },
  { name:"library_find", title:"문서·목표 찾기", description:"현재 공간의 문서, 목표, 제안, 확인증과 예약 작업을 검색한다.", parameters:z.object({query:z.string().max(250)}), method:"find", initial:"auto" },
  { name:"schedule_task", title:"예약 작업 만들기", description:"지정 시각에 알림을 남기거나, 사용자가 이 대화에서 준 링크를 정기적으로 열어 문구가 나타나면 알려준다. at은 시간대가 있는 ISO 시각, until은 감시 만료 시각.", parameters:z.object({title,at:z.iso.datetime({offset:true}),url:z.string().max(2000).nullable(),match:z.string().trim().min(1).max(160).nullable(),until:z.iso.datetime({offset:true}).nullable()}),method:"schedule",initial:"ask" },
];
export function openOrganizer(db) {
  const sql=q=>db.prepare(q);
  db.exec(`CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY,title TEXT NOT NULL);
    INSERT OR IGNORE INTO spaces VALUES('main','기본 대화');
    CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,space TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,space TEXT NOT NULL,title TEXT NOT NULL,at INTEGER NOT NULL,url TEXT,phrase TEXT,until_at INTEGER,status TEXT NOT NULL,last_result TEXT);
    CREATE INDEX IF NOT EXISTS due_jobs ON jobs(status,at);
`);
  for(const field of ["tool","arguments"]) {
    if(!sql("PRAGMA table_info(jobs)").all().some(c=>c.name===field)) db.exec("ALTER TABLE jobs ADD COLUMN "+field+" TEXT");
  }
  db.exec("UPDATE jobs SET status='uncertain',last_result='맥이 재시작됐어요. 외부 서비스에서 결과를 확인해 주세요.' WHERE status='running' AND tool IS NOT NULL");
  db.exec("UPDATE jobs SET status='waiting' WHERE status='running' AND tool IS NULL");
  for (const table of ["entries","turns"]) {
    if (!sql("PRAGMA table_info("+table+")").all().some(c=>c.name==="space"))
      db.exec("ALTER TABLE "+table+" ADD COLUMN space TEXT NOT NULL DEFAULT 'main'");
  }
  const active=()=>sql("SELECT value FROM preferences WHERE key='activeSpace'").get()?.value ?? "main";
  const set=(key,value)=>sql("INSERT OR REPLACE INTO preferences VALUES(?,?)").run(key,value);
  function addItem({kind,title,body},space=active()) {
    const id=randomUUID();
    sql("INSERT INTO library VALUES(?,?,?,?,?,'open',?)").run(id,space,kind,title,body,new Date().toISOString());
    return {id,title};
  }
  function schedule({title,at,url,match,until}) {
    const id=randomUUID(),start=Date.parse(at),end=until?Date.parse(until):null;
    if(!Number.isFinite(start)||start<Date.now()-1000||Boolean(url)!==Boolean(match)||
      (url && (!end||end<=start||end-start>31*86400000))) throw Error("실행 시각과 감시 종료 시각을 확인해 주세요.");
    sql("INSERT INTO jobs(id,space,title,at,url,phrase,until_at,status,last_result) VALUES(?,?,?,?,?,?,?,'waiting',NULL)").run(id,active(),title,start,url,match,end);
    return {id,at};
  }
  function list() {
    return {
      active:active(),spaces:sql("SELECT id,title FROM spaces ORDER BY rowid").all(),
      preset:sql("SELECT value FROM preferences WHERE key='preset'").get()?.value ?? "custom",
      items:sql("SELECT id,kind,title,body,status,updated FROM library WHERE space=? ORDER BY updated DESC LIMIT 100").all(active()),
      jobs:sql("SELECT id,title,at,status,last_result AS result FROM jobs WHERE space=? ORDER BY at DESC LIMIT 100").all(active()),
    };
  }
  return {active,list,addItem,schedule,set,
    device:()=>sql("SELECT value FROM preferences WHERE key='phoneDevice'").get()?.value,
    scheduleAction({title,at,tool,args,expires}){
      const start=Date.parse(at),end=Date.parse(expires),id=randomUUID();
      if(start<Date.now()-1000 || end<=start || end-start>86400000) throw Error("실행 시각과 만료 시각을 확인해 주세요.");
      sql("INSERT INTO jobs(id,space,title,at,until_at,status,tool,arguments) VALUES(?,?,?,?,?,'waiting',?,?)").run(id,active(),title,start,end,tool,JSON.stringify(args));
      return {id,at,expires};
    },
    find:({query})=>sql("SELECT id,kind,title,substr(body,1,2600) AS body,status FROM library WHERE space=? AND instr(lower(title||' '||body),lower(?))>0 ORDER BY updated DESC LIMIT 12").all(active(),query),
    manage(body) {
      if(body.action==="spaceCreate"){
        const id=randomUUID();sql("INSERT INTO spaces VALUES(?,?)").run(id,body.title);set("activeSpace",id);
      } else if(body.action==="spaceOpen"){
        if(!sql("SELECT id FROM spaces WHERE id=?").get(body.space)) throw Error("공간을 찾을 수 없어요.");
        set("activeSpace",body.space);
      } else if(body.action==="jobCancel"){
        if(!sql("UPDATE jobs SET status='cancelled' WHERE id=? AND space=? AND (status='waiting' OR (status='running' AND tool IS NULL))").run(body.job,active()).changes) throw Error("이미 끝난 작업이에요.");
      } else if(body.action==="itemUpdate"){
        if(!sql("UPDATE library SET body=?,status=?,updated=? WHERE id=? AND space=? AND updated=? AND kind<>'receipt'").run(body.body,body.status,new Date().toISOString(),body.item,active(),body.expected).changes) throw Error("다른 기기의 변경 내용을 먼저 확인해 주세요.");
      }
    },
    due(now) {
      const job=sql("SELECT * FROM jobs WHERE status='waiting' AND at<=? ORDER BY at LIMIT 1").get(now);
      if(job && sql("UPDATE jobs SET status='running' WHERE id=? AND status='waiting'").run(job.id).changes) return job;
    },
    settle(job,status,message,next) {
      return sql("UPDATE jobs SET status=?,last_result=?,at=? WHERE id=? AND status='running'").run(status,message,next??job.at,job.id).changes;
    },
  };
}
