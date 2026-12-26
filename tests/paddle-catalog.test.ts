import { test } from "node:test";
import { strict as assert } from "node:assert";
import { catalog } from "../scripts/paddle-catalog.ts";

const key = "pdl_sdbx_apikey_example_only";
const productId = "pro_" + "p".repeat(26);
const priceId = "pri_" + "x".repeat(26);

function sandbox() {
  const products: Record<string, unknown>[] = [];
  const prices: Record<string, unknown>[] = [];
  const totals = { total: "599", subtotal: "487", tax: "112", discount: "0" };
  let writes = 0,
    previews = 0;
  const http: typeof fetch = async (input, init) => {
    const { origin, pathname, searchParams } = new URL(String(input));
    assert.equal(origin, "https://sandbox-api.paddle.com");
    assert.equal(init?.redirect, "error");
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      "Bearer " + key,
    );
    if (init?.method === "GET") {
      const list = pathname === "/products" ? products : prices;
      if (pathname !== "/products") {
        assert.equal(pathname, "/prices");
        assert.equal(searchParams.get("product_id"), productId);
      }
      const shouldPage = list.length > 1 && !searchParams.has("after");
      return Response.json({
        data: shouldPage
          ? list.slice(0, 1)
          : list.slice(searchParams.has("after") ? 1 : 0),
        meta: {
          pagination: { has_more: shouldPage, next: "https://other.invalid/" },
        },
      });
    }
    const body = JSON.parse(String(init?.body));
    if (pathname === "/pricing-preview") {
      previews++;
      assert.deepEqual(body, {
        items: [{ price_id: priceId, quantity: 1 }],
        currency_code: "EUR",
        address: { country_code: "PT", postal_code: "1000-001" },
      });
      return Response.json({
        data: {
          ...body,
          details: {
            line_items: [
              { price: prices[0], quantity: 1, unit_totals: totals },
            ],
          },
        },
      });
    }
    writes++;
    assert.ok(["/products", "/prices"].includes(pathname));
    const product = pathname === "/products";
    const item = {
      ...body,
      id: product ? productId : priceId,
      status: "active",
      unit_price_overrides: [],
    };
    (product ? products : prices).push(item);
    return Response.json({ data: item });
  };
  return {
    http,
    products,
    prices,
    totals,
    writes: () => writes,
    previews: () => previews,
  };
}

test("sandbox creates only the monthly catalog and previews tax for Portugal without charging or duplicating items", async () => {
  const mock = sandbox();
  await assert.rejects(catalog(key, 599, false, mock.http), /ainda não existe/);
  assert.equal(mock.writes(), 0);
  const result = await catalog(key, 599, true, mock.http);
  assert.deepEqual(result, { priceId, cents: 599, vat: 112, net: 487 });
  assert.equal(mock.products[0].tax_category, "saas");
  assert.deepEqual(mock.prices[0].unit_price, {
    amount: "599",
    currency_code: "EUR",
  });
  assert.equal(mock.prices[0].tax_mode, "internal");
  assert.deepEqual(mock.prices[0].billing_cycle, {
    frequency: 1,
    interval: "month",
  });
  assert.deepEqual(mock.prices[0].quantity, { minimum: 1, maximum: 1 });
  mock.products.unshift({ id: "pro_" + "a".repeat(26), name: "Exemplo" });
  assert.deepEqual(await catalog(key, 599, true, mock.http), result);
  assert.deepEqual(await catalog(key, 599, false, mock.http), result);
  assert.equal(mock.writes(), 2);
  assert.equal(mock.previews(), 3);
});

test("sandbox refuses live keys, conflicts, extra tax, overrides, and leaking secrets in provider errors", async () => {
  const fail: typeof fetch = async () => assert.fail("no request expected");
  await assert.rejects(
    catalog("pdl_live_apikey_example", 599, true, fail),
    /inválida/,
  );
  await assert.rejects(catalog(key, 0, true, fail), /cêntimos/);
  await assert.rejects(
    catalog(key, 599, true, async () =>
      Response.json(
        { error: { code: "forbidden", detail: key } },
        { status: 403 },
      ),
    ),
    (error) =>
      String(error).includes("forbidden") && !String(error).includes(key),
  );
  const mock = sandbox();
  mock.products.push({ id: productId, name: "MailToBills Premium" });
  await assert.rejects(catalog(key, 599, true, mock.http), /Já existe/);
  assert.equal(mock.writes(), 0);
  mock.products.pop();
  await catalog(key, 599, true, mock.http);
  mock.totals.total = "737";
  await assert.rejects(catalog(key, 599, true, mock.http), /IVA/);
  mock.prices[0].tax_mode = "external";
  await assert.rejects(catalog(key, 599, true, mock.http), /incompatível/);
  mock.prices[0].tax_mode = "internal";
  mock.prices[0].unit_price_overrides = [{}];
  await assert.rejects(catalog(key, 599, true, mock.http), /incompatível/);
  assert.equal(mock.writes(), 2);
});
