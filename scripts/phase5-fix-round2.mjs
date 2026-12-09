/**
 * Phase 5 round-2 content fixes — apply content-review-round2.md findings.
 * Usage: node scripts/phase5-fix-round2.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(__dir, 'seed', 'fixture.json');

const data = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const trips = data.collections['api::trip.trip'];
const blogs = data.collections['api::blog.blog'];
let fixes = 0;

function trip(slug) {
  const t = trips.find(t => t.slug === slug);
  if (!t) throw new Error(`Trip not found: ${slug}`);
  return t;
}
function blog(slug) {
  return blogs.find(b => b.slug === slug);
}
function fix(label, fn) {
  fn();
  fixes++;
  console.log(`  ✓ ${label}`);
}

// ─── V-01 (CRITICAL): UMT-14 transportation — wrong "no trekking" template ───
fix('V-01 UMT-14 transportation', () => {
  const t = trip('upper-mustang-trek');
  t.transportation = 'All road transfers named in the itinerary are by private vehicle (Pokhara to Jomsom by flight or road; return likewise). Trekking stages between Kagbeni and Lo Manthang are on foot, 5–7 hours a day on dry desert trails and passes. No commercial air stages are needed once inside the restricted zone.';
});

// ─── F-02 (CRITICAL): IPC-18 fitness_level truncated mid-sentence ────────────
fix('F-02 IPC-18 fitness_level truncated sentence', () => {
  const t = trip('island-peak-climbing');
  if (!t.fitness_level) return;
  if (t.fitness_level.includes('The long days and sustained') && !t.fitness_level.includes('effort at altitude')) {
    t.fitness_level = t.fitness_level + ' effort at altitude on the summit bid demand a fitness base well above standard trekking level. High-altitude experience above 5,000 m is strongly recommended before attempting Island Peak.';
  }
});

// ─── F-01 (MEDIUM): ETP-19 altitude figures 5535→5545 ──────────────────────
fix('F-01 ETP-19 altitude_safety / insurance_note 5535→5545', () => {
  const t = trip('everest-three-passes-trek');
  if (t.altitude_safety) t.altitude_safety = t.altitude_safety.replace(/5[,.]?535\s*m/g, '5,545 m');
  if (t.insurance_note)   t.insurance_note  = t.insurance_note.replace(/5[,.]?535\s*m/g, '5,545 m');
});

// ─── V-02/03/04 (MEDIUM): "Bhutan and Tibet packages…" in Nepal meals ────────
for (const slug of ['chitwan-jungle-safari', 'upper-mustang-trek', 'kathmandu-valley-cultural-tour']) {
  fix(`V-02/03/04 ${slug} meals — remove Bhutan/Tibet sentence`, () => {
    const t = trip(slug);
    if (t.meals) t.meals = t.meals.replace(/\s*Bhutan and Tibet packages include all meals as local guides manage the schedule\./g, '').trim();
  });
}
fix('V-02 CJS-3 meals — add correct Chitwan note', () => {
  const t = trip('chitwan-jungle-safari');
  if (!t.meals.includes('Full board')) {
    t.meals += ' Full board (all meals) is included at the jungle lodge for nights 1 and 2. Breakfast only on Day 3.';
  }
});

// ─── V-05 (MEDIUM): BCT-8 insurance_note — Nepal helicopter text ─────────────
fix('V-05 BCT-8 insurance_note', () => {
  const t = trip('bhutan-cultural-tour');
  if (t.insurance_note) {
    t.insurance_note = t.insurance_note.replace(
      /Helicopter rescue in Nepal costs USD 2,000[–-]5,000 and must be guaranteed by your insurer before the helicopter lifts off\./g,
      "Emergency helicopter evacuation in Bhutan is arranged through licensed tour operators and Bhutanese emergency services. Costs vary; ensure your policy covers medical evacuation and repatriation for the duration of the trip. Keep your insurer's emergency line number accessible throughout the tour."
    );
  }
});

// ─── V-06 (MEDIUM): TEB-8 insurance_note — Nepal helicopter text ─────────────
fix('V-06 TEB-8 insurance_note', () => {
  const teb8 = trips.find(t => t.trip_code === 'TEB-8');
  if (!teb8) { console.log('  ⚠  TEB-8 not found — skipping'); return; }
  if (teb8.insurance_note) {
    teb8.insurance_note = teb8.insurance_note.replace(
      /Helicopter rescue in Nepal costs USD 2,000[–-]5,000 and must be guaranteed by your insurer before the helicopter lifts off\./g,
      "Emergency medical evacuation from the Tibetan Plateau is arranged through the licensed guide and Chinese emergency services. Altitude illness, if severe, requires ground descent or air transfer to Lhasa or a lower-altitude hospital. Ensure your policy explicitly covers medical repatriation and evacuation from high-altitude Tibet. Keep your insurer's emergency line accessible at all times."
    );
  }
});

// ─── V-07 (MEDIUM): CJS-3 insurance_note — altitude-specific language ────────
fix('V-07 CJS-3 insurance_note', () => {
  const t = trip('chitwan-jungle-safari');
  if (!t.insurance_note) return;
  t.insurance_note = t.insurance_note
    .replace(/Your policy must explicitly cover emergency helicopter evacuation and medical repatriation to at least 150\s*m[^.]+\./g,
      "Travel insurance is mandatory for all our trips. Your policy must cover emergency medical treatment and evacuation. The main risks in Chitwan are wildlife encounters and tropical illness — ensure your policy includes medical evacuation by air if land transport to a hospital is impractical. Carry your insurer's emergency line in printed and digital form.")
    .replace(/Your policy must explicitly cover emergency helicopter evacuation and medical repatriation to at least 150m[^.]+\./g,
      "Travel insurance is mandatory for all our trips. Your policy must cover emergency medical treatment and evacuation. The main risks in Chitwan are wildlife encounters and tropical illness — ensure your policy includes medical evacuation by air if land transport to a hospital is impractical. Carry your insurer's emergency line in printed and digital form.");
});

// ─── V-08 (MEDIUM): TEB-8 meals — contradicts cost_exclude and itinerary ─────
fix('V-08 TEB-8 meals', () => {
  const teb8 = trips.find(t => t.trip_code === 'TEB-8');
  if (!teb8) return;
  teb8.meals = "Breakfast is included at hotels throughout. Lunches and dinners are at local restaurants (not included in the standard package unless stated). Your guide will recommend restaurants and can arrange group dining on request.";
});

// ─── V-09 (LOW): KVC-3 insurance_note altitude language ──────────────────────
fix('V-09 KVC-3 insurance_note', () => {
  const t = trip('kathmandu-valley-cultural-tour');
  if (!t.insurance_note) return;
  t.insurance_note = t.insurance_note.replace(
    /Your policy must explicitly cover emergency helicopter evacuation and medical repatriation to at least 1[,.]?400\s*m[^.]+\./g,
    "Travel insurance is mandatory for all our trips. Your policy must cover emergency medical treatment and evacuation. Keep your insurer's emergency line accessible throughout the trip."
  );
});

// ─── V-10 (LOW): TEB-8 altitude_safety "trek"→"tour" ─────────────────────────
fix('V-10 TEB-8 altitude_safety trek→tour', () => {
  const teb8 = trips.find(t => t.trip_code === 'TEB-8');
  if (!teb8?.altitude_safety) return;
  teb8.altitude_safety = teb8.altitude_safety.replace(/This trek reaches 5,200 m/g, 'This tour reaches 5,200 m');
});

// ─── F-03 (LOW): IPC-18 duplicate Lukla flight in cost_include ───────────────
fix('F-03 IPC-18 cost_include duplicate Lukla', () => {
  const t = trip('island-peak-climbing');
  if (!t.cost_include) return;
  let seenLukla = false;
  t.cost_include = t.cost_include.filter(e => {
    if (e.toLowerCase().includes('lukla') && e.toLowerCase().includes('flight')) {
      if (seenLukla) return false;
      seenLukla = true;
    }
    return true;
  });
});

// ─── F-04 (LOW): IPC-18 itinerary Day 2 title ────────────────────────────────
fix('F-04 IPC-18 itinerary Day 2 title', () => {
  const t = trip('island-peak-climbing');
  if (!t.itinerary_days) return;
  for (const day of t.itinerary_days) {
    if (day.day === 2 && day.title === 'Fly Lukla to Phakding') {
      day.title = 'Fly to Lukla, trek to Phakding';
    }
  }
});

// ─── F-05 (LOW): UMT-14 gear_list fragmented entries ─────────────────────────
fix('F-05 UMT-14 gear_list fragments', () => {
  const t = trip('upper-mustang-trek');
  if (!t.gear_list) return;
  const result = [];
  for (const item of t.gear_list) {
    if (item.includes('Personal first-aid') && item.includes('Dust scarf')) {
      result.push('Personal first-aid and blister kit');
      result.push('Dust scarf');
    } else if (/^And a windproof layer/i.test(item)) {
      result.push('Windproof layer');
    } else {
      result.push(item);
    }
  }
  t.gear_list = result;
});

// ─── IE-01 / IE-05 (MEDIUM): "Lukla or mountain-flight delays" on non-Lukla trips
const noLuklaSlugs = [
  'annapurna-base-camp-trek', 'manaslu-circuit-trek', 'chitwan-jungle-safari',
  'kathmandu-valley-cultural-tour', 'ghorepani-poon-hill-trek', 'mardi-himal-trek',
  'khopra-danda-trek', 'langtang-valley-trek', 'gosaikunda-helambu-trek', 'tsum-valley-trek',
];
for (const slug of noLuklaSlugs) {
  fix(`IE-01/05 ${slug} excludes — remove Lukla flight clause`, () => {
    const t = trips.find(tt => tt.slug === slug);
    if (!t?.cost_exclude) return;
    t.cost_exclude = t.cost_exclude.filter(
      e => !/lukla|mountain-flight/i.test(e)
    );
  });
}
for (const slug of ['annapurna-circuit-trek', 'upper-mustang-trek', 'jomsom-muktinath-trek']) {
  fix(`IE-01 ${slug} excludes — Lukla→Jomsom`, () => {
    const t = trips.find(tt => tt.slug === slug);
    if (!t?.cost_exclude) return;
    t.cost_exclude = t.cost_exclude.map(e =>
      /lukla.*flight/i.test(e) ? e.replace(/Lukla or mountain-flight/gi, 'Jomsom or mountain-flight') : e
    );
  });
}

// ─── IE-02 (LOW): BCT-8 includes — duplicate guide/vehicle ───────────────────
fix('IE-02 BCT-8 includes — dedup guide+vehicle', () => {
  const t = trip('bhutan-cultural-tour');
  if (!t.cost_include) return;
  let seenGuideVehicle = false;
  t.cost_include = t.cost_include.filter(e => {
    const isCombo = /guide/i.test(e) && /vehicle/i.test(e);
    if (isCombo) { if (seenGuideVehicle) return false; seenGuideVehicle = true; }
    return true;
  });
});

// ─── B-01 (CRITICAL): blog — USD 40 visa fee ─────────────────────────────────
fix('B-01 blog prepare-first-himalayan-trek USD 40→50', () => {
  const b = blog('prepare-first-himalayan-trek');
  if (!b?.content) return;
  b.content = b.content.replace(/USD 40 for 30 days/g, 'USD 50 for 30 days');
  b.content = b.content.replace(
    /Nepal visa: on arrival at TIA[^.]+USD 40[^.]+\./,
    'Nepal visa: on arrival at Tribhuvan International Airport and major land borders — USD 50 for 30 days, USD 30 for 15 days, USD 125 for 90 days multiple-entry. Cash (USD) or credit card accepted.'
  );
});

// ─── B-02 (MEDIUM): blog — "nine peaks above 7,000 m" ────────────────────────
fix('B-02 blog annapurna-vs-everest nine peaks', () => {
  const b = blog('annapurna-vs-everest');
  if (!b?.content) return;
  b.content = b.content.replace(
    /a glacial amphitheatre walled by nine peaks above 7,000 m/g,
    "a glacial amphitheatre surrounded by some of Nepal's highest peaks — Annapurna I (8,091 m), Gangapurna (7,455 m), Annapurna South (7,219 m), and the distinctive unclimbed Machhapuchhre (6,993 m) at its entrance"
  );
});

// ─── B-03 (MEDIUM): blog — RAP fee description ───────────────────────────────
fix('B-03 blog responsible-trekking RAP fee', () => {
  const b = blog('responsible-trekking-restricted-areas');
  if (!b?.content) return;
  b.content = b.content.replace(
    /The RAP fee \(USD 10[–-]500 per week depending on the area\)/g,
    'The RAP fee varies by area and is priced per day, per week, or as a flat entry fee — the current structure is stated on each relevant trip page. Fees are confirmed at the time of booking as they can change with government gazette notices'
  );
});

// ─── B-04 (LOW): blog — Lukla helicopter cost ────────────────────────────────
fix('B-04 blog lukla-flights helicopter USD 400-600', () => {
  const b = blog('lukla-flights-weather');
  if (!b?.content) return;
  b.content = b.content.replace(/USD 400[–-]600/g,
    'USD 1,000–1,500 per person (shared charter), or USD 3,000–5,000+ for a private charter');
});

// ─── Write out ────────────────────────────────────────────────────────────────
const backup = FIXTURE.replace('.json', `.round2-backup-${Date.now()}.json`);
fs.copyFileSync(FIXTURE, backup);
console.log(`\nBackup: ${path.basename(backup)}`);
fs.writeFileSync(FIXTURE, JSON.stringify(data, null, 2), 'utf8');
console.log(`\nAll ${fixes} fixes written to ${FIXTURE}`);
