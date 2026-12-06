export const UNDATED = 'Undated memories';

export function memoryPeriod(value) {
  const text = String(value || '').trim();
  const now = new Date().getUTCFullYear();
  const decade = text.match(/\b((?:19|20)\d0)s\b/i);
  const years = [...new Set(text.match(/\b(?:19|20)\d{2}\b/g) || [])];
  const range = text.match(/\b((?:19|20)\d{2})\s*(?:[-–—/]|\bto\b|\ba\b|\bthrough\b)\s*((?:19|20)\d{2})\b/i);
  if (range && years.length === 2 && Number(range[1]) <= Number(range[2]) && Number(range[2]) <= now) {
    return {label: range[1] + '–' + range[2], start: Number(range[1]), end: Number(range[2])};
  }
  if (decade && !years.length && Number(decade[1]) <= now) {
    return {label: decade[1] + 's', start: Number(decade[1]), end: Number(decade[1]) + 9};
  }
  if (years.length === 1 && Number(years[0]) <= now) {
    return {label: years[0], start: Number(years[0]), end: Number(years[0])};
  }
  return {label: UNDATED, start: Infinity, end: Infinity};
}

export function memoryYear(value) {
  return memoryPeriod(value).label;
}

export function compareMemoryDates(left, right) {
  const a = memoryPeriod(left), b = memoryPeriod(right);
  return a.start - b.start || a.end - b.end || 0;
}
