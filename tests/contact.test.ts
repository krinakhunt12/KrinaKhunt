// The contact endpoint with Turnstile's answer and email delivery mocked: `npm test`.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { contact, type ContactEnv } from '../worker/contact.ts';
import palettes from '../src/data/palettes.json' with { type: 'json' };

const ORIGIN = 'https://krinakhunt.in';
const SECRET = 'secret-that-must-not-leak';
const valid = { name: 'Asha Patel', email: 'asha@example.com', subject: 'A project', message: 'Hello\nthere', topic: 'Freelance project', token: 'token-1' };
const passed = { success: true, hostname: 'krinakhunt.in', action: 'contact_form' };

let verdict: object | Error;
let sent: Record<string, never>[];
let logs: string[];
let blocked: number;
let siteverify: ReturnType<typeof mock.method>;

beforeEach(() => {
  verdict = passed;
  sent = [];
  logs = [];
  blocked = 0;
  siteverify = mock.method(globalThis, 'fetch', async () => {
    if (verdict instanceof Error) throw verdict;
    return Response.json(verdict);
  });
  for (const level of ['log', 'error'] as const) mock.method(console, level, (line: string) => logs.push(line));
});
afterEach(() => mock.restoreAll());

const env = (extra: Partial<ContactEnv> = {}): ContactEnv => ({
  TURNSTILE_SECRET_KEY: SECRET,
  DESTINATION_EMAIL: 'owner@example.com',
  CONTACT_EMAIL: { send: async message => { sent.push(message as Record<string, never>); } },
  CONTACT_LIMITER: { limit: async () => ({ success: true }) },
  ...extra,
});

async function post(body: unknown = valid, { environment = env(), headers = {}, method = 'POST', url = `${ORIGIN}/api/contact` } = {}) {
  const request = new Request(url, {
    method,
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const waiting: Promise<unknown>[] = [];
  const response = await contact(request, environment, { waitUntil: p => { waiting.push(p); } }, {
    palette: async () => palettes[0],
    blocked: async () => { blocked++; },
  });
  await Promise.all(waiting);
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, body: text ? JSON.parse(text) : null };
}

describe('a good message', () => {
  it('is verified, then sent with the visitor as Reply-To', async () => {
    const res = await post();
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.equal(sent.length, 1);
    const mail = sent[0] as unknown as { from: { email: string }; to: string; replyTo: object; subject: string; html: string; text: string };
    assert.equal(mail.from.email, 'contact@krinakhunt.in');
    assert.equal(mail.to, 'owner@example.com');
    assert.deepEqual(mail.replyTo, { email: 'asha@example.com', name: 'Asha Patel' });
    assert.equal(mail.subject, '[krinakhunt.in] A project');
    for (const part of ['New Contact Enquiry', 'Asha Patel', 'asha@example.com', 'A project', 'IST', 'https://krinakhunt.in']) {
      assert.ok(mail.html.includes(part), `HTML is missing ${part}`);
      assert.ok(mail.text.includes(part), `text is missing ${part}`);
    }
    assert.ok(mail.html.includes('Hello<br>there'));
    const [url, init] = siteverify.mock.calls[0].arguments as [string, { body: URLSearchParams }];
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(init.body.get('response'), 'token-1');
    assert.equal(init.body.get('secret'), SECRET);
  });

  it('cannot inject HTML or headers', async () => {
    await post({ ...valid, name: 'Eve\r\nBcc: x@example.com', subject: '<img src=x onerror=alert(1)>', message: '<script>1</script>' });
    const mail = sent[0] as unknown as { subject: string; html: string; replyTo: { name: string } };
    assert.ok(!/[\r\n]/.test(mail.replyTo.name + mail.subject));
    assert.ok(!mail.html.includes('<script>') && !mail.html.includes('<img src=x'));
    assert.ok(mail.html.includes('&lt;script&gt;'));
  });

  it('accepts the older secret name', async () => {
    assert.equal((await post(valid, { environment: env({ TURNSTILE_SECRET_KEY: undefined, NEXT_PUBLIC_TURNSTILE_SECRET_KEY: SECRET }) })).status, 200);
  });
});

describe('refused before anything is sent', () => {
  const nothingSent = () => assert.equal(sent.length, 0);

  it('names each missing field', async () => {
    const res = await post({ token: 'x' });
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['email', 'message', 'name', 'subject']);
    nothingSent();
  });

  for (const email of ['nope', 'a@b', 'a@example.com\r\nBcc: c@example.com', 'a b@example.com', 'a@example.com,b@example.com']) {
    it(`rejects the address ${JSON.stringify(email)}`, async () => {
      const res = await post({ ...valid, email });
      assert.equal(res.status, 422);
      assert.ok(res.body.error.fields.email);
      nothingSent();
    });
  }

  it('rejects a field that is too long', async () => {
    assert.equal((await post({ ...valid, message: 'a'.repeat(5001) })).status, 422);
    nothingSent();
  });

  it('rejects a missing token without calling Cloudflare', async () => {
    const res = await post({ ...valid, token: '' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VERIFICATION');
    assert.equal(siteverify.mock.callCount(), 0);
    nothingSent();
  });

  const failures: [string, object][] = [
    ['an invalid token', { success: false, 'error-codes': ['invalid-input-response'] }],
    ['an expired or reused token', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
    ['another website’s token', { ...passed, hostname: 'evil.example' }],
    ['another form’s token', { ...passed, action: 'login' }],
    ['a token with no action', { success: true, hostname: 'krinakhunt.in' }],
    ['a test-key answer on the live site', { success: true, hostname: 'example.com', metadata: { result_with_testing_key: true } }],
  ];
  for (const [what, answer] of failures) {
    it(`rejects ${what}`, async () => {
      verdict = answer;
      const res = await post();
      assert.equal(res.status, 403);
      assert.ok(!/timeout-or-duplicate|invalid-input|hostname|action/.test(res.text), 'internal reason leaked');
      assert.equal(blocked, 1);
      nothingSent();
    });
  }

  it('answers 503 when Cloudflare cannot be reached', async () => {
    verdict = new Error('network');
    assert.equal((await post()).status, 503);
    nothingSent();
  });

  it('limits the rate per address', async () => {
    const keys: string[] = [];
    const res = await post(valid, { environment: env({ CONTACT_LIMITER: { limit: async ({ key }) => { keys.push(key); return { success: false }; } } }) });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('Retry-After'), '60');
    assert.deepEqual(keys, ['contact:203.0.113.7']);
    nothingSent();
  });

  it('checks method, origin, type, size and JSON', async () => {
    assert.equal((await post(valid, { method: 'GET' })).status, 405);
    assert.equal((await post(valid, { method: 'OPTIONS' })).status, 204);
    assert.equal((await post(valid, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await post(valid, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await post('x'.repeat(40_000))).status, 413);
    assert.equal((await post('{not json')).status, 400);
    assert.equal((await post('[]')).status, 400);
    nothingSent();
  });

  it('quietly drops a filled honeypot', async () => {
    assert.equal((await post({ ...valid, botcheck: true })).status, 200);
    nothingSent();
  });

  it('answers 503 when not set up', async () => {
    for (const gap of [{ TURNSTILE_SECRET_KEY: undefined }, { DESTINATION_EMAIL: '' }, { CONTACT_EMAIL: undefined }]) {
      assert.equal((await post(valid, { environment: env(gap) })).status, 503);
    }
    assert.equal(siteverify.mock.callCount(), 0);
  });
});

describe('failures and privacy', () => {
  it('reports a delivery failure without its details', async () => {
    const send = async () => { throw Object.assign(new Error('owner@example.com rejected'), { code: 'E_DELIVERY_FAILED' }); };
    const res = await post(valid, { environment: env({ CONTACT_EMAIL: { send } }) });
    assert.equal(res.status, 502);
    assert.ok(!res.text.includes('owner@'));
    assert.ok(logs.some(l => l.includes('E_DELIVERY_FAILED')));
  });

  it('keeps messages, addresses, tokens and the secret out of logs and replies', async () => {
    const replies = [await post()];
    verdict = { success: false };
    replies.push(await post());
    const seen = [...logs, ...replies.map(r => r.text)].join('\n');
    for (const private_ of [SECRET, 'token-1', 'asha@example.com', 'owner@example.com', 'Hello', '203.0.113.7']) {
      assert.ok(!seen.includes(private_), `${private_} appeared`);
    }
  });
});
