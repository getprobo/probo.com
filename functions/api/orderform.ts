import {
  countryName,
  isCountryCode,
  isEmail,
  isTimeZone,
  type OrderFormPayload,
} from "../../src/lib/orderform";

type Env = {
  N8N_ORDERFORM_WEBHOOK_URL: string;
  WEBHOOK_AUTH_USERNAME: string;
  WEBHOOK_AUTH_PASSWORD: string;
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  try {
    const { request, env } = context;

    const origin = request.headers.get("Origin");
    if (origin && new URL(origin).host !== new URL(request.url).host) {
      return json({ error: "forbidden" }, 403);
    }

    let input: Partial<OrderFormPayload>;
    try {
      input = await request.json();
    } catch {
      return json({ error: "invalid request" }, 400);
    }

    // Bots fill every field: accept silently so they do not retry.
    if (text(input.fax, 200)) {
      return json({}, 200);
    }

    const email = text(input.email, 254).toLowerCase();
    const billingEmail = text(input.billingEmail, 254).toLowerCase() || email;
    const billingCc = text(input.billingCc, 254).toLowerCase();
    const countryCode = text(input.countryCode, 2).toUpperCase();
    const timezone = text(input.timezone, 64);
    const lead = {
      leadFirstName: text(input.leadFirstName, 100),
      leadLastName: text(input.leadLastName, 100),
      leadTitle: text(input.leadTitle, 100),
      leadEmail: text(input.leadEmail, 254).toLowerCase(),
    };
    const hasLead = Object.values(lead).some(Boolean);

    const data = {
      hubspotDealId: text(input.hubspotDealId, 30).replace(/\D/g, ""),
      hubspotContactId: text(input.hubspotContactId, 30).replace(/\D/g, ""),
      legalName: text(input.legalName, 200),
      address: text(input.address, 300),
      zip: text(input.zip, 20),
      city: text(input.city, 100),
      country: countryName(countryCode),
      countryCode,
      vatNumber: text(input.vatNumber, 50),
      firstName: text(input.firstName, 100),
      lastName: text(input.lastName, 100),
      title: text(input.title, 100),
      email,
      phone: text(input.phone, 40),
      timezone,
      billingEmail,
      billingCc,
      poNumber: text(input.poNumber, 100),
      ...lead,
    };

    const required = [
      data.legalName,
      data.address,
      data.zip,
      data.city,
      data.firstName,
      data.lastName,
      data.title,
    ];
    if (
      required.some((value) => !value) ||
      !isCountryCode(countryCode) ||
      !isTimeZone(timezone) ||
      !isEmail(email) ||
      !isEmail(billingEmail) ||
      (billingCc && !isEmail(billingCc)) ||
      (hasLead &&
        (!lead.leadFirstName ||
          !lead.leadLastName ||
          !lead.leadTitle ||
          !isEmail(lead.leadEmail)))
    ) {
      return json({ error: "missing or invalid fields" }, 400);
    }

    const auth = btoa(
      `${env.WEBHOOK_AUTH_USERNAME}:${env.WEBHOOK_AUTH_PASSWORD}`,
    );
    const response = await fetch(env.N8N_ORDERFORM_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${auth}`,
        "User-Agent": "cloudflare",
      },
      body: JSON.stringify({
        eventType: "ORDER_FORM",
        createdAt: new Date().toISOString(),
        data,
      }),
    });

    if (!response.ok) {
      console.error("cannot process order form:", await response.text());
      return json({ error: "internal server error" }, 500);
    }

    return json({}, 200);
  } catch (error) {
    console.error("cannot process order form:", error);
    return json({ error: "internal server error" }, 500);
  }
}
