/**
 * Redirects an entire moved documentation section with a single wildcard
 * rule instead of one rule per file. Cloudflare Pages enforces a small cap
 * on the number of redirect rules it will actually apply (well under the
 * ~190 rules a per-file enumeration produced here), so any section move
 * must collapse to a couple of rules rather than one per page.
 * @param {string} fromPrefix
 * @param {string} toPrefix
 * @param {string} [exactDestination]
 * @returns {Record<string, { status: 301; destination: string }>}
 */
function movedDocsRedirects(fromPrefix, toPrefix, exactDestination = toPrefix) {
  return {
    [fromPrefix]: redirect(exactDestination),
    [`${fromPrefix}/*`]: { status: 301, destination: `${toPrefix}/:splat` },
  };
}

/**
 * @param {string} destination
 * @returns {{ status: 301; destination: string }}
 */
const redirect = (destination) => ({ status: 301, destination });

const apiSectionsWithOverview = ["agent", "mcp", "n8n", "webhooks"];

/**
 * Mirror exact HTML docs redirects as .md URLs so leftover markdown URLs
 * resolve to the same final document instead of 404ing. Wildcard rules
 * already match .md URLs, so they need no mirror.
 * @param {Record<string, { status: 301; destination: string }>} htmlRedirects
 * @returns {Record<string, { status: 301; destination: string }>}
 */
function markdownDocsMirrors(htmlRedirects) {
  const prefixes = [
    "/docs/getting-started",
    "/docs/cli",
    "/docs/api",
    "/docs/api/overview",
    "/docs/api/graphql",
    "/docs/self-hosting",
    "/docs/configuration",
    "/docs/developers/cli",
    "/docs/developers/api",
    "/docs/developers/api/overview",
    "/docs/developers/api/graphql",
    ...apiSectionsWithOverview.flatMap((section) => [
      `/docs/api/${section}`,
      `/docs/developers/api/${section}`,
    ]),
    "/docs/deployment/configuration",
  ];
  /** @type {Record<string, { status: 301; destination: string }>} */
  const extra = {};
  for (const [from, rule] of Object.entries(htmlRedirects)) {
    const fromPrefix = from.endsWith("/*") ? from.slice(0, -2) : from;
    if (!prefixes.includes(fromPrefix) && !prefixes.includes(from)) {
      continue;
    }
    if (
      from.endsWith("/*") ||
      from.includes("[") ||
      rule.destination.startsWith("https://")
    ) {
      continue;
    }
    extra[`${from}.md`] = redirect(`${rule.destination}.md`);
  }
  return extra;
}

const htmlRedirects = {
  "/sitemap.xml": redirect("/sitemap-index.xml"),
  "/sitemap-0.xml": redirect("/sitemap-index.xml"),
  "/products/ai-agents": redirect("/products/ai-agents-for-compliance"),
  "/products/probo-agent": redirect("/device-agent"),
  "/subprocessors": redirect("https://compliance.probo.com/subprocessors"),
  "/compliance-guides": redirect("/hub"),
  "/compliance-guides/soc2": redirect("/hub/soc2"),
  "/compliance-guides/iso27001": redirect("/hub/iso27001"),
  "/hub/best-ai-sdr-platforms-2026": redirect("/hub"),
  "/hub/best-b2b-contact-enrichment-2026": redirect("/hub"),
  "/hub/best-embedded-integration-platforms-2026": redirect("/hub"),
  "/hub/best-sim-swap-protection-2026": redirect("/hub"),
  "/hub/best-web-search-apis-2026": redirect("/hub"),
  "/wall-of-trust": redirect("/love-from-customer"),
  "/blog/page/1": redirect("/blog"),
  "/fr": redirect("/"),
  "/fr/about": redirect("/about"),
  "/fr/blog": redirect("/blog"),
  "/fr/blog/[id]": redirect("/blog/[id]"),
  "/fr/blog/page/[page]": redirect("/blog/page/[page]"),
  "/fr/brand": redirect("/brand"),
  "/fr/compliance-guides": redirect("/hub"),
  "/fr/contact": redirect("/contact"),
  "/fr/cookie-policy": redirect("/cookie-policy"),
  "/fr/privacy": redirect("/privacy"),
  "/fr/stories": redirect("/stories"),
  "/fr/stories/[id]": redirect("/stories/[id]"),
  "/fr/terms": redirect("/terms"),
  "/fr/yc": redirect("/yc"),
  "/docs/developers/cli": redirect("/docs/developers/cli/overview"),
  "/api-docs": redirect("/docs/developers/api-overview"),
  "/docs/developers/api": redirect("/docs/developers/api-overview"),
  "/docs/developers/api/overview": redirect("/docs/developers/api-overview"),
  "/docs/developers/api/graphql": redirect("/docs/developers/graphql"),
  ...Object.fromEntries(
    apiSectionsWithOverview.flatMap((section) => {
      const destination = `/docs/developers/api/${section}/overview`;
      return [
        [`/docs/api/${section}`, redirect(destination)],
        [`/docs/developers/api/${section}`, redirect(destination)],
      ];
    }),
  ),
  "/docs/deployment/configuration": redirect(
    "/docs/deployment/configuration/overview",
  ),
  "/docs/api/overview": redirect("/docs/developers/api-overview"),
  "/docs/api/graphql": redirect("/docs/developers/graphql"),
  ...movedDocsRedirects(
    "/docs/getting-started",
    "/docs/product/getting-started",
  ),
  ...movedDocsRedirects(
    "/docs/cli",
    "/docs/developers/cli",
    "/docs/developers/cli/overview",
  ),
  ...movedDocsRedirects(
    "/docs/api",
    "/docs/developers/api",
    "/docs/developers/api-overview",
  ),
  ...Object.fromEntries(
    [
      ["controls", "control"],
      ["findings", "finding"],
      ["frameworks", "framework"],
      ["organizations", "org"],
      ["risks", "risk"],
      ["thirdparty", "third-party"],
      ["users", "user"],
      ["webhooks", "webhook"],
    ].map(([from, to]) => [
      `/docs/developers/cli/commands/${from}`,
      redirect(`/docs/developers/cli/commands/${to}`),
    ]),
  ),
  ...movedDocsRedirects("/docs/self-hosting", "/docs/deployment/self-hosting"),
  "/docs/developers/api/n8n/graphql": redirect(
    "/docs/developers/api/n8n/resources/execute",
  ),
  ...movedDocsRedirects(
    "/docs/configuration",
    "/docs/deployment/configuration",
    "/docs/deployment/configuration/overview",
  ),
  "/docs/product/probo-agent/contributing": redirect(
    "/docs/developers/api/agent/contributing",
  ),
  "/docs/product/probo-agent/installation": redirect(
    "/docs/product/device-agent/macos",
  ),
  "/docs/product/probo-agent/desktop-install": redirect(
    "/docs/product/device-agent/macos",
  ),
  "/docs/product/probo-agent/server-install": redirect(
    "/docs/product/device-agent/linux",
  ),
  ...movedDocsRedirects(
    "/docs/product/probo-agent",
    "/docs/product/device-agent",
    "/docs/product/device-agent/overview",
  ),
  "/docs/product/access-review/infrastructure-security": redirect(
    "/docs/deployment/infrastructure-security",
  ),
  "/docs/product/access-review/clerk": redirect(
    "/docs/product/access-review/directory",
  ),
  "/docs/product/tasks/linear": redirect("/docs/product/tasks/overview#linear"),
  "/docs/developers/api/mcp/tools/catalog/measures-tasks-and-evidence":
    redirect(
      "/docs/developers/api/mcp/tools/catalog/internal-controls-tasks-and-evidence",
    ),
  "/docs/developers/api/mcp/tools/catalog/linear": redirect(
    "/docs/developers/api/mcp/tools/catalog/internal-controls-tasks-and-evidence",
  ),
  ...Object.fromEntries(
    Object.entries({
      assets: "assets-and-data",
      audits: "audits-and-findings",
      controls: "frameworks-and-controls",
      "data-classification": "assets-and-data",
      documents: "documents-and-approvals",
      dpias: "privacy",
      findings: "audits-and-findings",
      frameworks: "frameworks-and-controls",
      measures: "internal-controls-tasks-and-evidence",
      obligations: "obligations",
      organizations: "organizations",
      "processing-activities": "privacy",
      risks: "risks",
      "states-of-applicability": "statements-of-applicability",
      tasks: "internal-controls-tasks-and-evidence",
      "third-parties": "third-parties",
      tias: "privacy",
      users: "identity-and-provisioning",
    }).map(([from, to]) => [
      `/docs/developers/api/mcp/tools/${from}`,
      redirect(`/docs/developers/api/mcp/tools/catalog/${to}`),
    ]),
  ),
};

export const redirects = {
  ...htmlRedirects,
  ...markdownDocsMirrors(htmlRedirects),
};

export function cloudflareRedirectLines() {
  return Object.entries(redirects)
    .sort(
      ([a], [b]) =>
        Number(a.includes("*") || a.includes("[")) -
        Number(b.includes("*") || b.includes("[")),
    )
    .map(([from, { destination, status }]) => {
      const source = from.replaceAll(/\[([^\]]+)\]/g, ":$1");
      const target = destination.replaceAll(/\[([^\]]+)\]/g, ":$1");
      return `${source} ${target} ${status}`;
    });
}
