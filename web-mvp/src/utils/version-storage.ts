// A corrupt saved-version list must not crash the editor or be silently
// replaced on the next save. Draft data itself is validated before use.
type SavedVersion = { name: string; data: Record<string, unknown>; createdAt: number };
const MAX_STORAGE_LENGTH = 4_000_000;
const MAX_VERSIONS = 250;
export function parseVersions(raw: string | null): SavedVersion[] {
  if (raw === null) return [];
  if (raw.length > MAX_STORAGE_LENGTH) throw new Error('Saved versions exceed supported storage size.');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > MAX_VERSIONS) throw new Error('Invalid saved version list.');
  return parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Invalid saved version entry.');
    const v = entry as Partial<SavedVersion>;
    if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 256 ||
        typeof v.createdAt !== 'number' || !Number.isSafeInteger(v.createdAt) || v.createdAt < 0 ||
        !v.data || typeof v.data !== 'object' || Array.isArray(v.data)) {
      throw new Error('Invalid saved version metadata.');
    }
    return { name: v.name, data: v.data, createdAt: v.createdAt };
  });
}
