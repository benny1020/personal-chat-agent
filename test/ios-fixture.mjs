import {createService} from '../app/mac/service.mjs';
import {streamModel, textReply} from './stream-model.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {openStore} from '../app/mac/store.mjs';

const store = openStore();
store.save('연결 확인용 기억');
const model = streamModel(() => ({
  chunks:['먼저 도착했어요.', ' 답변이 완성됐어요.'],
  output:textReply('먼저 도착했어요. 답변이 완성됐어요.'),
  afterFirst:() => delay(3500),
}));
createService({store,model,token:'ios-simulator-fixture-key-0000000000'}).listen(49317,'127.0.0.1');
