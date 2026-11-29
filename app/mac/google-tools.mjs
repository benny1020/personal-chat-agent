import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
const id=z.string().regex(/^[A-Za-z0-9_-]{1,200}$/), address=z.email().max(254);
const header=z.string().trim().min(1).max(180).regex(/^[^\r\n]+$/);
const when=z.iso.datetime({offset:true});
const api="https://www.googleapis.com";
const encode=value=>Buffer.from(value).toString("base64");
const fold=buf=>buf.toString("base64").match(/.{1,76}/g)?.join("\r\n")??"";
const mailRoot="/gmail/v1/users/me";
function plainBody(part) {
  if(part.mimeType==="text/plain" && part.body?.data) return Buffer.from(part.body.data,"base64url").toString("utf8").slice(0,10000);
  return (part.parts??[]).map(plainBody).join("").slice(0,10000);
}
async function limited(response,limit) {
  const parts=[];let size=0;
  for await (const chunk of response.body) {size+=chunk.length;if(size>limit)throw Error("첨부 파일은 8MB 이하로 선택해 주세요.");parts.push(chunk);}
  return Buffer.concat(parts);
}
export function googleTools(getToken,transport=fetch) {
  async function request(path,params={},body,method) {
    const url=new URL(api+path);
    for(const [k,v] of Object.entries(params))if(v!=null)url.searchParams.set(k,v);
    const response=await transport(url,{method:method??(body?"POST":"GET"),redirect:"error",
      headers:{authorization:"Bearer "+await getToken(),"content-type":"application/json"},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(25000)});
    if(!response.ok) throw Error("Google 요청을 확인하지 못했어요 ("+response.status+"). 변경 작업은 계정의 결과를 먼저 확인해 주세요.");
    return response;
  }
  const json=async(...args)=>(await request(...args)).json();
  const read=(name,title,parameters,run)=>({name,title,scope:"연결한 Google 계정",description:title,initial:"ask",parameters:z.object(parameters),run});
  const write=(name,title,parameters,run,summary)=>({...read(name,title,parameters,run),mustConfirm:true,summary});
  async function attachment(file) {
    const meta=await json("/drive/v3/files/"+file,{fields:"id,name,mimeType,size,version"});
    const native=meta.mimeType.startsWith("application/vnd.google-apps.");
    if(Number(meta.size)>8*1024*1024)throw Error("첨부 파일은 8MB 이하로 선택해 주세요.");
    const path="/drive/v3/files/"+file;
    const data=await limited(await request(native?path+"/export":path,native?{mimeType:"application/pdf"}:{alt:"media"}),8*1024*1024);
    return {name:meta.name+(native?".pdf":""),data};
  }
  return [
    read("mail_search","메일 검색",{query:z.string().max(300)},async({query})=>(await json(mailRoot+"/messages",{q:query,maxResults:15})).messages??[]),
    read("mail_read","메일 내용 읽기",{id},async({id})=>{
      const msg=await json(mailRoot+"/messages/"+id,{format:"full"});const headers=msg.payload.headers??[];
      return {id:msg.id,from:headers.find(h=>h.name.toLowerCase()==="from")?.value,subject:headers.find(h=>h.name.toLowerCase()==="subject")?.value,text:plainBody(msg.payload)||msg.snippet};
    }),
    read("drive_find","드라이브 파일 찾기",{name:z.string().max(150)},async({name})=>(await json("/drive/v3/files",{q:"trashed = false and name contains '"+name.replaceAll("\\","\\\\").replaceAll("'","\\'")+"'",fields:"files(id,name,mimeType,size,version,webViewLink)",pageSize:25})).files),
    read("calendar_list","일정 조회",{from:when,to:when},async({from,to})=>(await json("/calendar/v3/calendars/primary/events",{timeMin:from,timeMax:to,singleEvents:true,orderBy:"startTime",maxResults:50,fields:"items(id,summary,start,end,location,htmlLink,etag)"})).items??[]),
    write("calendar_add","일정·초대 추가",{title:header,start:when,end:when,attendees:z.array(address).max(10),location:z.string().max(250)},async(args)=>{
      if(Date.parse(args.start)>=Date.parse(args.end))throw Error("종료 시각은 시작 시각 이후여야 해요.");
      const event=await json("/calendar/v3/calendars/primary/events",{sendUpdates:args.attendees.length?"all":"none"},{
        id:createHash("sha256").update(JSON.stringify(args)).digest("hex").slice(0,48),summary:args.title,start:{dateTime:args.start},end:{dateTime:args.end},location:args.location,attendees:args.attendees.map(email=>({email}))});
      return {id:event.id,status:event.status,link:event.htmlLink};
    },a=>[a.title,a.start+" ~ "+a.end,a.location,...a.attendees].filter(Boolean).join("\n")),
    write("mail_send","메일 보내기",{to:address,subject:header,text:z.string().min(1).max(16000),driveFile:id.nullable()},async({to,subject,text,driveFile})=>{
      const boundary="jjokji-"+randomUUID();
      const lines=["To: "+to,"Subject: =?UTF-8?B?"+encode(subject)+"?=","MIME-Version: 1.0","Content-Type: multipart/mixed; boundary="+boundary,"","--"+boundary,"Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",fold(Buffer.from(text))];
      if(driveFile){const file=await attachment(driveFile);lines.push("--"+boundary,"Content-Type: application/octet-stream","Content-Disposition: attachment; filename*=UTF-8''"+encodeURIComponent(file.name),"Content-Transfer-Encoding: base64","",fold(file.data));}
      lines.push("--"+boundary+"--","");
      const sent=await json(mailRoot+"/messages/send",{}, {raw:Buffer.from(lines.join("\r\n")).toString("base64url")});
      return {messageId:sent.id,thread:sent.threadId};
    },a=>[a.to,a.subject,a.text,a.driveFile?"첨부 파일 ID · "+a.driveFile:""].filter(Boolean).join("\n")),
  ];
}
