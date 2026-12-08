/**
 * Parsers that turn the legacy free-text trip fields into the structured fields added in T-1.06.
 * Each parser returns null when the text does not parse cleanly, so the caller can leave the
 * structured field empty for an editor instead of storing a half-right conversion.
 */

export type ItineraryDay = {
  day: string;
  title: string;
  description: string | null;
  altitude: string | null;
  walking_hours: string | null;
  distance: string | null;
  meals: string | null;
  accommodation: string | null;
};

export type Season = 'spring' | 'summer-monsoon' | 'autumn' | 'winter';

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** "- item" / "* item" / "• item" lists. Null unless every non-empty line is a bullet. */
export function parseBulletList(text: string | null | undefined): string[] | null {
  if (!text?.trim()) return null;
  const all = lines(text);
  const items = all.map((l) => l.match(/^[-*•]\s+(.+)$/)?.[1]?.trim());
  if (items.some((i) => !i)) return null;
  return items as string[];
}

const HEADER = /^Day\s+(\d+(?:\s*[–-]\s*\d+)?)\s*[:.–-]\s*(.+)$/i;
const ALT_SUFFIX = /\s*\(([\d.,]+\s*(?:[–-]\s*[\d.,]+\s*)?m)\)\s*$/i;

/** "Day N: Title (1,234 m)" blocks with optional Walking/Distance/Meals|Overnight lines. */
export function parseItinerary(text: string | null | undefined): ItineraryDay[] | null {
  if (!text?.trim()) return null;
  const days: ItineraryDay[] = [];
  let current: (ItineraryDay & { body: string[] }) | null = null;
  const flush = () => {
    if (!current) return;
    const { body, ...day } = current;
    days.push({ ...day, description: body.join('\n') || null });
  };
  for (const line of lines(text)) {
    const head = line.match(HEADER);
    if (head) {
      flush();
      let title = head[2].trim();
      const alt = title.match(ALT_SUFFIX);
      if (alt) title = title.slice(0, alt.index).trim();
      current = {
        day: head[1].replace(/\s+/g, ''),
        title,
        description: null,
        altitude: alt ? alt[1].replace(/\s*m$/i, ' m') : null,
        walking_hours: null,
        distance: null,
        meals: null,
        accommodation: null,
        body: [],
      };
      continue;
    }
    if (!current) return null; // text before the first "Day" header
    const walking = line.match(/^Walking:\s*(.+)$/i);
    const distance = line.match(/^Distance:\s*(.+)$/i);
    const mealsLine = line.match(/^Meals:\s*([^|]+?)\s*(?:\|\s*Overnight:\s*(.+))?$/i);
    const overnight = line.match(/^Overnight:\s*(.+)$/i);
    if (walking) current.walking_hours = walking[1].trim();
    else if (distance) current.distance = distance[1].trim();
    else if (mealsLine) {
      current.meals = mealsLine[1].trim();
      if (mealsLine[2]) current.accommodation = mealsLine[2].trim();
    } else if (overnight) current.accommodation = overnight[1].trim();
    else current.body.push(line);
  }
  flush();
  if (!days.length) return null;
  // Clean = days start at 1 and never go backwards.
  let expected = 1;
  for (const d of days) {
    const [from, to] = d.day.split(/[–-]/).map(Number);
    if (from !== expected || !d.title) return null;
    expected = (to || from) + 1;
  }
  return days;
}

/** Last day number covered by a parsed itinerary (handles "5-6" ranges). */
export function itineraryLength(days: ItineraryDay[]): number {
  const last = days[days.length - 1].day.split(/[–-]/).map(Number);
  return last[last.length - 1];
}

/** Highest "150m" / "1234m" / "1,234 m" figure in the text, within a plausible range. */
export function parseMaxAltitude(text: string | null | undefined): number | null {
  if (!text) return null;
  const values = [...text.matchAll(/(?<![\d,.])(\d{1,2},\d{3}|\d{2,4})\s*m\b/gi)]
    .map((m) => Number(m[1].replace(',', '')))
    .filter((n) => n >= 50 && n <= 8849);
  return values.length ? Math.max(...values) : null;
}

/** Comma-separated gear sentence (commas inside parentheses are kept) or a bullet list. */
export function parseGearList(text: string | null | undefined): string[] | null {
  if (!text?.trim()) return null;
  const bullets = parseBulletList(text);
  if (bullets) return bullets;
  if (lines(text).length > 1) return null;
  const items: string[] = [];
  let depth = 0;
  let buf = '';
  for (const ch of text.trim().replace(/\.$/, '')) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      items.push(buf.trim());
      buf = '';
    } else buf += ch;
  }
  items.push(buf.trim());
  const clean = items.filter(Boolean);
  if (clean.length < 3 || clean.some((i) => i.length > 120)) return null;
  return clean.map((i) => i.charAt(0).toUpperCase() + i.slice(1));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SEASON_OF: Season[] = [
  'winter', 'winter', 'spring', 'spring', 'spring', 'summer-monsoon',
  'summer-monsoon', 'summer-monsoon', 'autumn', 'autumn', 'autumn', 'winter',
];
const ORDER: Season[] = ['spring', 'summer-monsoon', 'autumn', 'winter'];
const MONTH_WORD = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const monthIndex = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase());

/**
 * Seasons from text such as "March–May, October–November" or "Year-round".
 * Only the leading clause is read (before any bracket or "avoid"), so notes like
 * "(avoid peak monsoon)" or "festival in summer is busy" do not add seasons.
 */
export function parseSeasons(text: string | null | undefined): Season[] | null {
  if (!text?.trim()) return null;
  if (/^\s*year[- ]round/i.test(text)) return [...ORDER];
  const lead = text.split(/[(;]|\bavoid\b/i)[0];
  const found = new Set<Season>();
  const range = new RegExp(`${MONTH_WORD}(?:\\s*[–-]\\s*${MONTH_WORD})?`, 'gi');
  for (const m of lead.matchAll(range)) {
    const from = monthIndex(m[1]);
    const to = m[2] ? monthIndex(m[2]) : from;
    for (let i = from; ; i = (i + 1) % 12) {
      found.add(SEASON_OF[i]);
      if (i === to) break;
    }
  }
  if (/\balso possible in winter\b/i.test(text)) found.add('winter');
  return found.size ? ORDER.filter((s) => found.has(s)) : null;
}

/** Service type from the trip's activity slug. */
export function serviceTypeFor(activitySlug: string | null | undefined): 'trekking' | 'tour' | 'peak-climbing' {
  if (activitySlug === 'peak-climbing') return 'peak-climbing';
  if (activitySlug === 'trekking' || !activitySlug) return 'trekking';
  return 'tour';
}
