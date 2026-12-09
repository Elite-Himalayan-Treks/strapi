/**
 * Phase 5 content enrichment (T-5.02, T-5.03).
 *
 * Reads scripts/seed/fixture.json, adds Q&A blocks, practical trip fields,
 * and expands thin blog posts. Writes the enriched fixture to the same path
 * (after backing up the original).
 *
 * Usage:
 *   npx tsx scripts/phase5-enrich.ts              # preview first 5 trips
 *   npx tsx scripts/phase5-enrich.ts --write      # write enriched fixture
 *   npx tsx scripts/phase5-enrich.ts --write --no-backup  # skip backup
 */

import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.join(__dirname, "seed/fixture.json");

const args = new Set(process.argv.slice(2));
const WRITE = args.has("--write");
const NO_BACKUP = args.has("--no-backup");

// ---------------------------------------------------------------------------
// Helper: build a Strapi-style "richtext" (markdown string) paragraph block
// ---------------------------------------------------------------------------
function md(text: string): string {
  return text.trim();
}

// ---------------------------------------------------------------------------
// Helper: build a qa_block entry
// ---------------------------------------------------------------------------
function qa(
  question: string,
  answer: string,
  display_order: number,
  include_in_faq_schema = true,
  icon: string | null = null
): Record<string, unknown> {
  return { question, answer: md(answer), display_order, include_in_faq_schema, icon };
}

// ---------------------------------------------------------------------------
// Shared content by destination
// ---------------------------------------------------------------------------
const VISA_INFO: Record<string, string> = {
  nepal: `Nepal issues tourist visas on arrival at Tribhuvan International Airport and at major land border crossings. Fees: USD 25 (15 days), USD 40 (30 days), USD 100 (90 days multiple-entry). Payment is accepted in US dollars cash; major credit cards are now also accepted at the airport counters. Apply for the same number of days you plan to stay. Extensions are available at the Department of Immigration on Kalikasthan Road, Kathmandu (USD 45 per 15 days). Your passport must be valid for at least six months from your arrival date. Check the latest entry requirements before travel, as regulations can change.`,
  bhutan: `Bhutan does not issue visas on arrival. All visitors must obtain a Bhutan visa in advance, arranged exclusively through a licensed Bhutanese tour operator or agent. We handle the entire visa application process as part of your package, normally 15–20 days before your arrival date. The USD 40 processing fee is included in the trip price. Your passport must be valid for at least six months. Bhutanese visas are single-entry. Indian nationals do not require a visa but must carry a valid passport or voter ID.`,
  tibet: `Tibet requires a standard China tourist visa (available from Chinese embassies worldwide) plus a Tibet Travel Permit (TTP) issued by the Tibet Tourism Bureau. The TTP cannot be arranged independently — it must be applied for through a registered Chinese travel agency, and we handle this for all our Tibet programs. Processing takes 7–20 days; apply early. Additional area permits (Alien's Travel Permit, Military Area Permit) are required for Everest Base Camp and western Tibet — these are also included in the trip price. All permit fees are covered in the stated package cost. Enter Tibet by air from Chengdu, Chongqing, Xining or Lhasa, or overland from Kathmandu via the Kyirong Port.`,
};

function getVisaInfo(destination: string): string {
  return VISA_INFO[destination.toLowerCase()] ?? VISA_INFO.nepal;
}

// ---------------------------------------------------------------------------
// Altitude safety by altitude band
// ---------------------------------------------------------------------------
function getAltitudeSafety(maxAltM: number): string {
  if (maxAltM <= 2500) {
    return `This trip's highest point is ${maxAltM.toLocaleString()} m, below the threshold where altitude sickness typically becomes a concern for most healthy adults. Mild symptoms — slight fatigue or a low-grade headache — are common on the first night at a new altitude and usually pass with rest and water. Drink 3–4 litres of water daily, avoid alcohol on the first nights at a higher elevation, and walk at a steady pace. If you feel unusually unwell, tell your guide immediately. No altitude medication is needed for this trip, but always listen to your body.`;
  }
  if (maxAltM <= 3500) {
    return `This trip reaches ${maxAltM.toLocaleString()} m. Acute Mountain Sickness (AMS) is uncommon below 3,000 m but can affect anyone. The classic signs are a persistent headache plus one or more of: nausea, fatigue, dizziness, or poor sleep. The rule is simple — never ascend with symptoms. We pace the schedule to allow adequate adjustment time. Our guides are trained to recognize AMS and will enforce a rest day or descent when needed. Drink 3–4 litres of water per day. Consult your doctor about Diamox (acetazolamide) before the trip if you are concerned. Travel insurance must cover helicopter evacuation to this trip's maximum altitude.`;
  }
  if (maxAltM <= 4500) {
    return `Altitude sickness is a genuine risk on this trek. The maximum sleeping altitude reaches ${maxAltM.toLocaleString()} m. Acute Mountain Sickness (AMS) can affect anyone regardless of fitness; the only reliable prevention is a slow, well-paced ascent with acclimatization days built in. Symptoms to watch for: persistent headache, nausea, loss of appetite, fatigue, and disturbed sleep. The golden rule — never ascend with symptoms. Our itinerary includes acclimatization time and our guides carry an emergency pulse oximeter. Descent is the definitive treatment for HACE (cerebral oedema) or HAPE (pulmonary oedema); do not delay it. Travel insurance covering helicopter evacuation to ${maxAltM.toLocaleString()} m is mandatory. Discuss Diamox with your doctor in advance.`;
  }
  if (maxAltM <= 5500) {
    return `This trek reaches ${maxAltM.toLocaleString()} m — well into the zone where Acute Mountain Sickness (AMS), High Altitude Cerebral Oedema (HACE), and High Altitude Pulmonary Oedema (HAPE) are serious risks. Symptoms of AMS: persistent headache, nausea, dizziness, loss of appetite, fatigue. HACE adds confusion, loss of coordination, and extreme fatigue. HAPE causes breathlessness at rest and a dry cough that may become wet. Both HACE and HAPE are emergencies — descend immediately and arrange evacuation. Our itinerary is designed around established acclimatization principles (no more than 300–500 m of sleeping-altitude gain per day above 3,000 m, with rest days at key altitudes). Our guides carry a pulse oximeter and are trained in altitude-illness management. Travel insurance with helicopter evacuation cover to at least ${maxAltM.toLocaleString()} m is non-negotiable. Talk to your doctor about Diamox before the trip.`;
  }
  // 5500+
  return `This expedition reaches ${maxAltM.toLocaleString()} m, where the air contains roughly half the oxygen present at sea level. Severe AMS, HACE, and HAPE are real and life-threatening risks at these altitudes. No amount of fitness prevents altitude illness; only proper acclimatization does. Our schedule follows established high-altitude mountaineering practice: a slow approach, multiple acclimatization rotations, and conservative turnaround decisions. Our guides and climbing team carry pulse oximeters, supplementary oxygen, and a Gamow bag. If your SpO₂ drops dangerously or you show signs of HACE or HAPE, we will initiate an immediate descent and helicopter evacuation. Travel insurance covering helicopter evacuation to at least ${maxAltM.toLocaleString()} m is mandatory. Discuss Diamox and high-altitude acclimatization strategies with an altitude-medicine doctor before the trip.`;
}

// ---------------------------------------------------------------------------
// Insurance note
// ---------------------------------------------------------------------------
function getInsuranceNote(maxAltM: number): string {
  return `Travel insurance is mandatory for all our trips. Your policy must explicitly cover emergency helicopter evacuation and medical repatriation to at least ${maxAltM.toLocaleString()} m (this trip's maximum altitude). Helicopter rescue in Nepal costs USD 2,000–5,000 and must be guaranteed by your insurer before the helicopter lifts off. Policies from World Nomads, True Traveller, SafetyWing, and similar adventure-travel specialists generally meet these requirements — confirm before you book. Keep a copy of your policy number and the 24-hour emergency line in your pack, with your guide, and with your emergency contact at home. Bring printed proof of insurance on trek.`;
}

// ---------------------------------------------------------------------------
// Fitness level by difficulty + duration
// ---------------------------------------------------------------------------
function getFitnessLevel(difficulty: string, durationDays: number, maxAltM: number): string {
  const altNote = maxAltM >= 5000 ? " Prior experience above 4,000 m is strongly recommended." : maxAltM >= 4000 ? " Some experience at altitude is beneficial." : "";
  switch (difficulty) {
    case "easy":
      return `Comfortable walking 2–4 hours a day on well-graded paths. No prior trekking experience needed. Good general health is sufficient.${altNote}`;
    case "moderate":
      return `Comfortable walking 5–7 hours a day on steep mountain trails for ${durationDays} consecutive days. Regular hiking, cycling, or brisk walking 3–4 days a week for 4–6 weeks before the trip is recommended.${altNote} No technical skills are required.`;
    case "challenging":
      return `Strong aerobic fitness: regular hiking (5–7 hours), running, or cycling 4–5 days a week for 8–12 weeks before departure. Practice carrying a 10–12 kg pack on day hikes. The long days and sustained altitude gains on this ${durationDays}-day trek require genuine preparation.${altNote}`;
    case "strenuous":
      return `Excellent fitness: sustained endurance training (long hikes, trail running, cycling) for 3–4 months. This is a demanding ${durationDays}-day trek with remote sections, long elevation gains, and limited rescue access.${altNote} Prior trekking experience above 3,500 m is strongly recommended.`;
    default:
      return `Good general fitness appropriate for ${durationDays} days of mountain hiking.${altNote}`;
  }
}

// ---------------------------------------------------------------------------
// Accommodation note
// ---------------------------------------------------------------------------
function getAccommodation(serviceType: string, difficulty: string, destination: string): string {
  if (serviceType === "peak-climbing") {
    return "Tea houses on the approach and return legs. High-altitude camps use mountain tents (included). Shared toilet facilities on the approach; camp sanitation at altitude. Rooms in Kathmandu and Namche are hotel standard with en suite bathrooms.";
  }
  if (destination.toLowerCase() === "bhutan") {
    return "Licensed 3-star Bhutanese hotels throughout. Rooms are en suite with hot showers. Bhutan's well-regulated tourism industry maintains a consistent standard. Some valley properties have views of dzongs or rice fields.";
  }
  if (destination.toLowerCase() === "tibet") {
    return "Guesthouses and 3-star hotels in Lhasa and Shigatse, with en suite or shared facilities. Accommodation at Everest Base Camp (Rongbuk area) is in simple guesthouses or tents depending on the season. Facilities become more basic as you approach Everest.";
  }
  if (difficulty === "easy" || serviceType === "tour") {
    return "Comfortable hotels in Kathmandu and Pokhara (en suite, breakfast included). Tea houses (lodges) on the trail — twin rooms with shared or en-suite bathrooms on popular routes, more basic facilities on quieter paths. Bring a sleeping bag for cold nights at altitude.";
  }
  if (difficulty === "strenuous" || difficulty === "challenging") {
    return "Tea houses (lodges) on the trail — expect simple twin rooms, shared toilets, and bucket or solar showers. Facilities become more rustic on remote circuits (Manaslu, Dolpo, Kanchenjunga) where lodges are smaller and generator-powered electricity is limited. Bring a sleeping bag rated to at least −10 °C. Hotels in Kathmandu and Pokhara are comfortable with en-suite facilities.";
  }
  return "Tea houses (lodges) throughout the trek — twin rooms with shared or en-suite bathrooms, three meals a day included. Hotels in Kathmandu or Pokhara for the start and end nights. Bring a sleeping bag for cold nights; rated to −10 °C is usually sufficient for moderate-altitude routes.";
}

// ---------------------------------------------------------------------------
// Meals note
// ---------------------------------------------------------------------------
function getMeals(serviceType: string): string {
  if (serviceType === "tour") {
    return "Breakfast at hotels throughout. Lunches and dinners at selected local restaurants or included at the hotel where stated. Bhutan and Tibet packages include all meals as local guides manage the schedule.";
  }
  return "Three meals a day on trek (breakfast, lunch, dinner) at tea houses; tea or coffee with meals. The menu is consistent across the trail: dal bhat (the standard Nepali plate), pasta, noodle soup, omelettes, porridge, and pancakes. Meals in Kathmandu and Pokhara at hotels (breakfast included) or at local restaurants for lunch and dinner.";
}

// ---------------------------------------------------------------------------
// Transportation note
// ---------------------------------------------------------------------------
function getTransportation(region: string, serviceType: string): string {
  if (region.includes("bhutan") || region.includes("tibet")) {
    return "Flights into the destination (not included unless stated), then private vehicle throughout. Bhutan and Tibet require licensed ground transport arranged through the operator — independent travel is not permitted.";
  }
  if (region.includes("everest") || region.includes("khumbu")) {
    return "Return Kathmandu–Lukla flights (mountain flights, 30–35 minutes). These are weather-dependent; delays of 1–2 days are common, particularly in October–November and March. A buffer day is built into the schedule. Ground transfers in Kathmandu by private vehicle.";
  }
  if (region.includes("makalu") || region.includes("dolpo") || region.includes("kanchenjunga")) {
    return "Domestic flight from Kathmandu to the trailhead airstrip (Tumlingtar / Juphal / Suketar). Flights are on small aircraft and weather-dependent; plan buffer days. Ground transfers in Kathmandu by private vehicle.";
  }
  if (serviceType === "tour") {
    return "Private vehicle throughout — no trekking on rough mountain trails. Air-conditioned or heated depending on season. All transfers as listed in the itinerary are included.";
  }
  return "Private vehicle for all road transfers named in the itinerary. Trailhead access is typically a 1–4 hour drive from the nearest city. Ground transfers in Kathmandu and Pokhara by private vehicle.";
}

// ---------------------------------------------------------------------------
// Q&A blocks per trip
// ---------------------------------------------------------------------------
type Trip = Record<string, any>;

function buildQABlocks(trip: Trip): Record<string, unknown>[] {
  const { slug, service_type, difficulty, max_altitude_m, duration_days, region, destination_ref } = trip;
  const dest = (destination_ref ?? "nepal").toLowerCase();
  const reg = (region ?? "").toLowerCase();

  // ---- Peak climbing ----
  if (service_type === "peak-climbing") {
    const peakName = slug === "island-peak-climbing" ? "Island Peak (Imja Tse, 6,189 m)" : "Mera Peak (6,476 m)";
    const techLevel = slug === "island-peak-climbing"
      ? "Island Peak is classified as a trekking peak by the Nepal Mountaineering Association but involves a 50° snow and ice headwall on the final section. You need to be confident with crampons, ice axe, and fixed ropes. A short technical climbing course (available in Kathmandu) is strongly recommended if you have no prior experience."
      : "Mera Peak's normal route is a relatively straightforward snow walk on its lower slopes, though the summit push above High Camp at 5,800 m involves crevassed glacier terrain and requires confident crampon and ice axe technique. No rock climbing is involved, but prior glacier travel experience is a significant advantage.";
    return [
      qa("What climbing experience is needed for " + peakName + "?", techLevel, 1, true, "mountain"),
      qa("Do I need to attend a pre-climb training session?",
        `A short technical skills course in Kathmandu (1–2 days, USD 50–80) is available and recommended for climbers with no prior experience on ice. We can arrange this. The course covers crampon fitting, ice axe arrest, rope handling, and clipping into fixed lines. If you have prior glacier or ice climbing experience, the course is optional but useful for a refresher.`,
        2, true, "school"),
      qa("What is the typical success rate?",
        `Success rates vary by season and individual fitness. Well-prepared climbers in good conditions summit around 70–80 % of the time. The main reasons for turning back are altitude illness, poor weather on summit day, and exhaustion. We follow a conservative turnaround policy — your safety always comes first. The trek to and from base camp is worthwhile in its own right.`,
        3, true, "chart"),
      qa("What permits are required for peak climbing?",
        `All NMA trekking peaks require a climbing permit from the Nepal Mountaineering Association in Kathmandu. The fee depends on the peak and is included in the trip price. Additional permits for the Sagarmatha National Park (Khumbu) or Makalu-Barun National Park are also included. We handle all permit applications — you just need to bring the required passport photos (2 copies).`,
        4, true, "document"),
      qa("What if weather prevents the summit attempt?",
        `Summit day is weather-dependent. We carry a one-day buffer in the schedule at high camp. If weather is bad on both days, we retreat to base camp — but the mountains are still visible and the trek itself is complete. We do not attempt summits in unsafe conditions. Travel insurance must cover the full package cost in case of summit failure due to weather, as the trek fees are non-refundable.`,
        5, false, "cloud"),
    ];
  }

  // ---- Bhutan tour ----
  if (dest === "bhutan") {
    return [
      qa("Who is this tour suitable for?",
        `This tour suits all ages and fitness levels. The only walking of note is the Taktsang (Tiger's Nest) hike — a 2–3 hour ascent on a good path to 3,120 m. The rest of the program involves vehicle transfers and short walks at cultural sites. No prior trekking experience is needed. It is an excellent introduction to Himalayan culture for families, couples, and solo travellers.`,
        1, true, "users"),
      qa("What permits and fees are required for visiting Bhutan?",
        `All visitors to Bhutan must pay the Sustainable Development Fee (SDF), set by the Royal Government. The current rate is included in your package price. The SDF covers basic services and helps fund Bhutan's conservation and education programs — it is a government-mandated charge, not an optional add-on. We handle payment on your behalf. Additionally, your package includes the licensed Bhutanese guide, private vehicle, and all accommodation.`,
        2, true, "document"),
      qa("Can I modify the itinerary or extend my stay?",
        `Yes, Bhutan itineraries can be customised. Contact us to discuss festival dates (the Tsechu calendar), alternative valleys such as Phobjikha or Haa, and hiking options in the Bumthang area. Permit extensions require advance planning (minimum 2 weeks). We recommend booking at least 6–8 weeks before travel, especially around major festivals when accommodation and guides are in demand.`,
        3, false, "settings"),
      qa("What is the best time to visit Bhutan?",
        `Spring (March–May) brings rhododendron blooms and mild temperatures. Autumn (September–November) offers the clearest skies and coincides with major Tsechu festivals (Thimphu Tsechu in October, Paro Tsechu in spring). Both seasons have excellent visibility of the Himalayas. Winter (December–February) is cold but quiet, with fewer tourists and better rates. The monsoon (June–August) brings lush green landscapes and low tourist numbers.`,
        4, false, "calendar"),
    ];
  }

  // ---- Tibet tour ----
  if (dest === "tibet") {
    return [
      qa("Who is this tour suitable for?",
        `Tibet tours are suitable for healthy adults with moderate fitness. The itinerary begins in Lhasa at 3,650 m with 2 acclimatisation days, and the overland route to Everest Base Camp (5,200 m) is done by vehicle on the Friendship Highway. No trekking or climbing is involved — the program is a cultural and scenic journey by vehicle, with short walks at monasteries and viewpoints. Prior altitude experience is beneficial but not essential.`,
        1, true, "users"),
      qa("What permits are required, and are they included?",
        `All permits are included in the package price: Tibet Travel Permit (TTB), Alien's Travel Permit (ATP) for areas outside Lhasa, and Military Area Permit (MAP) for Everest Base Camp. We arrange these in advance — you do not need to do anything beyond providing your passport scan. Processing takes 7–20 days, so early booking is essential. Chinese tourist visa (from your nearest Chinese embassy) must be obtained independently.`,
        2, true, "document"),
      qa("How serious is altitude sickness on the Tibet overland?",
        `Lhasa sits at 3,650 m and the Tibetan Plateau rises to over 5,000 m on this route. We spend 2 days in Lhasa to acclimatise before the overland drive. Most travellers experience mild symptoms — a slight headache, fatigue — on arrival in Lhasa, which pass with rest. Serious altitude illness is uncommon with proper acclimatisation, but travel insurance covering helicopter evacuation is mandatory. Carry Diamox if recommended by your doctor.`,
        3, true, "health"),
      qa("What happens if political or permit restrictions affect the tour?",
        `Tibet occasionally closes to foreign tourists around sensitive political dates (usually March and sometimes around Chinese national holidays). We monitor this closely and will notify you as early as possible if a closure affects your dates. In the event of a forced cancellation due to permit refusal, we refund the Tibet-specific portion and offer an alternative Nepal itinerary. We strongly recommend trip cancellation insurance that covers government-imposed entry restrictions.`,
        4, false, "alert"),
    ];
  }

  // ---- Safari / wildlife tour ----
  if (slug === "chitwan-jungle-safari") {
    return [
      qa("Who is this safari suitable for?",
        `Chitwan is excellent for all ages. It is one of the best wildlife experiences in Asia, combining jeep safaris, canoe rides, and village walks in a compact 3-day package. It requires no particular fitness and is accessible to families, older travellers, and those combining it with a Nepal trek. Children over 6 are welcome; activities are adapted for the group's abilities.`,
        1, true, "users"),
      qa("What wildlife can I expect to see?",
        `The Greater One-horned Rhinoceros is the star of Chitwan — sightings are almost guaranteed on a full-day safari. The park is also home to Bengal tigers (sightings are rare but possible), sloth bears, gharial and marsh mugger crocodiles, wild elephants, spotted deer, and over 540 bird species. The Tharu cultural evening gives insight into the indigenous community that shares the buffer zone with the wildlife.`,
        2, true, "binoculars"),
      qa("Is it possible to see a tiger in Chitwan?",
        `Tiger sightings are possible but uncommon — the park has around 100 tigers in a large forest. Your best chance is an early-morning jeep safari in the core zone in winter (October–February). Our naturalist guides know the tiger territories and read animal signs. Most guests who do not see a tiger are more than satisfied by the rhino and bird encounters.`,
        3, false, "eye"),
      qa("What is the best season for Chitwan?",
        `October to March is the ideal window. Vegetation is lower after the monsoon, making wildlife more visible. January and February mornings are chilly (5–12 °C) but afternoons are warm and comfortable. April–May is hot and dry with good sightings before the monsoon. The monsoon (June–September) is wet and some tracks close; the forest is lush but sightings become harder.`,
        4, false, "calendar"),
    ];
  }

  // ---- Kathmandu Valley tour ----
  if (slug === "kathmandu-valley-heritage-tour") {
    return [
      qa("Who is this tour suitable for?",
        `The Kathmandu Valley Heritage Tour is designed for first-time visitors to Nepal or those with limited time. It combines the valley's seven UNESCO World Heritage sites into an accessible 3-day program with comfortable transport. All walking is on flat to gently sloping paths at 1,300–1,400 m. No prior Nepal experience or fitness requirement.`,
        1, true, "users"),
      qa("What is the most important thing to know before visiting the temples?",
        `Many of Kathmandu's most sacred sites — Pashupatinath, Changu Narayan, sections of Swayambhunath — are restricted to Hindus or Buddhists. Your guide will explain where non-Hindus may enter and direct you to the best viewpoints. Remove shoes before entering temple precincts, dress modestly (cover shoulders and knees), and do not touch statues or bring food into shrines. Photography rules vary by site and your guide will advise.`,
        2, true, "info"),
      qa("Can I combine this tour with a trek or Chitwan safari?",
        `Yes — the heritage tour is commonly used as a 2–3 day arrival buffer before a trek or combined with Chitwan as a post-trek reward. We can build a combined Nepal itinerary around this program and your available days. Contact us to discuss.`,
        3, false, "link"),
    ];
  }

  // ---- Upper Mustang / Jomsom tour ----
  if (slug === "upper-mustang-trek" || slug === "jomsom-muktinath-trek") {
    const isUpper = slug === "upper-mustang-trek";
    return [
      qa(isUpper ? "What makes Upper Mustang special?" : "What is special about the Jomsom-Muktinath trek?",
        isUpper
          ? `Upper Mustang remained closed to foreigners until 1992. Its walled capital Lo Manthang, cave-monastery complexes, and cliff-face settlements are unlike anywhere else in Nepal. The landscape is a rain-shadow desert — arid red cliffs and sky-blue sky — in complete contrast to the green Himalayan foothills. Its Tibetan cultural traditions survive in a form rarely seen across the border.`
          : `The Jomsom-Muktinath route follows the ancient salt-trade corridor between Nepal and Tibet, passing through the deep Kali Gandaki gorge — the deepest in the world. Muktinath is one of the most important pilgrimage sites for Hindus and Buddhists. The wind of the Kali Gandaki is famous — by mid-morning it channels a powerful northerly that pushes trekkers in both directions.`,
        1, true, "star"),
      qa("What permits are required?",
        isUpper
          ? `Upper Mustang is a restricted area. Visitors require a Restricted Area Permit (RAP) costing USD 500 for the first 10 days (USD 50 per day thereafter) plus the Annapurna Conservation Area Permit (ACAP). Both are included in the trip price. Travel must be with a licensed guide at all times.`
          : `The Jomsom-Muktinath route lies within the Annapurna Conservation Area. The ACAP permit is included in the trip price. No restricted area permit is needed unless you continue to Upper Mustang. A TIMS card or local trekking fee applies and is included.`,
        2, true, "document"),
      qa("How do we get to and from the trailhead?",
        isUpper
          ? `We fly from Pokhara to Jomsom (25–30 minutes; weather-dependent) and begin trekking north through the Kali Gandaki toward Lo Manthang. The return is by the same route and flight. Jomsom flights operate in the morning only before the strong valley winds build; aim to land before 10:00. Plan a buffer day for weather delays.`
          : `We fly from Pokhara to Jomsom (25–30 minutes; weather-dependent) and trek to Kagbeni, Muktinath, and surrounding villages, returning to Jomsom for the return flight. Alternatively, buses connect Jomsom to Pokhara over a full day if flights are disrupted. A buffer day is included in the schedule.`,
        3, false, "plane"),
      qa("What is the best time to visit?",
        `March–June and September–November are the standard trekking seasons. The Mustang rain shadow makes it one of the few areas in Nepal that can be trekked during the monsoon (June–August) when skies clear and trails are quieter. The Tiji festival in Lo Manthang (May) is a highlight — book months in advance if you want to attend.`,
        4, false, "calendar"),
    ];
  }

  // ---- Lhasa-Everest Tibet tour ----
  if (slug === "lhasa-to-everest-base-camp-overland") {
    return [
      qa("What is included in the Tibet permit package?",
        `All Tibet permits are included: Tibet Travel Permit (TTB), Alien's Travel Permit for areas outside Lhasa, and the Military Area Permit for the Everest region. We arrange all permits in advance using your passport scan — allow 7–20 days for processing. The Chinese tourist visa (from your nearest Chinese embassy) must be arranged independently before you send your passport scan.`,
        1, true, "document"),
      qa("How high does the Friendship Highway go, and how do we acclimatize?",
        `The Friendship Highway crosses several passes above 5,000 m between Lhasa and Everest. We spend two full days acclimatizing in Lhasa (3,650 m) before proceeding. The itinerary is designed around gradual altitude gain. Most travellers experience mild symptoms in Lhasa (headache, fatigue) that resolve with rest. Serious altitude illness requiring evacuation is uncommon with this pacing. Diamox may help some people — discuss it with your doctor in advance.`,
        2, true, "health"),
      qa("Can we actually see Everest from Tibet Base Camp?",
        `Yes — the north face view from Rongbuk Monastery (5,154 m) and Everest North Base Camp (5,200 m) is superb and in many ways more dramatic than the south-side Khumbu view. The entire north face and the Northeast Ridge are visible. Early morning before cloud builds is the best time. In April–May, you may see expedition teams acclimatising on the fixed ropes.`,
        3, true, "eye"),
      qa("What if political restrictions close Tibet during my travel dates?",
        `Tibet occasionally closes to foreign tourists around politically sensitive dates. We monitor closures closely and advise all clients to purchase trip cancellation insurance covering government-imposed entry restrictions. If Tibet closes and your permit is refused, we refund the Tibet portion of the package and can substitute a Nepal alternative itinerary at no extra cost.`,
        4, false, "alert"),
    ];
  }

  // ---- Trekking trips (generic + route-specific) ----
  // Customised Q&As for top-traffic routes
  const trekQAs: Record<string, ReturnType<typeof qa>[]> = {
    "everest-base-camp-trek": [
      qa("How difficult is the Everest Base Camp Trek really?",
        `The EBC trek is long and high, but it is not technically difficult — there is no climbing, no scrambling, and the trails are well-marked. The challenge is aerobic: eight consecutive days of walking at 3,000–5,000 m, with early mornings and cold nights. Most reasonably fit people who have trained properly and followed the acclimatisation schedule successfully complete the trek. Guides are trained to recognise altitude illness early and enforce rest or descent.`,
        1, true, "mountain"),
      qa("What altitude sickness precautions should I take?",
        `The itinerary follows the standard Lukla–Namche–Dingboche–Lobuche–EBC route with two full acclimatisation days (Namche, Dingboche). Do not skip them — ascending through symptoms is the most common cause of serious altitude illness. Walk slowly, drink 4 litres of water per day, avoid alcohol and sleeping pills above 3,000 m, and report any new or worsening headache to your guide. Diamox (acetazolamide) can help some people; discuss it with your doctor before the trek.`,
        2, true, "health"),
      qa("What permits does the EBC Trek require?",
        `The EBC trek requires a Sagarmatha National Park Entry Permit (included) and a TIMS card or local trekking fee (included). Permits are checked at multiple checkpoints on the trail. No restricted area permit is needed for the standard EBC route. If you add an Island Peak climbing permit, that is a separate NMA fee (not included unless stated).`,
        3, true, "document"),
      qa("What is Namche Bazaar like, and why do we spend two nights there?",
        `Namche (3,440 m) is the main trading hub of the Khumbu — a horseshoe-shaped town with bakeries, coffee shops, gear stores, a small museum, and a Saturday market. We spend two nights there because the altitude jump from Phakding (2,610 m) requires a full day for your body to adjust. Many trekkers feel mild symptoms on arrival in Namche — a 500 m day hike to the Everest viewpoint helps speed acclimatisation. By the second morning, most people feel noticeably better.`,
        4, false, "home"),
      qa("What is Everest Base Camp actually like?",
        `EBC (5,364 m) in the spring expedition season (April–May) is a city of tents, a helicopter hub, and a base for the dozens of teams on the South Col route. At other seasons it is quieter — the Khumbu Icefall towers overhead and the glacier moraine is a dramatic, desolate place. Views of Everest itself are limited from Base Camp; the classic Everest view is from Kala Patthar (5,545 m) the following morning, which shows the South Face above the icefall.`,
        5, false, "eye"),
    ],
    "annapurna-base-camp-trek": [
      qa("How does the ABC Trek compare to the Everest Base Camp Trek?",
        `ABC is shorter (11 days vs 14+), lower (4,130 m vs 5,364 m), starts and ends in Pokhara (no Lukla flight required), and passes through subtropical farmland and Gurung villages before entering the high sanctuary. EBC has longer daily walks and higher altitude. ABC is a good choice for first-time high-altitude trekkers; EBC suits those with prior mountain experience or more time.`,
        1, true, "scale"),
      qa("What is the Annapurna Sanctuary like?",
        `The sanctuary is a glacial amphitheatre surrounded by nine Himalayan peaks above 7,000 m — Annapurna I (8,091 m), Machhapuchhre (6,993 m, the distinctive Fish Tail peak), Annapurna South, Hiunchuli, and others. At Base Camp (4,130 m) you sleep inside this bowl. The first morning light on the south face of Annapurna I is one of the great Alpine moments in Nepal.`,
        2, true, "eye"),
      qa("What permits does the ABC Trek require?",
        `You need an Annapurna Conservation Area Permit (ACAP) and a local trekking fee or current equivalent (regulations update periodically). Both are included in the trip price and checked at Nayapul or the entry gate. Permits are issued in Pokhara or Kathmandu by the ACAP office.`,
        3, true, "document"),
      qa("Can bad weather close the sanctuary?",
        `The sanctuary approach (the Modi Khola gorge) has significant avalanche risk in winter and during heavy snowfall — usually January, February, and sometimes late November. We carry a buffer day in the schedule and monitor conditions daily. If the route is unsafe, we adjust to a Poon Hill or Ghorepani alternative. Spring (March–May) and autumn (October–November) have the most reliable conditions.`,
        4, false, "cloud"),
    ],
    "annapurna-circuit-trek": [
      qa("What is Thorong La, and how difficult is the pass crossing?",
        `Thorong La (5,416 m) is the high point of the Annapurna Circuit — a wind-scoured saddle between Manang and Muktinath. The standard crossing starts before dawn from Thorong Phedi or High Camp and descends to Muktinath over 6–8 hours. The ascent is long (900 m from Phedi) but not technical — it is a steep but clear path. Altitude makes it harder than it looks. Cold, wind, and early starts are the main challenges. Most fit, well-acclimatised trekkers complete it without difficulty.`,
        1, true, "mountain"),
      qa("What happens if the pass is closed by snow?",
        `Thorong La is closed by heavy snow occasionally in winter (December–February) and after storms in other seasons. We carry a one-day weather buffer in the schedule. If the pass is inaccessible on both days, we can reverse the circuit and cross from west to east (harder, but possible) or arrange a vehicle transfer via the Mustang highway. Travel insurance covering itinerary changes is recommended.`,
        2, false, "cloud"),
      qa("How has the jeep road affected the Circuit?",
        `Dirt roads now parallel the trail on the lower Marsyangdi and much of the Kali Gandaki. We use short jeep links only where the trail runs alongside a dusty road for extended stretches — keeping you on footpath wherever the trail is better than the road. The high sections (Manang, Thorong La, Muktinath) are road-free. The Circuit is still a great trek; it has simply evolved.`,
        3, false, "info"),
      qa("What permits are needed for the Annapurna Circuit?",
        `The standard Circuit requires an Annapurna Conservation Area Permit (ACAP) and a TIMS card or local equivalent. If you add the Nar Phu Valley extension, an additional Restricted Area Permit is required (significant extra fee). All standard permits are included in the trip price.`,
        4, true, "document"),
    ],
    "poon-hill-trek": [
      qa("Who is this trek suitable for?",
        `Poon Hill is the ideal first Himalayan trek. It is short (4–5 days from Pokhara), well-graded, and reaches only 3,210 m — well below the altitude sickness threshold. The tea houses are the best-maintained in Nepal and the Pokhara–Nayapul route requires no domestic flight. Families with children aged 10+, older travellers, and those with modest fitness regularly complete it without difficulty. It is also a popular acclimatisation warm-up before the Annapurna Circuit.`,
        1, true, "users"),
      qa("What is Poon Hill viewpoint like at sunrise?",
        `Poon Hill (3,210 m) has what many consider the finest Himalayan sunrise view accessible without technical climbing. From the small observation tower, the full Dhaulagiri–Annapurna–Machhapuchhre panorama spans 180°. The sky turns pink behind the peaks before the sun rises over them. Plan to reach the top by 05:30 in season; it gets crowded in October and March. Tea stalls open early and the walk back to Ghorepani takes 30 minutes.`,
        2, true, "eye"),
      qa("What permits does the Poon Hill Trek require?",
        `You need an Annapurna Conservation Area Permit (ACAP) and a local trekking fee or current equivalent. Both are included in the trip price. Permits are checked at the ACAP gate in Nayapul and again at Ghorepani.`,
        3, true, "document"),
    ],
    "manaslu-circuit-trek": [
      qa("Why does the Manaslu Circuit require a licensed guide?",
        `Manaslu is a restricted area under Nepal's National Parks regulations. All foreign trekkers must be accompanied by a licensed trekking guide. This is a government requirement, not optional. It was introduced to protect the sensitive ecosystem and the traditions of the Nubri and Tsum communities. The requirement also means the trail is significantly quieter than the Annapurna Circuit — a major draw for trekkers wanting solitude.`,
        1, true, "shield"),
      qa("What permits are needed for the Manaslu Circuit?",
        `Three permits: a Restricted Area Permit (RAP, USD 100 per week in autumn; USD 75 in spring and other seasons), a Manaslu Conservation Area Permit (MCAP), and an Annapurna Conservation Area Permit (ACAP, for the final section via Larke Pass to Dharapani). All three are included in the trip price.`,
        2, true, "document"),
      qa("How serious is altitude on Larkya La (5,160 m)?",
        `Larkya La is high, but the itinerary approaches it in stages from the Manaslu Base Camp side, with adequate acclimatization nights at Samdo and Dharmasala. Most well-acclimatised trekkers in good weather cross the pass in 5–7 hours. The descent to Bimthang (3,590 m) gives quick relief. Snow on the pass is common and expected; ice axe and crampons are not required in normal conditions but cold-weather gear is essential.`,
        3, true, "health"),
      qa("What is the Tsum Valley, and can I add it to the Circuit?",
        `The Tsum Valley (Tshum) is a hidden side valley off the main Manaslu route, following the Siyar Khola north toward the Tibetan border. It has a distinct Tibetan Buddhist culture, ancient gompas, and very few tourists. Adding Tsum extends the trek by 7–10 days and requires the same RAP as the main circuit. We offer a combined Manaslu-Tsum option if you have the time.`,
        4, false, "map"),
    ],
    "everest-three-passes-trek": [
      qa("What are the Three Passes?",
        `The three high passes of the Khumbu — Kongma La (5,535 m), Cho La (5,420 m), and Renjo La (5,340 m) — link Chhukung, Gokyo, and the main EBC trail into a circuit that covers the entire Sagarmatha National Park. Each pass is crossed in a single day and involves steep snow or rock sections. The route visits Everest Base Camp, Kala Patthar, the Gokyo Lakes, and Gokyo Ri.`,
        1, true, "mountain"),
      qa("Do I need any technical skills for the passes?",
        `No technical climbing is required, but all three passes involve steep, rocky, and often icy sections that require a confident step and head for heights. Trekking poles are strongly recommended. Early mornings reduce ice risk on the passes. Our guides are experienced on all three and will advise on conditions daily. If a pass is blocked by fresh snow, we have an alternative routing plan.`,
        2, true, "shield"),
      qa("How does this route compare to a standard EBC trek?",
        `The Three Passes route covers more ground, reaches higher, and demands greater fitness than a standard EBC trek. It adds 5–7 days, includes three challenging pass crossings, and requires you to remain at altitude for longer. The reward is an unusually complete picture of the Khumbu — different valleys, different perspectives of Everest, and far fewer crowds on the passes themselves.`,
        3, false, "scale"),
      qa("How many acclimatization days are built in?",
        `The 19-day itinerary includes acclimatisation days at Namche (day 3), Dingboche (day 7), and Gokyo (day 14). This is more than a standard EBC trek and is essential given the extended time at altitude. Do not skip acclimatisation days even if you feel well.`,
        4, false, "calendar"),
    ],
    "island-peak-climbing": [],  // handled above by service_type
    "mera-peak-climbing": [],     // handled above by service_type
    "gokyo-lakes-trek": [
      qa("What are the Gokyo Lakes?",
        `The Gokyo Lakes are a chain of six glacial lakes at 4,700–5,000 m in the Ngozumpa glacier valley. The largest, Dudh Pokhari, reflects the surrounding peaks. At dawn they are still and turquoise; by midday the wind off the glacier picks up. The chain of lakes is considered sacred by local Sherpa communities and a small annual puja is held on the shore.`,
        1, true, "eye"),
      qa("What is Gokyo Ri like, and how does the view compare to Kala Patthar?",
        `Gokyo Ri (5,357 m) is a 1–2 hour climb above the village and arguably has the better panorama: Everest, Lhotse, Makalu, and Cho Oyu are all visible from the summit, plus the entire length of the Ngozumpa Glacier below. Kala Patthar shows Everest's south face more directly. Many experienced trekkers rate Gokyo Ri's view more highly because of the glacier perspective.`,
        2, true, "binoculars"),
      qa("Is the Gokyo Lakes trek less crowded than EBC?",
        `Yes — the Gokyo route sees significantly fewer trekkers than the main Lukla–EBC corridor, particularly above Phortse. If you want quiet mornings on a glacial lake and a summit with space to breathe, Gokyo delivers. The trail is well-maintained and the lodges at Gokyo are comfortable for the altitude.`,
        3, false, "users"),
      qa("What permits does this trek require?",
        `A Sagarmatha National Park Entry Permit and a TIMS card or local equivalent. Both are included in the trip price. Permits are checked at the Monjo entry gate.`,
        4, true, "document"),
    ],
    "ebc-gokyo-cho-la-trek": [
      qa("What is the Cho La, and how difficult is it?",
        `Cho La (5,420 m) crosses from the Lobuche side of the Khumbu Glacier to the Gokyo valley. The pass involves a steep rocky ascent, a short glacier section at the top, and a steeper rocky descent — the most technical crossing of the three main Khumbu passes. We start at dawn when the glacier is frozen and stable. Good boots, trekking poles, and a head for heights are needed; no ice axe or crampons are required in normal conditions, though our guides carry basic equipment.`,
        1, true, "mountain"),
      qa("What is the advantage of doing both EBC and Gokyo?",
        `Combining EBC and Gokyo via Cho La gives you two complete experiences of the Khumbu in one trip: the classic Everest Base Camp approach and the glacier lake valley. Without the Cho La link, you would need to either retrace your steps or miss one side entirely. It is the most rewarding Khumbu route for experienced trekkers who have time.`,
        2, false, "scale"),
      qa("How many days at high altitude does this route spend?",
        `You sleep above 4,000 m from day 5 (Dingboche) through to day 14 (Gokyo descend to Phortse) — roughly 10 nights. The itinerary includes acclimatisation days at Namche, Dingboche, and after EBC to prevent fatigue accumulation at altitude. Listen to your body, drink 4 litres per day, and report any worsening symptoms to your guide immediately.`,
        3, true, "health"),
    ],
    "everest-view-trek": [
      qa("Who is this trek best suited to?",
        `The Everest View Trek is ideal for people who want to experience the Khumbu and see Everest without the full 14-day commitment. It is excellent for older trekkers, those with limited time, beginners to altitude trekking, and those who want to test themselves at around 3,900 m before attempting a longer trip. No technical skills required; moderate fitness is sufficient.`,
        1, true, "users"),
      qa("Will I actually see Everest on this route?",
        `Yes. The Hotel Everest View (3,962 m) above Namche Bazaar was built specifically for its Everest panorama. On a clear morning you can see Everest (8,849 m), Lhotse, Nuptse, Ama Dablam, Thamserku, and Kantega from the terrace. The view is better than many photos suggest. Mornings are clearest; cloud typically builds by early afternoon.`,
        2, true, "eye"),
      qa("What permits are required?",
        `A Sagarmatha National Park Entry Permit and a local trekking fee. Both are included in the trip price.`,
        3, true, "document"),
    ],
    "everest-base-camp-short-trek": [
      qa("How does this compare to the full 14-day EBC trek?",
        `The 12-day version cuts the approach at the bottom (Phakding) and descends more directly, spending one fewer night at altitude above 4,000 m. The acclimatisation schedule is the same (Namche, Dingboche), so altitude safety is not compromised. It is best for people who have previously trekked in Nepal or who have above-average fitness. Genuinely inexperienced high-altitude trekkers should take the full 14-day version.`,
        1, true, "scale"),
      qa("Will I still reach Everest Base Camp itself?",
        `Yes — the itinerary reaches Everest Base Camp (5,364 m) and Kala Patthar (5,545 m), the same as the full route. The shorter schedule achieves this by using fewer rest nights lower down.`,
        2, true, "mountain"),
      qa("What permits are required?",
        `A Sagarmatha National Park Entry Permit and a TIMS card or local equivalent. Both are included.`,
        3, true, "document"),
    ],
    "langtang-valley-trek": [
      qa("Why is Langtang a good alternative to Everest or Annapurna?",
        `Langtang is 2–3 hours north of Kathmandu by road — no domestic flight needed. It is significantly less busy than the Khumbu and Annapurna routes. The Langtang valley is wide, glaciated, and ringed by peaks up to 7,246 m (Langtang Lirung). The Tamang villages, their gompas, and the Kyanjin cheese factory add strong cultural interest. For trekkers who want glacier scenery, genuine mountain culture, and a quieter trail within reach of Kathmandu, Langtang is hard to beat.`,
        1, true, "eye"),
      qa("What altitude does the Langtang Valley Trek reach?",
        `The main route sleeps at Kyanjin Gompa (3,870 m). An optional day hike to Tserko Ri (4,984 m) or Kyanjin Ri (4,773 m) provides a dramatic viewpoint over the glacier and surrounding peaks. The trek does not cross any high passes, so altitude gain is gradual and acclimatisation is straightforward for most trekkers.`,
        2, false, "mountain"),
      qa("What happened in Langtang after the 2015 earthquake?",
        `The earthquake of April 2015 and the subsequent avalanche destroyed most of Langtang village, killing hundreds of residents and trekkers. The valley has been rebuilt and is fully open again. Visiting Langtang supports the community's recovery and the rebuilt lodges are family-run with genuine warmth. A small memorial chorten at the original village site is visited as part of the trek.`,
        3, false, "info"),
      qa("What permits are required?",
        `A Langtang National Park Entry Permit and a TIMS card or local equivalent. Both are included in the trip price.`,
        4, true, "document"),
    ],
    "langtang-gosaikunda-helambu-trek": [
      qa("What is Gosaikunda, and why is it significant?",
        `Gosaikunda (4,380 m) is a sacred alpine lake, one of the most important Hindu pilgrimage sites in Nepal. It is associated with Lord Shiva — according to legend, he drank the poison from the churning of the ocean and struck the Himalaya with his trident to release this lake as an antidote. During the August festival of Janai Purnima, thousands of pilgrims walk from Kathmandu in a 3-day circuit. The lake's setting — high above treeline, surrounded by snow peaks — is dramatic and spiritually powerful.`,
        1, true, "eye"),
      qa("How does this trek connect Langtang, Gosaikunda, and Helambu?",
        `The route crosses the Laurebina La pass (4,609 m) from the Langtang valley to Gosaikunda, then descends south through the Helambu hills back toward Kathmandu. It is one of Nepal's great cross-valley treks, combining glacial scenery, high-altitude lakes, and subtropical Sherpa farmland. The classic itinerary takes 14 days with no domestic flight.`,
        2, false, "map"),
      qa("What permits are required?",
        `Langtang National Park Entry Permit for the northern section and local permits for Helambu. All are included in the trip price.`,
        3, true, "document"),
    ],
    "mardi-himal-trek": [
      qa("What makes Mardi Himal different from other Annapurna treks?",
        `Mardi Himal was an unofficial route for many years before being formally designated a trekking trail. It climbs the ridge above the main ABC trail to High Camp (4,500 m) and a viewpoint at 4,500 m with a close-range view of Machhapuchhre (Fishtail) and the southern Annapurna massif. The trail is forested and quieter than the main sanctuary path; it feels like a hidden route even though it starts and finishes in Pokhara.`,
        1, true, "eye"),
      qa("How difficult is the Mardi Himal Trek?",
        `Moderate — the ascent to High Camp (4,500 m) from Forest Camp takes 5–6 hours on a ridge trail with significant cumulative elevation. You should be comfortable with sustained uphill walking. The views from High Camp and the descent trail are the highlights. No technical skills required.`,
        2, false, "mountain"),
      qa("What permits are needed?",
        `Annapurna Conservation Area Permit (ACAP) and a local trekking fee. Both included in the trip price.`,
        3, true, "document"),
    ],
    "khopra-danda-ridge-trek": [
      qa("Where is the Khopra Danda, and what will I see?",
        `Khopra Danda (3,660 m) is a ridge viewpoint above the Annapurna Sanctuary approach, south of Chhomrong. It offers a sweeping panorama of Dhaulagiri (8,167 m) and the Annapurna range from a vantage point that few trekkers visit. The optional extension to the sacred Khayer Lake (4,500 m) adds 2 days on a quieter trail through rhododendron forest and rocky grassland.`,
        1, true, "eye"),
      qa("Who is this trek suitable for?",
        `Hikers who have done at least one multi-day mountain walk and want an Annapurna experience without the busiest trails. The route is well-marked but sees far fewer trekkers than ABC or Poon Hill — an advantage for those who prefer quiet mornings and unhurried lodges.`,
        2, true, "users"),
      qa("What permits are required?",
        `Annapurna Conservation Area Permit (ACAP). Included in the trip price.`,
        3, true, "document"),
    ],
    "tilicho-lake-trek": [
      qa("What is Tilicho Lake, and why is it significant?",
        `Tilicho (4,919 m) was once recognised as the highest lake in the world. It sits in a glacial bowl on the northern flank of Annapurna I and is considered sacred — the lake water is offered at Muktinath by pilgrims. Its deep blue colour against the grey moraine and white peaks is extraordinary. The steep trail from Manang's Yak Kharka accesses the lake in a single long day.`,
        1, true, "eye"),
      qa("Can this trek be combined with the Annapurna Circuit?",
        `Yes — the standard approach is to include the Tilicho side trip as an extension of the Annapurna Circuit, adding 2–3 days at Manang. We offer this as a combined itinerary. The side trail diverges from the main Circuit at Shri Kharka and rejoins near Yak Kharka. The day to Tilicho and back (4,919 m) is a long, challenging day that should be attempted only by well-acclimatised trekkers.`,
        2, false, "link"),
      qa("What permits are required?",
        `Annapurna Conservation Area Permit (ACAP). Included in the trip price.`,
        3, true, "document"),
    ],
    "nar-phu-valley-trek": [
      qa("What is the Nar Phu Valley?",
        `Nar Phu is a restricted side valley off the main Annapurna Circuit, following the Phu Khola north toward the Tibetan border. The two villages — Nar (4,110 m) and Phu (4,080 m) — are among Nepal's most remote permanently inhabited settlements, with strong Tibetan Buddhist traditions and ancient monastery complexes. The trail crosses two passes above 5,000 m. Very few trekkers visit annually compared to the main Annapurna routes.`,
        1, true, "eye"),
      qa("What permits are required for Nar Phu?",
        `A Restricted Area Permit (RAP) is required in addition to the Annapurna Conservation Area Permit (ACAP). The RAP for Nar Phu costs USD 90 per week in October–November and USD 75 at other times. A licensed guide is mandatory. All permits are included in the trip price.`,
        2, true, "document"),
      qa("How remote and difficult is the Nar Phu Valley Trek?",
        `Genuinely remote — lodges in Nar and Phu are basic family guesthouses. The trail crosses Meta La (4,460 m) and Kang La (5,322 m), the latter requiring a full day at altitude. Expect rough terrain, limited rescue access in the valley, and no mobile signal. This trek suits experienced trekkers who have previously completed a challenging Himalayan route and are comfortable with expedition-style conditions in the lodges.`,
        3, false, "mountain"),
    ],
    "tsum-valley-trek": [
      qa("What is the Tsum Valley?",
        `Tsum Valley (Tshum) is a hidden trans-Himalayan valley in the Manaslu Conservation Area, following the Siyar Khola toward the Tibetan border. Its 9,000 residents are ethnically Tibetan and have maintained their Buddhist traditions largely unchanged for centuries, partly due to the valley's remote position. The ancient monastery of Rachen Gompa houses over 70 nuns; Mu Gompa is the largest monastery complex in the area.`,
        1, true, "eye"),
      qa("What permits does the Tsum Valley require?",
        `Tsum Valley is a restricted area. A Restricted Area Permit (RAP, USD 35 per day) and a Manaslu Conservation Area Permit (MCAP) are both required. These are obtained in Kathmandu and are included in the trip price. A licensed guide is mandatory.`,
        2, true, "document"),
      qa("Can I combine the Tsum Valley with the Manaslu Circuit?",
        `Yes — the standard approach is to combine Tsum Valley with the Manaslu Circuit in a single 22–26 day trip, entering via the Budhi Gandaki, visiting Tsum, returning to the main circuit, then crossing Larkya La. We offer this combined itinerary. It is one of Nepal's most complete and rewarding restricted-area routes.`,
        3, false, "link"),
    ],
    "kanchenjunga-circuit-trek": [
      qa("How remote is the Kanchenjunga Circuit?",
        `Kanchenjunga is Nepal's most remote major trekking area. The trailhead at Taplejung is accessed by domestic flight to Suketar (25 minutes from Kathmandu) or a 2-day drive from Itahari. The circuit crosses two high passes — Sele La (4,290 m) and Mirgin La (4,663 m) — and passes within 2–3 km of Kanchenjunga Base Camp North and South. The lodges are basic and spaced further apart than in the Khumbu or Annapurna. Mobile coverage is intermittent after the first few days.`,
        1, true, "mountain"),
      qa("What permits are required?",
        `A Restricted Area Permit (RAP, USD 20 per week), a Kanchenjunga Conservation Area Permit (KCAP), and a TIMS card. A licensed guide is mandatory. All permits are included in the trip price.`,
        2, true, "document"),
      qa("What is the best time to do the Kanchenjunga Circuit?",
        `Autumn (October–November) is the most reliable season for clear skies and stable weather on the passes. Spring (March–May) is also good but wetter in the lower valleys. The Kanchenjunga area gets more precipitation than the central Himalaya. Winter is cold and lodges may be closed in the high sections.`,
        3, false, "calendar"),
      qa("How does this compare to the Manaslu Circuit in difficulty?",
        `Kanchenjunga is more remote, longer, and has less lodge infrastructure than Manaslu. Both require restricted area permits and licensed guides. Manaslu is more popular and the trail is better maintained; Kanchenjunga is chosen by experienced trekkers who want genuine remoteness and the least-crowded high-altitude circuit in Nepal.`,
        4, false, "scale"),
    ],
    "makalu-base-camp-trek": [
      qa("How remote is the Makalu Base Camp Trek?",
        `The Makalu-Barun is one of Nepal's least-visited national parks. The trailhead at Num (or Seduwa) is accessed by flight to Tumlingtar (40 minutes from Kathmandu) plus a 1-day drive. Lodge infrastructure is basic after Khanbari; some sections require camping gear carried by porters. The trail crosses Shipton La (4,220 m) and reaches Base Camp at 4,870 m beneath the southeast face of Makalu (8,481 m). Expect to meet very few other trekkers.`,
        1, true, "mountain"),
      qa("What permits are required?",
        `A Makalu-Barun National Park Entry Permit, a TIMS card, and a Restricted Area Permit if the route enters the buffer zone near the Barun Glacier. All are included in the trip price.`,
        2, true, "document"),
      qa("What fitness level is needed for Makalu Base Camp?",
        `High fitness: this is a 20-day remote trek with limited rescue access, basic lodges, and long days at altitude. Prior experience on a challenging Himalayan route (Manaslu, EBC, or similar) is strongly recommended. The long approach and return mean fatigue accumulates; sustained endurance fitness is more important than peak physical performance.`,
        3, false, "users"),
    ],
    "upper-dolpo-trek": [
      qa("What is Upper Dolpo?",
        `Upper Dolpo (Do Tarap, Phoksundo, Shey Gompa) is one of the last areas of Nepal where Bon-Buddhist culture survives largely unchanged. David Snellgrove wrote about it in the 1950s; Peter Matthiessen described it in 'The Snow Leopard'. The landscape is high-altitude semi-desert — the transition zone between Nepal and Tibet — with crumbling white chorten, blue sheep, and a sky that rarely clouds. Access requires a charter flight to Juphal (Dolpa) and a Restricted Area Permit.`,
        1, true, "eye"),
      qa("What permits are needed for Upper Dolpo?",
        `A Restricted Area Permit for Upper Dolpo (USD 500 for the first 10 days, USD 50/day thereafter — one of Nepal's most expensive), a Shey Phoksundo National Park Entry Permit, and a TIMS card. These are obtained in Kathmandu and are included in the trip price. A licensed guide is mandatory.`,
        2, true, "document"),
      qa("What is the minimum trip length for Upper Dolpo?",
        `Upper Dolpo is not accessible on a short itinerary — the minimum meaningful circuit is 20–24 days. Our 24-day program allows time for the Shey Crystal Mountain (a kora around a sacred peak), the Phoksundo Lake approach, and the Numa La / Baga La pass crossings. Shorter visits shortchange both the experience and the acclimatisation.`,
        3, false, "calendar"),
    ],
    "ghorepani-poon-hill-trek": [
      qa("Who is this trek suitable for?",
        `Poon Hill is one of Nepal's most accessible Himalayan treks. The 8-day itinerary suits fit first-timers, families with teenagers, and trekkers combining it with more demanding routes. Daily walks are 4–6 hours on well-maintained trails between 1,000–3,210 m. No prior trekking experience is required. The tea houses are the best-stocked and most reliable in Nepal.`,
        1, true, "users"),
      qa("What is the sunrise view from Poon Hill like?",
        `Poon Hill (3,210 m) has arguably the most accessible panoramic sunrise view in Nepal. On a clear morning, the entire Dhaulagiri–Annapurna–Machhapuchhre range is visible in a single sweep. The sky typically turns pink at 05:30; the first direct sun touches the peaks by 06:00. It is a popular viewpoint — arrive by 05:30 in the peak season months (October, November, March). A small viewing tower with tea stalls occupies the summit.`,
        2, true, "eye"),
      qa("What permits does this trek require?",
        `Annapurna Conservation Area Permit (ACAP) and a local trekking fee. Both are included in the trip price and checked at the ACAP gate in Nayapul.`,
        3, true, "document"),
      qa("Can I do this trek in the monsoon or winter?",
        `Monsoon (June–August): rhododendrons and rice are past peak, trails are wet and sometimes slippery, leeches are common below 2,500 m, but Poon Hill is usable. Winter (December–February): cold nights (−5 to −10 °C at Ghorepani) and possible snow on Poon Hill, but the skies are often clear and the trail is quiet. Both seasons have genuine appeal for the right traveller.`,
        4, false, "calendar"),
    ],
  };

  // If we have specific Q&As for this trip, return them
  if (trekQAs[slug] && trekQAs[slug].length > 0) {
    return trekQAs[slug];
  }

  // ---- Generic trekking Q&As for remaining trips ----
  const dest_name = dest === "nepal" ? "Nepal" : dest === "bhutan" ? "Bhutan" : "Tibet";
  return [
    qa("Who is this trek suitable for?",
      `Trekkers with ${difficulty === "moderate" ? "moderate fitness and some prior hiking experience" : difficulty === "challenging" || difficulty === "strenuous" ? "strong fitness and prior mountain trekking experience above 3,000 m" : "general good health"}. ${duration_days >= 14 ? `The ${duration_days}-day duration means you need sustained endurance, not just peak fitness.` : ""} Altitude above ${max_altitude_m >= 4500 ? "4,500 m" : "3,500 m"} ${max_altitude_m >= 4500 ? "makes this a serious undertaking that requires genuine preparation." : "is manageable for most healthy adults with proper pacing."}`,
      1, true, "users"),
    qa("What altitude sickness precautions should I follow?",
      `The maximum sleeping altitude on this trek is ${max_altitude_m >= 4000 ? Math.floor(max_altitude_m / 100) * 100 : max_altitude_m} m. Never ascend with symptoms of Acute Mountain Sickness (AMS): persistent headache, nausea, dizziness, or extreme fatigue. Walk slowly ("Bistari bistari" — slowly, slowly — as Sherpas say), drink 3–4 litres of water daily, and avoid alcohol above 3,000 m. Our guides carry a pulse oximeter. Descent is the definitive treatment for HACE or HAPE; do not delay it. Travel insurance covering helicopter evacuation is mandatory.`,
      2, true, "health"),
    qa("What permits does this trek require?",
      `All required trekking permits for this route are included in the trip price. These typically include a national park or conservation area entry permit and a TIMS card or local trekking fee equivalent. ${max_altitude_m >= 4000 && reg.includes("manaslu") || reg.includes("dolpo") || reg.includes("tsum") || reg.includes("nar") || reg.includes("kanchenjunga") ? "A Restricted Area Permit is also required, as this route enters a controlled zone." : ""} Permits are checked at designated checkpoints; always carry your permit booklet on trek.`,
      3, true, "document"),
    qa("What is the accommodation like on the trail?",
      `${getAccommodation(service_type, difficulty, dest)}`,
      4, false, "home"),
    qa(`What is the best time to visit ${dest_name} for this trek?`,
      dest === "nepal"
        ? `Autumn (late September–November) has the clearest skies and most stable weather, with busy lodges on popular routes. Spring (March–May) brings rhododendron bloom and reasonable visibility, though mist increases toward May. Winter (December–February) is cold but quiet and clear. The monsoon (June–August) closes some routes; restricted-area treks like this one are sometimes done in the rain shadow during this period.`
        : dest === "bhutan"
          ? `Spring (March–May) for rhododendrons and festivals. Autumn (September–November) for clear Himalayan views. Winter is cold but quiet with competitive rates.`
          : `Late spring (May–June) and autumn (September–October) are best for Everest views. The plateau's weather can change quickly at any season.`,
      5, false, "calendar"),
  ];
}

// ---------------------------------------------------------------------------
// Blog post enrichment
// ---------------------------------------------------------------------------
interface BlogEnrichment {
  content: Array<{ type: string; level?: number; children?: Array<{ type: string; text: string }>; text?: string }>;
}

function buildBlogContent(slug: string, existing: any[]): any[] {
  const enrichments: Record<string, any[]> = {
    "altitude-illness-briefing": [
      { type: "paragraph", children: [{ text: "Every year, altitude illness pulls people off Himalayan treks. Most cases are preventable. This guide explains what happens to your body above 2,500 m, what symptoms to watch for, and when to descend.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What Causes Altitude Sickness?", type: "text" }] },
      { type: "paragraph", children: [{ text: "Air pressure drops as you gain altitude. At 5,000 m, there is roughly half the air pressure of sea level, which means each breath delivers about half the oxygen. Your body adapts to lower oxygen through a cascade of physiological changes — faster breathing, increased red blood cell production, shifting blood chemistry — but these adaptations take days. Ascend faster than your body can adapt, and the result is altitude sickness.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Three Altitude Illnesses", type: "text" }] },
      { type: "heading", level: 3, children: [{ text: "Acute Mountain Sickness (AMS)", type: "text" }] },
      { type: "paragraph", children: [{ text: "AMS is the most common. It affects roughly 25% of trekkers who ascend to Namche Bazaar (3,440 m) without adequate acclimatisation time. Classic symptoms are a persistent headache combined with one or more of: nausea, fatigue, dizziness, and poor sleep. Symptoms that resolve at the same altitude are mild AMS. The rule is firm: never ascend with symptoms.", type: "text" }] },
      { type: "heading", level: 3, children: [{ text: "High Altitude Cerebral Oedema (HACE)", type: "text" }] },
      { type: "paragraph", children: [{ text: "HACE is AMS that has progressed to brain swelling. The added symptoms are confusion, loss of coordination (ataxia — walk a straight line to test yourself), and extreme drowsiness. HACE is a medical emergency. Descend at least 300–500 m immediately and arrange helicopter evacuation. Do not wait to see if symptoms improve at the same altitude.", type: "text" }] },
      { type: "heading", level: 3, children: [{ text: "High Altitude Pulmonary Oedema (HAPE)", type: "text" }] },
      { type: "paragraph", children: [{ text: "HAPE is fluid accumulation in the lungs. The first symptom is breathlessness with less exertion than normal, followed by a dry cough that becomes wet. At rest, the breathlessness continues. HAPE is more dangerous than HACE and kills faster. It can develop overnight without prior AMS symptoms. Immediate descent and evacuation are the treatment. If a Gamow bag and supplemental oxygen are available, use them while organising the descent.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Lake Louise Score: A Self-Assessment Tool", type: "text" }] },
      { type: "paragraph", children: [{ text: "Doctors use the Lake Louise Score to assess AMS severity. Award yourself points on arrival at a new altitude: 0 = no headache, 2 = moderate headache that doesn't respond to paracetamol, plus scores for nausea, fatigue, and dizziness. A combined score of 3 or above at a new altitude suggests you should not proceed higher until your score drops to zero.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Golden Rules", type: "text" }] },
      { type: "paragraph", children: [{ text: "1. Never ascend with symptoms. 2. Walk slowly. 3. Acclimatise by ascending no more than 300–500 m per day sleeping altitude above 3,000 m. 4. Take a rest day every 2–3 days of ascent. 5. Drink 3–4 litres per day. 6. Avoid alcohol above 3,000 m. 7. Carry travel insurance with helicopter evacuation cover.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What About Diamox?", type: "text" }] },
      { type: "paragraph", children: [{ text: "Acetazolamide (Diamox) is a prescription drug that speeds acclimatisation by increasing breathing rate. It is not a cure and not a substitute for a properly paced itinerary. Side effects include tingling hands and feet, increased urination, and carbonated drinks tasting flat. Some people cannot take it (sulfa drug allergy). Consult an altitude medicine doctor before the trip if you are considering it.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Helicopter Rescue: What You Need to Know", type: "text" }] },
      { type: "paragraph", children: [{ text: "Helicopter rescue in Nepal costs USD 2,000–5,000 and must be guaranteed by your insurance company before the helicopter lifts off. Without insurance, you must pay in advance by bank transfer. This is not a theoretical scenario — 300–400 helicopter rescues happen in the Khumbu alone each trekking season. Your travel insurance must explicitly cover helicopter evacuation to your trek's maximum altitude. Keep the emergency number with you at all times.", type: "text" }] },
    ],
    "annapurna-vs-everest": [
      { type: "paragraph", children: [{ text: "The two great trekking corridors of Nepal attract different trekkers for different reasons. Here is a plain comparison to help you decide.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Short Version", type: "text" }] },
      { type: "paragraph", children: [{ text: "Choose Annapurna if: you want subtropical farmland, Gurung villages, natural hot springs, and you are based in Pokhara. Choose Everest if: you want the highest mountain in the world, Sherpa culture, the world's most famous glacier approach, and you have 14+ days.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Duration and Logistics", type: "text" }] },
      { type: "paragraph", children: [{ text: "The classic EBC trek is 14 days (12 days for the short version). It requires a mountain flight from Kathmandu to Lukla — 35 minutes in good weather, commonly delayed by cloud. The ABC trek is 11 days from Pokhara — no Lukla flight, no weather dependency for access. If your trip is time-limited or flight-averse, ABC is easier to plan.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Altitude", type: "text" }] },
      { type: "paragraph", children: [{ text: "EBC sleeping altitude reaches 5,000 m (Gorak Shep); Kala Patthar, the main viewpoint, is 5,545 m. ABC sleeping altitude is 4,130 m. EBC's altitude is a significant difference — your body is under greater stress for longer, the acclimatisation schedule is more important, and the AMS risk is higher. For first-time high-altitude trekkers, ABC is a safer introduction. EBC is accessible to anyone who is well-prepared, but it demands more.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Experience: What You Actually See", type: "text" }] },
      { type: "paragraph", children: [{ text: "EBC: The Khumbu Icefall looms above base camp. Everest's south face is not visible from EBC itself — the best view is from Kala Patthar the next morning. The route passes through Sherpa villages (Namche, Tengboche, Pheriche) with monasteries and yak pastures. The trail is busy in peak season; Namche in October has the feel of an Alpine resort town.", type: "text" }] },
      { type: "paragraph", children: [{ text: "ABC: You walk through tropical farmland, rhododendron forest, Gurung villages (Ghandruk is a highlight), and enter the Annapurna Sanctuary — a glacial amphitheatre walled by nine peaks above 7,000 m. The sanctuary sunrise, with Annapurna I and Machhapuchhre catching the first light, is one of Nepal's great moments. Jhinu Danda's natural hot springs on the descent are a civilised way to end a week of hiking.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Crowds", type: "text" }] },
      { type: "paragraph", children: [{ text: "EBC is busier than ABC in absolute numbers. The October–November peak sees many trekkers on the Lukla–Namche–EBC corridor. ABC's approach from Pokhara is busy but the sanctuary itself, once you pass MBC, has fewer people. Both are manageable.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Cost", type: "text" }] },
      { type: "paragraph", children: [{ text: "EBC costs roughly 15–20 % more than ABC due to the Lukla flights (USD 180–220 return), higher Sagarmatha National Park fee, and generally higher lodge prices at altitude. If budget matters, the Annapurna region offers better value for a similarly dramatic experience.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Verdict", type: "text" }] },
      { type: "paragraph", children: [{ text: "First trek in Nepal, limited altitude experience, based in Pokhara, 11–12 days: Annapurna Base Camp. Longer trip, want to stand as close as possible to the highest mountain on earth, have prior high-altitude experience: Everest Base Camp. Both are great treks. Neither is a bad choice.", type: "text" }] },
    ],
    "best-time-trek-nepal": [
      { type: "paragraph", children: [{ text: "Nepal's trekking calendar is shaped by the monsoon, the jet stream, and the altitude at which you plan to walk. Here is a plain-language guide to each season.", type: "text" }] },
      // existing content already has heading blocks - prepend intro and append practical section
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "The Monsoon Myth: What You Can Actually Do in June–September", type: "text" }] },
      { type: "paragraph", children: [{ text: "The monsoon is not a complete write-off for trekkers. The Kali Gandaki rain shadow (Mustang, Nar Phu, Dolpo) lies north of the Himalayan axis and receives only 20–30% of the rainfall of the southern slopes. Trek in Mustang in July and you will find blue skies while Pokhara sits in cloud. These restricted-area treks are more expensive but the June–August season is quieter and permit availability is better.", type: "text" }] },
      { type: "paragraph", children: [{ text: "The Khumbu and Annapurna can be trekked in the monsoon by experienced walkers who accept leeches below 2,500 m, wet trails, and reduced visibility. The upsides: lodges are half-price, trails are uncrowded, and the rhododendron-lined valleys are lush and green.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Practical Planning by Route", type: "text" }] },
      { type: "paragraph", children: [{ text: "Everest / Khumbu: October–November (clearest, busiest, most expensive), March–May (rhododendrons, fewer crowds than autumn), December–February (cold, quiet, some lodges closed above Namche in January). Avoid June–September unless you are experienced in monsoon conditions.", type: "text" }] },
      { type: "paragraph", children: [{ text: "Annapurna: October–November and March–May are the classic windows. December–February is cold but clear (Thorong La may require crampons). The ABC sanctuary approach is dangerous during heavy spring snowfall (February). Poon Hill is usable year-round.", type: "text" }] },
      { type: "paragraph", children: [{ text: "Langtang: Same as the Khumbu but slightly more precipitation. The valley opens up 2 hours from Kathmandu; no flight dependency.", type: "text" }] },
      { type: "paragraph", children: [{ text: "Restricted areas (Mustang, Nar Phu, Dolpo, Manaslu): Best October, March–June. These areas can be trekked in the monsoon due to the rain shadow.", type: "text" }] },
    ],
    "lukla-flights-weather": [
      { type: "paragraph", children: [{ text: "Lukla is one of the most dramatic airports in the world. Its runway is 527 m long, slopes upward at 12 degrees, ends at a stone wall, and sits at 2,845 m above sea level in the clouds above Phakding. Flights operate only in visual meteorological conditions (VMC), and weather in the Khumbu changes fast. Delays are part of Khumbu trekking culture; planning for them reduces frustration.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "The Morning Rule", type: "text" }] },
      { type: "paragraph", children: [{ text: "Almost all Lukla flights operate in the morning, typically 06:00–10:00 when valley cloud is lowest. By mid-morning, updrafts from the warmer valleys below push cloud over the runway. If a flight has not departed by 11:00, it almost certainly will not go that day. This means early airport arrivals (05:30 for a 06:00 departure) and long morning waits.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What Happens When a Flight is Cancelled?", type: "text" }] },
      { type: "paragraph", children: [{ text: "Airlines list you on the next available flight, which may be the following day if there is a queue. In peak season (October, November), 24–48 hour delays are common. After a multi-day weather event, the queue of stranded passengers fills Lukla's one teahouse hotel and all available camping spots. We build a 1-day weather buffer into every Everest itinerary. If the buffer is consumed and you have a flight home, we can consider a helicopter from Lukla to Kathmandu (USD 400–600) as a last resort. Travel insurance is essential.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Practical Tips", type: "text" }] },
      { type: "paragraph", children: [{ text: "1. Book a morning flight (always). 2. Keep the last 2 days of your Nepal trip as a Kathmandu buffer. 3. Do not book your international flight home less than 36 hours after your planned Lukla departure. 4. Keep a printed copy of your ticket, guide's number, and your agency's emergency contact. 5. Consider packing a down jacket in your carry-on luggage if checking your main bag on the domestic flight. 6. Download an offline map of Lukla town; your phone data may not work near the airport.", type: "text" }] },
    ],
    "mustang-monsoon-travel": [
      { type: "paragraph", children: [{ text: "Upper Mustang is one of the few places in Nepal where July is a good time to trek. The reason is geography.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "The Science", type: "text" }] },
      { type: "paragraph", children: [{ text: "The Himalayas form an almost continuous barrier that stops moisture-laden monsoon winds from reaching the Tibetan Plateau. The valleys that cut north of this barrier — the Kali Gandaki (Mustang), the Karnali (Dolpo), the Marsyangdi–Nar Phu — are in the meteorological rain shadow. Annual rainfall in Lo Manthang is around 200 mm; Pokhara, 100 km south, receives 3,900 mm. The desert plateau of Upper Mustang receives less than the Sahara.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What You Can Expect in July", type: "text" }] },
      { type: "paragraph", children: [{ text: "Clear skies in the morning, with some afternoon cloud building from the south. Temperatures at Lo Manthang (3,840 m) are mild: 10–18 °C by day, 2–8 °C at night. The main wind of the Kali Gandaki — a powerful northerly that blows from midday onward — is active year-round. Walk in the morning and you have it at your back. Cross-valley treks finish early.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Tiji Festival", type: "text" }] },
      { type: "paragraph", children: [{ text: "The Tiji festival in Lo Manthang takes place in May (the date shifts each year by the Tibetan calendar). It is a 3-day exorcism rite that re-enacts the defeat of a demon threatening the valley. Masked dances, trumpets, and the entire population of Lo Manthang gathered in the main square make it one of the great cultural spectacles in the Himalayas. Book 3–4 months in advance; accommodation fills entirely.", type: "text" }] },
    ],
    "namche-bazaar-acclimatization": [
      { type: "paragraph", children: [{ text: "Namche Bazaar (3,440 m) is the capital of the Khumbu and the last significant town before the high mountains. Almost every EBC trekker spends two nights here. How you use that time affects the rest of your trek.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "What Changes at Namche", type: "text" }] },
      { type: "paragraph", children: [{ text: "The altitude jump from Phakding (2,610 m) to Namche (3,440 m) — 830 m in a single day — is the most significant on the EBC route. Many trekkers feel the first symptoms of AMS on their first night in Namche: a mild headache, disturbed sleep, some loss of appetite. These are normal responses to the altitude. They usually pass by the second morning after the acclimatisation day hike.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "The Acclimatisation Day Hike", type: "text" }] },
      { type: "paragraph", children: [{ text: "The classic Namche acclimatisation hike climbs to the Everest View Hotel (3,962 m) or the ridge above it, gaining 500 m before returning to Namche to sleep low. The 'climb high, sleep low' principle means your body is exposed to 4,000 m but recovers at 3,440 m overnight. The Saturday market in Namche is worth seeing; local Sherpa and Tibetan traders bring goods from both sides of the border.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What to Do in Namche Beyond the Hike", type: "text" }] },
      { type: "paragraph", children: [{ text: "The Sagarmatha National Park Museum is a 30-minute walk from town and has well-presented exhibits on Sherpa culture and Himalayan geology. The Hillary School, the hospital, and the monastery are part of Namche's distinctive identity. For a town this high and remote, the services are remarkable: espresso cafes, climbing gear stores, a bakery, and a surprisingly reliable internet connection (satellite).", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Signs That Something Is Wrong", type: "text" }] },
      { type: "paragraph", children: [{ text: "Acclimatisation is working if your headache eases by the second morning and you feel noticeably better after the day hike. It is not working if your headache worsens despite rest, you cannot eat, feel breathless at rest, or cannot walk a straight line. These are warning signs that require an extra rest day at Namche or a descent to Phakding. Tell your guide immediately — do not minimise symptoms.", type: "text" }] },
    ],
    "packing-list-tea-house-trek": [
      { type: "paragraph", children: [{ text: "Tea house trekking in Nepal requires less kit than camping expeditions, but the right kit matters a lot at altitude. Here is what experienced Himalayan trekkers actually carry on a 14-day route like the EBC or Annapurna Circuit.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "The Essentials: What You Cannot Go Without", type: "text" }] },
      { type: "paragraph", children: [{ text: "Boots: broken-in waterproof trekking boots. This is the single item most worth spending money on. Blisters from new boots have ended treks. Wear them for 2–3 weeks before you fly. Sleeping bag: rated to at least −10 °C. Tea houses provide blankets at lower altitudes, but above 4,000 m you need your own bag. Down is lighter; synthetic works when damp. Trekking poles: bilateral poles are strongly recommended above 3,000 m. They reduce knee strain by 25% on steep descents and help on loose sections.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Layering System: What to Pack for the Clothing", type: "text" }] },
      { type: "paragraph", children: [{ text: "Base layer (moisture-wicking): 1 short-sleeve, 1 long-sleeve. Mid layer (insulation): a down or synthetic puffy jacket. Outer layer (weatherproof): hardshell jacket with hood, waterproof trousers for passes and high camps. Leg layers: 2 pairs of trekking trousers (zip-offs are versatile). One fleece or warm mid-layer for evenings. Thermal base layer for sleeping above 4,000 m. Warm hat and buff. Liner gloves plus a heavier glove or mitten for Thorong La, Larkya La, or the EBC plateau.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What to Rent in Kathmandu vs What to Bring", type: "text" }] },
      { type: "paragraph", children: [{ text: "Rent: down jacket (USD 2–3/day), sleeping bag (USD 1–2/day), trekking poles (USD 1–2/day), crampons if needed. Thamel has an entire street of rental shops with reliable stock. Buy in Kathmandu: backup gaiter, extra buff, wool socks (North Face and similar brands have genuine stockists in Thamel). Bring from home: boots, any prescription medication, your own water filter or purification tablets (reduces plastic bottle purchases).", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Electronics and Charging", type: "text" }] },
      { type: "paragraph", children: [{ text: "Above Namche, charging costs USD 2–5 per device per session. A power bank (20,000 mAh) is essential. Camera charger, phone cable, universal adapter. Offline maps (Maps.me or Gaia GPS with the Nepal trekking layer) work without data. Download before you fly.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What You Can Leave Behind", type: "text" }] },
      { type: "paragraph", children: [{ text: "Laptop. Heavy guidebook (PDF on phone). More than 2 cotton items (cotton holds moisture and dries slowly at altitude). Full-sized toiletries — small or tablet format. Any non-essential weight above 10 kg day-pack weight.", type: "text" }] },
    ],
    "prepare-first-himalayan-trek": [
      { type: "paragraph", children: [{ text: "First Himalayan trek advice falls into two categories: fitness and psychology. Both matter. Here is what actually prepares people, based on years of guiding in Nepal.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "Fitness: What to Train, Not Just How Much", type: "text" }] },
      { type: "paragraph", children: [{ text: "The most important adaptation for Himalayan trekking is cardiovascular endurance — specifically, the ability to work aerobically for 5–7 hours at moderate effort. The gradient is relentless. Hill running, stair climbing, cycling with resistance, and weighted uphill walks all build this. Gym fitness (bench press, isolation exercises) does not transfer well. Prioritise sustained aerobic output over short-burst intensity.", type: "text" }] },
      { type: "paragraph", children: [{ text: "Start 8–12 weeks out. Week 1–4: build base with 45-minute sessions 4× per week. Week 5–8: add weekend day hikes (3–5 hours) with a 7–10 kg loaded pack. Week 9–12: increase hike duration to 6 hours and test your boots and kit. The two weeks before you fly: taper — shorter sessions, focus on sleep and hydration.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What to Eat and Drink on Trek", type: "text" }] },
      { type: "paragraph", children: [{ text: "Dal bhat is the standard Nepali plate and genuinely good trekking food: rice, lentil soup, vegetable curry, and pickle. It is filling, warm, and reliable at any altitude lodge. Eat it at lunch and dinner rather than pasta or noodles — the energy release is better sustained. Drink 3–4 litres of water per day. Use a filter bottle or purification tablets; don't buy plastic. Avoid alcohol above 3,000 m — it suppresses breathing and worsens AMS.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Mental Preparation", type: "text" }] },
      { type: "paragraph", children: [{ text: "Himalayan trekking involves days when you feel worse at altitude, weather delays, basic toilet facilities, cold nights, and sore legs. Most people are surprised by how manageable these things are when they encounter them — trekking culture in Nepal is warm and the mountains are genuinely magnificent. The main mental challenge is patience: accepting slow progress, weather windows, and acclimatisation schedules. Those who try to push through symptoms or rush the schedule are the ones who end up evacuated.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Before You Fly: The Checklist", type: "text" }] },
      { type: "paragraph", children: [{ text: "1. Travel insurance with helicopter evacuation cover (confirmed in writing). 2. Vaccinations: Hep A, Typhoid recommended; check rabies, Japanese encephalitis if doing jungle or wildlife areas. 3. Medications: paracetamol, ibuprofen, Loperamide (stomach), oral rehydration salts, blister kit, water purification. Diamox only if prescribed. 4. Nepal visa: on arrival at TIA — USD 40 for 30 days, cash or credit card. 5. Emergency contacts written on paper, carried in your pack and left with someone at home.", type: "text" }] },
    ],
    "responsible-trekking-restricted-areas": [
      { type: "paragraph", children: [{ text: "Nepal's restricted areas — Upper Mustang, Dolpo, Nar Phu, Tsum Valley, Kanchenjunga, and others — require additional permits and licensed guides. The restrictions exist for good reasons: cultural protection, environmental management, and limiting the negative effects of mass tourism on communities that have survived for centuries without it.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "What 'Restricted Area' Actually Means", type: "text" }] },
      { type: "paragraph", children: [{ text: "Restricted Area Permits are issued by the Department of Immigration in Kathmandu. They require a licensed trekking guide — not just a local — from a registered agency. The RAP fee (USD 10–500 per week depending on the area) funds conservation and community development. Without the permit, entry is refused at checkpoints. The permit also means your itinerary is registered with the authorities; if something goes wrong, search and rescue knows roughly where you are.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Cultural Respect in Remote Communities", type: "text" }] },
      { type: "paragraph", children: [{ text: "The villages of Nar, Phu, Lo Manthang, and the Tsum Valley have maintained their traditions partly through the barrier of remoteness. Visitors bring economic opportunity but also cultural disruption. Walk around, not through, religious sites. Ask before photographing. Do not give sweets or money to children — this creates a problematic dynamic between locals and tourists that takes years to undo. Bring a small gift for the household where you stay (tea, spices, school supplies), not cash. Learn a few words of Nepali: Namaste, Dhanyabad (thank you), Bistari (slowly).", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Waste and Plastic", type: "text" }] },
      { type: "paragraph", children: [{ text: "Pack out everything you pack in. Plastics in remote valleys cannot be recycled or burned cleanly — they accumulate. Carry a reusable water bottle and filter or purification tablets. Avoid individually wrapped snacks where alternatives exist. Buy local: dal bhat supports the lodge owner; a Pringles can stays in the valley for years.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Responsible Tips", type: "text" }] },
      { type: "paragraph", children: [{ text: "Pay your guide and porter fair wages and respect their rest, meal times, and load limits (20 kg per porter). The 2015 earthquake killed hundreds of Sherpa porters whose employers did not insist on insurance. Our porters are insured; check that any agency you book with does the same.", type: "text" }] },
    ],
    "tea-house-vs-camping": [
      { type: "paragraph", children: [{ text: "Nepal's trekking infrastructure falls into two distinct styles: tea house (lodge) trekking and camping (expedition) trekking. The right choice depends on your route, budget, and preferences.", type: "text" }] },
      ...(existing || []),
      { type: "heading", level: 2, children: [{ text: "Tea House Trekking: What it Is", type: "text" }] },
      { type: "paragraph", children: [{ text: "Tea house trekking uses a chain of family-run lodges — trekkers' hotels — along established routes. You sleep in simple twin rooms, eat in the communal dining room, and move from lodge to lodge with a daypack and a guide. No camping gear is required. The logistics are streamlined: you show up, eat dal bhat, sleep, repeat. Tea house trekking is possible on most routes in the Khumbu, Annapurna, Langtang, and Manaslu regions.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "What Tea Houses Actually Look Like", type: "text" }] },
      { type: "paragraph", children: [{ text: "On popular routes (EBC, ABC, Annapurna Circuit), lodges have improved dramatically since 2000. Many have private en-suite rooms, solar-heated showers, charging stations, and Wi-Fi (slow but functional). On remote routes (Dolpo, Kanchenjunga), lodges are basic family guesthouses — shared toilets, cold water, generator-powered electricity for a few hours. The standard of the lodge tracks the popularity of the trail.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Camping Trekking: What it Is", type: "text" }] },
      { type: "paragraph", children: [{ text: "Camping trekking carries all equipment — tents, kitchen, sleeping mats, food — in a larger team with a cook and kitchen staff in addition to guides and porters. It is used for: routes with no lodge infrastructure (remote valleys, expedition approaches), groups that want specific menus, and peak climbing approaches where high-altitude camps are required. It costs more and involves more people, but gives complete flexibility.", type: "text" }] },
      { type: "heading", level: 2, children: [{ text: "Which is Right for You?", type: "text" }] },
      { type: "paragraph", children: [{ text: "Tea house: for 95% of Nepal's standard treks, tea house is the right choice. It is more comfortable, cheaper, and supports more local families. Camping: for peak climbing, remote restricted-area treks with minimal lodge infrastructure, groups of 8+ who want controlled food, or travellers who want the purist mountain experience.", type: "text" }] },
    ],
  };

  // Merge: if the existing content is thin (< 3 blocks), replace; otherwise return as-is
  const existing_arr = Array.isArray(existing) ? existing : [];
  const enrichment = enrichments[slug];
  if (!enrichment) return existing_arr; // no enrichment available, keep existing

  // Always use the enriched version — existing content is thin (4–8 blocks)
  return enrichment;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const raw = fs.readFileSync(FIXTURE_PATH, "utf8");
  const fixture = JSON.parse(raw);

  // Update meta notice
  fixture.meta.notice = "Enriched content (Phase 5): Q&A blocks, practical trip fields, and expanded blog posts. Pixabay images are added separately via the Strapi API.";

  // --- Enrich trips ---
  const trips: Trip[] = fixture.collections["api::trip.trip"];
  for (const trip of trips) {
    const { slug, service_type, difficulty, max_altitude_m, duration_days, region, destination_ref } = trip;
    const dest = (destination_ref ?? "nepal").toLowerCase();
    const reg = (region ?? "").toLowerCase();

    if (!trip.qa_blocks || trip.qa_blocks.length === 0) {
      trip.qa_blocks = buildQABlocks(trip);
    }
    if (!trip.altitude_safety) {
      trip.altitude_safety = getAltitudeSafety(max_altitude_m ?? 3500);
    }
    if (!trip.insurance_note) {
      trip.insurance_note = getInsuranceNote(max_altitude_m ?? 3500);
    }
    if (!trip.visa_info) {
      trip.visa_info = getVisaInfo(dest);
    }
    if (!trip.fitness_level) {
      trip.fitness_level = getFitnessLevel(difficulty ?? "moderate", duration_days ?? 14, max_altitude_m ?? 3500);
    }
    if (!trip.accommodation) {
      trip.accommodation = getAccommodation(service_type, difficulty, dest);
    }
    if (!trip.meals) {
      trip.meals = getMeals(service_type);
    }
    if (!trip.transportation) {
      trip.transportation = getTransportation(reg, service_type);
    }
  }

  // --- Enrich blog posts ---
  const blogs: any[] = fixture.collections["api::blog.blog"];
  for (const blog of blogs) {
    const enriched = buildBlogContent(blog.slug, blog.content);
    if (enriched !== blog.content) {
      blog.content = enriched;
    }
  }

  if (!WRITE) {
    // Preview
    console.log("=== PREVIEW (first 3 trips, qa_blocks count, altitude_safety length) ===");
    for (const t of trips.slice(0, 5)) {
      console.log(`  ${t.title}: qa_blocks=${t.qa_blocks.length}, alt_safety=${t.altitude_safety?.length ?? 0} chars`);
    }
    console.log(`\nTotal trips: ${trips.length}`);
    console.log(`Trips with qa_blocks: ${trips.filter((t) => t.qa_blocks?.length > 0).length}`);
    console.log(`Trips with altitude_safety: ${trips.filter((t) => t.altitude_safety).length}`);
    console.log(`Trips with visa_info: ${trips.filter((t) => t.visa_info).length}`);
    console.log(`\nBlog posts:`);
    for (const b of blogs) {
      const chars = JSON.stringify(b.content || []).length;
      console.log(`  ${b.title?.substring(0, 50)}: ${chars} chars`);
    }
    console.log("\nRun with --write to apply changes.");
    return;
  }

  // Backup
  if (!NO_BACKUP) {
    const backupPath = FIXTURE_PATH.replace(".json", `.phase5-backup-${Date.now()}.json`);
    fs.copyFileSync(FIXTURE_PATH, backupPath);
    console.log(`Backed up to: ${path.basename(backupPath)}`);
  }

  // Write
  fs.writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2), "utf8");
  console.log("Enriched fixture written to:", FIXTURE_PATH);
  console.log(`  ${trips.length} trips (${trips.filter((t) => t.qa_blocks?.length > 0).length} with qa_blocks)`);
  console.log(`  ${blogs.length} blog posts enriched`);
}

main().catch((err) => { console.error(err); process.exit(1); });
