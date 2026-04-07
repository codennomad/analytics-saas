// ────────────────────────────────────────────────────────────────
// ClickHouse HTTP client (minimal — engine only)
// ────────────────────────────────────────────────────────────────

/**
 * Converts a JavaScript Date to ClickHouse DateTime format.
 * ClickHouse JSONEachRow does NOT accept ISO 8601 ('T'/'Z').
 * Must use: 'YYYY-MM-DD HH:MM:SS'
 */
export function toChDateTime(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

/**
 * Converts a ClickHouse datetime string ('YYYY-MM-DD HH:MM:SS') back to a UTC Date.
 */
export function fromChDateTime(chStr: string): Date {
  // Replace space with T and append Z to create a valid UTC ISO string
  return new Date(chStr.replace(' ', 'T') + 'Z');
}

export async function chQuery<T = Record<string, unknown>>(
  baseUrl: string,
  sql: string,
): Promise<T[]> {
  const res = await fetch(`${baseUrl}/?default_format=JSONEachRow`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
    body: sql,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`ClickHouse query failed [${res.status}]: ${body}`);
  }

  const text = await res.text();
  if (!text.trim()) return [];

  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line: string) => JSON.parse(line) as T);
}
