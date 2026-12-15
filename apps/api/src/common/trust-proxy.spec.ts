import { describe, expect, it } from 'vitest';
import { MAX_TRUST_PROXY_HOPS, parseTrustProxy } from './trust-proxy';

describe('parseTrustProxy', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['   ', false],
    ['false', false],
    ['FALSE', false],
    ['0', false],
    ['true', true],
    ['TRUE', true],
    ['1', 1],
    ['2', 2],
    [' 3 ', 3],
    [String(MAX_TRUST_PROXY_HOPS), MAX_TRUST_PROXY_HOPS],
    ['127.0.0.1', '127.0.0.1'],
    ['10.0.0.1', '10.0.0.1'],
    ['::1', '::1'],
    ['fe80::1', 'fe80::1'],
    ['10.0.0.0/8', '10.0.0.0/8'],
    ['192.168.0.0/16', '192.168.0.0/16'],
    ['172.16.0.0/12', '172.16.0.0/12'],
    ['::1/128', '::1/128'],
    ['2001:db8::/32', '2001:db8::/32'],
  ])('accepts %j → %j', (value, expected) => {
    expect(parseTrustProxy(value as string | undefined)).toEqual(expected);
  });

  it.each([
    '-1',
    '1.5',
    '1e2',
    '+1',
    'yes',
    'on',
    'garbage',
    'localhost',
    'loopback',
    '*.example.com',
    '999.999.999.999',
    '256.0.0.1',
    '1.2.3',
    '01.2.3.4',
    '::g',
    '10.0.0.0/33',
    '10.0.0.0/-1',
    '10.0.0.0/0', // trust-everyone CIDR
    '0.0.0.0/0',
    '::/0',
    '127.0.0.1/',
    '/8',
    '10.0.0.0/8/16',
    '10.0.0.0/abc',
    String(MAX_TRUST_PROXY_HOPS + 1),
  ])('rejects malformed TRUST_PROXY %j', (value) => {
    expect(() => parseTrustProxy(value)).toThrow(/Invalid TRUST_PROXY/);
  });

  it('explains the accepted forms in the error', () => {
    expect(() => parseTrustProxy('garbage')).toThrow(/hop count.*one IP\/CIDR|IP\/CIDR/);
    expect(() => parseTrustProxy('garbage')).toThrow(/preferred/);
  });
});
