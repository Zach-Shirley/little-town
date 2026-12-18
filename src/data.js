// Little Town: static game data. No DOM here; shared by the game and the headless mayor.
export const GAME_ID = 'little-town';
export const SAVE_KEY = 'little-town:save';
export const SETTINGS_KEY = 'little-town:settings';
export const SAVE_VERSION = 1;

export const MAP_W = 64, MAP_H = 64, PLOT = 16, PLOTS_X = 4, PLOTS_Y = 4;
export const DAYS_PER_MONTH = 30;
export const DAY_MS_1X = 700; // one month = 21 s at 1x, one year = 4.2 min
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const T = { GRASS: 0, WATER: 1, FOREST: 2, SAND: 3 };
export const K = { EMPTY: 0, ROAD: 1, ZONE: 2, BLD: 3, PART: 4 };
export const Z = { NONE: 0, R: 1, C: 2, I: 3 };
export const ZNAME = ['', 'Homes', 'Shops', 'Workshops'];

// Residents (R) or jobs (C, I) per development level 0..5
export const ZCAP = { 1: [0, 4, 12, 28, 60, 110], 2: [0, 3, 8, 18, 36, 70], 3: [0, 6, 14, 28, 50, 80] };
// Level gates. Homes and shops need land value; workshops need education from level 4.
export const LEVEL_REQ = [null, { m: 0, lv: 0 }, { m: 0, lv: 25 }, { m: 2, lv: 38 }, { m: 4, lv: 55 }, { m: 6, lv: 70 }];
export const IND_REQ = [null, { m: 0 }, { m: 0 }, { m: 2 }, { m: 4, edu: true }, { m: 6, edu: true }];

export const COST = { road: 10, avenue: 40, bridge: 60, zone: 5, clear: 5 };
export const AVENUE_M = 2; // avenues unlock at Town
// trips per resident/job, transit share kept, capacity per road level, through-traffic gain, jam threshold
export const TRAFFIC = { trips: [0, 0.45, 0.65, 0.55], transit: 0.65, cap: [40, 130], through: 0.04, jam: 1.5 };
export const ROAD_UPKEEP = 0.25; // per tile per month
export const INC = { r: 6, c: 6, i: 5 }; // $ per resident/job per month per 100% tax
export const GROW = { every: 14, up: 0.5, attract0: 20, attractM: 45, lvlExp: 1, imm0: 24, immM: 4.2 }; // imm: newcomers per month // zone tiles checked every N days; level-up speed

// Coverage kinds that feed happiness and land value
export const COV = ['park', 'edu', 'health', 'fire', 'police', 'transit'];

// Buildings players place. m = milestone index that unlocks it.
export const BUILDINGS = {
  wind:     { name: 'Wind Turbine', cat: 'power', size: 1, cost: 600, upkeep: 12, power: 30, m: 0, icon: '🌬️', color: '#e8eef2', desc: 'Clean power for about 30 small homes. Power travels along roads.' },
  tower:    { name: 'Water Tower', cat: 'water', size: 1, cost: 500, upkeep: 10, water: 30, m: 0, icon: '💧', color: '#7fb8e6', desc: 'Water for about 25 small homes. Water travels along roads.' },
  park:     { name: 'Park', cat: 'service', size: 1, cost: 150, upkeep: 3, cov: 'park', r: 3, m: 0, icon: '🌳', color: '#5fbf5a', desc: 'Raises land value and happiness nearby.' },
  school:   { name: 'School', cat: 'service', size: 1, cost: 1400, upkeep: 40, cov: 'edu', r: 8, m: 1, icon: '🎒', color: '#f2c14e', desc: 'Education coverage. Raises land value.' },
  clinic:   { name: 'Clinic', cat: 'service', size: 1, cost: 1200, upkeep: 35, cov: 'health', r: 8, m: 1, icon: '🩺', color: '#7fd0c4', desc: 'Health coverage. Keeps people happy and helps in flu season.' },
  fire:     { name: 'Fire Station', cat: 'service', size: 1, cost: 1100, upkeep: 30, cov: 'fire', r: 9, m: 1, icon: '🚒', color: '#e0533d', desc: 'Puts out fires and helps after storms.' },
  pump:     { name: 'Water Pump', cat: 'water', size: 1, cost: 1500, upkeep: 25, water: 150, m: 1, needsWater: true, icon: '🚰', color: '#4a90c9', desc: 'Lots of water. Must touch a lake or river.' },
  police:   { name: 'Police Station', cat: 'service', size: 1, cost: 1200, upkeep: 30, cov: 'police', r: 9, m: 2, icon: '🚓', color: '#3d5a99', desc: 'Keeps crime down. Raises land value.' },
  plaza:    { name: 'Town Plaza', cat: 'service', size: 2, cost: 1600, upkeep: 15, cov: 'park', r: 6, m: 2, icon: '⛲', color: '#cfc4a8', desc: 'A big green square. Wide park coverage.' },
  coal:     { name: 'Coal Plant', cat: 'power', size: 2, cost: 3500, upkeep: 80, power: 400, pol: 30, m: 2, icon: '🏭', color: '#6b6b6b', desc: 'Cheap, strong power, but heavy pollution.' },
  highschool:{ name: 'High School', cat: 'service', size: 2, cost: 6000, upkeep: 110, cov: 'edu', r: 14, m: 3, icon: '🎓', color: '#e8a93c', desc: 'Wide education coverage.' },
  hospital: { name: 'Hospital', cat: 'service', size: 2, cost: 6500, upkeep: 120, cov: 'health', r: 14, m: 3, icon: '🏥', color: '#f7f7f7', desc: 'Wide health coverage.' },
  bus:      { name: 'Bus Depot', cat: 'service', size: 1, cost: 3000, upkeep: 60, cov: 'transit', r: 11, m: 3, icon: '🚌', color: '#3fae9f', desc: 'Transit coverage. Raises land value and cuts traffic pollution.' },
  train:    { name: 'Train Station', cat: 'service', size: 2, cost: 12000, upkeep: 150, cov: 'transit', r: 12, m: 4, icon: '🚉', color: '#9a6a4e', desc: 'Transit coverage. On a road linked to a neighbour town, trains bring commuters to fill empty jobs.', train: true },
  solar:    { name: 'Solar Farm', cat: 'power', size: 2, cost: 6000, upkeep: 60, power: 350, m: 4, icon: '☀️', color: '#2b3e66', desc: 'Clean, strong power.' },
  treatment:{ name: 'Water Works', cat: 'water', size: 2, cost: 8000, upkeep: 120, water: 900, m: 4, icon: '🌊', color: '#3a7cb8', desc: 'A big water plant. Works anywhere.' },
  library:  { name: 'Library', cat: 'service', size: 1, cost: 3500, upkeep: 50, cov: 'edu', r: 10, m: 4, icon: '📚', color: '#a8744f', desc: 'Education coverage and a little happiness.', hap: 1 },
  firehq:   { name: 'Fire HQ', cat: 'service', size: 2, cost: 8000, upkeep: 140, cov: 'fire', r: 18, m: 5, icon: '🧯', color: '#c4402d', desc: 'Wide fire coverage.' },
  policehq: { name: 'Police HQ', cat: 'service', size: 2, cost: 8000, upkeep: 140, cov: 'police', r: 18, m: 5, icon: '👮', color: '#2c4580', desc: 'Wide police coverage.' },
  stadium:  { name: 'Stadium', cat: 'landmark', size: 2, cost: 25000, upkeep: 200, m: 5, icon: '🏟️', color: '#d9d9d9', desc: 'Landmark. +4 happiness city-wide, shops do better.', hap: 4, cdem: 0.1 },
  university:{ name: 'University', cat: 'service', size: 2, cost: 30000, upkeep: 280, cov: 'edu', r: 22, m: 6, icon: '🏛️', color: '#b89a6a', desc: 'Huge education coverage. Landmark: +2 happiness.', hap: 2 },
  metro:    { name: 'Metro Station', cat: 'service', size: 1, cost: 9000, upkeep: 120, cov: 'transit', r: 16, m: 6, icon: '🚇', color: '#7d4fbf', desc: 'Wide transit coverage.' },
  airport:  { name: 'Airport', cat: 'landmark', size: 2, cost: 60000, upkeep: 450, m: 7, icon: '✈️', color: '#c8ccd2', desc: 'Landmark. Boosts shop and workshop demand.', cdem: 0.15, idem: 0.2, hap: 1 },
  fusion:   { name: 'Fusion Plant', cat: 'power', size: 2, cost: 40000, upkeep: 350, power: 3000, m: 7, icon: '⚛️', color: '#8fd6ff', desc: 'Enormous clean power.' },
  monument: { name: 'Sky Spire', cat: 'landmark', size: 2, cost: 90000, upkeep: 300, m: 7, icon: '🗼', color: '#e6d27a', desc: 'Landmark. +5 happiness city-wide.', hap: 5 },
  cityhall: { name: 'Grand Hall', cat: 'landmark', size: 2, cost: 150000, upkeep: 400, m: 8, icon: '🏰', color: '#f0e6d2', desc: 'Landmark. +6 happiness and +10% tax income.', hap: 6, taxBoost: 0.1 },
};
export const BUILDING_ORDER = Object.keys(BUILDINGS);

export const MILESTONES = [
  { name: 'Hamlet', pop: 0, plots: 0, grant: 0 },
  { name: 'Village', pop: 150, plots: 1, grant: 3000 },
  { name: 'Town', pop: 600, plots: 1, grant: 5000 },
  { name: 'Large Town', pop: 1500, plots: 2, grant: 8000 },
  { name: 'Small City', pop: 3500, plots: 2, grant: 12000 },
  { name: 'City', pop: 7000, plots: 2, grant: 20000 },
  { name: 'Large City', pop: 12000, plots: 2, grant: 30000 },
  { name: 'Metropolis', pop: 19000, plots: 2, grant: 50000 },
  { name: 'Capital', pop: 28000, plots: 2, grant: 80000 },
  { name: 'Grand Capital', pop: 40000, plots: 0, grant: 150000 },
];

// Seasons by month: Dec-Feb winter, Mar-May spring, Jun-Aug summer, Sep-Nov autumn.
export const SEASONS = [
  { id: 'winter', icon: '❄️', name: 'Winter', pw: 1.15, wm: 1, imm: 0.9, c: 0, i: 0, desc: 'Homes use 15% more power for heating, and slightly fewer people move in.' },
  { id: 'spring', icon: '🌸', name: 'Spring', pw: 1, wm: 1, imm: 1.1, c: 0, i: 0, desc: 'Slightly more people move in.' },
  { id: 'summer', icon: '☀️', name: 'Summer', pw: 1, wm: 1.15, imm: 1, c: 0.08, i: 0, desc: 'Water use is up 15%, and shops are busier.' },
  { id: 'autumn', icon: '🍂', name: 'Autumn', pw: 1, wm: 1, imm: 1, c: 0, i: 0.08, desc: 'Harvest time: workshops are busier.' },
];
export const seasonOf = m => Math.floor(((m + 1) % 12) / 3);
// Frostvale: winter runs Nov-Mar and bites harder
export const FROST_WINTER = { ...SEASONS[0], name: 'Hard winter', pw: 1.35, imm: 0.8, desc: 'Homes use 35% more power for heating, and fewer people move in.' };
export const frostSeasonOf = m => m >= 10 || m <= 2 ? 0 : m <= 4 ? 1 : m <= 7 ? 2 : 3;
export function plotPrice(owned) { return Math.round(6000 * Math.pow(1.3, Math.max(0, owned - 2)) / 100) * 100; }

// Disasters: fires burn `burn` days and may spread; crews cost `crew` each; quake repairs cost `repair` of the build price.
export const DISASTER = { burn: 18, spread: 0.06, maxFires: 20, crew: 150, repair: 0.3 };

// Transit: riders are covered residents x ride, each paying fare a month. A linked Train Station brings up to
// commute0 + commuteL per linked town commuters (per station, at most 2 stations count) to fill empty jobs.
export const TRANSIT = { ride: 0.35, fare: 0.25, commute0: 250, commuteL: 120, maxStations: 2 };

// Neighbour towns, one past each map edge (0 north, 1 east, 2 south, 3 west). A road from your network to that edge links them.
// Utility neighbours cover a shortage (up to cap0 + capM per milestone, paid per unit used each month) and buy your spare units.
export const TRADE = { pBuy: 1.6, wBuy: 1.3, pSell: 0.25, wSell: 0.2, cap0: 120, capM: 50, mkt: 0.12, ind: 0.12, indTax: 0.15 };
export const NEIGHBOUR_ROLES = {
  power:    { icon: '⚡', what: 'Power town', desc: 'Sells you power when you run short and buys your spare power.' },
  water:    { icon: '💧', what: 'Water town', desc: 'Sells you water when you run short and buys your spare water.' },
  market:   { icon: '🛍️', what: 'Market town', desc: 'Its shoppers drive over: more demand for shops.' },
  industry: { icon: '⚙️', what: 'Mill town', desc: 'Buys your goods: more workshop demand and +15% workshop taxes.' },
};
export const NEIGHBOUR_NAMES = ['Ashford', 'Millbrook', 'Pinecrest', 'Harrow Bay', 'Elmstead', 'Stonebridge', 'Fernvale', 'Oakhurst', 'Redmoor', 'Willowby', 'Brackenridge', 'Larkfield'];
export const EDGE_NAMES = ['north', 'east', 'south', 'west'];

// Challenge scenarios: a goal milestone by a deadline, with a twist. Deadlines were checked with tools/mayor.mjs (SCEN=<id>).
export const SCENARIOS = [
  { id: 'shoestring', icon: '🪙', name: 'Shoestring', desc: 'Start with only $3,000. Reach Large Town within 7 years.', money: 3000, goal: 3, years: 7 },
  { id: 'boomtown', icon: '🚀', name: 'Boomtown', desc: 'Investors are watching. Reach Small City within 11 years.', goal: 4, years: 11 },
  { id: 'green', icon: '🌱', name: 'Green Valley', desc: 'Coal plants are banned here. Reach City within 20 years.', goal: 5, years: 20, noCoal: true },
  { id: 'crossroads', icon: '🧭', name: 'Crossroads', desc: 'Link all four neighbouring towns by road and reach Small City within 15 years. You start with $25,000 and 2 extra land plots to buy.', money: 25000, goal: 4, years: 15, links: 4, plots: 2 },
  { id: 'frost', icon: '🏔️', name: 'Frostvale', desc: 'Winters here run from November to March: homes use 35% more power for heating and fewer people move in. You start as the snow arrives. Reach Large Town within 6 years.', goal: 3, years: 6, frost: true, m0: 10 },
  { id: 'stormy', icon: '⛈️', name: 'Stormy Shores', desc: 'Fires, storms and floods come three times as often and start early. Reach Large Town within 6 years.', goal: 3, years: 6, dis: 3 },
];

export const ACHIEVEMENTS = [
  { id: 'road', name: 'Groundbreaking', desc: 'Build your first road.' },
  { id: 'home', name: 'Welcome Home', desc: 'Your first residents move in.' },
  { id: 'm1', name: 'Village Green', desc: 'Reach Village.' },
  { id: 'm2', name: 'On the Map', desc: 'Reach Town.' },
  { id: 'm4', name: 'Skyline', desc: 'Reach Small City.' },
  { id: 'm5', name: 'City Lights', desc: 'Reach City.' },
  { id: 'm7', name: 'Metropolis', desc: 'Reach Metropolis.' },
  { id: 'm9', name: 'Grand Capital', desc: 'Reach the final milestone.' },
  { id: 'employ', name: 'Everyone Works', desc: 'Unemployment under 3% with 500+ people.' },
  { id: 'happy', name: 'Sunny Disposition', desc: 'Happiness 85+ with 1,000+ people.' },
  { id: 'rich', name: 'Deep Pockets', desc: 'Hold $100,000.' },
  { id: 'land', name: 'Land Baron', desc: 'Own all 16 plots of land.' },
  { id: 'storm', name: 'Weathered', desc: 'Get through a storm.' },
  { id: 'festival', name: 'Party Planner', desc: 'Hold a festival.' },
  { id: 'decade', name: 'Ten Years On', desc: 'Serve as mayor for 10 years.' },
  { id: 'fifty', name: 'Half a Century', desc: 'Serve as mayor for 50 years.' },
  { id: 'lvl5', name: 'Tall Order', desc: 'Grow a level 5 building.' },
  { id: 'stadium', name: 'Game Day', desc: 'Build a Stadium.' },
  { id: 'green', name: 'Clean Grid', desc: 'Run 1,000+ power demand with no coal.' },
  { id: 'served', name: 'Well Served', desc: 'Every service covers 90% of homes, with 2,000+ people.' },
  { id: 'bridge', name: 'Over Troubled Water', desc: 'Build a bridge.' },
  { id: 'roads', name: 'Road Warrior', desc: 'Own 500 road tiles.' },
  { id: 'fires', name: 'Brave Crews', desc: 'Put out 10 fires.' },
  { id: 'spire', name: 'Reach for the Sky', desc: 'Build the Sky Spire.' },
  { id: 'avenue', name: 'Wide Load', desc: 'Build or upgrade to an Avenue.' },
  { id: 'flow', name: 'Smooth Commute', desc: 'No traffic jams with 10,000+ people.' },
  { id: 'crews', name: 'First Responders', desc: 'Send fire crews to 5 fires.' },
  { id: 'sandbag', name: 'High and Dry', desc: 'Sandbag the waterfront before a flood.' },
  { id: 'quake', name: 'Back on Its Feet', desc: 'Repair everything an earthquake broke.' },
  { id: 'challenge', name: 'Challenger', desc: 'Complete a challenge scenario.' },
  { id: 'neighbour', name: 'Good Neighbours', desc: 'Link a road to a neighbouring town.' },
  { id: 'crossroads', name: 'Crossroads', desc: 'Link all four neighbouring towns.' },
  { id: 'thaw', name: 'Thaw', desc: 'Win the Frostvale challenge.' },
  { id: 'commuters', name: 'All Aboard', desc: 'Bring 500 commuters by train in one month.' },
  { id: 'exporter', name: 'Exporter', desc: 'Earn $500 in one month selling power and water.' },
];
