// Stands in for the services: OpenAI with its sign-in, Anthropic, Gemini, and a server of one's own.
import { createHash } from "node:crypto";

export type Seen = { method: string; path: string; query: URLSearchParams; headers: Headers; text: string; body: any };
type Answer = (seen: Seen) => Response | Promise<Response>;

export const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(value, { status, headers });

/** Events one after the other, a little apart, so that they arrive in pieces. "cut" ends the line in the middle. */
export const sse = (list: (unknown | "cut")[], gap = 2) =>
  new Response(
    new ReadableStream({
      async start(c) {
        for (const e of list) {
          // what was sent before has to be out first
          if (e === "cut") return await Bun.sleep(30), c.error(new Error("cut"));
          const text = typeof e === "string" ? e : `event: x\ndata: ${JSON.stringify(e)}\n\n`;
          const bytes = new TextEncoder().encode(text);
          const half = bytes.length >> 1; // also in the middle of a letter
          c.enqueue(bytes.slice(0, half));
          await Bun.sleep(gap);
          c.enqueue(bytes.slice(half));
        }
        c.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );

/** Sends the same again and again until nobody listens. */
export const flood = (first: string, more: string) => {
  const bytes = new TextEncoder().encode(more);
  let begun = false;
  return new Response(
    new ReadableStream({
      async pull(c) {
        if (!begun) (begun = true), first && c.enqueue(new TextEncoder().encode(first));
        await Bun.sleep(1);
        c.enqueue(bytes);
      },
    }),
    { headers: { "content-type": first === "[" ? "application/json" : "text/event-stream" } },
  );
};

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export async function services() {
  const seen: Seen[] = [];
  const set = new Map<string, Answer[]>();
  const always = new Map<string, Answer>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    development: false,
    error: () => new Response(),
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      const text = await request.text();
      let body: any;
      try {
        body = JSON.parse(text);
      } catch {
        body = Object.fromEntries(new URLSearchParams(text));
      }
      const one: Seen = { method: request.method, path: url.pathname, query: url.searchParams, headers: request.headers, text, body };
      seen.push(one);
      return (set.get(url.pathname)?.shift() ?? always.get(url.pathname) ?? (() => json({ error: { message: "not found" } }, 404)))(one);
    },
  });
  const base = `http://127.0.0.1:${server.port}`;

  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", use: "sig", alg: "RS256" };
  const sign = async (claims: object, header: object = {}) => {
    const text = `${b64({ alg: "RS256", kid: "k1", ...header })}.${b64(claims)}`;
    return `${text}.${Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, Buffer.from(text))).toString("base64url")}`;
  };

  // the part of OpenAI that hands out tokens: a code works once with the right verifier, a refresh token works once
  let count = 0;
  const auth = { client: "oaiapp_first", sub: "user-1", scope: "openid email chatgpt.tokens.use.direct", claims: {} as object, header: {} as object, challenge: "", nonce: "", good: "", access: "" };
  const token = (nonce?: string) => {
    const now = Math.floor(Date.now() / 1000);
    return sign({ iss: "https://auth.openai.com", aud: auth.client, sub: auth.sub, email: "someone@example.com", iat: now, exp: now + 600, nonce, ...auth.claims }, auth.header);
  };
  const give = async (nonce?: string) => {
    auth.good = `refresh-${++count}`;
    auth.access = `access-${count}`;
    return json({ access_token: auth.access, refresh_token: auth.good, id_token: await token(nonce), token_type: "Bearer", expires_in: 3600, scope: auth.scope });
  };
  always.set("/auth/.well-known/jwks.json", () => json({ keys: [jwk] }));
  always.set("/auth/.well-known/openid-configuration", () => json({ revocation_endpoint: `${base}/auth/revoke` }));
  always.set("/auth/revoke", () => new Response());
  always.set("/auth/api/accounts/oauth/token", async ({ body }) => {
    await Bun.sleep(30);
    if (body.grant_type === "authorization_code") {
      const right = body.code === "good-code" && createHash("sha256").update(body.code_verifier).digest("base64url") === auth.challenge;
      return right ? give(auth.nonce) : json({ error: "invalid_grant" }, 400);
    }
    return body.refresh_token === auth.good ? give() : json({ error: { code: "refresh_token_reused" } }, 401);
  });

  /** Where the browser ends up. hanjang opens an address of its own, which sends it on. */
  const sent = new Map<string, URL>();
  const address = async (open: string) => {
    if (!sent.has(open)) sent.set(open, new URL((await fetch(open, { redirect: "manual" })).headers.get("location")!)); // it tells it once
    return sent.get(open)!;
  };

  let last: URL;

  return {
    base,
    address,
    /** where the browser was last sent; hanjang does not tell any more once the sign-in is over */
    asked: () => last,
    seen,
    auth,
    token,
    /** what a path answers the next time, one after the other */
    next: (path: string, ...answers: Answer[]) => void set.set(path, [...(set.get(path) ?? []), ...answers]),
    always: (path: string, answer: Answer) => void always.set(path, answer),
    of: (path: string) => seen.filter((s) => s.path === path),
    clear: () => (seen.splice(0), set.clear()),
    /** the person agrees in the browser */
    browser: async (open: string, more: Record<string, string> = {}) => {
      const ask = (last = await address(open)).searchParams;
      auth.challenge = ask.get("code_challenge")!;
      auth.nonce = ask.get("nonce")!;
      const back = new URL(ask.get("redirect_uri")!);
      for (const [k, v] of Object.entries({ code: "good-code", state: ask.get("state")!, client_id: auth.client, ...more })) if (v) back.searchParams.set(k, v);
      return fetch(back);
    },
    stop: () => server.stop(true),
  };
}
