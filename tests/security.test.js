// The firewall, the encryption of audit entries and the Cloudflare Access check: `npm test`.
import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import { accessAllowed } from '../worker/access.js';
import { blocked } from '../worker/firewall.js';
import { decrypt, encrypt } from '../worker/secure.js';

const ask = (path, method = 'GET') => blocked(new Request(`https://krinakhunt.in${path}`, { method }));

describe('firewall', () => {
  it('lets the site through', () => {
    for (const path of ['/', '/admin', '/projects/luxeva', '/.well-known/security.txt', '/sitemap.xml', '/rss.xml', '/_next/image?url=%2Fgirl.png&w=640&q=75', '/_next/static/chunks/a.b.js']) assert.equal(ask(path), 0, path);
  });
  it('turns scanners away', () => {
    for (const path of ['/.env', '/.git/config', '/%2eenv', '/wp-login.php', '/wp-admin/', '/phpmyadmin', '/x/backup.sql']) assert.equal(ask(path), 404, path);
    assert.equal(ask('/', 'DELETE'), 405);
  });
  it('stops the image resizer fetching other addresses', () => {
    for (const url of ['https://evil.example/a.png', 'http://169.254.169.254/latest', '//evil.example/a.png', '/\\evil.example', 'file:///etc/passwd', '']) {
      assert.equal(ask(`/_next/image?url=${encodeURIComponent(url)}&w=640&q=75`), 400, url);
    }
  });
});

describe('encryption', () => {
  it('reads back only with the same key, and only if unchanged', async () => {
    const sealed = await encrypt('key-one', { who: '203.0.113.7' });
    assert.ok(!sealed.includes('203.0.113.7'));
    assert.notEqual(sealed, await encrypt('key-one', { who: '203.0.113.7' }));
    assert.deepEqual(await decrypt('key-one', sealed), { who: '203.0.113.7' });
    assert.equal(await decrypt('key-two', sealed), null);
    const last = sealed.at(-6) === 'A' ? 'B' : 'A';
    assert.equal(await decrypt('key-one', sealed.slice(0, -6) + last + sealed.slice(-5)), null);
  });
});

describe('Cloudflare Access', () => {
  const env = { ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud-1' };
  const url64 = value => Buffer.from(value).toString('base64url');
  const rsa = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  let keys, strangers;

  async function token(claims = {}, pair = keys, head = { alg: 'RS256', kid: 'k1' }) {
    const now = Math.floor(Date.now() / 1000);
    const data = `${url64(JSON.stringify(head))}.${url64(JSON.stringify({ iss: 'https://team.cloudflareaccess.com', aud: ['aud-1'], exp: now + 60, ...claims }))}`;
    return `${data}.${url64(await crypto.subtle.sign(rsa.name, pair.privateKey, Buffer.from(data)))}`;
  }
  const allowed = (jwt, environment = env) => accessAllowed(new Request('https://krinakhunt.in/admin', { headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} }), environment);

  before(async () => {
    keys = await crypto.subtle.generateKey(rsa, true, ['sign', 'verify']);
    strangers = await crypto.subtle.generateKey(rsa, true, ['sign', 'verify']);
    const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
    mock.method(globalThis, 'fetch', async () => Response.json({ keys: [jwk] }));
  });
  after(() => mock.restoreAll());

  it('is off until configured, and closed when half configured', async () => {
    assert.equal(await allowed(null, {}), true);
    assert.equal(await allowed(null, { ACCESS_AUD: 'aud-1' }), false);
    assert.equal(await allowed(await token(), { ACCESS_TEAM_DOMAIN: 'evil.example', ACCESS_AUD: 'aud-1' }), false);
  });
  it('accepts a good token', async () => assert.equal(await allowed(await token()), true));
  it('refuses the rest', async () => {
    const past = Math.floor(Date.now() / 1000) - 10;
    for (const jwt of [null, 'a.b.c', await token({ exp: past }), await token({ aud: ['other'] }), await token({ iss: 'https://other.cloudflareaccess.com' }), await token({}, strangers), await token({}, keys, { alg: 'none', kid: 'k1' })]) {
      assert.equal(await allowed(jwt), false);
    }
  });
});
