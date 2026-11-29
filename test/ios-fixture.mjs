import { bookingFixture, bookingPlan } from './booking-fixture.mjs';
import { createService } from '../app/mac/service.mjs';
import { streamModel, textReply } from './stream-model.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../app/mac/store.mjs';

const store = openStore();
store.save('연결 확인용 기억');
const fixture = await bookingFixture();
const decideBooking = bookingPlan(fixture.url);
let handoffStep = 0;
function latestUser(request) {return JSON.stringify(request.input.filter(row=>row.role==="user").at(-1) ?? "");}
const longReply = Array.from({length: 65}, (_, i) => "읽던 줄 " + (i + 1)).join("\n");
const model = streamModel((request) =>
  latestUser(request).includes("timeline-check") ? {
    chunks: [longReply, "\n마지막 줄 확인"],
    output: textReply(longReply + "\n마지막 줄 확인"),
    afterFirst: () => delay(9000),
  } : latestUser(request).includes("직접 조작 연습") ? (() => {
    if(handoffStep++<2) {
      const open=handoffStep===1;
      return {output:[{type:"function_call",callId:"owner"+handoffStep,name:open?"browser_open":"browser_handoff",arguments:JSON.stringify(open?{url:fixture.url}:{})}]};
    }
    handoffStep=0;
    return {output:textReply("같은 작업 창을 이어받았어요.")};
  })() :
  JSON.stringify(request.input).includes('저녁 6시 반에 한 명 예약해 줘.')
    ? decideBooking(request)
    : {
        chunks: ['먼저 도착했어요.', ' 답변이 완성됐어요.'],
        output: textReply('먼저 도착했어요. 답변이 완성됐어요.'),
        beforeText: () => delay(4600),
        afterFirst: () => delay(3500),
      },
);
const server = createService({
  store,
  model,
  browserOptions: { sites: [{ url: fixture.url }], headless: true },
  token: 'ios-simulator-fixture-key-0000000000',
}).listen(49317, '127.0.0.1');

function shutdown() {
  server.close(() => store.close());
  server.closeAllConnections();
  void fixture.close();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
