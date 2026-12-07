import { describe, expect, it } from 'vitest';
import { assertPublicUrl, isPrivateIp } from './ssrf.js';

describe('isPrivateIp', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:a9fe:a9fe', 'ff02::1', '2001:db8::1'])('blocks %s', (ip) => expect(isPrivateIp(ip)).toBe(true));
  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])('allows %s', (ip) => expect(isPrivateIp(ip)).toBe(false));
});
describe('assertPublicUrl', () => {
  const pub = async () => [{ address: '93.184.216.34', family: 4 }];
  it('rejects non-http schemes', async () => { await expect(assertPublicUrl('file:///etc/passwd', pub)).rejects.toThrow(); await expect(assertPublicUrl('ftp://x.com', pub)).rejects.toThrow(); });
  it('rejects localhost and literal private IPs', async () => {
    await expect(assertPublicUrl('http://localhost/', pub)).rejects.toThrow();
    await expect(assertPublicUrl('http://127.0.0.1/', pub)).rejects.toThrow();
    await expect(assertPublicUrl('http://[::1]/', pub)).rejects.toThrow();
    await expect(assertPublicUrl('http://169.254.169.254/latest/meta-data', pub)).rejects.toThrow();
    await expect(assertPublicUrl('http://2130706433/', pub)).rejects.toThrow();
  });
  it('rejects hosts that resolve to private addresses (any record)', async () => {
    await expect(assertPublicUrl('http://evil.example/', async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }])).rejects.toThrow();
  });
  it('rejects odd ports and credentials', async () => {
    await expect(assertPublicUrl('http://example.com:22/', pub)).rejects.toThrow();
    await expect(assertPublicUrl('http://user:pw@example.com/', pub)).rejects.toThrow();
  });
  it('accepts public hosts and returns the pinned IP', async () => {
    const t = await assertPublicUrl('https://example.com/path', pub);
    expect(t.address).toBe('93.184.216.34');
  });
});
