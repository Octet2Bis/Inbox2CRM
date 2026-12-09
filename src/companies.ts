// Company reference data: lookup by domain, by name or alias, and in free text.

import type { CompanyReference } from './model.ts';
import { fold } from './text.ts';

const LEGAL_FORMS = /\b(sas|sarl|gmbh|b\.?v\.?|srl|s\.l\.|sp\. z o\.o\.|ltd|limited|inc)(?=\s|$)\.?/g;

/** "Juniper & Co" -> "juniper and co"; "Hartwell GmbH" -> "hartwell". */
export function normaliseName(name: string): string {
  return fold(name).replace(/&/g, ' and ').replace(LEGAL_FORMS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

export class CompanyDirectory {
  readonly refs: CompanyReference[];
  private readonly domains = new Map<string, CompanyReference>();
  private readonly names = new Map<string, CompanyReference>();
  private readonly longestFirst: Array<{ name: string; ref: CompanyReference }> = [];

  constructor(refs: CompanyReference[]) {
    this.refs = refs;
    for (const ref of refs) {
      for (const domain of ref.domains) this.domains.set(domain.toLowerCase(), ref);
      for (const label of [ref.name, ...ref.aliases]) {
        const name = normaliseName(label);
        if (name.length < 4 || this.names.has(name)) continue;
        this.names.set(name, ref);
        this.longestFirst.push({ name, ref });
      }
    }
    this.longestFirst.sort((a, b) => b.name.length - a.name.length);
  }

  byDomain(domain: string): CompanyReference | undefined {
    return this.domains.get(domain.toLowerCase());
  }

  byKey(key: string): CompanyReference | undefined {
    return this.refs.find((ref) => ref.key === key);
  }

  byName(name: string): CompanyReference | undefined {
    return this.names.get(normaliseName(name));
  }

  /** Companies named in a text, each once, in order of first mention. */
  namedIn(text: string): CompanyReference[] {
    const haystack = ` ${normaliseName(text)} `;
    const hits: Array<{ at: number; ref: CompanyReference }> = [];
    for (const { name, ref } of this.longestFirst) {
      const at = haystack.indexOf(` ${name} `);
      if (at >= 0 && !hits.some((h) => h.ref === ref)) hits.push({ at, ref });
    }
    return hits.sort((a, b) => a.at - b.at).map((h) => h.ref);
  }
}
