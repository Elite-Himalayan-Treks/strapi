import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  itineraryLength,
  parseBulletList,
  parseGearList,
  parseItinerary,
  parseMaxAltitude,
  parseSeasons,
  serviceTypeFor,
} from './trip-legacy-parse.ts';

test('bullet list: all lines must be bullets', () => {
  assert.deepEqual(parseBulletList('- One\n- Two (2,000 m)\n\n* Three'), ['One', 'Two (2,000 m)', 'Three']);
  assert.equal(parseBulletList('- One\nplain line'), null);
  assert.equal(parseBulletList('  '), null);
});

const ITIN = `Day 1: Arrive Kathmandu (1,400 m)
Meet at the airport and transfer to the hotel.
Meals: Welcome tea | Overnight: Hotel, Kathmandu

Day 2: Fly to Lukla, trek to Phakding (2,610 m)
Walking: 3–4 hours
Early mountain flight into Lukla.
Descend to the riverside lodges.
Meals: B/L/D | Overnight: Tea house, Phakding

Day 3-4: Namche Bazaar and acclimatisation day
Distance: 10 km
Overnight: Tea house, Namche`;

test('itinerary: parses headers, altitude, walking, meals, overnight, ranges', () => {
  const days = parseItinerary(ITIN);
  assert.ok(days);
  assert.equal(days.length, 3);
  assert.deepEqual(days[0], {
    day: '1', title: 'Arrive Kathmandu', altitude: '1,400 m', walking_hours: null, distance: null,
    description: 'Meet at the airport and transfer to the hotel.', meals: 'Welcome tea', accommodation: 'Hotel, Kathmandu',
  });
  assert.equal(days[1].walking_hours, '3–4 hours');
  assert.equal(days[1].description, 'Early mountain flight into Lukla.\nDescend to the riverside lodges.');
  assert.equal(days[2].day, '3-4');
  assert.equal(days[2].altitude, null);
  assert.equal(days[2].distance, '10 km');
  assert.equal(days[2].accommodation, 'Tea house, Namche');
  assert.equal(itineraryLength(days), 4);
});

test('itinerary: not clean when days skip, go backwards, or text precedes day 1', () => {
  assert.equal(parseItinerary('Day 1: A\nDay 3: B'), null);
  assert.equal(parseItinerary('Day 2: A'), null);
  assert.equal(parseItinerary('Intro text\nDay 1: A'), null);
  assert.equal(parseItinerary(''), null);
});

test('max altitude: highest figure, commas, junk ignored', () => {
  assert.equal(parseMaxAltitude('5545m (Kala Patthar)'), 5545);
  assert.equal(parseMaxAltitude('5143m (Sele La) / 5140m (Pang Pema)'), 5143);
  assert.equal(parseMaxAltitude('3120m (Dochula) / 3120m+ (Tiger’s Nest ~3,120 m)'), 3120);
  assert.equal(parseMaxAltitude('1400m'), 1400);
  assert.equal(parseMaxAltitude('150m'), 150);
  assert.equal(parseMaxAltitude('Walking: 30 m climb'), null);
  assert.equal(parseMaxAltitude('about 12000m'), null);
  assert.equal(parseMaxAltitude(null), null);
});

test('gear: comma sentence keeps parenthesised commas; bullets pass through', () => {
  assert.deepEqual(
    parseGearList('Boots, sunglasses (cat. 3, or 4), SPF 50, headlamp.'),
    ['Boots', 'Sunglasses (cat. 3, or 4)', 'SPF 50', 'Headlamp'],
  );
  assert.deepEqual(parseGearList('- Boots\n- Poles'), ['Boots', 'Poles']);
  assert.equal(parseGearList('Just bring warm clothes.'), null);
});

test('seasons: ranges, wrap-around, year-round, notes ignored', () => {
  assert.deepEqual(parseSeasons('March–May, October–November'), ['spring', 'autumn']);
  assert.deepEqual(parseSeasons('March–November'), ['spring', 'summer-monsoon', 'autumn']);
  assert.deepEqual(parseSeasons('October–May (avoid peak monsoon flooding)'), ['spring', 'autumn', 'winter']);
  assert.deepEqual(parseSeasons('Year-round; clearest in Oct–Nov and Mar–Apr'), ['spring', 'summer-monsoon', 'autumn', 'winter']);
  assert.deepEqual(
    parseSeasons('March–May, October–November (Janai Purnima festival in summer is busy and wet)'),
    ['spring', 'autumn'],
  );
  assert.deepEqual(parseSeasons('March–May, September–November, also possible in winter'), ['spring', 'autumn', 'winter']);
  assert.deepEqual(parseSeasons('May–September (monsoon rain-shadow)'), ['spring', 'summer-monsoon', 'autumn']);
  assert.equal(parseSeasons('whenever you like'), null);
});

test('service type from activity', () => {
  assert.equal(serviceTypeFor('trekking'), 'trekking');
  assert.equal(serviceTypeFor('peak-climbing'), 'peak-climbing');
  assert.equal(serviceTypeFor('cultural-tours'), 'tour');
  assert.equal(serviceTypeFor('pilgrimage'), 'tour');
  assert.equal(serviceTypeFor(null), 'trekking');
});
