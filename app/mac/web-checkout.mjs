import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
const selector = z.string().min(1).max(250);
export const checkoutRules = z.object({
  path: z.string().min(1).max(500).startsWith("/"),
  merchant: z.string().trim().min(1).max(100),
  currency: z.string().regex(/^[A-Z]{3}$/),
  locale: z.string().min(2).max(35),
  limit: z.number().int().positive().safe(),
  total: selector,
  items: selector,
  reference: selector,
  submit: selector,
});
export const webCheckoutCatalog = [
  {
    id: "browser_quote",
    title: "웹 주문 견적",
    scope: "등록한 매장의 최종 결제 화면",
    initial: "auto",
  },
  {
    id: "browser_checkout",
    title: "웹 주문 결제",
    scope: "승인한 매장·주문번호·금액으로 한 번 제출",
    initial: "ask",
    mustConfirm: true,
  },
];
function amountOf(total, rule) {
  const fmt = new Intl.NumberFormat(rule.locale, {
    style: "currency",
    currency: rule.currency,
  });
  const parts = fmt.formatToParts(12345.67);
  const decimal = parts.find((p) => p.type === "decimal")?.value;
  const group = parts.find((p) => p.type === "group")?.value;
  let digits = total.replaceAll(/\s/g, "");
  for (const part of parts.filter((p) => p.type === "currency"))
    digits = digits.replace(part.value, "");
  if (group) digits = digits.replaceAll(group, "");
  if (decimal) digits = digits.replace(decimal, ".");
  if (!/^\d+(\.\d+)?$/.test(digits))
    throw Error("사이트의 통화 표기를 확인해 주세요.");
  const places = fmt.resolvedOptions().maximumFractionDigits;
  const amount = Math.round(Number(digits) * 10 ** places);
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount > rule.limit ||
    fmt.format(amount / 10 ** places).replaceAll(/\s/g, "") !==
      total.replaceAll(/\s/g, "")
  )
    throw Error("최종 합계가 매장 통화·한도와 맞지 않아요.");
  return amount;
}
// Reads and compares all terms in the same DOM task that dispatches the approved click.
function checkoutPage({ rule, url, expected, commit }) {
  const one = (sel) => {
    const nodes = document.querySelectorAll(sel);
    if (nodes.length !== 1 || !nodes[0].getClientRects().length)
      throw Error("결제 화면이 바뀌었어요.");
    return nodes[0];
  };
  if (location.href !== url) throw Error("결제 페이지가 바뀌었어요.");
  const button = one(rule.submit);
  if (
    !(
      button instanceof HTMLButtonElement ||
      (button instanceof HTMLInputElement && button.type === "submit")
    ) ||
    button.disabled
  )
    throw Error("결제 버튼을 확인할 수 없어요.");
  const read = (sel) => one(sel).innerText.trim();
  const terms = {
    total: read(rule.total),
    items: read(rule.items),
    reference: read(rule.reference),
    label: button.innerText?.trim() || button.value,
  };
  if (
    !terms.total ||
    !terms.items ||
    !terms.reference ||
    !terms.label ||
    terms.items.length > 1400 ||
    terms.reference.length > 120 ||
    terms.label.length > 100
  )
    throw Error("주문 내역을 다시 확인해 주세요.");
  if (expected && JSON.stringify(terms) !== JSON.stringify(expected))
    throw Error("주문 내용이 바뀌었어요.");
  if (commit) button.click();
  return terms;
}
export function webCheckout(entries, session, privatePage, claim) {
  let quote;
  function ruleFor(url) {
    return entries.find(
      (e) =>
        e.checkout &&
        e.url.origin === url.origin &&
        e.checkout.path === url.pathname,
    )?.checkout;
  }
  function current(key) {
    if (!quote || quote.key !== key || quote.expires <= Date.now())
      throw Error("새 견적이 필요해요.");
    const s = session();
    if (
      quote.page !== s.page ||
      quote.version !== s.documentVersion ||
      s.page.url() !== quote.url
    )
      throw Error("결제 화면을 다시 확인해 주세요.");
    return quote;
  }
  return {
    ruleFor,
    reset() {
      quote = undefined;
    },
    async prepare() {
      const s = session(),
        page = s.page,
        url = page.url(),
        rule = ruleFor(new URL(url));
      if (!rule || (await privatePage(s)))
        throw Error("등록한 매장의 최종 결제 화면을 열어 주세요.");
      const terms = await page.evaluate(checkoutPage, { rule, url });
      const amount = amountOf(terms.total, rule);
      quote = {
        key: randomUUID(),
        expires: Date.now() + 300000,
        page,
        version: s.documentVersion,
        url,
        rule,
        terms,
        amount,
      };
      return {
        quote: quote.key,
        merchant: rule.merchant,
        origin: new URL(url).origin,
        ...terms,
      };
    },
    describe(key) {
      const q = current(key);
      return [
        q.rule.merchant,
        new URL(q.url).origin,
        q.terms.items,
        q.terms.total,
        "주문 " + q.terms.reference,
        q.terms.label,
      ].join("\n");
    },
    async submit(key) {
      const q = current(key),
        s = session();
      if (await privatePage(s))
        throw Error("화면에 인증 입력란이 있어요. 직접 조작이 필요해요.");
      await q.page.evaluate(checkoutPage, {
        rule: q.rule,
        url: q.url,
        expected: q.terms,
      });
      current(key);
      const id = createHash("sha256")
        .update(JSON.stringify([new URL(q.url).origin, q.terms.reference]))
        .digest("hex");
      if (!claim) throw Error("결제 이력 저장소를 확인해 주세요.");
      claim(id);
      quote = undefined;
      s.interacted = true;
      s.clicks.add("checkout:" + id);
      try {
        await q.page.evaluate(checkoutPage, {
          rule: q.rule,
          url: q.url,
          expected: q.terms,
          commit: true,
        });
      } catch {
        s.uncertain = true;
        throw Error(
          "제출 여부를 확인해 주세요. 같은 주문을 재시도하지 않아요.",
        );
      }
      return {
        status: "submitted",
        reference: q.terms.reference,
        total: q.terms.total,
        next: "사이트의 결과와 거래번호를 읽어 확인하세요.",
      };
    },
  };
}
