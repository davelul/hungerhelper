# Hunger Sater

An unofficial, fan-made field atlas for HUNGER by GOOD FUN CORPORATION: interactive maps, every quest and what it asks for, and where each item is found.
Mark containers, spawns, enemies and extraction points, record spawn rates, and attach screenshots or clips that show the exact spot.

Not affiliated with or endorsed by GOOD FUN CORPORATION. Map artwork belongs to its owners.

## What it does

The site has sections, listed in the menu on the left: Home, Map (with the route planner under it), Quests and Schemas. The menu, the maps, the search and the legend stay in place on every page, and the name at the top leads back to Home.

- Home (`#/`): one search over items, quests, vendors, container and enemy types and named points, and the ways into the sections.
- Smooth, continuous zoom and pan on the in-game maps. Any spot of a map, the corners too, can sit in the middle of the view; the map does not move by itself after a zoom. The maps can be chosen at the top of the map and in the menu.
- Right-click (long-press on touch) anywhere on a map to add a point and pick its type.
- Each point can have a name, a spawn chance, a loot list with chances, screenshots, clips and notes.
- A loot list can also be shared by every point of a type, for example everything a cabinet can contain.
- Search for an item such as `eggs` to see every point that can hold it, on every map.
- Loose loot: a point of the type "Loose loot" lists what lies there in the open (small items, valuables, a certain weapon, Schema or recipe) and shows the chance of each item.
- A page per container, enemy and kind of loose loot (`#/type/<id>`): what it holds or drops, and for an enemy the spawner groups it comes out of with the chance, and the quests that need it. The two bosses, Pale Lady and Pitchskin, are types of their own.
- Schemas (`#/schemas`): every cosmetic Schema and where it comes from: a loose loot spot of its own, a vendor, a quest reward, or the very rare roll anywhere.
- A shared price log on every item page: note what a vendor paid, and the page puts the best buyer first, with the vendor's district (Outer Ramparts or Cauldron) and the reputation you had.
- A legend with a filter per type, and a link you can copy for any point.
- The menu and the details panel can be made wider or narrower by dragging their edge (double-click to reset); the widths are remembered in the browser.
- A route planner and a page per item (see below).
- A vendor page per shop (`#/vendor/<id>`): what the shop can stock, each ware's share of the stock, and the quest that opens the shop.
- Quests: every quest in the game, one list of everything the open quests still ask for with how many you hold and how many are missing, a tick per quest, the quest lines in order, and a page per quest that gathers the map points placed for it.

## Running it

It is a static site with no build step. Serve the folder with any web server:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

On GitHub Pages the site is deployed by `.github/workflows/pages.yml` on every push to `main` (Settings > Pages > Source: GitHub Actions).

## Where points are saved

`js/config.js` decides this.

- **Local mode** (both values empty): points and media are stored in the browser you are using. Use Export and Import to move them.
- **Shared mode** (Supabase): everyone sees the same points, live. Anyone can view, only signed-in members can add or edit.

### Setting up shared mode

1. Create a free project at <https://supabase.com>.
2. Open SQL Editor, paste the contents of `supabase/schema.sql`, and run it.
3. Under Authentication > Users, add a user (email and password) for each person who may edit.
4. Under Authentication > Sign In / Providers, turn off "Allow new users to sign up".
5. Copy the Project URL and the publishable (anon) key from Project Settings > API into `js/config.js`.

### Pictures and speed

The map itself never loads a picture: a point's screenshots are fetched when the point is opened. On upload a picture is scaled down to at most 2048 px and saved as WebP, and a 480 px thumbnail is saved beside it (`<id>.t.webp`); panels and quest pages show the thumbnail and the full picture opens on a click. A clip gets a still frame as its thumbnail. Pictures uploaded before thumbnails existed show the full picture in their place. Long clips are better added as a link (YouTube and the like) than uploaded: the free Supabase plan holds 1 GB of files.

Points made in local mode can be moved over: Export in local mode, switch to shared mode, sign in, Import.

## Changing the content

- `data/maps.json` lists the maps and their image sizes. Map images live in `maps/`.
- `data/categories.json` lists the point types, their icons and colours.
- `data/loot.json` holds the container and enemy types with their loot tables, item chances and spawn chances. It is generated from the game's own data, so regenerate it after a game patch instead of editing it by hand. A type's `spawn` is the default for that type; a single spot in the game can differ.
- `data/items.json` lists every item with its description, rarity, base value and picture, plus the recipes, quests, cosmetics, shops and gathering spots that use it. `icons/` holds the item pictures. Both are generated from the game's own data, like `loot.json`. A type's `img` names the picture shown on the map; the game has no picture of a container, so a type borrows the picture of an item that fits it.
- `data/maps.json` may give a map a `thumb`, a small copy of the image (560 px wide) for the tiles on Home, kept in `maps/thumbs/`.
- An item has its own page at `#/item/<id>`, for example `#/item/bronze-key`. A container or enemy listed there is a button: it opens the map with only that type shown, until "Show everything" or any use of the legend.
- Vendors are in `data/items.json` as `vendors`: `it` lists `[item, weight]` and `w` is the sum of the weights, so a ware's share is `weight / w`. The weight is a number without a name in the game files, so the site calls the share likely. `after` is the quest that opens the shop. The files tie no ware to a reputation level, and do not say how many wares a shop shows at a time.
- Sections and addresses are handled in `js/app.js` (`applyHash`, `setView`): `#/` Home (`js/home.js`), `#/<map>` and `#/<map>/<point>` the map, `#/quests`, `#/quest/<id>`, `#/item/<id>`, `#/vendor/<id>`, `#/type/<id>`, `#/schemas` (`js/schemas.js`). The section in front is set as `data-view` on `body`. To add a section, add its entry to `#site-nav` in `index.html`, a `.page` element in `main`, and a branch in `applyHash`.
- A type with `locked` (doors, dungeon entrances) asks for the key it needs, and a type with `holds` (Loose loot) asks which kinds lie there: the types marked `loose` in `data/loot.json`, one per item list the game draws loose loot from. Both are kept with the point, next to its media, so they need no change to the database. Which spot in the game uses which list is in the level files, which were not read, so the spots are marked by hand.
- An enemy type's `spawners` lists `[group, percent]`: the spawner groups of the game that can produce it and its share of each group. Where the spawners of a group stand is in the level files too. `boss` marks Pale Lady and Pitchskin. A type's `aliases` lists older ids, so points saved under an old name keep their type.
- Vendors carry `at`, their district in the Chateau (Outer Ramparts or Cauldron). The game files hold one base value per item and no price per vendor, so prices come from the price log: what people note is saved in the shared table `category_loot` under the key `price:<item id>`, which needs no change to the database.
- Quests (`js/quests.js`) live at `#/quests` and `#/quest/<id>`, for example `#/quest/louis-q02`. `data/items.json` holds them as `quests` (giver, name, kind, journal text, steps in order with the items each asks for, reward, the quests that must come first) and `questlines` (the story quests of a giver in order). The page opens on the list of quests. Ticks and counts are kept in the browser only (`localStorage`, key `hh.quests`), so each person has their own. Ticking a quest takes what it asks for off the counts; removing the tick gives it back. Which quest opens which, the reward and what is handed over on accepting come from fields without a name in the game files, so the site calls them likely.
- A point can belong to a quest ("Part of a quest" in the form, or "Add a marker for this quest" on the quest's page). The quest's page then shows a cut of the map with a number per point, and under it each point's pictures, its note and the key it takes. The quest id is kept with the point, next to its media, like the key and the enemies.
- The route planner (`js/route.js`) takes a list of items, picks the placed points on the current map that can hold them (spawn chance times loot chance) and orders them into the shortest straight-line walk.

Positions are stored as fractions of the map image, so a map image can be replaced by a sharper one with the same framing without moving any points.

## Name and icon

The icon and the mark beside the name are in `brand/`. The repository and the address keep the earlier name, hungerhelper.

## Design

The look is kept in `css/app.css`: a near-black ground, one cream and one gold, and paper "plates" (point header, route summary, item hero) that echo the title plate engraved on the maps. Text is set in Newsreader and names in Instrument Serif; both fonts are served from `vendor/fonts/`.

A pin is a dark stamp with the type's picture. Its shape tells the class (round for containers, a diamond for enemies, a square for extractions, doors and quests), and the colour and style of its ring tell the group: a plain ring, a double ring for military and dungeon types, a broken ring for things gathered in the wild. Small and large kinds of one container are drawn smaller and larger. These are set in `GROUP_COLORS` and `GROUP_RINGS` in `js/app.js`.

## Credits

[Leaflet](https://leafletjs.com) (BSD-2-Clause) and [supabase-js](https://github.com/supabase/supabase-js) (MIT), and the fonts [Newsreader](https://github.com/productiontype/Newsreader) and [Instrument Serif](https://github.com/Instrument/instrument-serif) (both SIL Open Font License), all included in `vendor/`.
