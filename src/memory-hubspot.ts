// In-memory stand-in for the HubSpot API, used by the tests and the offline
// alert preview. It keeps records and links, counts calls, and can be told to
// fail a given call.

import type { Properties } from './crm.ts';
import type { HubSpotApi, HubSpotRecord, ObjectType } from './hubspot.ts';

const linkKey = (aType: string, aId: string, bType: string, bId: string) => `${aType}:${aId}>${bType}:${bId}`;

export class MemoryHubSpot implements HubSpotApi {
  readonly calls = { search: 0, read: 0, create: 0, update: 0, associate: 0 };
  /** Return true to make a call fail, e.g. (call, type) => call === 'create' && type === 'deals'. */
  failOn: ((call: string, type: ObjectType) => boolean) | null = null;
  private readonly tables = new Map<ObjectType, Map<string, Properties>>();
  private readonly links = new Set<string>();
  private nextId = 1;

  private table(type: ObjectType): Map<string, Properties> {
    let t = this.tables.get(type);
    if (!t) this.tables.set(type, (t = new Map()));
    return t;
  }

  private check(call: string, type: ObjectType): void {
    if (this.failOn?.(call, type)) throw new Error(`simulated failure: ${call} ${type}`);
  }

  linked(aType: ObjectType, aId: string, bType: ObjectType, bId: string): boolean {
    return this.links.has(linkKey(aType, aId, bType, bId)) || this.links.has(linkKey(bType, bId, aType, aId));
  }

  all(type: ObjectType): HubSpotRecord[] {
    return [...this.table(type)].map(([id, properties]) => ({ id, properties: { ...properties } }));
  }

  async search(type: ObjectType, equals: Properties, _properties: string[]): Promise<HubSpotRecord[]> {
    this.calls.search++;
    this.check('search', type);
    return this.all(type).filter((r) =>
      Object.entries(equals).every(([k, v]) =>
        k === 'associatedcompanyid' ? this.linked(type, r.id, 'companies', v) : (r.properties[k] ?? '').toLowerCase() === v.toLowerCase(),
      ),
    );
  }

  async read(type: ObjectType, ids: string[], _properties: string[]): Promise<HubSpotRecord[]> {
    this.calls.read++;
    this.check('read', type);
    const table = this.table(type);
    return ids.filter((id) => table.has(id)).map((id) => ({ id, properties: { ...table.get(id) } }));
  }

  async create(type: ObjectType, properties: Properties, associations: Array<{ type: ObjectType; id: string }>): Promise<HubSpotRecord> {
    this.calls.create++;
    this.check('create', type);
    const id = String(this.nextId++);
    this.table(type).set(id, { ...properties });
    for (const a of associations) this.links.add(linkKey(type, id, a.type, a.id));
    return { id, properties: { ...properties } };
  }

  async update(type: ObjectType, id: string, properties: Properties): Promise<HubSpotRecord> {
    this.calls.update++;
    this.check('update', type);
    const current = this.table(type).get(id);
    if (!current) throw new Error(`no ${type} ${id}`);
    Object.assign(current, properties);
    return { id, properties: { ...current } };
  }

  async associate(fromType: ObjectType, fromId: string, toType: ObjectType, toId: string): Promise<void> {
    this.calls.associate++;
    this.check('associate', fromType);
    this.links.add(linkKey(fromType, fromId, toType, toId));
  }

  /** A record deleted by hand in the CRM. */
  remove(type: ObjectType, id: string): void {
    this.table(type).delete(id);
  }
}
