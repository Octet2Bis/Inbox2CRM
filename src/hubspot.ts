// Writes plans to HubSpot without duplicates. Companies, contacts and deals
// are looked up before they are created (domain, email or name at the
// company, engine key on deals); a local write log remembers what each event
// already wrote, so the same event can be sent twice without a second write.

import type { Config } from './config.ts';
import type { Properties, WritePlan } from './crm.ts';
import type { StageKey } from './route.ts';

export type ObjectType = 'companies' | 'contacts' | 'deals' | 'tasks' | 'notes' | 'emails';

export interface HubSpotRecord {
  id: string;
  properties: Record<string, string | null>;
}

/** The few CRM calls the writer needs; HttpHubSpot below, an in-memory fake in the tests. */
export interface HubSpotApi {
  /** Records whose properties equal all the given values. */
  search(type: ObjectType, equals: Properties, properties: string[]): Promise<HubSpotRecord[]>;
  /** Records by id; ids that no longer exist (deleted by hand) are left out. */
  read(type: ObjectType, ids: string[], properties: string[]): Promise<HubSpotRecord[]>;
  create(type: ObjectType, properties: Properties, associations: Array<{ type: ObjectType; id: string }>): Promise<HubSpotRecord>;
  update(type: ObjectType, id: string, properties: Properties): Promise<HubSpotRecord>;
  /** Default (unlabelled) association between two existing records. */
  associate(fromType: ObjectType, fromId: string, toType: ObjectType, toId: string): Promise<void>;
}

/** HubSpot-defined association types used when a record is created with its links. */
export const ASSOCIATION_TYPE_IDS: Record<string, number> = {
  'contacts>companies': 279,
  'deals>contacts': 3,
  'deals>companies': 341,
  'tasks>contacts': 204,
  'tasks>companies': 192,
  'tasks>deals': 216,
  'notes>contacts': 202,
  'notes>companies': 190,
  'notes>deals': 214,
  'emails>contacts': 198,
  'emails>companies': 186,
  'emails>deals': 210,
};

export interface WriteLog {
  /** Events fully written. */
  events: Record<string, true>;
  /** Activity created for an event, kept even if a later call failed. */
  activities: Record<string, string>;
  /** company:<key>, contact:<key>, deal:<key> -> HubSpot id. */
  objects: Record<string, string>;
  /** Open task per thread (deal, or contact when there is no deal), with the due time and queue last written. */
  tasks: Record<string, { id: string; dueAt: string; priority: string; queue: string }>;
  /** Associations already made: "deals:1>contacts:2". */
  associations: Record<string, true>;
}

export const emptyLog = (): WriteLog => ({ events: {}, activities: {}, objects: {}, tasks: {}, associations: {} });

export interface WriteReport {
  written: string[];
  skipped: string[];
  /** Exception queue: events that could not be written, with the error, for a retry or a human. */
  exceptions: Array<{ event_id: string; error: string }>;
}

const OPEN_ORDER: Partial<Record<StageKey, number>> = { new: 0, in_conversation: 1, interview: 2, offer: 3, won: 4 };

/**
 * The stage to set, given the current one: a deal never moves backwards, a
 * won deal is never touched, and new activity can reopen a lost one.
 */
export function nextStage(current: StageKey | null, proposed: StageKey | null): StageKey | null {
  if (!proposed || current === proposed) return null;
  if (current === null) return proposed;
  if (current === 'won') return null;
  const closed = current === 'lost' || current === 'no_response';
  if (proposed === 'lost' || proposed === 'no_response') return closed || (OPEN_ORDER[current] ?? 0) >= 3 ? null : proposed;
  if (closed) return proposed;
  return (OPEN_ORDER[proposed] ?? 0) > (OPEN_ORDER[current] ?? 0) ? proposed : null;
}

export class HubSpotWriter {
  private readonly api: HubSpotApi;
  private readonly config: Config;
  readonly log: WriteLog;

  constructor(api: HubSpotApi, config: Config, log: WriteLog = emptyLog()) {
    this.api = api;
    this.config = config;
    this.log = log;
  }

  async writeAll(plans: WritePlan[]): Promise<WriteReport> {
    const report: WriteReport = { written: [], skipped: [], exceptions: [] };
    for (const plan of plans) {
      try {
        const done = await this.write(plan);
        (done ? report.written : report.skipped).push(plan.eventId);
      } catch (error) {
        report.exceptions.push({ event_id: plan.eventId, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return report;
  }

  /** Writes one plan; false when this event was already written. */
  async write(plan: WritePlan): Promise<boolean> {
    if (this.log.events[plan.eventId]) return false;
    const companyId = plan.company ? await this.company(plan.company) : null;
    const contactId = plan.contact ? await this.contact(plan.contact, companyId) : null;
    const dealId = plan.deal ? await this.deal(plan.deal, companyId, contactId) : null;
    const links = [
      ...(contactId ? [{ type: 'contacts' as const, id: contactId }] : []),
      ...(companyId ? [{ type: 'companies' as const, id: companyId }] : []),
      ...(dealId ? [{ type: 'deals' as const, id: dealId }] : []),
    ];
    if (!this.log.activities[plan.eventId]) {
      this.log.activities[plan.eventId] = (await this.api.create(plan.activity.type, plan.activity.properties, links)).id;
    }
    if (plan.task) await this.task(plan.task, links);
    this.log.events[plan.eventId] = true;
    return true;
  }

  private async company(c: NonNullable<WritePlan['company']>): Promise<string> {
    const key = `company:${c.key}`;
    if (this.log.objects[key]) return this.log.objects[key];
    const by: Properties = c.properties.domain ? { domain: c.properties.domain } : { name: c.properties.name };
    const found = (await this.api.search('companies', by, ['name', 'domain']))[0];
    const id = found?.id ?? (await this.api.create('companies', c.properties, [])).id;
    this.log.objects[key] = id;
    return id;
  }

  private async contact(c: NonNullable<WritePlan['contact']>, companyId: string | null): Promise<string> {
    const key = `contact:${c.key}`;
    let id = this.log.objects[key];
    if (!id && c.email) id = (await this.api.search('contacts', { email: c.email }, ['email']))[0]?.id;
    if (!id && c.lastname) {
      const byName: Properties = { firstname: c.firstname, lastname: c.lastname, ...(companyId ? { associatedcompanyid: companyId } : {}) };
      id = (await this.api.search('contacts', byName, ['email']))[0]?.id;
    }
    if (!id) {
      id = (await this.api.create('contacts', c.properties, companyId ? [{ type: 'companies', id: companyId }] : [])).id;
      if (companyId) this.log.associations[`contacts:${id}>companies:${companyId}`] = true;
    } else {
      // "active" is only written when a contact is created: a stop set by hand in the CRM stays.
      const { ilr_sequence_status, ...rest } = c.properties;
      await this.api.update('contacts', id, ilr_sequence_status && ilr_sequence_status !== 'active' ? { ...rest, ilr_sequence_status } : rest);
      if (companyId) await this.link('contacts', id, 'companies', companyId);
    }
    this.log.objects[key] = id;
    return id;
  }

  private async deal(d: NonNullable<WritePlan['deal']>, companyId: string | null, contactId: string | null): Promise<string> {
    const key = `deal:${d.key}`;
    const stageIds = this.config.crm.stages;
    const stageKey = (id: string | null | undefined) => (Object.entries(stageIds).find(([, v]) => v === id)?.[0] as StageKey | undefined) ?? null;
    // Always read the deal back: the operator may have moved it by hand.
    const found = (await this.api.search('deals', { ilr_engine_key: d.key }, ['dealstage']))[0];
    let id = found?.id ?? this.log.objects[key];
    if (!id) {
      const stage = d.stage ?? 'new';
      const links = [...(companyId ? [{ type: 'companies' as const, id: companyId }] : []), ...(contactId ? [{ type: 'contacts' as const, id: contactId }] : [])];
      id = (await this.api.create('deals', { ...d.properties, dealstage: stageIds[stage] }, links)).id;
      for (const link of links) this.log.associations[`deals:${id}>${link.type}:${link.id}`] = true;
    } else {
      const next = nextStage(stageKey(found?.properties.dealstage), d.stage);
      await this.api.update('deals', id, next ? { ...d.properties, dealstage: stageIds[next] } : d.properties);
      if (companyId) await this.link('deals', id, 'companies', companyId);
      if (contactId) await this.link('deals', id, 'contacts', contactId);
    }
    this.log.objects[key] = id;
    return id;
  }

  private async task(t: NonNullable<WritePlan['task']>, links: Array<{ type: ObjectType; id: string }>): Promise<void> {
    const open = this.log.tasks[t.thread];
    // The task as the CRM holds it now: the operator may have completed or deleted it.
    const current = open ? (await this.api.read('tasks', [open.id], ['hs_task_status']))[0] : undefined;
    if (t.action === 'complete') {
      if (open && current && current.properties.hs_task_status !== 'COMPLETED') await this.api.update('tasks', open.id, t.properties);
      delete this.log.tasks[t.thread];
      return;
    }
    const written = { dueAt: t.dueAt, priority: t.properties.hs_task_priority, queue: t.queue };
    if (!open || !current) {
      const id = (await this.api.create('tasks', t.properties, links)).id;
      this.log.tasks[t.thread] = { id, ...written };
      return;
    }
    const waiting = current.properties.hs_task_status !== 'COMPLETED';
    if (waiting && open.queue === t.queue && t.queue !== 'follow_up') {
      // Another message while the first one still waits for an answer: the
      // deadline of the first one stands, and so do the status and priority
      // the operator may have set. Only the title and the notes change.
      const { hs_task_subject, hs_task_body } = t.properties;
      await this.api.update('tasks', open.id, { hs_task_subject, hs_task_body });
    } else {
      // A new next action (or a task the operator had completed, opened again).
      await this.api.update('tasks', open.id, t.properties);
      this.log.tasks[t.thread] = { id: open.id, ...written };
    }
    for (const link of links) await this.link('tasks', open.id, link.type, link.id);
  }

  private async link(fromType: ObjectType, fromId: string, toType: ObjectType, toId: string): Promise<void> {
    const key = `${fromType}:${fromId}>${toType}:${toId}`;
    if (this.log.associations[key]) return;
    await this.api.associate(fromType, fromId, toType, toId);
    this.log.associations[key] = true;
  }
}

/** HubSpot over HTTPS, with a service key sent as a Bearer token. */
export class HttpHubSpot implements HubSpotApi {
  private readonly token: string;
  private readonly base: string;

  constructor(token: string, base = 'https://api.hubapi.com') {
    this.token = token;
    this.base = base;
  }

  /** One API call; waits and retries when HubSpot answers 429. `missing` is returned on 404 when given. */
  private async call<T>(method: string, path: string, body?: unknown, missing?: T): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${this.base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.status === 429 && attempt < 3) {
        const wait = Number(response.headers.get('retry-after'));
        await new Promise((resolve) => setTimeout(resolve, (Number.isFinite(wait) && wait > 0 ? wait : 1) * 1000));
        continue;
      }
      if (response.status === 404 && missing !== undefined) return missing;
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${(await response.text()).slice(0, 300)}`);
      return (response.status === 204 ? undefined : await response.json()) as T;
    }
  }

  async search(type: ObjectType, equals: Properties, properties: string[]): Promise<HubSpotRecord[]> {
    const filters = Object.entries(equals).map(([propertyName, value]) => ({ propertyName, operator: 'EQ', value }));
    const result = await this.call<{ results: HubSpotRecord[] }>('POST', `/crm/v3/objects/${type}/search`, { filterGroups: [{ filters }], properties, limit: 10 });
    return result.results;
  }

  async read(type: ObjectType, ids: string[], properties: string[]): Promise<HubSpotRecord[]> {
    const records: HubSpotRecord[] = [];
    // Batch reads take up to 100 ids; unknown ids come back as errors beside the results.
    for (let i = 0; i < ids.length; i += 100) {
      const inputs = ids.slice(i, i + 100).map((id) => ({ id }));
      const result = await this.call<{ results: HubSpotRecord[] }>('POST', `/crm/v3/objects/${type}/batch/read`, { properties, inputs }, { results: [] });
      records.push(...result.results);
    }
    return records;
  }

  create(type: ObjectType, properties: Properties, associations: Array<{ type: ObjectType; id: string }>): Promise<HubSpotRecord> {
    return this.call('POST', `/crm/v3/objects/${type}`, {
      properties,
      associations: associations.map((a) => ({
        to: { id: a.id },
        types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: ASSOCIATION_TYPE_IDS[`${type}>${a.type}`] }],
      })),
    });
  }

  update(type: ObjectType, id: string, properties: Properties): Promise<HubSpotRecord> {
    return this.call('PATCH', `/crm/v3/objects/${type}/${id}`, { properties });
  }

  async associate(fromType: ObjectType, fromId: string, toType: ObjectType, toId: string): Promise<void> {
    await this.call('PUT', `/crm/v4/objects/${fromType}/${fromId}/associations/default/${toType}/${toId}`);
  }
}
