export const DEFAULT_BASE_URL = "https://rest.konzertmeister.app";

export class KonzertmeisterClient {
  readonly #apiKey: string | undefined;
  readonly #baseUrl: string;

  constructor(apiKey: string | undefined, baseUrl = DEFAULT_BASE_URL) {
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      throw new Error("KM_BASE_URL must use https");
    }
    this.#apiKey = apiKey;
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
  }

  get(path: string): Promise<unknown> {
    return this.#request("GET", path);
  }

  post(path: string, body: object): Promise<unknown> {
    return this.#request("POST", path, body);
  }

  async #request(method: string, path: string, body?: object): Promise<unknown> {
    if (!this.#apiKey) {
      throw new Error("KM_API_KEY is not set. Add it to the .env file of this project and restart the server.");
    }

    const response = await fetch(this.#baseUrl + path, {
      method,
      headers: {
        "X-KM-ORG-API-KEY": this.#apiKey,
        Accept: "application/json",
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
      // A followed redirect would forward the API key header to another host.
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Konzertmeister API ${method} ${path} failed: ${response.status} ${text.slice(0, 500)}`.trim());
    }
    // The member write operations answer with an empty body.
    return text ? JSON.parse(text) : null;
  }
}
