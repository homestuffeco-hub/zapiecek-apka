// Price rules (0077): reading and saving. A therapist changes their own rules, the owner Zapiecek's and (with `id`) anybody's.
// The database guards access and values; matching and counting live in src/price-rules.ts.
import { ApiError, call, getMode, refreshed } from './backend';
import { getCatalog, refreshCatalog, setDemoPriceRules, variantLabel } from './catalog';
import { parseRules, ruleProblem, sortRules, type PriceRule, type PriceRuleInput } from './price-rules';

/** 'zapiecek' = Zapiecek's rules (owner); otherwise a therapist: `id` only when the owner acts for them. */
export type RuleScope = { id?: string } | 'zapiecek';
/** `zapiecek`: Zapiecek's active rules, read-only context for the therapist screen (empty for the 'zapiecek' scope). */
export type PriceRulesView = { providerId: string | null; canEdit: boolean; rules: PriceRule[]; zapiecek: PriceRule[] };

const target = (scope: { id?: string }) => (scope.id ? { id: scope.id } : {});
// The rule is already saved when this runs: a failed catalog refresh must not look like a failed save (backend.ts → refreshed).
const refresh = () => refreshed(refreshCatalog());

export async function loadPriceRules(scope: RuleScope): Promise<PriceRulesView> {
  if (getMode() === 'demo') return demoView(scope);
  if (scope === 'zapiecek') {
    const r = await call<{ rules?: unknown } | null>('admin_price_rules');
    return { providerId: null, canEdit: true, rules: parseRules(r?.rules), zapiecek: [] };
  }
  const r = await call<{ providerId?: string; canEdit?: boolean; rules?: unknown; zapiecek?: unknown } | null>('therapist_price_rules', { p: target(scope) });
  return { providerId: r?.providerId ?? scope.id ?? null, canEdit: r?.canEdit === true, rules: parseRules(r?.rules), zapiecek: parseRules(r?.zapiecek) };
}

/** New rule or, with `rule.id`, a change of an existing one. Throws ApiError with a message ready to show. */
export async function savePriceRule(scope: RuleScope, rule: PriceRuleInput): Promise<{ rule: PriceRule; rules: PriceRule[] }> {
  const problem = ruleProblem(rule);
  if (problem) throw new ApiError(problem);
  // only the keys the database knows; it rejects any other
  const clean: PriceRuleInput = {
    ...(rule.id ? { id: rule.id } : {}), name: rule.name.trim(), kind: rule.kind, value: rule.value, serviceId: rule.serviceId, variantId: rule.variantId,
    weekdays: [...new Set(rule.weekdays)].sort((a, b) => a - b), startsOn: rule.startsOn, endsOn: rule.endsOn, hourFrom: rule.hourFrom, hourTo: rule.hourTo, active: rule.active,
  };
  if (getMode() === 'demo') return demoSave(scope, clean);
  const r = scope === 'zapiecek' ? await call<{ rule?: unknown; rules?: unknown } | null>('admin_save_price_rule', { p: { rule: clean } })
    : await call<{ rule?: unknown; rules?: unknown } | null>('therapist_save_price_rule', { p: { ...target(scope), rule: clean } });
  await refresh();
  const saved = parseRules([r?.rule])[0];
  if (!saved) throw new ApiError('Nie udało się odczytać zapisanej reguły. Otwórz ekran jeszcze raz.');
  return { rule: saved, rules: parseRules(r?.rules) };
}

/** Prices of visits already booked stay as they were. Returns the remaining rules of this scope. */
export async function deletePriceRule(scope: RuleScope, ruleId: string): Promise<PriceRule[]> {
  if (getMode() === 'demo') return demoDelete(scope, ruleId);
  const r = scope === 'zapiecek' ? await call<{ rules?: unknown } | null>('admin_delete_price_rule', { p: { ruleId } })
    : await call<{ rules?: unknown } | null>('therapist_delete_price_rule', { p: { ...target(scope), ruleId } });
  await refresh();
  return parseRules(r?.rules);
}

/** Names of the massage and length for describeRule. */
export function names(rule: Pick<PriceRule, 'serviceId' | 'variantId'>): { service?: string; variant?: string } {
  const services = getCatalog().services;
  const service = services.find((s) => (rule.serviceId ? s.id === rule.serviceId : !!rule.variantId && s.variants.some((v) => v.id === rule.variantId)));
  const variant = rule.variantId ? service?.variants.find((v) => v.id === rule.variantId) : undefined;
  return { ...(service ? { service: service.name } : {}), ...(variant ? { variant: variantLabel(variant) } : {}) };
}

// ---------- demo mode ----------
// The demo catalog itself is the store (inactive rules too), so Masaż shows a saved rule at once and it survives a reload with the rest.
const demoProvider = (scope: RuleScope): string | null => (scope === 'zapiecek' ? null : scope.id ?? getCatalog().therapists[0]?.id ?? null);
const demoRules = (providerId: string | null) => sortRules(getCatalog().priceRules.filter((r) => r.providerId === providerId));

function demoView(scope: RuleScope): PriceRulesView {
  const providerId = demoProvider(scope);
  if (scope === 'zapiecek') return { providerId: null, canEdit: true, rules: demoRules(null), zapiecek: [] };
  const canEdit = !!scope.id || getCatalog().therapists.find((t) => t.id === providerId)?.selfManage !== false;
  return { providerId, canEdit, rules: demoRules(providerId), zapiecek: demoRules(null).filter((r) => r.active) };
}

function demoSave(scope: RuleScope, input: PriceRuleInput): { rule: PriceRule; rules: PriceRule[] } {
  const providerId = demoProvider(scope), all = getCatalog().priceRules;
  const old = input.id ? all.find((r) => r.id === input.id && r.providerId === providerId) : undefined;
  if (input.id && !old) throw new ApiError('Nie ma takiej reguły.');
  const service = input.serviceId ? getCatalog().services.find((s) => s.id === input.serviceId) : undefined;
  if (input.serviceId && (!service || (service.providerId && providerId && service.providerId !== providerId))) throw new ApiError('Ten masaż nie należy do Ciebie ani do Zapiecka.');
  if (input.variantId && !service?.variants.some((v) => v.id === input.variantId && (!v.providerId || !providerId || v.providerId === providerId))) throw new ApiError('Ten czas nie pasuje do wybranego masażu.');
  const next = Math.max(0, ...all.map((r) => Number(/^r-(\d+)$/.exec(r.id)?.[1] ?? 0))) + 1;
  const rule: PriceRule = { ...input, id: old?.id ?? `r-${next}`, providerId, createdAt: old?.createdAt ?? new Date().toISOString() };
  setDemoPriceRules(old ? all.map((r) => (r.id === rule.id ? rule : r)) : [...all, rule]);
  return { rule, rules: demoRules(providerId) };
}

function demoDelete(scope: RuleScope, ruleId: string): PriceRule[] {
  const providerId = demoProvider(scope), all = getCatalog().priceRules;
  if (!all.some((r) => r.id === ruleId && r.providerId === providerId)) throw new ApiError('Nie ma takiej reguły.');
  setDemoPriceRules(all.filter((r) => r.id !== ruleId));
  return demoRules(providerId);
}
