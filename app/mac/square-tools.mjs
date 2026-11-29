import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9_-]{1,192}$/);
const iso = z.iso.datetime({ offset: true });
const stable = (...values) =>
  createHash("sha256")
    .update(JSON.stringify(values))
    .digest("hex")
    .slice(0, 40);
const same = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function squareTools(config, transport = fetch) {
  const {
    token,
    location,
    customer,
    merchant,
    currency,
    limit,
    source,
    signingKey,
  } = config;
  if (
    !token ||
    !location ||
    !customer ||
    !merchant ||
    !signingKey ||
    !/^[A-Z]{3}$/.test(currency) ||
    !Number.isSafeInteger(limit) ||
    limit <= 0
  )
    throw Error("Square 고객·매장·통화·한도를 설정해 주세요.");
  const host = config.production
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
  const merchantName = merchant + (config.production ? "" : " (테스트)");
  async function api(path, data, method) {
    const response = await transport(host + "/v2/" + path, {
      method: method ?? (data ? "POST" : "GET"),
      redirect: "error",
      headers: {
        authorization: "Bearer " + token,
        "Square-Version": "2026-11-18",
        "content-type": "application/json",
      },
      body: data && JSON.stringify(data),
      signal: AbortSignal.timeout(18000),
    });
    if (!response.ok)
      throw Error(
        "Square가 요청을 확인하지 못했어요 (" +
          response.status +
          "). 주문·예약 번호로 상태를 먼저 확인해 주세요.",
      );
    return response.json();
  }
  const spec = (name, title, params, run, summary) => ({
    name,
    title,
    scope: merchantName,
    description: title + " · " + merchantName,
    initial: "ask",
    mustConfirm: Boolean(summary),
    parameters: z.object(params),
    run,
    summary,
  });
  const services = z.string().trim().min(1).max(120);
  function service(name) {
    const row = (config.services ?? []).find((s) => s.name === name);
    if (!row) throw Error("이 매장에 등록된 서비스 이름을 선택해 주세요.");
    return row;
  }
  async function booking(id) {
    const { booking } = await api("bookings/" + id);
    if (booking.location_id !== location || booking.customer_id !== customer)
      throw Error("내 예약을 확인할 수 없어요.");
    return {
      id: booking.id,
      status: booking.status,
      start: booking.start_at,
      version: booking.version,
    };
  }
  async function order(id) {
    const { order: o } = await api("orders/" + id);
    if (o.customer_id !== customer || o.location_id !== location)
      throw Error("내 주문 정보와 매장이 일치하지 않아요.");
    return {
      id: o.id,
      version: o.version,
      state: o.state,
      money: o.total_money,
      lines: (o.line_items ?? []).map((l) => ({
        name: l.name,
        quantity: l.quantity,
        variation: l.variation_name ?? "",
        total: l.total_money?.amount,
      })),
      shipping: (o.fulfillments ?? []).map((f) => ({
        state: f.state,
        tracking: f.shipment_details?.tracking_number ?? null,
        carrier: f.shipment_details?.carrier ?? null,
      })),
    };
  }
  const sign = (value) =>
    createHmac("sha256", signingKey).update(value).digest("base64url");
  function ticket(snapshot) {
    const payload = Buffer.from(
      JSON.stringify({ snapshot, expires: Date.now() + 600000 }),
    ).toString("base64url");
    return payload + "." + sign(payload);
  }
  function unpack(q) {
    const [payload, mac, ...extra] = q.split(".");
    if (!mac || extra.length || !same(sign(payload), mac))
      throw Error("주문 견적을 다시 받아 주세요.");
    const quote = JSON.parse(Buffer.from(payload, "base64url"));
    if (quote.expires <= Date.now())
      throw Error("승인 시간이 지났어요. 가격을 다시 확인해 주세요.");
    return quote.snapshot;
  }
  function budget(o) {
    if (
      !source ||
      o.state !== "OPEN" ||
      o.money?.currency !== currency ||
      !Number.isSafeInteger(o.money.amount) ||
      o.money.amount <= 0 ||
      o.money.amount > limit
    )
      throw Error("이 주문의 결제 조건 또는 설정 한도를 확인해 주세요.");
  }
  async function payment(pid) {
    const { payment: p } = await api("payments/" + pid);
    if (p.customer_id !== customer || p.location_id !== location)
      throw Error("내 결제 내역을 확인할 수 없어요.");
    return {
      id: p.id,
      order: p.order_id,
      status: p.status,
      amount: p.amount_money,
      refunded: p.refunded_money ?? null,
      receipt: p.receipt_url ?? null,
    };
  }
  return [
    spec(
      "shop_products",
      "매장의 상품 찾기",
      { query: z.string().max(100) },
      async ({ query }) =>
        (config.products ?? [])
          .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
          .slice(0, 50)
          .map(({ name, variation }) => ({ name, variation })),
    ),
    spec(
      "order_create",
      "선택한 상품으로 주문 만들기",
      {
        request: z.uuid(),
        items: z
          .array(
            z.object({
              variation: id,
              quantity: z.number().int().min(1).max(25),
            }),
          )
          .min(1)
          .max(20),
      },
      async (a) => {
        const line_items = a.items.map((item) => {
          if (
            !(config.products ?? []).some((p) => p.variation === item.variation)
          )
            throw Error("이 매장의 상품을 선택해 주세요.");
          return {
            catalog_object_id: item.variation,
            quantity: String(item.quantity),
          };
        });
        const r = await api("orders", {
          idempotency_key: stable(customer, location, a.request),
          order: { location_id: location, customer_id: customer, line_items },
        });
        return {
          id: r.order.id,
          state: r.order.state,
          total: r.order.total_money,
        };
      },
      (a) =>
        [
          merchantName,
          ...a.items.map(
            (i) =>
              ((config.products ?? []).find((p) => p.variation === i.variation)
                ?.name ?? "미등록 상품") +
              " × " +
              i.quantity,
          ),
          "결제 전 주문 생성",
        ].join("\n"),
    ),
    spec("order_history", "최근 내 주문 조회", {}, async () => {
      const r = await api("orders/search", {
        location_ids: [location],
        limit: 25,
        query: {
          filter: { customer_filter: { customer_ids: [customer] } },
          sort: { sort_field: "CREATED_AT", sort_order: "DESC" },
        },
      });
      return (r.orders ?? [])
        .filter((o) => o.customer_id === customer && o.location_id === location)
        .map((o) => ({ id: o.id, state: o.state, total: o.total_money }));
    }),
    spec(
      "order_cancel",
      "미결제 주문 취소",
      { order: id, version: z.number().int().positive() },
      async (a) => {
        const { order: o } = await api("orders/" + a.order);
        if (
          o.customer_id !== customer ||
          o.location_id !== location ||
          o.version !== a.version ||
          o.state !== "OPEN" ||
          o.tenders?.length
        )
          throw Error("취소할 미결제 주문과 버전을 확인해 주세요.");
        const r = await api(
          "orders/" + a.order,
          {
            idempotency_key: stable("cancel-order", a.order, a.version),
            order: {
              location_id: location,
              version: a.version,
              state: "CANCELED",
            },
          },
          "PUT",
        );
        return { id: r.order.id, state: r.order.state };
      },
      (a) =>
        [merchantName, "미결제 주문 " + a.order, "버전 " + a.version].join(
          "\n",
        ),
    ),
    spec("booking_list", "내 예약 목록", {}, async () => {
      const r = await api(
        "bookings?" +
          new URLSearchParams({
            location_id: location,
            customer_id: customer,
            limit: "50",
          }),
      );
      return (r.bookings ?? [])
        .filter((b) => b.customer_id === customer && b.location_id === location)
        .map((b) => ({
          id: b.id,
          start: b.start_at,
          status: b.status,
          version: b.version,
        }));
    }),
    spec("shop_services", "예약 가능한 서비스", {}, async () => ({
      merchant: merchantName,
      services: (config.services ?? []).map((s) => s.name),
    })),
    spec(
      "booking_slots",
      "예약 가능한 시간 조회",
      { service: services, from: iso, to: iso },
      async (a) => {
        const s = service(a.service);
        const r = await api("bookings/availability/search", {
          query: {
            filter: {
              location_id: location,
              start_at_range: { start_at: a.from, end_at: a.to },
              segment_filters: [
                {
                  service_variation_id: s.variation,
                  team_member_id_filter: { any: [s.staff] },
                },
              ],
            },
          },
        });
        return (r.availabilities ?? []).map((v) => ({
          start: v.start_at,
          version: v.appointment_segments[0]?.service_variation_version,
        }));
      },
    ),
    spec(
      "booking_create",
      "예약하기",
      {
        service: services,
        start: iso,
        version: z.number().int().nonnegative(),
      },
      async (a) => {
        const s = service(a.service);
        const r = await api("bookings", {
          idempotency_key: stable(
            customer,
            location,
            s.variation,
            s.staff,
            a.start,
          ),
          booking: {
            customer_id: customer,
            location_id: location,
            start_at: a.start,
            appointment_segments: [
              {
                team_member_id: s.staff,
                service_variation_id: s.variation,
                service_variation_version: a.version,
              },
            ],
          },
        });
        return {
          id: r.booking.id,
          status: r.booking.status,
          start: r.booking.start_at,
        };
      },
      (a) => [merchantName, a.service, a.start].join("\n"),
    ),
    spec("booking_status", "내 예약 조회", { booking: id }, (a) =>
      booking(a.booking),
    ),
    spec(
      "booking_cancel",
      "예약 취소",
      { booking: id, start: iso, version: z.number().int().nonnegative() },
      async (a) => {
        const b = await booking(a.booking);
        if (
          b.version !== a.version ||
          Date.parse(b.start) !== Date.parse(a.start)
        )
          throw Error("예약 조건이 바뀌었어요. 다시 확인해 주세요.");
        const r = await api("bookings/" + b.id + "/cancel", {
          idempotency_key: stable("cancel", b.id, b.version),
          booking_version: b.version,
        });
        return { id: r.booking.id, status: r.booking.status };
      },
      (a) => [merchantName, a.start, "취소할 예약 " + a.booking].join("\n"),
    ),
    spec("order_status", "상품·결제·배송 조회", { order: id }, (a) =>
      order(a.order),
    ),
    spec(
      "checkout_quote",
      "주문의 결제 견적 확인",
      { order: id },
      async (a) => {
        const current = await order(a.order);
        budget(current);
        return {
          merchant: merchantName,
          order: current,
          quote: ticket(current),
        };
      },
    ),
    {
      ...spec(
        "checkout_pay",
        "주문 결제",
        { quote: z.string().max(18000) },
        async (a) => {
          const approved = unpack(a.quote),
            current = await order(approved.id);
          budget(current);
          if (JSON.stringify(current) !== JSON.stringify(approved))
            throw Error(
              "주문 내역이 달라졌어요. 새로운 견적과 승인이 필요해요.",
            );
          const r = await api("payments", {
            idempotency_key: stable("pay", location, customer, current.id),
            source_id: source,
            order_id: current.id,
            amount_money: current.money,
            customer_id: customer,
            location_id: location,
          });
          return {
            order: current.id,
            payment: r.payment.id,
            status: r.payment.status,
            receipt: r.payment.receipt_url ?? null,
          };
        },
        (a) => {
          const o = unpack(a.quote);
          return [
            merchantName,
            ...o.lines.map((l) => l.name + " × " + l.quantity),
            o.money.currency + " " + o.money.amount + " (최소 통화 단위)",
            "주문 " + o.id,
          ].join("\n");
        },
      ),
      spending: {
        merchant: merchantName,
        location: host + "/" + location + "/" + customer,
        currency,
        limit,
      },
      quoteTerms(quote) {
        const o = unpack(quote);
        budget(o);
        return { order: o.id, amount: o.money.amount };
      },
    },
    spec("payment_status", "내 결제 내역 확인", { payment: id }, (a) =>
      payment(a.payment),
    ),
    spec(
      "refund_status",
      "환불 처리 상태",
      { refund: id, payment: id },
      async (a) => {
        await payment(a.payment);
        const { refund: r } = await api("refunds/" + a.refund);
        if (r.payment_id !== a.payment || r.location_id !== location)
          throw Error("내 결제의 환불 내역을 확인해 주세요.");
        return {
          id: r.id,
          payment: r.payment_id,
          order: r.order_id,
          status: r.status,
          amount: r.amount_money,
        };
      },
    ),
    spec(
      "payment_refund",
      "결제 환불 신청",
      {
        payment: id,
        order: id,
        amount: z.number().int().positive(),
        reason: z.string().trim().min(1).max(160),
      },
      async (a) => {
        const p = await payment(a.payment);
        if (
          p.order !== a.order ||
          p.status !== "COMPLETED" ||
          p.amount.currency !== currency ||
          a.amount > p.amount.amount - (p.refunded?.amount ?? 0)
        )
          throw Error("환불 가능 금액 또는 주문을 확인해 주세요.");
        const r = await api("refunds", {
          idempotency_key: stable(
            "refund",
            a.payment,
            a.order,
            a.amount,
            a.reason,
          ),
          payment_id: a.payment,
          amount_money: { amount: a.amount, currency },
          reason: a.reason,
        });
        return { refund: r.refund.id, status: r.refund.status };
      },
      (a) =>
        [
          merchantName,
          "주문 " + a.order,
          currency + " " + a.amount + " (최소 통화 단위)",
          a.reason,
        ].join("\n"),
    ),
  ];
}
