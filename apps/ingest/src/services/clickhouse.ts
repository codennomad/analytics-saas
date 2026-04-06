export interface ClickHouseEvent {
  organization_id: string;
  project_id: string;
  event_id: string;
  event_type: string;
  anonymous_id: string;
  user_id?: string;
  session_id?: string;
  properties: string; // JSON string
  country_code: string;
  city: string;
  browser: string;
  browser_version: string;
  os: string;
  device_type: string;
  referrer: string;
  url: string;
  received_at: string; // ISO 8601
  event_at: string; // ISO 8601
}

export class ClickHouseClient {
  constructor(private readonly baseUrl: string) {}

  async insert(table: string, events: ClickHouseEvent[]): Promise<void> {
    if (events.length === 0) return;

    // ClickHouse HTTP API — INSERT via JSONEachRow format
    const rows = events.map(e => JSON.stringify(e)).join('\n');

    const res = await fetch(`${this.baseUrl}/?query=INSERT INTO ${table} FORMAT JSONEachRow`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
      body: rows,
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`ClickHouse INSERT failed: ${body}`);
    }
  }

  async query<T = Record<string, unknown>>(sql: string): Promise<T[]> {
    const res = await fetch(`${this.baseUrl}/?default_format=JSONEachRow`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
      body: sql,
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`ClickHouse query failed: ${body}`);
    }

    const text = await res.text();
    if (!text.trim()) return [];

    return text
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line) as T);
  }

  async count(projectId: string): Promise<number> {
    const result = await this.query<{ c: string }>(
      `SELECT count() AS c FROM events WHERE project_id = '${projectId}' SETTINGS final = 1`,
    );
    return Number(result[0]?.c ?? 0);
  }
}
