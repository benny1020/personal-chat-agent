import {createService} from '../app/mac/service.mjs';
import {openStore} from '../app/mac/store.mjs';

const store = openStore();
store.save('연결 확인용 기억');
createService({store,token:'ios-simulator-fixture-key-0000000000'}).listen(49317,'127.0.0.1');
