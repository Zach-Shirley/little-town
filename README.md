# Little Town

A compact city-building sim for the browser. Lay roads, zone homes, shops and workshops, keep power, water and services flowing, and grow a hamlet into a Grand Capital.

**Play:** https://zach-shirley.github.io/little-town/

- Roads carry power and water; zones grow on their own when the demand bars say people want them.
- Parks, schools, clinics, fire and police cover circles that raise land value and happiness. Land value lets buildings grow taller.
- Ten milestones unlock buildings, taller levels and land plots to buy. Taxes, upkeep and an optional loan make up the budget.
- Storms, festivals, heat waves, flu seasons and tourists keep things lively.
- Six challenge scenarios (Shoestring, Boomtown, Green Valley, Crossroads, Frostvale, Stormy Shores): reach a milestone before the deadline, with your best times kept.
- Disasters need a response: fires spread until a station covers them or you send crews, floods hit river and lake shores unless you sandbag, and earthquakes knock out facilities until you repair them. They can be turned off in the menu.
- Four neighbouring towns wait past the map edges. Run a road to an edge to link one: power and water towns cover shortages and buy your spare, a market town brings shoppers, a mill town buys your goods. A Train Station on a linked road brings commuters to fill empty jobs, and transit riders pay fares.
- Four seasons change the map and the town: snow and bare trees with more power needed for heating in winter, blossom and more newcomers in spring, thirsty but busy summers, and a golden harvest autumn for workshops. You get a warning a month ahead if power or water is short.
- Traffic and avenue upgrades, a day and night cycle with lit windows and streetlights, and several looks per building level (row houses, roof gardens, glass towers, silos, solar roofs), mixed woodland and four kinds of park.
- Pause, 1x, 2x and 3x speeds. Saves in your browser, with capped catch-up while you are away.
- Works with mouse and keyboard or touch (drag to build, two fingers to pan and zoom).

No build step: it is plain HTML, CSS and JavaScript modules.

## Development

- `node tools/serve.mjs` serves the game at http://127.0.0.1:5741/
- `node tools/mayor.mjs [seed] [years]` runs the headless simulated mayor and prints when each milestone lands (`RESPOND=0` for a mayor who never answers disasters, `SCEN=<id>` to play a challenge).
- `node tools/play.mjs desktop|mobile <outdir>` runs a muted headless browser play-test (needs Playwright).

Storage keys are prefixed `little-town:`. All paths are relative, so the game also runs under `/play/little-town/`.

All rights reserved; source is public to read.
