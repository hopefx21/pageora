import { isIP } from 'node:net';
import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env.js';
import { log } from './logger.js';

/*
 * The visitor address the rate limiters count. It is only ever used in memory as a limiter key:
 * never logged, stored or returned.
 *
 * CLIENT_IP_SOURCE=cloudflare reads CF-Connecting-IP, which Cloudflare sets on every request to a
 * public Render web service and overwrites if the visitor sent their own. Anywhere else the header
 * could be typed by anyone, so the default ("proxy") ignores it and uses Express's req.ip.
 */

let fallbacks = 0;

/** A single, plain IP address. Lists, ports, duplicates and blanks are refused. */
function singleIp(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string') return null; // missing, or repeated in a way Node keeps as a list
  const ip = value.trim();
  return isIP(ip) ? ip : null;
}

/** Raw address for the request, before IPv6 grouping. */
export function clientAddress(req: Request): string {
  if (env().CLIENT_IP_SOURCE === 'cloudflare') {
    const ip = singleIp(req.headers['cf-connecting-ip']);
    if (ip) return ip;
    fallbacks++;
    // Counts only, never the address: lets us notice if Cloudflare stops sending the header.
    if (fallbacks === 1 || fallbacks % 100 === 0) log.warn('client_ip.cloudflare_header_missing', { fallbacks });
  }
  return req.ip ?? '';
}

/** Rate-limit key: the address, with IPv6 grouped by /56 exactly as express-rate-limit does by default. */
export function clientIpKey(req: Request): string {
  return ipKeyGenerator(clientAddress(req));
}

/** For tests and monitoring: how often cloudflare mode had to fall back to req.ip. */
export function clientIpFallbacks(): number {
  return fallbacks;
}
