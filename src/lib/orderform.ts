// Shared by the order form (browser) and functions/api/orderform.ts (edge).

export type OrderFormPayload = {
  // HubSpot deal ID, from the `deal` link parameter.
  hubspotDealId: string;
  // HubSpot contact ID of the signer, from the `id` link parameter.
  hubspotContactId: string;
  legalName: string;
  address: string;
  zip: string;
  city: string;
  countryCode: string;
  vatNumber: string;
  firstName: string;
  lastName: string;
  title: string;
  email: string;
  phone: string;
  timezone: string;
  billingEmail: string;
  billingCc: string;
  poNumber: string;
  // Compliance lead, only when it is not the signer.
  leadFirstName: string;
  leadLastName: string;
  leadTitle: string;
  leadEmail: string;
  fax?: string;
};

// ISO 3166-1 alpha-2. Names come from Intl.DisplayNames so they are not
// maintained here.
export const countryCodes = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI " +
  "BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN " +
  "CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK " +
  "FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM " +
  "HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN " +
  "KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK " +
  "ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP " +
  "NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF " +
  "TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI " +
  "VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

const countryCodeSet = new Set(countryCodes);

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

// Order form links carry whatever the deal had ("USA", "France", "fr").
const countryAliases: Record<string, string> = {
  usa: "US",
  "united states of america": "US",
  america: "US",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  holland: "NL",
  "the netherlands": "NL",
  "south korea": "KR",
  korea: "KR",
  uae: "AE",
  "czech republic": "CZ",
  "republic of ireland": "IE",
};

export function isCountryCode(value: string): boolean {
  return countryCodeSet.has(value);
}

export function toCountryCode(value: string | null | undefined): string {
  const input = (value ?? "").trim();
  if (!input) return "";
  const upper = input.toUpperCase();
  if (countryCodeSet.has(upper)) return upper;
  const lower = input.toLowerCase().replace(/\./g, "");
  if (countryAliases[lower]) return countryAliases[lower];
  return (
    countryCodes.find((code) => countryName(code).toLowerCase() === lower) ?? ""
  );
}

// Personal mailboxes are fine here: some customers are one-person companies.
export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

// "Europe/Paris" -> "UTC+01:00", for the time zone picker.
export function utcOffset(timeZone: string, at = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "longOffset",
    })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
    return part === "GMT" ? "UTC+00:00" : (part ?? "").replace("GMT", "UTC");
  } catch {
    return "";
  }
}

export function isTimeZone(value: string): boolean {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
