<script lang="ts">
  import Button from "./ui/Button.svelte";
  import { capturePosthogEvent } from "../lib/posthog";
  import {
    countryCodes,
    countryName,
    isEmail,
    toCountryCode,
    utcOffset,
    type OrderFormPayload,
  } from "../lib/orderform";

  let hubspotDealId = $state("");
  let hubspotContactId = $state("");
  let legalName = $state("");
  let address = $state("");
  let zip = $state("");
  let city = $state("");
  let countryCode = $state("");
  let firstName = $state("");
  let lastName = $state("");
  let title = $state("");
  let email = $state("");
  let timezone = $state("");
  let leadSame = $state(true);
  let leadFirstName = $state("");
  let leadLastName = $state("");
  let leadTitle = $state("");
  let leadEmail = $state("");
  let billingSame = $state(true);
  let billingEmail = $state("");
  let billingCc = $state("");
  let fax = $state("");

  let submitted = $state(false);
  let submitting = $state(false);
  let serverError = $state("");

  const countries = countryCodes
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  let timezones = $state<{ value: string; label: string }[]>([]);

  const effectiveBillingEmail = $derived(billingSame ? email : billingEmail);

  const invalid = $derived({
    "order-legal-name": !legalName.trim(),
    "order-address": !address.trim(),
    "order-zip": !zip.trim(),
    "order-city": !city.trim(),
    "order-country": !countryCode,
    "order-first-name": !firstName.trim(),
    "order-last-name": !lastName.trim(),
    "order-title": !title.trim(),
    "order-email": !isEmail(email),
    "order-timezone": !timezone,
    "order-lead-first-name": !leadSame && !leadFirstName.trim(),
    "order-lead-last-name": !leadSame && !leadLastName.trim(),
    "order-lead-title": !leadSame && !leadTitle.trim(),
    "order-lead-email": !leadSame && !isEmail(leadEmail),
    "order-billing-email": !billingSame && !isEmail(billingEmail),
    "order-billing-cc": billingCc.trim() !== "" && !isEmail(billingCc),
  } as Record<string, boolean>);
  const missing = $derived(Object.keys(invalid).filter((id) => invalid[id]));
  const show = (id: string) => submitted && invalid[id];

  const inputClass =
    "border-border-mid placeholder:text-quaternary/70 bg-level-1 focus-visible:outline-primary h-12 w-full rounded-lg border px-3 focus-visible:outline-2 focus-visible:-outline-offset-1 aria-invalid:border-error aria-invalid:focus-visible:outline-error";
  const selectClass = `${inputClass} appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 256 256%22 fill=%22%23141e12%22><path d=%22M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z%22/></svg>')] bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-10`;

  $effect(() => {
    const params = new URLSearchParams(location.search);
    const get = (key: string) => params.get(key)?.trim() ?? "";
    hubspotDealId = get("deal");
    hubspotContactId = get("id");
    legalName = get("legalname");
    address = get("address");
    zip = get("zip");
    city = get("city");
    countryCode = toCountryCode(get("country"));
    firstName = get("firstname");
    lastName = get("lastname");
    email = get("email");

    const now = new Date();
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zones: string[] =
      typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : [];
    if (detected && !zones.includes(detected)) zones.push(detected);
    timezones = zones
      .map((zone) => ({ zone, offset: utcOffset(zone, now) }))
      .sort(
        (a, b) =>
          a.offset.localeCompare(b.offset) || a.zone.localeCompare(b.zone),
      )
      .map(({ zone, offset }) => ({
        value: zone,
        label: `(${offset}) ${zone.replaceAll("_", " ")}`,
      }));
    timezone = detected ?? "";
  });

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    submitted = true;
    serverError = "";
    if (missing.length > 0) {
      document.getElementById(missing[0])?.focus();
      return;
    }

    const payload: OrderFormPayload = {
      hubspotDealId,
      hubspotContactId,
      legalName,
      address,
      zip,
      city,
      countryCode,
      vatNumber: "",
      firstName,
      lastName,
      title,
      email,
      phone: "",
      timezone,
      billingEmail: effectiveBillingEmail,
      billingCc,
      poNumber: "",
      leadFirstName: leadSame ? "" : leadFirstName,
      leadLastName: leadSame ? "" : leadLastName,
      leadTitle: leadSame ? "" : leadTitle,
      leadEmail: leadSame ? "" : leadEmail,
      fax,
    };

    submitting = true;
    try {
      const response = await fetch("/api/orderform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      capturePosthogEvent("order_form_submitted", { country: countryCode });
      location.assign("/welcome");
    } catch (error) {
      console.error("cannot submit order form:", error);
      serverError = "Something went wrong. Please try again.";
      submitting = false;
    }
  }
</script>

{#snippet field(
  id: string,
  label: string,
  value: string,
  setValue: (v: string) => void,
  opts: {
    autocomplete?: string;
    type?: string;
    placeholder?: string;
    optional?: boolean;
    error?: string;
    hint?: string;
  } = {},
)}
  <div class="flex flex-col gap-2">
    <label class="text-sm font-medium" for={id}>
      {label}
      {#if opts.optional}
        <span class="text-muted-foreground font-normal">Optional</span>
      {/if}
    </label>
    <input
      {id}
      class={inputClass}
      type={opts.type ?? "text"}
      autocomplete={opts.autocomplete as any}
      placeholder={opts.placeholder}
      aria-invalid={show(id)}
      {value}
      oninput={(e) => setValue(e.currentTarget.value)}
    />
    {#if show(id) && opts.error}
      <p class="text-error text-sm">{opts.error}</p>
    {:else if opts.hint}
      <p class="text-muted-foreground text-sm">{opts.hint}</p>
    {/if}
  </div>
{/snippet}

<form class="flex flex-col gap-10" novalidate onsubmit={handleSubmit}>
  <fieldset class="flex flex-col gap-4">
    <legend class="text-h5 mb-4 font-medium">Company</legend>
    {@render field(
      "order-legal-name",
      "Legal name",
      legalName,
      (v) => (legalName = v),
      {
        autocomplete: "organization",
        placeholder: "Company Inc.",
        error: "Enter the legal name of the company.",
        hint: "As it should appear on the contract and invoices.",
      },
    )}
    {@render field(
      "order-address",
      "Street address",
      address,
      (v) => (address = v),
      {
        autocomplete: "street-address",
        placeholder: "742 Evergreen Terrace",
        error: "Enter the street address.",
      },
    )}
    <div class="grid gap-4 sm:grid-cols-2">
      {@render field("order-zip", "Postal code", zip, (v) => (zip = v), {
        autocomplete: "postal-code",
        error: "Enter the postal code.",
      })}
      {@render field("order-city", "City", city, (v) => (city = v), {
        autocomplete: "address-level2",
        error: "Enter the city.",
      })}
    </div>
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-2">
        <label class="text-sm font-medium" for="order-country">Country</label>
        <select
          id="order-country"
          class={selectClass}
          autocomplete="country"
          aria-invalid={show("order-country")}
          bind:value={countryCode}
        >
          <option value="" disabled>Select a country</option>
          {#each countries as country (country.code)}
            <option value={country.code}>{country.name}</option>
          {/each}
        </select>
        {#if show("order-country")}
          <p class="text-error text-sm">Pick a country.</p>
        {/if}
      </div>
    </div>
  </fieldset>

  <fieldset class="flex flex-col gap-4">
    <legend class="text-h5 mb-1 font-medium">Signer</legend>
    <p class="text-muted-foreground -mt-1 mb-2">
      The person who signs the contract for the company.
    </p>
    <div class="grid gap-4 sm:grid-cols-2">
      {@render field(
        "order-first-name",
        "First name",
        firstName,
        (v) => (firstName = v),
        { autocomplete: "given-name", error: "Enter the first name." },
      )}
      {@render field(
        "order-last-name",
        "Last name",
        lastName,
        (v) => (lastName = v),
        { autocomplete: "family-name", error: "Enter the last name." },
      )}
    </div>
    <div class="grid gap-4 sm:grid-cols-2">
      {@render field("order-title", "Job title", title, (v) => (title = v), {
        autocomplete: "organization-title",
        placeholder: "CTO",
        error: "Enter the job title.",
      })}
      {@render field("order-email", "Email", email, (v) => (email = v), {
        type: "email",
        autocomplete: "email",
        placeholder: "jane@company.com",
        error: "Enter a valid email address.",
      })}
    </div>
    <div class="flex flex-col gap-2">
      <label class="text-sm font-medium" for="order-timezone">Time zone</label>
      <select
        id="order-timezone"
        class={selectClass}
        aria-invalid={show("order-timezone")}
        bind:value={timezone}
      >
        <option value="" disabled>Select a time zone</option>
        {#each timezones as zone (zone.value)}
          <option value={zone.value}>{zone.label}</option>
        {/each}
      </select>
      <p class="text-muted-foreground text-sm">
        We use it to schedule calls with your team.
      </p>
    </div>
  </fieldset>

  <fieldset class="flex flex-col gap-4">
    <legend class="text-h5 mb-4 font-medium">Compliance lead</legend>
    <label
      class="border-border-mid has-checked:border-primary has-checked:bg-subtle flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors"
    >
      <input
        type="checkbox"
        class="accent-primary mt-0.5 size-4 flex-none"
        bind:checked={leadSame}
      />
      <span class="flex flex-col gap-1">
        <span class="text-sm font-medium">
          The signer also leads the compliance project
        </span>
        <span class="text-muted-foreground text-sm">
          Untick it if someone else will run the project day to day. We will
          invite them to your Slack channel and your Probo account.
        </span>
      </span>
    </label>
    {#if !leadSame}
      <div class="grid gap-4 sm:grid-cols-2">
        {@render field(
          "order-lead-first-name",
          "First name",
          leadFirstName,
          (v) => (leadFirstName = v),
          { error: "Enter the first name." },
        )}
        {@render field(
          "order-lead-last-name",
          "Last name",
          leadLastName,
          (v) => (leadLastName = v),
          { error: "Enter the last name." },
        )}
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        {@render field(
          "order-lead-title",
          "Job title",
          leadTitle,
          (v) => (leadTitle = v),
          { placeholder: "Head of Security", error: "Enter the job title." },
        )}
        {@render field(
          "order-lead-email",
          "Email",
          leadEmail,
          (v) => (leadEmail = v),
          {
            type: "email",
            placeholder: "alex@company.com",
            error: "Enter a valid email address.",
          },
        )}
      </div>
    {/if}
  </fieldset>

  <fieldset class="flex flex-col gap-4">
    <legend class="text-h5 mb-4 font-medium">Billing</legend>
    <label
      class="border-border-mid has-checked:border-primary has-checked:bg-subtle flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors"
    >
      <input
        type="checkbox"
        class="accent-primary mt-0.5 size-4 flex-none"
        bind:checked={billingSame}
      />
      <span class="flex flex-col gap-1">
        <span class="text-sm font-medium">Send invoices to the signer</span>
        <span class="text-muted-foreground text-sm">
          {email.trim() || "The signer's email"} receives the invoices.
        </span>
      </span>
    </label>
    {#if !billingSame}
      {@render field(
        "order-billing-email",
        "Billing email",
        billingEmail,
        (v) => (billingEmail = v),
        {
          type: "email",
          placeholder: "billing@company.com",
          error: "Enter a valid email address.",
        },
      )}
    {/if}
    <div class="flex flex-col gap-4">
      {@render field(
        "order-billing-cc",
        "Copy invoices to",
        billingCc,
        (v) => (billingCc = v),
        {
          type: "email",
          optional: true,
          placeholder: "finance@company.com",
          error: "Enter a valid email address.",
        },
      )}
    </div>
  </fieldset>

  <div class="hidden" aria-hidden="true">
    <label for="order-fax">Fax</label>
    <input id="order-fax" tabindex="-1" autocomplete="off" bind:value={fax} />
  </div>

  <div class="flex flex-col gap-4">
    {#if serverError}
      <p class="text-error text-sm" role="alert">{serverError}</p>
    {:else if submitted && missing.length > 0}
      <p class="text-error text-sm" role="alert">
        Fill in the highlighted fields to continue.
      </p>
    {/if}
    <Button
      type="submit"
      size="lg"
      class="w-full text-base"
      disabled={submitting}
    >
      {submitting ? "Sending..." : "Confirm order details"}
    </Button>
    <p class="text-muted-foreground text-center text-sm">
      We use these details to prepare your contract.
    </p>
  </div>
</form>
