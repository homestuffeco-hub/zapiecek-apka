// Resources managed by the owner (0081): massage rooms, saunas and other places (jacuzzi…) — add, rename, reorder, hide, restore.
// Demo mode: an in-memory list with the same rules and messages as the database.
import { reloadAvailability } from './availability';
import { ApiError, call, getMode } from './backend';
import { demoSaunas, getCatalog, reloadCatalog, roomsOf, setDemoResources } from './catalog';
import { demoLinkedPackages, demoUnlinkPackages } from './rental';

export type ResourceKind = 'massage_room' | 'sauna' | 'other';
export type Resource = {
  id: string; kind: ResourceKind; name: string; capacity: number; bufferMin: number; active: boolean; sort: number; parentId: string | null;
  futureVisits: number; // booked visits that have not ended yet; rentals and cleaning do not count
  packages: string[]; // keys of the rental packages linked to this resource
};
export type ResourcesData = {
  venue: { id: string; name: string };
  zone: { id: string; name: string; capacity: number }; // capacity = the evening limit, edited in Panel → Godziny pracy sauny
  items: Resource[];
};
/** Data to save. `kind` only for a new resource; `active: true` restores a hidden one (hiding goes through archiveResource). */
export type ResourceInput = { id?: string; kind?: ResourceKind; name: string; capacity?: number | null; bufferMin?: number | null; active?: true };

export const KINDS: ResourceKind[] = ['massage_room', 'sauna', 'other'];
export const KIND_LABEL: Record<ResourceKind, string> = { massage_room: 'Gabinet masażu', sauna: 'Sauna', other: 'Inne (jacuzzi, balia…)' };

// A missing field keeps the stored / default value; an empty (null) or fractional one is a mistake.
const outside = (v: number | null | undefined, min: number, max: number) => v !== undefined && (v === null || !Number.isInteger(v) || v < min || v > max);
/** Text of a number field → value for resourceProblem: empty = null, "1,5" = 1.5, not a number = NaN (the last two are refused, never rounded). */
export const numberFromText = (t: string): number | null => (t.trim() === '' ? null : Number(t.trim().replace(',', '.')));
/** The first problem in the form, worded exactly as in the database (admin_save_resource), or null. */
export function resourceProblem(p: Pick<ResourceInput, 'name' | 'capacity' | 'bufferMin'>): string | null {
  const length = [...p.name.trim()].length;
  if (length < 2 || length > 40) return 'Nazwa: od 2 do 40 znaków.';
  if (outside(p.capacity, 1, 200)) return 'Pojemność: wpisz liczbę od 1 do 200.';
  if (outside(p.bufferMin, 0, 600)) return 'Czas sprzątania: od 0 do 600 minut.';
  return null;
}

// ---------- database ----------
type Raw = Record<string, unknown>;
const parseResource = (r: Raw): Resource => ({
  id: String(r.id), kind: r.kind as ResourceKind, name: String(r.name ?? ''), capacity: Number(r.capacity ?? 1), bufferMin: Number(r.bufferMin ?? 0),
  active: r.active !== false, sort: Number(r.sort ?? 0), parentId: r.parentId ? String(r.parentId) : null, futureVisits: Number(r.futureVisits ?? 0),
  packages: ((r.packages as unknown[] | null) ?? []).map(String),
});
export function parseResources(r: Raw | null | undefined): ResourcesData {
  const venue = (r?.venue ?? {}) as Raw, zone = (r?.zone ?? {}) as Raw;
  return {
    venue: { id: String(venue.id ?? ''), name: String(venue.name ?? '') },
    zone: { id: String(zone.id ?? ''), name: String(zone.name ?? ''), capacity: Number(zone.capacity ?? 0) },
    items: ((r?.items as Raw[] | null) ?? []).map(parseResource),
  };
}
// The change is already saved: a failed refresh (no network) must not look like a failed save.
const refresh = () => Promise.all([reloadCatalog(true).catch(() => {}), reloadAvailability().catch(() => {})]);

// ---------- demo ----------
const VENUE = { id: 'venue', name: 'Cały obiekt' };
const ZONE = { id: 'zone', name: 'Strefa saun', capacity: 23 };
let demo: Resource[] | null = null;
let demoSeq = 0;
const demoItems = (): Resource[] => (demo ??= [
  ...roomsOf(getCatalog()).map((r, i): Resource => ({ id: r.id, kind: 'massage_room', name: r.name, capacity: 1, bufferMin: r.bufferMin, active: true,
    sort: i + 1, parentId: VENUE.id, futureVisits: i === 0 ? 1 : 0, packages: [] })),
  ...demoSaunas.map((s, i): Resource => ({ id: s.id, kind: s.kind, name: s.name, capacity: s.capacity, bufferMin: 0, active: true,
    sort: i + 1, parentId: ZONE.id, futureVisits: 0, packages: [] })),
]);
const bySort = (a: Resource, b: Resource) => a.sort - b.sort || a.name.localeCompare(b.name, 'pl');
const demoData = (): ResourcesData => ({
  venue: { ...VENUE }, zone: { ...ZONE },
  items: KINDS.flatMap((k) => demoItems().filter((r) => r.kind === k).sort(bySort)).map((r) => ({ ...r, packages: demoLinkedPackages(r.id) })), // links live in the demo price list
});
function demoCommit(next: Resource[]): ResourcesData {
  demo = next;
  const active = next.filter((r) => r.active).sort(bySort);
  setDemoResources(
    active.filter((r) => r.kind === 'massage_room').map((r) => ({ id: r.id, name: r.name, bufferMin: r.bufferMin })),
    active.flatMap((r) => (r.kind === 'massage_room' ? [] : [{ id: r.id, name: r.name, kind: r.kind, capacity: r.capacity }])),
  );
  return demoData();
}
function demoFind(id: string): Resource {
  const r = demoItems().find((x) => x.id === id);
  if (!r) throw new ApiError('Nie ma takiego zasobu.');
  return r;
}
function demoUnique(name: string, id?: string) {
  if (demoItems().some((x) => x.active && x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('Taki zasób już jest.');
}
function demoSave(p: ResourceInput): ResourcesData {
  const old = p.id ? demoFind(p.id) : null;
  const kind = old && p.kind === undefined ? old.kind : p.kind;
  if (!kind || !KINDS.includes(kind)) throw new ApiError('Nieznany rodzaj zasobu.');
  if (old && kind !== old.kind) throw new ApiError('Rodzaju zasobu nie da się zmienić.');
  const problem = resourceProblem(p);
  if (problem) throw new ApiError(problem);
  const name = p.name.trim();
  demoUnique(name, old?.id);
  if (old) {
    return demoCommit(demoItems().map((r) => (r === old
      ? { ...r, name, capacity: p.capacity ?? r.capacity, bufferMin: p.bufferMin ?? r.bufferMin, active: p.active === true || r.active } : r)));
  }
  const sort = Math.max(0, ...demoItems().filter((r) => r.kind === kind).map((r) => r.sort)) + 1;
  return demoCommit([...demoItems(), { id: `res-${++demoSeq}`, kind, name, capacity: p.capacity ?? 1, bufferMin: p.bufferMin ?? 0, active: true, sort,
    parentId: kind === 'massage_room' ? VENUE.id : ZONE.id, futureVisits: 0, packages: [] }]);
}
function demoMove(id: string, dir: -1 | 1): ResourcesData {
  const r = demoFind(id);
  const same = demoItems().filter((x) => x.kind === r.kind).sort(bySort);
  const other = same[same.indexOf(r) + dir];
  if (!other) return demoData();
  return demoCommit(demoItems().map((x) => (x === r ? { ...x, sort: other.sort } : x === other ? { ...x, sort: r.sort } : x)));
}
function demoArchive(id: string, active: boolean): { data: ResourcesData; unlinkedPackages: string[] } {
  if (id === VENUE.id || id === ZONE.id) throw new ApiError('Tego zasobu nie da się ukryć.');
  const r = demoFind(id);
  if (active) {
    demoUnique(r.name, r.id);
    return { data: demoCommit(demoItems().map((x) => (x === r ? { ...x, active: true } : x))), unlinkedPackages: [] };
  }
  if (r.kind === 'massage_room' && r.active) {
    if (r.futureVisits > 0) throw new ApiError(`Na ten gabinet są jeszcze ${r.futureVisits} wizyt. Przenieś je albo odwołaj.`);
    if (!demoItems().some((x) => x.kind === 'massage_room' && x.active && x !== r)) throw new ApiError('Musi zostać przynajmniej jeden gabinet.');
  }
  const unlinkedPackages = demoUnlinkPackages(r.id);
  return { data: demoCommit(demoItems().map((x) => (x === r ? { ...x, active: false } : x))), unlinkedPackages };
}

// ---------- API ----------
export async function loadResources(): Promise<ResourcesData> {
  if (getMode() === 'demo') return demoData();
  return parseResources(await call<Raw>('admin_resources'));
}
export async function saveResource(p: ResourceInput): Promise<ResourcesData> {
  if (getMode() === 'demo') return demoSave(p);
  const r = await call<Raw>('admin_save_resource', { p: { ...p, name: p.name.trim() } });
  await refresh();
  return parseResources(r);
}
export async function moveResource(id: string, dir: -1 | 1): Promise<ResourcesData> {
  if (getMode() === 'demo') return demoMove(id, dir);
  const r = await call<Raw>('admin_move_resource', { p_id: id, p_dir: dir });
  await refresh();
  return parseResources(r);
}
/** active = false hides, true restores. unlinkedPackages: keys of the rental packages that lost their link to this resource. */
export async function archiveResource(id: string, active: boolean): Promise<{ data: ResourcesData; unlinkedPackages: string[] }> {
  if (getMode() === 'demo') return demoArchive(id, active);
  const r = await call<Raw>('admin_archive_resource', { p: { id, active } });
  await refresh();
  return { data: parseResources(r), unlinkedPackages: ((r?.unlinkedPackages as unknown[] | null) ?? []).map(String) };
}
