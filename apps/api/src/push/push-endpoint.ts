import { registerDecorator, ValidationArguments, ValidationOptions } from 'class-validator';

/**
 * Allowlist for browser Web Push endpoints.
 *
 * A push endpoint is attacker-controlled input that the reminders worker
 * later POSTs to (SSRF risk). Browsers only ever produce endpoints on the
 * major push services below, so anything else — HTTP URLs, private /
 * loopback / link-local addresses, cloud metadata addresses, or look-alike
 * hosts — is rejected at subscribe time AND again in the worker before
 * `webpush.sendNotification` is called (defense in depth for rows stored
 * before this hardening existed).
 */
const ALLOWLISTED_HOST_PATTERNS: readonly RegExp[] = [
  /(^|\.)push\.services\.mozilla\.com$/,
  /^fcm\.googleapis\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/,
] as const;

function parseIpv4(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet >= 0 && octet <= 255) ? octets : null;
}

/** True for loopback / private / link-local / CGNAT / documentation / reserved hosts. */
export function isPrivateOrReservedHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }

  const ipv4 = parseIpv4(host);
  if (ipv4) {
    const [a, b] = ipv4;
    return (
      a === 0 || // 0.0.0.0/8 "this host"
      a === 10 || // 10.0.0.0/8 private
      a === 127 || // loopback
      (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
      (a === 169 && b === 254) || // link-local (incl. 169.254.169.254 metadata)
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 private
      (a === 192 && b === 168) || // 192.168.0.0/16 private
      (a === 192 && b === 0) || // 192.0.0.0/24 IETF special registry
      (a === 198 && (b === 18 || b === 19)) || // benchmarking
      (a === 198 && b === 51) || // TEST-NET-2
      (a === 203 && b === 0) || // TEST-NET-3
      a >= 240 // reserved / broadcast
    );
  }

  if (host.includes(':')) {
    // IPv6 literal (URL.hostname strips the brackets).
    const normalized = host.startsWith('::ffff:') ? host.slice('::ffff:'.length) : host;
    const embeddedIpv4 = parseIpv4(normalized);
    if (embeddedIpv4) return isPrivateOrReservedHost(embeddedIpv4.join('.'));
    return (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') || // fe80::/10 link-local
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') || // fc00::/7 unique-local
      normalized.startsWith('ff') || // multicast
      normalized.startsWith('2001:db8:') // documentation
    );
  }

  return false;
}

export function isAllowlistedPushHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, '');
  return ALLOWLISTED_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

/**
 * True only for HTTPS endpoints on known browser push services.
 * Rejects HTTP, embedded credentials, non-443 ports, private/reserved
 * hosts, and every non-allowlisted host.
 */
export function isAllowedPushEndpoint(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  if (isPrivateOrReservedHost(url.hostname)) return false;
  return isAllowlistedPushHost(url.hostname);
}

/** class-validator decorator: @IsAllowedPushEndpoint() */
export function IsAllowedPushEndpoint(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isAllowedPushEndpoint',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isAllowedPushEndpoint(value);
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} must be an HTTPS browser push endpoint`;
        },
      },
    });
  };
}
