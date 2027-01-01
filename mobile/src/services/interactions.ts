import database from '../data/interactions.json';
import type { Medication, MedInput } from '../db/domain';

const names = new Map<string, string>();
export const pairs = database.rules.flatMap(({ partners, ...rule }) => {
  names.set(rule.drug.toLowerCase(), rule.drug);
  return partners.map((partner) => {
    names.set(partner.toLowerCase(), partner);
    return { ...rule, partner };
  });
});
for (const [alias, name] of Object.entries(database.aliases)) names.set(alias.toLowerCase(), name);
export const interactionNames = [...new Set(names.values())];

export function ingredient(name: string) {
  // Whole names only. Never guess an ingredient from a substring or split a combination.
  const key = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(?: ?\d+(?:\.\d+)? ?(?:mg|mcg|g))?(?: (?:tablets?|capsules?))?$/, '');
  return names.get(key);
}

export type Warning = (typeof pairs)[number];
export type Screening = { warnings: Warning[]; unmatched: number };

export function screen(names: string[], draft?: string): Screening {
  const existing = names.map(ingredient);
  const active = new Set(existing);
  const added = draft === undefined ? undefined : ingredient(draft);
  const unmatched = existing.filter((n) => !n).length + Number(draft !== undefined && !added);
  const warnings = pairs.filter(({ drug, partner }) =>
    draft === undefined
      ? active.has(drug) && active.has(partner)
      : (added === drug && active.has(partner)) || (added === partner && active.has(drug)),
  );
  return { warnings, unmatched };
}

export function checkDraft(draft: Pick<MedInput, 'id' | 'elder_id' | 'name'>, meds: Medication[]) {
  return screen(
    meds
      .filter((m) => m.is_active && m.elder_id === draft.elder_id && m.id !== draft.id)
      .map((m) => m.name),
    draft.name,
  );
}

export function citation({ drug }: Warning) {
  const source = database.sources[drug as keyof typeof database.sources];
  return {
    version: source.version,
    url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=' + source.id,
  };
}

export type SyncedCheck = { edition: string; pairs: [string, string][]; unmatched: number };
export function syncedScreen(data: SyncedCheck): Screening {
  // Only render locally known warnings and citations from the same edition.
  if (data.edition !== database.edition) throw Error('Interaction database changed');
  const warnings = data.pairs.map(([a, b]) => {
    const found = pairs.find((p) => p.drug === a && p.partner === b);
    if (!found) throw Error('Unknown interaction');
    return found;
  });
  return { warnings, unmatched: data.unmatched };
}
