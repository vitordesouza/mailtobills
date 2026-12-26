import {
  monthlyPrice,
  paddleSandbox,
  type PaddlePrice,
} from "../src/paddle.ts";

type Item = {
  id: string;
  name: string;
  status: string;
  custom_data?: { mailtobills?: string } | null;
};
type Product = Item & { tax_category: string };
type Price = Item &
  PaddlePrice & {
    product_id: string;
  };
type Preview = {
  currency_code: string;
  address: { country_code: string };
  details: {
    line_items: {
      price: Price;
      quantity: number;
      unit_totals: {
        discount: string;
        tax: string;
        total: string;
        subtotal: string;
      };
    }[];
  };
};

const productName = "MailToBills Premium";
const productTag = "arquivo-premium";

export async function catalog(
  key: string,
  cents: number,
  create = false,
  http: typeof fetch = fetch,
) {
  const api = paddleSandbox(key, http);
  if (!Number.isSafeInteger(cents) || cents < 1)
    throw Error("Indica o preço de teste em cêntimos.");
  const amount = String(cents),
    priceTag = productTag + "-monthly-eur-" + amount;
  // Only follow the cursor. Never forward a credential to a URL from a response.
  async function find<T extends Item>(path: string, tag: string, name: string) {
    let after = "",
      found: T | undefined;
    for (;;) {
      const { data, meta } = await api<T[]>(
        path + (after ? "&after=" + after : ""),
      );
      if (
        !Array.isArray(data) ||
        typeof meta?.pagination?.has_more !== "boolean"
      )
        throw Error("Lista do Paddle incompleta.");
      for (const row of data) {
        if (row.custom_data?.mailtobills !== tag && row.name !== name) continue;
        if (found || row.custom_data?.mailtobills !== tag)
          throw Error(
            "Já existe um item com este nome ou identificador. Confere o catálogo antes de continuar.",
          );
        found = row;
      }
      if (!meta.pagination.has_more) return found;
      const next = data.at(-1)?.id;
      if (!next || next === after || !/^(pro|pri)_[a-z0-9]{26}$/.test(next))
        throw Error("Página do catálogo inválida.");
      after = next;
    }
  }
  let product = await find<Product>(
    "products?status=active",
    productTag,
    productName,
  );
  if (!product) {
    if (!create) throw Error("O produto de teste ainda não existe.");
    product = (
      await api<Product>("products", {
        name: productName,
        description:
          "Leitura assistida de PDFs no Arquivo, com autorização por documento.",
        tax_category: "saas",
        custom_data: { mailtobills: productTag },
      })
    ).data;
  }
  if (
    !/^pro_[a-z0-9]{26}$/.test(product.id) ||
    product.tax_category !== "saas" ||
    product.status !== "active" ||
    product.custom_data?.mailtobills !== productTag
  )
    throw Error("O produto não corresponde ao serviço de teste.");
  const name =
    "Premium mensal · " + (cents / 100).toFixed(2).replace(".", ",") + " €";
  let price = await find<Price>(
    "prices?status=active&product_id=" + product.id,
    priceTag,
    name,
  );
  if (!price) {
    if (!create) throw Error("O preço de teste ainda não existe.");
    price = (
      await api<Price>("prices", {
        name,
        description: "Mensal em euros, com imposto incluído",
        product_id: product.id,
        billing_cycle: { interval: "month", frequency: 1 },
        trial_period: null,
        unit_price: { amount, currency_code: "EUR" },
        tax_mode: "internal",
        quantity: { minimum: 1, maximum: 1 },
        custom_data: { mailtobills: priceTag },
      })
    ).data;
  }
  if (
    !/^pri_[a-z0-9]{26}$/.test(price.id) ||
    price.product_id !== product.id ||
    price.status !== "active" ||
    price.custom_data?.mailtobills !== priceTag ||
    !monthlyPrice(price, cents)
  )
    throw Error(
      "Preço incompatível com a subscrição mensal de teste. Não foi alterado.",
    );
  const { data: preview } = await api<Preview>("pricing-preview", {
    items: [{ price_id: price.id, quantity: 1 }],
    currency_code: "EUR",
    address: { country_code: "PT", postal_code: "1000-001" },
  });
  const lines = preview.details?.line_items,
    line = lines?.[0],
    totals = line?.unit_totals;
  if (
    preview.currency_code !== "EUR" ||
    preview.address?.country_code !== "PT" ||
    lines?.length !== 1 ||
    line?.price?.id !== price.id ||
    line.quantity !== 1 ||
    totals?.discount !== "0" ||
    totals.total !== amount ||
    Number(totals.subtotal) + Number(totals.tax) !== cents ||
    Number(totals.tax) <= 0
  )
    throw Error(
      "A simulação para Portugal continental não confirmou o valor final com IVA.",
    );
  return {
    priceId: price.id,
    cents,
    vat: Number(totals.tax),
    net: Number(totals.subtotal),
  };
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (
      !args.length ||
      !/^\d+$/.test(args[0]) ||
      args.length > 2 ||
      (args[1] && args[1] !== "--create")
    )
      throw Error("Usa pnpm paddle:catalog <cêntimos> [--create].");
    const result = await catalog(
      process.env.MTB_PADDLE_SANDBOX_KEY ?? "",
      Number(args[0]),
      args[1] === "--create",
    );
    console.log("Sandbox · Portugal continental · EUR em cêntimos", result);
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Erro no catálogo de teste.",
    );
    process.exitCode = 1;
  }
}
