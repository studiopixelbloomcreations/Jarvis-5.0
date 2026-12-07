import dns from 'node:dns/promises';
import net from 'node:net';
import { z } from 'zod';
import type { ToolDefinition, ToolOutcome } from './types.js';
import { redact } from '../core/logging.js';



function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = [parts[0] ?? 0, parts[1] ?? 0];
    return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a === 0;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== 'https:') throw new Error('Only https:// URLs may be fetched.');
  if (url.username || url.password) throw new Error('Credentials in URLs are not permitted.');
  const host = url.hostname;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Local hostnames are blocked.');
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error('Private IP addresses are blocked.');
  } else {
    const records = await dns.lookup(host, { all: true });
    if (records.some((r) => isPrivateAddress(r.address))) throw new Error('Host resolves to a private address; blocked (SSRF guard).');
  }
  return url;
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export const webFetch: ToolDefinition<{ url: string }> = {
  id: 'web.fetch',
  capabilityId: 'web.fetch',
  title: 'Fetch web page',
  schema: z.object({ url: z.string().url().max(2000) }),
  scope: (i) => new URL(i.url).hostname,
  preview: (i) => `FETCH WEB PAGE\n  ${i.url}`,
  async run(ctx, input) {
    try {
      const url = await assertPublicUrl(input.url);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ctx.env.config.search.fetchTimeoutMs);
      const res = await fetch(url, { signal: controller.signal, redirect: 'follow', headers: { 'user-agent': 'JARVIS/5.0 (+local assistant)' } });
      clearTimeout(timer);
      const buf = Buffer.from(await res.arrayBuffer()).subarray(0, ctx.env.config.search.fetchMaxBytes);
      const contentType = res.headers.get('content-type') ?? 'unknown';
      const raw = buf.toString('utf8');
      const text = contentType.includes('html') ? htmlToText(raw) : raw;
      const title = /<title>([^<]{1,200})<\/title>/i.exec(raw)?.[1]?.trim() ?? url.hostname;
      const body = { url: url.toString(), status: res.status, contentType, title, retrievedAt: new Date().toISOString(), text: redact(text.slice(0, 20000)) };
      return {
        status: res.ok ? 'OK' : 'ERROR',
        output: body,
        error: res.ok ? undefined : `HTTP ${res.status}`,
        evidence: [{ kind: 'source', title: `Web source: ${title}`, body: { url: body.url, status: body.status, retrievedAt: body.retrievedAt, excerpt: body.text.slice(0, 800) } }],
        summary: `Fetched ${url.hostname} (HTTP ${res.status}, ${text.length} chars extracted).`
      } as ToolOutcome;
    } catch (err) {
      return { status: 'ERROR', summary: 'Web fetch failed.', error: redact((err as Error).message) };
    }
  }
};

export const webSearch: ToolDefinition<{ query: string; count: number }> = {
  precondition: (ctx) => {
    const provider = ctx.db.getSetting('search.provider');
    const ref = ctx.db.getSetting('search.credentialRef');
    if (!provider || !ref || !ctx.resolveCredential(ref)) {
      return {
        status: 'BLOCKED',
        summary: 'Web search provider is not configured.',
        error: 'No search provider credential is available.',
        blocker: {
          code: 'CREDENTIAL_MISSING',
          message: 'No web search provider is configured, so J.A.R.V.I.S. cannot search the web.',
          requiredAction: 'Settings → Models & Credentials: add a Brave Search key, then set search.provider=brave and search.credentialRef to that credential id.'
        }
      };
    }
    return null;
  },
  id: 'web.search',
  capabilityId: 'web.search',
  title: 'Web search',
  schema: z.object({ query: z.string().min(1).max(300), count: z.number().int().min(1).max(10).default(5) }).default({ query: '', count: 5 }),
  scope: () => 'search-provider',
  preview: (i) => `WEB SEARCH\n  ${i.query}`,
  async run(ctx, input) {
    const provider = ctx.db.getSetting('search.provider');
    const credentialRef = ctx.db.getSetting('search.credentialRef');
    if (!provider || !credentialRef) {
      return {
        status: 'BLOCKED',
        summary: 'Web search provider is not configured.',
        blocker: {
          code: 'CREDENTIAL_MISSING',
          message: 'No web search provider is configured, so J.A.R.V.I.S. cannot search the web.',
          requiredAction: 'In Settings → Models & Credentials, add a provider credential (Brave Search or Serper) and set search.provider / search.credentialRef.'
        }
      };
    }
    const key = ctx.resolveCredential(credentialRef);
    if (!key) {
      return {
        status: 'BLOCKED',
        summary: 'Search provider credential is missing from the vault.',
        blocker: { code: 'CREDENTIAL_MISSING', message: `Credential "${credentialRef}" is not present.`, requiredAction: 'Re-add the credential in Settings.' }
      };
    }
    try {
      if (provider === 'brave') {
        const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(input.query)}&count=${input.count}`, {
          headers: { 'X-Subscription-Token': key, accept: 'application/json' },
          signal: AbortSignal.timeout(ctx.env.config.search.fetchTimeoutMs)
        });
        if (!res.ok) return { status: 'ERROR', summary: `Brave search returned HTTP ${res.status}.`, error: await res.text().then((t) => t.slice(0, 400)) };
        const json = (await res.json()) as { web?: { results?: Array<{ title: string; url: string; description: string; age?: string }> } };
        const results = (json.web?.results ?? []).slice(0, input.count).map((r) => ({ title: r.title, url: r.url, snippet: htmlToText(r.description ?? ''), age: r.age ?? null }));
        return {
          status: 'OK',
          output: { provider, query: input.query, results },
          evidence: [{ kind: 'source', title: `Web search: ${input.query}`, body: { provider, results } }],
          summary: `Brave returned ${results.length} results for “${input.query}”.`
        };
      }
      return {
        status: 'BLOCKED',
        summary: `Unsupported search provider "${provider}".`,
        blocker: { code: 'DEPENDENCY_MISSING', message: `Provider "${provider}" is not implemented.`, requiredAction: 'Only "brave" is implemented in this build. Set search.provider to "brave", or add another provider adapter in webTools.ts.' }
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Web search failed.', error: redact((err as Error).message) };
    }
  }
};
