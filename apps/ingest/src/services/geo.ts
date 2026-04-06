import geoip from 'geoip-lite';

export interface GeoData {
  countryCode: string;
  city: string;
}

const UNKNOWN: GeoData = { countryCode: '', city: '' };

// RFC 5737 / private ranges that don't have geo data
const PRIVATE_IP_RE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd)/i;

/**
 * Resolves an IPv4/IPv6 address to country code and city.
 * Falls back to empty strings for private/unknown IPs (no external calls).
 */
export function resolveGeo(ip: string): GeoData {
  if (!ip || PRIVATE_IP_RE.test(ip)) return UNKNOWN;

  // Handle IPv4-mapped IPv6 addresses (e.g., "::ffff:8.8.8.8")
  const normalized = ip.replace(/^::ffff:/, '');

  const lookup = geoip.lookup(normalized);
  if (!lookup) return UNKNOWN;

  return {
    countryCode: lookup.country ?? '',
    city: lookup.city ?? '',
  };
}
