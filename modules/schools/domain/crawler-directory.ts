import { DIRECTORY_CAMPUS_FIELDS } from './directory-structure.ts';

function invalid(): never { throw new TypeError('Invalid directory sync input'); }
function object(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !allowed.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
function fields(value: unknown, allowed: readonly string[]) {
  const result: Record<string, string> = {};
  for (const [key, v] of Object.entries(object(value, allowed))) {
    if (v === null) continue;
    if (typeof v !== 'string' || v.length > 4096 || v.includes('\0')) return invalid();
    if (v.trim()) result[key] = v.trim();
  }
  return result;
}
export function parseCrawlerDirectory(input: unknown) {
  const body = object(input, ['crawl_id','checked_at','schools']);
  if (typeof body.crawl_id !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(body.crawl_id) ||
      typeof body.checked_at !== 'string' || !/(?:Z|[+-]\d\d:\d\d)$/.test(body.checked_at) ||
      !Number.isFinite(Date.parse(body.checked_at)) || !Array.isArray(body.schools) ||
      !body.schools.length || body.schools.length > 100) return invalid();
  const schools = body.schools.map(item => {
    const row = object(item, ['edb_number','source_url','fields','campuses']);
    if (typeof row.edb_number !== 'string' || !/^\d{6}$/.test(row.edb_number) ||
        typeof row.source_url !== 'string' || !/^https?:\/\//.test(row.source_url) ||
        !Array.isArray(row.campuses) || !row.campuses.length) return invalid();
    const campuses = row.campuses.map(item => {
      const campus = object(item, ['source_school_key','fields']);
      const key = campus.source_school_key;
      if (typeof key !== 'string' || !/^\d{12}$/.test(key) || !key.startsWith(String(row.edb_number))) return invalid();
      return {source_school_key:key,...fields(campus.fields,DIRECTORY_CAMPUS_FIELDS.filter(k => k !== 'source_school_key'))};
    });
    if (new Set(campuses.map(c => c.source_school_key)).size !== campuses.length) return invalid();
    return {edb_number:row.edb_number,source_url:row.source_url,campuses,
      fields:fields(row.fields,['school_name_en','school_name_zh','school_level','student_gender'])};
  });
  if (new Set(schools.map(s => s.edb_number)).size !== schools.length) return invalid();
  return {crawl_id:body.crawl_id,checked_at:body.checked_at,schools};
}
