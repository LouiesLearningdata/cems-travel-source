import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { config } from '../config.js';
import { combineSignals } from '../utils/abort.js';

const origin = 'https://travelportal-api-staging.aigohotel.com';


export const didaResources = {
  flight: {
    endpoint: new URL(origin + '/api/mcp/flight'),
    scope: 'flight:search:read',
    tools: ['searchAirports', 'searchFlightsList'],
  },
  hotel: {
    endpoint: new URL(origin + '/api/mcp/hotel'),
    // The staging hotel resource advertises profile and order scopes. Request
    // basic sign-in for search and keep all order methods out of the client.
    scope: 'profile',
    tools: ['searchHotels'],
  },
} as const;

export type DidaKind = keyof typeof didaResources;
// Sessions saved before the fixed client also hold a `registration` field; it is ignored.
type Session = { tokens?: Awaited<ReturnType<OAuthClientProvider['tokens']>> };

/** The confidential client Dida registered for CEMS Travel. Both resources share it and its redirect URI. */
export function didaClient() {
  const { clientId, clientSecret, redirectUri } = config.dida;
  if (!clientId || !clientSecret || !redirectUri) throw new Error('Dida client is not configured');
  return { clientId, clientSecret, redirectUri: new URL(redirectUri) };
}

export class DidaAuthorizationRequired extends Error {}

/**
 * Where the Dida OAuth session lives. Local development keeps it in files under server/data/dida-oauth
 * (excluded from Git and deploy packages). The live site keeps one site-wide session in the database,
 * sealed with AES-256-GCM using DIDA_TOKEN_SECRET; the database only ever sees ciphertext.
 */
export interface DidaStore { load(kind: DidaKind): Promise<Session>; save(kind: DidaKind, session: Session): Promise<void> }

export function didaFileStore(directory = new URL('../../data/dida-oauth/', import.meta.url)): DidaStore {
  return {
    async load(kind) {
      try {
        return JSON.parse(await readFile(new URL('staging-' + kind + '.json', directory), 'utf8')) as Session;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
        throw error;
      }
    },
    async save(kind, session) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temp = new URL(kind + '-' + randomBytes(12).toString('hex') + '.tmp', directory);
      await writeFile(temp, JSON.stringify(session), { mode: 0o600, flag: 'wx' });
      await rename(temp, new URL('staging-' + kind + '.json', directory));
    },
  };
}

// AES-256-GCM with a key per purpose, so a sealed session can never be replayed as an OAuth state.
function seal(value: unknown, secret: string, purpose: string): string {
  const key = createHash('sha256').update(purpose + ':' + secret).digest();
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}
function open(sealed: string, secret: string, purpose: string): unknown {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !body) throw new Error('Unreadable sealed value');
  const key = createHash('sha256').update(purpose + ':' + secret).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8'));
}
export const sealDidaSession = (session: Session, secret: string) => seal(session, secret, 'cems-dida-session');
export const openDidaSession = (sealed: string, secret: string) => open(sealed, secret, 'cems-dida-session') as Session;

/** `rpc` calls a database function (with a user's token, or the publishable key in the OAuth callback); the functions check the secret. */
export function didaDatabaseStore(rpc: <T>(name: string, args: Record<string, unknown>) => Promise<T>, secret: string): DidaStore {
  return {
    async load(kind) {
      const sealed = await rpc<string | null>('cems_dida_session_get', { p_kind: kind, p_key: secret });
      return sealed ? openDidaSession(sealed, secret) : {};
    },
    async save(kind, session) {
      await rpc('cems_dida_session_put', { p_kind: kind, p_key: secret, p_sealed: sealDidaSession(session, secret) });
    },
  };
}

/** `state` and `verifier` are passed in when the authorization started elsewhere (the live callback). */
export function didaOAuthProvider(kind: DidaKind, session: Session, store: DidaStore, options: {
  onRedirect?: (url: URL) => void; state?: string; verifier?: string;
} = {}): OAuthClientProvider {
  const { clientId, clientSecret, redirectUri } = didaClient();
  const state = options.state ?? randomBytes(32).toString('base64url');
  let verifier = options.verifier ?? '';
  return {
    redirectUrl: redirectUri,
    clientMetadata: {
      client_name: 'CEMS Travel',
      redirect_uris: [redirectUri.href],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_basic',
      scope: didaResources[kind].scope,
    },
    state: () => state,
    clientInformation: () => ({ client_id: clientId, client_secret: clientSecret }),
    tokens: () => session.tokens,
    async saveTokens(tokens) {
      session.tokens = tokens;
      await store.save(kind, session);
    },
    saveCodeVerifier(value) { verifier = value; },
    codeVerifier() {
      if (!verifier) throw new Error('Missing Dida code verifier');
      return verifier;
    },
    redirectToAuthorization(url) {
      if (url.origin !== origin || url.pathname !== '/oauth2/authorize') {
        throw new Error('Unexpected Dida authorization URL');
      }
      if (!options.onRedirect) throw new DidaAuthorizationRequired();
      options.onRedirect(url);
    },
  };
}

export function didaFetch(input: string | URL | Request, init?: RequestInit) {
  if (new URL(input instanceof Request ? input.url : input).origin !== origin) {
    throw new Error('Unexpected Dida origin');
  }
  const timeout = AbortSignal.timeout(20000);
  return fetch(input, {
    ...init,
    redirect: 'error',
    signal: combineSignals(timeout, init?.signal),
  });
}

// One search per resource at a time: refreshing rotates the refresh token, so two parallel refreshes
// would leave the saved session invalid. Later searches wait in a short queue instead of failing.
const queues: Record<DidaKind, { tail: Promise<void>; waiting: number }> = {
  flight: { tail: Promise.resolve(), waiting: 0 },
  hotel: { tail: Promise.resolve(), waiting: 0 },
};
const MAX_WAITING = 4;

export class DidaSearchBusy extends Error {}

export async function withDidaClient<T>(kind: DidaKind, store: DidaStore, signal: AbortSignal, run: (client: Client) => Promise<T>): Promise<T> {
  const queue = queues[kind];
  if (queue.waiting >= MAX_WAITING) throw new DidaSearchBusy();
  queue.waiting++;
  const previous = queue.tail;
  let release!: () => void;
  queue.tail = new Promise<void>(resolve => { release = resolve; });
  try {
    await Promise.race([previous, new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })]);
  } catch (error) { queue.waiting--; void previous.then(release); throw error; }
  queue.waiting--;
  const client = new Client({ name: 'cems-travel-dida-search', version: '0.2.0' });
  try {
    const session = await store.load(kind);
    if (!session.tokens?.access_token) throw new DidaAuthorizationRequired();
    await client.connect(new StreamableHTTPClientTransport(didaResources[kind].endpoint, {
      authProvider: didaOAuthProvider(kind, session, store),
      fetch: didaFetch,
    }), { signal });
    return await run(client);
  } finally {
    try { await client.close(); } finally { release(); }
  }
}

export async function callDidaSearch(client: Client, kind: DidaKind, name: string, args: Record<string, unknown>, signal: AbortSignal) {
  if (!(didaResources[kind].tools as readonly string[]).includes(name)) throw new Error('Unsupported Dida tool');
  const result = await client.callTool({ name, arguments: args }, undefined, { signal });
  if (result.isError) throw new Error('Dida tool failed');
  const payload = result.structuredContent
    ?? JSON.parse(Array.isArray(result.content) ? result.content.find(block => block.type === 'text')?.text ?? 'null' : 'null');
  if (!payload || payload.success === false) throw new Error('Dida search failed');
  return payload as Record<string, unknown>;
}

const STATE_TTL_MS = 10 * 60 * 1000;
type PendingAuthorization = { kind: DidaKind; verifier: string; expires: number };

/**
 * Starts an administrator's authorization of the site-wide session. The SDK sets `state` before it creates the
 * PKCE verifier, so the returned URL's state is replaced with a sealed {kind, verifier, expiry}: the callback can
 * finish on any instance without shared memory, and nobody without DIDA_TOKEN_SECRET can forge or read it.
 */
export async function startDidaAuthorization(kind: DidaKind, store: DidaStore, secret: string): Promise<URL> {
  let link: URL | undefined, verifier = '';
  const provider = didaOAuthProvider(kind, {}, store, { onRedirect: url => { link = url; } });
  const capture = provider.saveCodeVerifier.bind(provider);
  provider.saveCodeVerifier = value => { verifier = value; return capture(value); };
  const result = await auth(provider, { serverUrl: didaResources[kind].endpoint, scope: didaResources[kind].scope, fetchFn: didaFetch });
  if (result !== 'REDIRECT' || !link || !verifier) throw new Error('Dida did not return an authorization page');
  link.searchParams.set('state', seal({ kind, verifier, expires: Date.now() + STATE_TTL_MS } satisfies PendingAuthorization, secret, 'cems-dida-state'));
  return link;
}

/** Exchanges the callback's code (with the client secret and the sealed verifier) and saves the new session. */
export async function finishDidaAuthorization(state: string, code: string, store: DidaStore, secret: string): Promise<DidaKind> {
  let pending: PendingAuthorization;
  try { pending = open(state, secret, 'cems-dida-state') as PendingAuthorization; } catch { throw new DidaAuthorizationRequired(); }
  if (!Object.hasOwn(didaResources, pending.kind) || !pending.verifier || !(pending.expires > Date.now())) throw new DidaAuthorizationRequired();
  const provider = didaOAuthProvider(pending.kind, {}, store, { verifier: pending.verifier });
  const result = await auth(provider, {
    serverUrl: didaResources[pending.kind].endpoint, scope: didaResources[pending.kind].scope, authorizationCode: code, fetchFn: didaFetch,
  });
  if (result !== 'AUTHORIZED') throw new DidaAuthorizationRequired();
  return pending.kind;
}

