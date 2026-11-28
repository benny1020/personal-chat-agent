import { bookingFixture, bookingPlan } from './booking-fixture.mjs';
import { createService } from '../app/mac/service.mjs';
import { streamModel, textReply } from './stream-model.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../app/mac/store.mjs';

const store = openStore();
store.save('연결 확인용 기억');
const fixture = await bookingFixture();
const decideBooking = bookingPlan(fixture.url);
const model = streamModel((request) =>
  JSON.stringify(request.input).toLowerCase().includes('reserve')
    ? decideBooking(request)
    : {
        chunks: ['먼저 도착했어요.', ' 답변이 완성됐어요.'],
        output: textReply('먼저 도착했어요. 답변이 완성됐어요.'),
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
