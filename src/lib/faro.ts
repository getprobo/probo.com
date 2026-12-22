import { getConsent } from "@probo/cookie-banner/consent";
import type { BannerConfig } from "@probo/cookie-banner";
import type { Faro } from "@grafana/faro-web-sdk";

const ANALYTICS_CATEGORY = "analytics";
const COLLECTOR_URL = "https://faro.probo.inc/collect";
const ignoredErrorPatterns: RegExp[] = [
  /Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+/,
  /Cannot redefine property: ethereum/,
];

let faro: Faro | null = null;
let initialization: Promise<Faro> | null = null;

export function configureFaroFromBanner(_config: BannerConfig) {
  const apiKey = import.meta.env.PUBLIC_FARO_API_KEY?.trim();
  if (!apiKey) {
    return;
  }

  const consent = getConsent();
  const analyticsAllowed = consent.getAll()[ANALYTICS_CATEGORY] === true;

  if (analyticsAllowed) {
    void initializeFaroClient(apiKey).catch(() => {});
  }

  consent.subscribe((data) => {
    if (data[ANALYTICS_CATEGORY]) {
      void initializeFaroClient(apiKey)
        .then((client) => {
          client.unpause();
        })
        .catch(() => {});
    } else {
      faro?.pause();
    }
  });
}

async function initializeFaroClient(apiKey: string) {
  if (faro) {
    return faro;
  }
  if (initialization) {
    return initialization;
  }

  initialization = import("@grafana/faro-web-sdk")
    .then(({ getWebInstrumentations, initializeFaro }) => {
      faro = initializeFaro({
        url: COLLECTOR_URL,
        apiKey,
        app: {
          name: "probo.com",
          environment: import.meta.env.MODE,
        },
        ignoreErrors: ignoredErrorPatterns,
        instrumentations: [
          ...getWebInstrumentations({ captureConsole: false }),
        ],
      });
      return faro;
    })
    .catch((error) => {
      initialization = null;
      console.error("Cannot start Faro", error);
      throw error;
    });

  return initialization;
}
