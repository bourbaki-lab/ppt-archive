// "Sign in with ChatGPT": the person signs in at OpenAI, in their own browser, and lets hanjang use their plan.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getJson, type Refusal } from "./http.ts";
import { places } from "./places.ts";
import { failure, meaning, respond } from "./responses.ts";
import { change, kept, locked, orStop, pause, type ChatGpt, type Known } from "./store.ts";
import { said, words } from "./trouble.ts";
import { Trouble, type Ask, type Link } from "./types.ts";

const SERVICE = "ChatGPT";
export const HELP = "https://chatgpt.com/settings/usage";
const APP = "PPT Archive";
const NEW = "dynamic_agent_client";
const PLAN = "chatgpt.tokens.use.direct";
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN}`;
const RESOURCE = "https://api.openai.com/v1";
const ISSUER = "https://auth.openai.com";

const SIGN_IN = "ChatGPT 로그인이 끝났습니다. 설정에서 다시 로그인해 주세요.";
const NOT_THIS = "이 ChatGPT 계정으로는 쓸 수 없습니다. 다른 계정으로 로그인하거나 다른 연결을 골라 주세요.";
const BROKEN = (cause: string) => new Trouble("login", "ChatGPT 로그인을 확인하지 못했습니다. 다시 로그인해 주세요.", said(cause));

const random = () => randomBytes(32).toString("base64url");
const form = (fields: Record<string, string>): RequestInit => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });

type Tokens = { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string };
const tokens = (fields: Record<string, string>, refused: (r: Refusal) => Trouble): Promise<Tokens> =>
  getJson(SERVICE, `${places.auth}/api/accounts/oauth/token`, form({ ...fields, resource: RESOURCE }), refused);

type Key = JsonWebKey & { kid?: string };
let keys: Key[] = [];

/** Is this really from OpenAI, for this registration, and for the sign-in that was just started? */
async function verify(token: string, client: string, nonce: string): Promise<{ sub: string; email?: string }> {
  const [head, body, signature] = token.split(".");
  const open = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());
  let header: { alg?: string; kid?: string };
  let claims: any;
  try {
    [header, claims] = [open(head), open(body)];
  } catch {
    throw BROKEN("id token unreadable");
  }
  if (header.alg !== "RS256") throw BROKEN("id token algorithm");
  const mine = () => keys.find((k) => k.kid === header.kid && k.kty === "RSA");
  if (!mine()) keys = (await getJson(SERVICE, `${places.auth}/.well-known/jwks.json`, {}, () => BROKEN("no signing keys"))).keys ?? [];
  const jwk = mine();
  if (!jwk) throw BROKEN("unknown signing key");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, Buffer.from(signature ?? "", "base64url"), Buffer.from(`${head}.${body}`)))) throw BROKEN("id token signature");
  const now = Date.now() / 1000;
  const right: [string, boolean][] = [
    ["issuer", claims.iss === ISSUER],
    ["audience", [claims.aud].flat().includes(client)],
    ["expired", claims.exp > now - 60],
    ["nonce", claims.nonce === nonce],
    ["subject", typeof claims.sub === "string" && !!claims.sub],
  ];
  const wrong = right.find(([, ok]) => !ok);
  if (wrong) throw BROKEN(`id token ${wrong[0]}`);
  return claims;
}

const page = (title: string, text: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><title>PPT 아카이브</title><style>body{font:17px/1.6 system-ui,sans-serif;max-width:28em;margin:20vh auto;padding:0 1em;color:#222}h1{font-size:1.4em}</style><h1>${title}</h1><p>${text}</p></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", connection: "close" } },
  );

let underWay: ((why: Trouble) => void) | undefined;

/** `another`: with an account that hanjang does not know yet. The one that is known stays as it is until that has worked. */
export async function signIn({ another = false } = {}): Promise<{ open: string; done: Promise<void> }> {
  underWay?.(new Trouble("stopped", "로그인을 새로 시작했습니다."));
  // the name of this computer has to be kept before it is used for the first time
  await change((all) => (all.chatgpt = { ...all.chatgpt, host: all.chatgpt?.host ?? `urn:uuid:${randomUUID()}` }));
  const mine = kept().chatgpt!;
  const known = !another && !mine.other && mine.client && mine.sub ? mine : undefined;
  const [state, nonce, verifier, start] = [random(), random(), random(), `/start/${random()}`];

  let settle!: (why?: Trouble) => void;
  const done = new Promise<void>((yes, no) => (settle = (why) => (why ? no(why) : yes())));
  done.catch(() => {}); // whoever asked may have stopped listening
  let [sent, taken, cancelled] = [false, false, false];

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0, // OpenAI may take its time, and the browser waits for the last page meanwhile
    fetch: async (request): Promise<Response> => {
      const url = new URL(request.url);
      const here = `127.0.0.1:${server.port}`;
      const right = request.method === "GET" && request.headers.get("host") === here;
      if (right && url.pathname === start) {
        if (sent) return page("이미 연 주소입니다", "PPT 아카이브에서 다시 로그인해 주세요.", 400);
        sent = true;
        return new Response(null, { status: 302, headers: { location: ask.href, "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" } });
      }
      if (!right || url.pathname !== "/auth/callback") return page("없는 주소입니다", "PPT 아카이브로 돌아가 주세요.", 404);
      // not from the sign-in that is waited for: some other page may be trying its luck
      if (url.searchParams.get("state") !== state) return page("이 로그인은 PPT 아카이브가 시작한 것이 아닙니다", "PPT 아카이브에서 다시 로그인해 주세요.", 400);
      if (taken) return page("이미 처리했습니다", "이 창을 닫고 PPT 아카이브로 돌아가 주세요.", 400);
      taken = true;
      try {
        await finish(url.searchParams, { host: mine.host, known, nonce, verifier, redirect: `http://${here}/auth/callback`, isCancelled: () => cancelled });
        close();
        void models(8000).then(() => settle(), () => settle()); // when they do not come, they are asked for again when they are needed
        return page("로그인했습니다", "이 창을 닫고 PPT 아카이브로 돌아가 주세요.");
      } catch (e) {
        const why = e instanceof Trouble ? e : BROKEN(String((e as Error)?.message));
        end(why);
        return page("로그인하지 못했습니다", why.message, 400);
      }
    },
  });
  const close = () => {
    clearTimeout(timer);
    if (underWay === end) underWay = undefined;
    void server.stop(); // lets the last page go out
  };
  const end = (why: Trouble) => ((cancelled = true), close(), settle(why));
  const timer = setTimeout(() => end(new Trouble("login", "5분 안에 로그인이 끝나지 않았습니다. 다시 시도해 주세요.")), places.signIn);
  underWay = end;

  const ask = new URL(`${places.auth}/api/accounts/authorize`);
  const fields: Record<string, string | undefined> = {
    client_id: known ? known.client : NEW,
    agent_name_hint: known ? undefined : APP,
    ext_agent_host_id: mine.host,
    response_type: "code",
    redirect_uri: `http://127.0.0.1:${server.port}/auth/callback`,
    scope: SCOPE,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    id_token_hint: known?.id,
    login_hint: known?.email,
    prompt: known?.plan === false ? "consent" : undefined,
  };
  for (const [k, v] of Object.entries(fields)) if (v) ask.searchParams.set(k, v);
  // The address of OpenAI holds who the person is, and what a program is started with can be read by every other one.
  // So the browser is sent here first, and from here to OpenAI, once: whoever reads this address later gets nothing for it.
  return { open: `http://127.0.0.1:${server.port}${start}`, done };
}

type Started = { host: string; known?: ChatGpt; nonce: string; verifier: string; redirect: string; isCancelled: () => boolean };

async function finish(back: URLSearchParams, { host, known, nonce, verifier, redirect, isCancelled }: Started) {
  const error = back.get("error");
  if (error === "access_denied") throw new Trouble("login", "ChatGPT 로그인을 취소했습니다. 쓰려면 다시 로그인해 주세요.");
  const code = back.get("code");
  const client = back.get("client_id") ?? known?.client;
  if (error || !code || !client) throw BROKEN(`callback ${error ?? "incomplete"}`);
  if (known && client !== known.client) throw BROKEN("another registration");
  let got: Tokens;
  let refused = "";
  try {
    got = await tokens({ grant_type: "authorization_code", client_id: client, code, code_verifier: verifier, redirect_uri: redirect }, ({ status, text }) => BROKEN(`${status} ${(refused = failure(text).code)}`));
  } catch (e) {
    if (refused === "invalid_client") await unregister(client);
    throw e;
  }
  const plan = (got.scope ?? "").split(" ").includes(PLAN);
  // without the plan there may be nothing to renew; who it is has to be told in any case
  if (!got.id_token || (plan && !(got.access_token && got.refresh_token))) throw BROKEN("tokens missing");
  const who = await verify(got.id_token, client, nonce);
  if (known && who.sub !== known.sub) {
    // a registration belongs to one account; for the other one a new registration is made the next time
    await change((all) => void (all.chatgpt && (all.chatgpt.other = true)));
    void revoke(got.refresh_token, client);
    throw new Trouble("login", "전에 쓰던 것과 다른 ChatGPT 계정입니다. 이 계정으로 쓰려면 한 번 더 로그인해 주세요.");
  }
  if (isCancelled()) {
    void revoke(got.refresh_token, client);
    throw new Trouble("stopped", "로그인을 멈췄습니다.");
  }
  const fresh: ChatGpt = { host, client, sub: who.sub, email: who.email, access: got.access_token, refresh: got.refresh_token, id: got.id_token, until: Date.now() + (got.expires_in ?? 3600) * 1000, plan };
  let out: ChatGpt | undefined;
  await change((all) => {
    const had = all.chatgpt;
    // the account from before still works, which is more than this one does
    if (!plan && !known && had?.refresh && had.plan && !had.bad) out = fresh;
    else (out = had), (all.chatgpt = fresh);
  });
  if (out === fresh || out?.client !== client) void revoke(out?.refresh, out?.client); // one account at a time
  if (!plan) throw new Trouble("login", "로그인했지만 ChatGPT 구독 사용을 허락하지 않았습니다. 다시 로그인해 허락해 주세요.");
}

const GONE = /invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused)/;
/** OpenAI does not know the registration any more, so the next sign-in asks for a new one. */
const unregister = (client: string) => change((all) => void (all.chatgpt?.client === client && (all.chatgpt = { host: all.chatgpt.host })));

/** The word that opens the plan. Of many questions at once only one renews it, since the old one is void as soon as the new one is given. */
async function access(used?: string, signal?: AbortSignal): Promise<string> {
  const fresh = (c?: ChatGpt) => (c?.access && c.access !== used && (c.until ?? 0) > Date.now() + 60_000 ? c.access : undefined);
  const had = fresh(kept().chatgpt);
  if (had) return had;
  const renewed = locked("refresh", async () => {
    const mine = kept().chatgpt;
    const other = fresh(mine);
    if (other) return other;
    if (!mine?.refresh || !mine.client) throw new Trouble("login", SIGN_IN);
    const { refresh, client } = mine;
    let gone = "";
    let got: Tokens;
    try {
      got = await tokens({ grant_type: "refresh_token", client_id: client, refresh_token: refresh }, ({ status, text, headers }) => {
        const { code, message } = failure(text);
        gone = /invalid_client/.test(`${code} ${text.slice(0, 500)}`) ? "client" : GONE.test(`${code} ${text.slice(0, 500)}`) || status === 401 ? "token" : "";
        return gone ? new Trouble("login", SIGN_IN, said(`${status} ${code}`)) : meaning(SERVICE, code, message, status, headers);
      });
    } catch (e) {
      if (gone === "client") await unregister(client);
      else if (gone) await change((all) => void (all.chatgpt?.refresh === refresh && forget(all.chatgpt)));
      // the line is down, but the old word still opens
      else if (mine.access && mine.access !== used && (mine.until ?? 0) > Date.now() && kept().chatgpt?.access === mine.access) return mine.access;
      throw e;
    }
    let left = true; // signed out, or in anew, while this was under way
    await change((all) => {
      if (all.chatgpt?.refresh !== refresh) return;
      left = false;
      Object.assign(all.chatgpt, { access: got.access_token, refresh: got.refresh_token ?? refresh, id: got.id_token ?? mine.id, until: Date.now() + (got.expires_in ?? 3600) * 1000 });
    });
    if (!left) return got.access_token;
    void revoke(got.refresh_token, client);
    const now = fresh(kept().chatgpt);
    if (now) return now;
    throw new Trouble("login", SIGN_IN);
  });
  return orStop(renewed, signal);
}

/** Tell OpenAI that nobody uses this any more. Nobody else can, so once is not enough when the line is bad. */
async function revoke(token?: string, client?: string): Promise<boolean> {
  if (!token || !client) return true;
  const signal = AbortSignal.timeout(20_000);
  for (let tries = 0; tries < 3 && !signal.aborted; tries++)
    try {
      if (tries) await pause(places.wait * tries, signal);
      const { revocation_endpoint: end } = await getJson(SERVICE, `${places.auth}/.well-known/openid-configuration`, { signal, patience: 8000 }, ({ status }) => BROKEN(String(status)));
      // a token is only ever sent to the house it came from
      if (new URL(end).origin !== new URL(places.auth).origin) return false;
      const response = await fetch(end, { ...form({ token, token_type_hint: "refresh_token", client_id: client }), redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
      if (response.ok) return true;
      if (response.status < 500) return false;
    } catch {}
  return false;
}

/** What stays is only which registration belongs to which account, as OpenAI wants it for the next sign-in. */
const forget = (c: ChatGpt) => {
  for (const k of ["access", "refresh", "id", "until", "models", "seen", "bad"] as const) delete c[k];
};

function mean(code: string, message: string, status: number, headers?: Headers): Trouble {
  const why = said(`${status} ${code} ${message}`);
  if (/usage_limit_exceeded/.test(code)) return new Trouble("limit", "ChatGPT 요금제의 한도나 PPT 아카이브에 정해 둔 한도를 다 썼습니다. 어느 쪽인지, 언제 다시 쓸 수 있는지는 chatgpt.com/settings/usage 에서 볼 수 있습니다.", why);
  if (/not_eligible/.test(code)) return new Trouble("login", NOT_THIS, why);
  if (/route_not_supported/.test(code)) return new Trouble("other", "ChatGPT에서 PPT 아카이브의 물음을 받아들이지 않았습니다. 다른 연결을 골라 주세요.", why); // no sign-in helps
  if (/unsupported_capability/.test(code)) return new Trouble("model", words.model(SERVICE), why);
  if (status === 401 || /invalid_user/.test(code)) return new Trouble("login", SIGN_IN, why);
  if (status === 403 && /^\s*</.test(message)) return new Trouble("network", words.net(SERVICE), why); // a page from something in between, which says nothing about the account
  if (status === 403) return new Trouble("login", "ChatGPT에서 구독 사용을 받아들이지 않았습니다. 다시 로그인하거나 다른 연결을 골라 주세요.", why);
  return meaning(SERVICE, code, message, status, headers);
}

/** With a new word when the old one is turned down, once. An account that is turned down has to be shown as such. */
async function open<T>(work: (word: string) => Promise<T>, signal?: AbortSignal): Promise<T> {
  let word = await access(undefined, signal);
  for (let again = false; ; again = true)
    try {
      return await work(word);
    } catch (e) {
      if (!(e instanceof Trouble && e.why === "login")) throw e;
      if (again || !/^(401 |0 (invalid_user|invalid_api_key|token_expired))/.test(String((e.cause as Error)?.message))) {
        // not when it was signed out, or in anew, meanwhile
        await change((all) => void (all.chatgpt?.access === word && Object.assign(all.chatgpt, { bad: e.message, other: e.message === NOT_THIS })));
        throw e;
      }
      word = await access(word, signal);
    }
}

export async function models(patience?: number): Promise<Known[]> {
  const list = await open((word) =>
    getJson(SERVICE, `${places.openai}/models`, { headers: { authorization: `Bearer ${word}` }, patience }, ({ status, text, headers }) => {
      const { code, message } = failure(text);
      return mean(code, message, status, headers);
    }),
  );
  const found: Known[] = (list.models ?? []).filter((m: any) => m.visibility === "list").map((m: any) => ({ id: m.slug, name: m.display_name ?? m.slug }));
  await change((all) => void (all.chatgpt?.refresh && Object.assign(all.chatgpt, { models: found, seen: Date.now() })));
  return found;
}

export const ask = (model: Known, a: Ask) => open((word) => respond(SERVICE, places.openai, async () => ({ authorization: `Bearer ${word}` }), model.id, a, mean), a.signal);

export function look(): Pick<Link, "state" | "note" | "models"> {
  const mine = kept().chatgpt;
  if (mine?.id && mine.plan === false) return { state: "login", note: "로그인했지만 구독 사용을 허락하지 않았습니다. 다시 로그인해 허락해 주세요.", models: [] };
  if (!mine?.refresh) return { state: "login", note: "ChatGPT 계정으로 로그인하면 구독 사용량으로 만듭니다.", models: [] };
  if (mine.bad) return { state: "login", note: mine.bad, models: [] };
  return { state: "ready", note: `${mine.email ? `${mine.email} 계정으로` : "ChatGPT에"} 로그인되어 있습니다. 구독 사용량을 씁니다.`, models: (mine.models ?? []).map(({ id, name }) => ({ id, name })) };
}

/** Sign out here and at OpenAI. Here it is done in any case. */
export async function signOut(): Promise<void> {
  underWay?.(new Trouble("stopped", "로그인을 멈췄습니다."));
  const mine = kept().chatgpt;
  if (!mine) return;
  await change((all) => void (all.chatgpt && forget(all.chatgpt)));
  if (!(await revoke(mine.refresh, mine.client))) throw new Trouble("network", "이 컴퓨터에서는 로그아웃했지만 OpenAI에 알리지 못했습니다. ChatGPT 설정의 연결된 앱에서 PPT 아카이브를 끊어 주세요.");
}
