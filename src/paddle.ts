// Fixed origin, sandbox-only keys and no redirects for the app and the catalog tool.
export function paddleSandbox(key: string, http: typeof fetch = fetch) {
  if (!/^pdl_sdbx_apikey_[a-zA-Z0-9_-]+$/.test(key))
    throw Error(
      "Configuração do Paddle Sandbox inválida. Usa uma chave de API de teste.",
    );
  return async function request<T>(
    path: string,
    body?: object,
  ): Promise<{
    data: T;
    meta?: { pagination?: { has_more: boolean; next: string | null } };
  }> {
    const response = await http("https://sandbox-api.paddle.com/" + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        "Paddle-Version": "1",
      },
      body: body && JSON.stringify(body),
    }).catch(() => {
      throw Error("Não foi possível contactar o Paddle Sandbox.");
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.data) {
      // Never log a provider response, which may contain a checkout URL or customer details.
      const code = result?.error?.code;
      const label =
        typeof code === "string" && /^[a-z_]{1,90}$/.test(code)
          ? " (" + code + ")"
          : "";
      throw Error(
        "Paddle Sandbox — " +
          path.split("?")[0] +
          " — HTTP " +
          response.status +
          label,
      );
    }
    return result;
  };
}

export type PaddlePrice = {
  tax_mode: string;
  billing_cycle: { interval: string; frequency: number } | null;
  unit_price: { amount: string; currency_code: string };
  unit_price_overrides: unknown[];
  trial_period: unknown;
  quantity: { minimum: number; maximum: number };
};

// What we advertise must match what the checkout and each renewal actually use.
export function monthlyPrice(price: PaddlePrice, cents: number) {
  return (
    price.billing_cycle?.frequency === 1 &&
    price.billing_cycle.interval === "month" &&
    price.trial_period === null &&
    price.tax_mode === "internal" &&
    price.unit_price?.amount === String(cents) &&
    price.unit_price.currency_code === "EUR" &&
    price.quantity?.minimum === 1 &&
    price.quantity.maximum === 1 &&
    Array.isArray(price.unit_price_overrides) &&
    price.unit_price_overrides.length === 0
  );
}
