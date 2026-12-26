import { createHmac } from "node:crypto";
import { strict as assert } from "node:assert";
import type { PaddleSandbox } from "../src/billing.ts";

export function fakePaddle(now = Date.now) {
  const txn = "txn_" + "t".repeat(26),
    sub = "sub_" + "s".repeat(26);
  const price = "pri_" + "p".repeat(26);
  const start = now(),
    month = 30 * 86400000;
  const iso = (offset: number) =>
    new Date(start + offset * month).toISOString();
  const state = {
    creates: 0,
    calls: 0,
    order: "",
    completed: false,
    wrongPrice: false,
    wrongCycle: false,
    extraTax: false,
    status: "active",
    period: 1,
    paid: 1,
    renewing: true,
    refunded: false,
    offline: false,
    wrongOrder: false,
    canceled: false,
  };
  const config: PaddleSandbox = {
    key: "pdl_sdbx_apikey_example_only",
    checkoutURL: "https://sandbox.pay.paddle.io/checkout/hsc_fixture",
    portalURL: "https://sandbox-customer-portal.paddle.com/cpl_example",
    priceId: price,
    priceCents: 750,
    webhookSecret: "fixture-only",
    async http(url, request) {
      state.calls++;
      if (state.offline) throw Error("offline");
      const { origin, pathname, searchParams } = new URL(String(url));
      assert.equal(origin, "https://sandbox-api.paddle.com");
      assert.equal(
        new Headers(request?.headers).get("authorization"),
        "Bearer " + config.key,
      );
      assert.equal(request?.redirect, "error");
      const common = {
        items: [
          {
            quantity: 1,
            price: {
              id: state.wrongPrice ? "other" : price,
              billing_cycle: {
                interval: state.wrongCycle ? "year" : "month",
                frequency: 1,
              },
              unit_price: { amount: "750", currency_code: "EUR" },
              trial_period: null,
              tax_mode: state.extraTax ? "external" : "internal",
              quantity: { minimum: 1, maximum: 1 },
              unit_price_overrides: [],
            },
          },
        ],
        currency_code: "EUR",
        customer_id: "ctm_" + "c".repeat(26),
      };
      if (request?.method === "POST") {
        assert.equal(pathname, "/transactions");
        const data = JSON.parse(String(request.body));
        assert.match(data.custom_data.order, /^[a-f0-9-]{36}$/);
        assert.deepEqual(data, {
          collection_mode: "automatic",
          currency_code: "EUR",
          items: [{ price_id: price, quantity: 1 }],
          custom_data: { order: data.custom_data.order },
        });
        state.creates++;
        state.order = data.custom_data.order;
      }
      const transaction = {
        ...common,
        id: txn,
        custom_data: { order: state.wrongOrder ? "different" : state.order },
        status: state.canceled
          ? "canceled"
          : state.completed
            ? "completed"
            : "draft",
        subscription_id: state.completed ? sub : null,
        billing_period: null,
        details: {
          adjusted_totals: { grand_total: state.refunded ? "0" : "750" },
        },
      };
      if (pathname === "/transactions" && request?.method === "GET") {
        assert.equal(searchParams.get("subscription_id"), sub);
        assert.equal(searchParams.get("status"), "completed");
        return Response.json({
          data: [
            state.paid === 1
              ? transaction
              : {
                  ...transaction,
                  id: "txn_" + "n".repeat(26),
                  billing_period: { ends_at: iso(state.paid) },
                },
          ],
        });
      }
      if (pathname === "/subscriptions/" + sub)
        return Response.json({
          data: {
            ...common,
            id: sub,
            status: state.status,
            first_billed_at: iso(0),
            current_billing_period: {
              starts_at: iso(state.period - 1),
              ends_at: iso(state.period),
            },
            scheduled_change: state.renewing
              ? null
              : { action: "cancel", effective_at: iso(state.period) },
          },
        });
      assert.equal(
        pathname,
        request?.method === "POST" ? "/transactions" : "/transactions/" + txn,
      );
      return Response.json({ data: transaction });
    },
  };
  function event(ts = Math.floor(now() / 1000)) {
    const raw = Buffer.from(
      JSON.stringify({
        event_type: "transaction.completed",
        data: { id: txn, subscription_id: sub, status: "completed" },
      }),
    );
    const signature =
      "ts=" +
      ts +
      ";h1=" +
      createHmac("sha256", config.webhookSecret)
        .update(ts + ":")
        .update(raw)
        .digest("hex");
    return { raw, signature };
  }
  return { state, config, event, txn, month };
}
