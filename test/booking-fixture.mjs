import assert from 'node:assert/strict';
import { textReply } from './stream-model.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';

export async function bookingFixture() {
  const reservations = [];
  const site = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const page = (body) =>
      res.end(
        `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>루프리 예약 연습장</title>
          <style>
            * { box-sizing: border-box } body { margin: 0; font: 24px/1.45 system-ui,sans-serif; color: #202923; background: #f5f7f4 }
            main { width: min(100%, 690px); padding: 28px 36px 36px; margin: 0 auto; background: #fff; border-bottom: 3px solid #cbdacf }
            h1 { font-size: 36px; margin: 0 0 16px } p { margin: 10px 0 }
            form { display: grid; gap: 12px } label { display: grid; grid-template-columns: 120px 1fr; align-items: center }
            input, select, button { font: inherit; border-radius: 8px; padding: 6px 12px; min-width: 0 }
            input, select { border: 1px solid #a7b5a9; background: white; color: inherit }
            button { justify-self: start; background: #274d3a; color: white; border: none; cursor: pointer }
          </style><main>` +
          body +
          '</main></html>',
      );
    if (req.method === 'POST' && req.url === '/reserve') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const values = new URLSearchParams(body);
      if (values.get('guest') !== '테스트' || values.get('slot') !== '18:30') {
        res.writeHead(422);
        page('예약 조건을 확인해 주세요.');
        return;
      }
      reservations.push(Object.fromEntries(values));
      page('<h1>예약 접수 완료</h1><p>예약번호 DEMO-1830</p>');
      return;
    }
    if (req.url.startsWith('/review?')) {
      const values = new URL(req.url, 'http://fixture').searchParams;
      if (values.get('guest') !== '테스트' || values.get('slot') !== '18:30') {
        page('조건이 일치하지 않아요.');
        return;
      }
      page(
        '<h1>예약 확인</h1><p>18:30 · 1명 · 무료</p><form method="post" action="/reserve"><input type="hidden" name="slot" value="18:30"><input type="hidden" name="guest" value="테스트"><button>예약 확정</button></form>',
      );
      return;
    }
    page(
      '<h1>예약 연습장</h1><form action="/review"><label>예약자<input required name="guest"></label><label>빈 시간<select name="slot"><option>17:00</option><option>18:30</option></select></label><button>예약 검토</button></form>',
    );
  });
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  return {
    url: 'http://127.0.0.1:' + site.address().port + '/',
    reservations,
    close: () => new Promise((resolve) => site.close(resolve)),
  };
}

function act(view, name, operation, value = null) {
  const target = view.controls.find((control) => control.label.includes(name));
  assert.ok(target, 'missing ' + name + ' in ' + JSON.stringify(view.controls));
  return { stamp: view.stamp, ref: target.ref, operation, value };
}

export function bookingPlan(url) {
  let step = 0;
  return (request) => {
    const call = (name, args) => ({
      output: [
        {
          type: 'function_call',
          name,
          arguments: JSON.stringify(args),
          callId: 'web-' + ++step,
        },
      ],
    });
    if (!step) return call('browser_open', { url });
    const last = request.input
      .filter((item) => item.type === 'function_call_result')
      .at(-1);
    const value =
      typeof last?.output === 'string' ? last.output : last?.output?.text;
    assert.ok(value, 'tool output missing ' + JSON.stringify(last));
    const view = JSON.parse(value);
    if (step === 1)
      return call('browser_act', act(view, '예약자', 'fill', '테스트'));
    if (step === 2)
      return call('browser_act', act(view, '빈 시간', 'select', '18:30'));
    if (step === 3) return call('browser_act', act(view, '예약 검토', 'click'));
    if (step === 4) {
      assert.match(view.page, /18:30 · 1명 · 무료/);
      return call('browser_act', act(view, '예약 확정', 'click'));
    }
    if (step === 5) {
      assert.match(view.page, /예약번호 DEMO-1830/);
      return call('browser_receipt', {
        reference: 'DEMO-1830',
        evidence: '예약번호 DEMO-1830',
      });
    }
    assert.equal(view.reference, 'DEMO-1830');
    return { output: textReply('18:30 예약을 접수했어요. 예약번호 DEMO-1830') };
  };
}
