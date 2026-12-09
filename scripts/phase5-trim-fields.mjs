/**
 * Trim fixture fields that exceed schema max lengths.
 * Fields: fitness_level (200), accommodation (255), meals (255)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(__dirname, 'seed/fixture.json');

function trimToWord(str, max) {
  if (!str || str.length <= max) return str;
  // Cut at last space before max
  const cut = str.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return lastSpace > max * 0.7 ? cut.slice(0, lastSpace) : cut;
}

// Hard-coded short values that are factually accurate and within limits
const SHORT_MEALS = {
  default: "Three meals a day on trek (breakfast, lunch, dinner) at tea houses. Dal bhat, pasta, noodle soup, omelettes, and porridge are typical. Hotels in Kathmandu/Pokhara include breakfast.",
  chitwan: "Three meals a day at the resort. Buffet breakfast, lunch, and dinner; set menus featuring Nepali, Indian, and continental dishes. Meals on safari days are packed or served at forest camps.",
  bhutan: "All meals included throughout the tour. Bhutanese cuisine features red rice, ema datshi (chilli cheese), momos, and roasted meats. Hotels serve buffet-style with local and continental options.",
  tibet: "Breakfast and dinner at hotels; lunch at local Tibetan restaurants or packed for road travel. Tibetan staples include tsampa, thukpa noodle soup, momos, and yak meat dishes.",
  kathmandu: "Breakfast included at hotels. Kathmandu has an extensive dining scene — restaurant recommendations are provided. Lunches and dinners are at the client's own arrangement.",
  lhasa: "Breakfast and dinner at hotels throughout. Lunch is at local restaurants during sightseeing. Tibetan dishes: tsampa, thukpa, momos, yak butter tea.",
};

const SHORT_ACCOMMODATION = {
  teahouse_std: "Tea houses (lodges) on trek with twin rooms; shared or en-suite bathrooms on major routes. Hotels in Kathmandu/Pokhara. Bring a sleeping bag rated to −10 °C.",
  teahouse_long: "Tea houses on trek with twin rooms and basic facilities. Shared bathrooms at higher elevations. Hotels in Kathmandu/Pokhara for first and last nights. Sleeping bag −10 °C advised.",
  resort: "Comfortable eco-lodge or jungle resort with en-suite rooms, fan or AC, and veranda. Electricity available. Hot shower.",
  hotel_bhutan: "3–4 star hotels and traditional Bhutanese farmhouses (B&Bs) throughout the tour. All rooms are en-suite with hot water. Bhutan mandates licensed tourist accommodation.",
  hotel_tibet: "2–3 star hotels in Lhasa and Shigatse; guesthouses or basic hotels on the overland route. En-suite bathrooms where available; shared facilities at remote stops.",
  hotel_kathmandu: "3-star hotels in Kathmandu with en-suite bathrooms, hot water, Wi-Fi, and breakfast included.",
  peak_climbing: "Tea houses on the approach trek; Base Camp tents and high-camp tents (provided) for the climbing section. Sleeping bag and liner rated to −20 °C required.",
};

const SHORT_FITNESS = {
  easy: "Comfortable walking 4–5 hours a day on well-maintained paths. Suitable for general fitness; no prior trekking experience required. Light regular exercise for 2–3 weeks beforehand is beneficial.",
  moderate: "Comfortable walking 5–6 hours a day on mountain trails with steady ascents. Regular hiking, jogging, or cycling 3–4 times per week for 4 weeks before the trip is recommended.",
  strenuous: "Walking 6–8 hours a day on steep high-altitude trails. Good cardiovascular fitness required. Regular hiking or running 4–5 days a week for 6–8 weeks before departure is essential.",
  challenging_base: "Walking 7–9 hours on demanding high-altitude routes. Excellent fitness required; prior experience at altitude is strongly recommended. Train with weighted pack on hilly terrain for 8 weeks.",
  peak: "Excellent physical fitness and prior trekking experience essential. Stamina for 8–10 hour days on glaciated terrain. Climbing skills and use of crampons/ice axe required. 3+ months of training advised.",
};

const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const trips = fixture.collections['api::trip.trip'];

let changed = 0;

for (const trip of trips) {
  const slug = trip.slug;
  let modified = false;

  // --- fitness_level (max 200) ---
  if (trip.fitness_level && trip.fitness_level.length > 200) {
    let replacement;
    if (slug.includes('peak') || slug.includes('climbing')) {
      replacement = SHORT_FITNESS.peak;
    } else if (['manaslu-circuit-trek','kanchenjunga-circuit-trek','everest-three-passes-trek','nar-phu-valley-trek','upper-dolpo-trek','makalu-base-camp-trek','tilicho-lake-trek','langtang-gosaikunda-helambu-trek','ebc-gokyo-cho-la-trek'].includes(slug)) {
      replacement = SHORT_FITNESS.challenging_base;
    } else if (['everest-base-camp-trek','gokyo-lakes-trek','annapurna-circuit-trek','everest-base-camp-short-trek','langtang-valley-trek','mardi-himal-trek','khopra-danda-trek','upper-mustang-trek','annapurna-base-camp-trek'].includes(slug)) {
      replacement = SHORT_FITNESS.strenuous;
    } else if (['jomsom-muktinath-trek','tsum-valley-trek','everest-view-trek','lhasa-everest-base-camp-overland'].includes(slug)) {
      replacement = SHORT_FITNESS.moderate;
    } else {
      replacement = trimToWord(trip.fitness_level, 200);
    }
    if (replacement.length <= 200) {
      trip.fitness_level = replacement;
      modified = true;
    } else {
      trip.fitness_level = trimToWord(trip.fitness_level, 200);
      modified = true;
    }
  }

  // --- accommodation (max 255) ---
  if (trip.accommodation && trip.accommodation.length > 255) {
    let replacement;
    if (slug.includes('chitwan')) {
      replacement = SHORT_ACCOMMODATION.resort;
    } else if (slug.includes('bhutan') || slug.includes('punakha') || slug.includes('bumthang')) {
      replacement = SHORT_ACCOMMODATION.hotel_bhutan;
    } else if (slug.includes('tibet') || slug.includes('lhasa')) {
      replacement = SHORT_ACCOMMODATION.hotel_tibet;
    } else if (slug === 'kathmandu-valley-cultural-tour') {
      replacement = SHORT_ACCOMMODATION.hotel_kathmandu;
    } else if (slug.includes('peak') || slug.includes('climbing')) {
      replacement = SHORT_ACCOMMODATION.peak_climbing;
    } else if (['manaslu-circuit-trek','kanchenjunga-circuit-trek','everest-three-passes-trek','nar-phu-valley-trek','upper-dolpo-trek','makalu-base-camp-trek','tilicho-lake-trek','langtang-gosaikunda-helambu-trek','ebc-gokyo-cho-la-trek','annapurna-circuit-trek'].includes(slug)) {
      replacement = SHORT_ACCOMMODATION.teahouse_long;
    } else {
      replacement = SHORT_ACCOMMODATION.teahouse_std;
    }
    if (replacement.length <= 255) {
      trip.accommodation = replacement;
      modified = true;
    } else {
      trip.accommodation = trimToWord(trip.accommodation, 255);
      modified = true;
    }
  }

  // --- meals (max 255) ---
  if (trip.meals && trip.meals.length > 255) {
    let replacement;
    if (slug.includes('chitwan')) {
      replacement = SHORT_MEALS.chitwan;
    } else if (slug.includes('bhutan')) {
      replacement = SHORT_MEALS.bhutan;
    } else if (slug.includes('tibet') || slug.includes('lhasa')) {
      replacement = slug.includes('lhasa') ? SHORT_MEALS.lhasa : SHORT_MEALS.tibet;
    } else if (slug === 'kathmandu-valley-cultural-tour') {
      replacement = SHORT_MEALS.kathmandu;
    } else {
      replacement = SHORT_MEALS.default;
    }
    if (replacement.length <= 255) {
      trip.meals = replacement;
      modified = true;
    } else {
      trip.meals = trimToWord(trip.meals, 255);
      modified = true;
    }
  }

  if (modified) changed++;
}

fs.writeFileSync(fixturePath, JSON.stringify(fixture, null, 2), 'utf8');
console.log(`Fixed ${changed} trips. Verifying...`);

// Verify
let errors = 0;
for (const trip of trips) {
  const checks = [
    ['fitness_level', 200],
    ['accommodation', 255],
    ['meals', 255],
  ];
  for (const [field, max] of checks) {
    if (trip[field] && trip[field].length > max) {
      console.error(`STILL OVER: ${trip.slug}.${field} = ${trip[field].length}`);
      errors++;
    }
  }
}
if (errors === 0) console.log('All fields within limits.');
else console.error(`${errors} fields still over limit.`);
