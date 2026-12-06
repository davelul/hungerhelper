# Hunger Sater

An unofficial, fan-made field atlas for HUNGER by GOOD FUN CORPORATION: interactive maps, every quest and what it asks for, and where each item is found.
Mark containers, spawns, enemies and extraction points, record spawn rates, and attach screenshots or clips that show the exact spot.

Not affiliated with or endorsed by GOOD FUN CORPORATION. Map artwork belongs to its owners.

## What it does

The site has sections, listed in the menu on the left: Home, Map (with the route planner under it), Quests, Items and Schemas. The menu stays in place on every page; the maps, the map search and the legend are under it only in the Map section. The name at the top leads back to Home.

- Home (`#/`): one search over items, quests, vendors, container and enemy types and named points, and the ways into the sections.
- The spots of the game itself: every container, loose loot spot, enemy spawner, player spawn and extraction that the level files place on a map, each with its type, its own spawn chance, the key it costs and the named place it lies in. They cannot be changed, but anyone signed in can add pictures and notes to one (right-click it, or use the link at the foot of its panel), and a point of your own can be put on any of them.
- A map opens with the whole sheet in view. Smooth, continuous zoom and pan on the in-game maps. Any spot of a map, the corners too, can sit in the middle of the view; the map does not move by itself after a zoom. The maps can be chosen at the top of the map and in the menu.
- Every map in 3D: the button "3D" by the zoom turns the sheet into a model of the place, built from the game's own models. From afar the engraved map lies over the ground and the houses, objects and trees stand in the colours of their materials; close up the place is drawn with the game's own textures (stone, slate, thatch, planks, cloth, iron), fetched one square of 100 metres at a time for the surroundings of where the eye looks, so only a part of the map is ever held in full detail. The points stand at their true height. Drag moves, right-drag turns, the wheel zooms; a click on a point opens its panel. Chests, cupboards and the other containers stand as their models where the game puts them, marked by their points. Switches take buildings, objects and trees in and out. Nothing of it is fetched until the button is pressed.
- "Show in 3D", the first thing on the panel of a point (and in its right-click menu), goes into the house: the eye comes down close over the point, and the roof and the storeys above it are cut away, so the room lies open with its furniture. The switch "Roofs" puts them back, two small buttons move the cut lower or higher, and from far above the roofs return by themselves. The wheel alone goes all the way down to the ground under the pointer, and close over the houses the roofs open by themselves.
- "Free look" in 3D: the eye turns where it is and flies the way it looks. W A S D (or the arrows) move, a drag looks around, Q and E go down and up, Shift is faster, the wheel moves forward and back, Escape leaves.
- Fewer points from afar ("Best first" in the legend, the start): every type of spot has a worth, the chance that it is there times the rarity of what it holds. With the whole sheet in view only the finest spots show, with ways in and out, minibosses and one-of-a-kind finds; more come at the middle distance and all of them close up. In 3D the same goes by the distance from the eye. A search, a type filter or a route shows everything it found, and "Everything" turns the thinning off.
- Right-click (long-press on touch) anywhere on a map to add a point and pick its type.
- Each point can have a name, a spawn chance, a loot list with chances, screenshots, clips and notes.
- A loot list can also be shared by every point of a type, for example everything a cabinet can contain.
- Search for an item such as `eggs` to see every point that can hold it, on every map.
- Loose loot: a point of the type "Loose loot" lists what lies there in the open (small items, valuables, a certain weapon, Schema or recipe) and shows the chance of each item.
- A page per container, enemy and kind of loose loot (`#/type/<id>`): what it holds or drops, and for an enemy the spawner groups it comes out of with the chance, and the quests that need it. The two bosses, Pale Lady and Pitchskin, are types of their own.
- Schemas (`#/schemas`): every cosmetic Schema and where it comes from: a loose loot spot of its own, with the map and the place and a link to the spot, a vendor, a quest reward, or the very rare roll anywhere.
- Items (`#/items`): a search over every item, and the items by category (`#/items/<category>`) with a filter per rarity.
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
- Sections and addresses are handled in `js/app.js` (`applyHash`, `setView`): `#/` Home (`js/home.js`), `#/<map>` and `#/<map>/<point>` the map, `#/quests`, `#/quest/<id>`, `#/item/<id>`, `#/vendor/<id>`, `#/type/<id>`, `#/items` and `#/items/<category>` (`js/itemlist.js`), `#/schemas` (`js/schemas.js`). The section in front is set as `data-view` on `body`. To add a section, add its entry to `#site-nav` in `index.html`, a `.page` element in `main`, and a branch in `applyHash`.
- A type with `locked` (doors, dungeon entrances) asks for the key it needs, and a type with `holds` (Loose loot) asks which kinds lie there: the types marked `loose` in `data/loot.json`, one per item list the game draws loose loot from. Both are kept with the point, next to its media, so they need no change to the database.
- An enemy type's `spawners` lists `[group, percent]`: the spawner groups of the game that can produce it and its share of each group. Where the spawners of a group stand is in `data/spots.json`; a spawner group is a type of its own (`spawner`, with `spawns` listing what comes out and `nothing` the share of empty rolls). `boss` marks Pale Lady and Pitchskin. A type's `aliases` lists older ids, so points saved under an old name keep their type.
- Vendors carry `at`, their district in the Chateau (Outer Ramparts or Cauldron). The game files hold one base value per item and no price per vendor, so prices come from the price log: what people note is saved in the shared table `category_loot` under the key `price:<item id>`, which needs no change to the database.
- Quests (`js/quests.js`) live at `#/quests` and `#/quest/<id>`, for example `#/quest/louis-q02`. `data/items.json` holds them as `quests` (giver, name, kind, journal text, steps in order with the items each asks for, reward, the quests that must come first) and `questlines` (the story quests of a giver in order). The page opens on the list of quests. Ticks and counts are kept in the browser only (`localStorage`, key `hh.quests`), so each person has their own. Ticking a quest takes what it asks for off the counts; removing the tick gives it back. Which quest opens which, the reward and what is handed over on accepting come from fields without a name in the game files, so the site calls them likely.
- A point can belong to a quest ("Part of a quest" in the form, or "Add a marker for this quest" on the quest's page). The quest's page then shows a cut of the map with a number per point, and under it each point's pictures, its note and the key it takes. The quest id is kept with the point, next to its media, like the key and the enemies.
- The 3D map of a sheet is in `data/3d/<map>/`, in two scenes. Neither is edited by hand; both are generated from the game's level, model, material and texture files. `maps.json` names the folder under `scene`, and `world` holds the fit between the game's world and the picture (`o` turn, `k` pixels per cm, `cx`, `cy` the picture place of the world's origin).
  - The far scene is the whole map, one file per part (`base`, `ground`, `water`, `built`, `props`, `plants`), listed with its size under `sceneSizes` in `data/maps.json`. A file is `HS3D`, a 32-bit header length, a JSON header (`c` 1 when the models carry colours, `s` 1 when the places carry a square, `meshes`: `v` vertices, `t` triangles, `w` 1 for 32-bit indices, `b` the box the 16-bit positions unpack into, `n` places), then per model its positions, with `c` four bytes of colour per vertex (the mean colour of the material's texture), and its indices, then per place twelve floats (a 3x3 turn and scale, then the place in metres; y is up) and with `s` a thirteenth, the number of the square it stands in. The models are the lowest level of detail the game ships, cut down further; objects under 1.2 m are left to the close scene, a tree is a trunk and a crown drawn as one simple shape, and `base` is a plain sheet under the ground pieces, since the game's ground is a kit with gaps.
  - The close scene is cut in squares of 100 metres. `near.json` holds the grid (`t` the side in metres, `x0`, `z0` the corner, `nx`, `nz` the count, `tiles` the squares that hold something; a square's number is `iz * nx + ix`), and `near/<number>.bin` is one square: `HS3N`, the header length, a JSON header (`meshes`: `m` the model, `k` its kind, `g` ground, `w` water, `b` built, `p` objects, `t` plants, `n` places), then twelve floats per place. A thing belongs to the square where the middle of its model falls, in both scenes, so the far scene can step aside square by square where the close one stands.
  - The models and pictures of the close scene are shared by the three maps: `data/3d/lib/<model>.bin` is one model, `HS3L`, the header length, a JSON header (`parts`: `x` the texture or -1, `c` the colour to draw until the texture is there or instead of it, `a` 1 when the texture's alpha cuts leaves out, `v`, `t`, `w`, `b` as above), then per part 16-bit positions, normals as four signed bytes, texture coordinates as two half floats, and the indices. `data/3d/tex/<n>.webp` are the base colour textures at 512 px (a leaf texture carries its mask as alpha), with their mean colours in `tex/index.json`.
  - Not in it: corpses, gathering nodes and the creatures; grass, flowers, pebbles and other small ground cover; decals, glass, flames and fog; normal maps and the other layers of the game's materials (only the base colour is used); and the leaves of the trees and plants whose leaf mask has not been read from the game yet (they stand as bare trunks close up). Three scanned trees (two oaks and a pine) are left out close up as well: the only shape of them the files hold is a heap of loose triangles. `data/spots-z.json` holds the height (cm) of every row of `data/spots.json`. `js/view3d.js` draws it with three.js.
- `data/spots.json` holds the spots of the game, generated from the level files like `loot.json`: `types` (type ids), `keys` (key names), `places` per map (`[name, 1 if it is a dungeon]`) and `maps` per map, one row per spot: `[type, x, y, place, chance, key]`. `x` and `y` are ten-thousandths of the map image, `place` is an index or -1 for the open, `chance` is the spot's own spawn chance where it differs from the type's, and trailing defaults are left out. A world position becomes a place on the image through one fit per map (scale, turn and offset), matched to the drawing, so a dot can sit a few steps off. Spots that lie under the ground are drawn where they lie under the sheet, and "Inside the dungeon" in the legend takes them off the map. A part of Jacques Folly reaches past the north edge of the Jacques Bridge sheet; its spots outside the picture are left out.
- Pictures and notes on a game spot are saved as a point of their own that names the spot (`spot`, kept with the point next to its media, so the database needs no change) and are shown as part of the spot; its dot wears a paper ring. When the spots are read anew after a patch, a note moves to the nearest spot of the same type, and if that spot is gone it stays on the map as a point of its own.
- The spots are drawn as dots on one canvas (`js/spots.js`), since a map holds two to three thousand of them. A dot becomes a pin with its picture when it is open, when it is a stop on a route, or when 70 dots or fewer are in view. The common enemy spawners start hidden; the choice is kept in the browser.
- The route planner (`js/route.js`) takes a list of items, picks the placed points on the current map that can hold them (spawn chance times loot chance) and orders them into the shortest straight-line walk. The reader sets how many spots are picked per item (1 to 20) and the lowest chance a spot may have; a walk is never longer than 60 stops, the ones that give most.

Positions are stored as fractions of the map image, so a map image can be replaced by a sharper one with the same framing without moving any points.

## Name and icon

The icon and the mark beside the name are in `brand/`. The repository and the address keep the earlier name, hungerhelper.

## Design

The look is kept in `css/app.css`: a near-black ground, one cream and one gold, and paper "plates" (point header, route summary, item hero) that echo the title plate engraved on the maps. Text is set in Newsreader and names in Instrument Serif; both fonts are served from `vendor/fonts/`.

A pin is a dark stamp with the type's picture. Its shape tells the class (round for containers, a diamond for enemies, a square for extractions, doors and quests), and the colour and style of its ring tell the group: a plain ring, a double ring for military and dungeon types, a broken ring for things gathered in the wild. Small and large kinds of one container are drawn smaller and larger. These are set in `GROUP_COLORS` and `GROUP_RINGS` in `js/app.js`.

## Credits

[Leaflet](https://leafletjs.com) (BSD-2-Clause) and [supabase-js](https://github.com/supabase/supabase-js) (MIT), and the fonts [Newsreader](https://github.com/productiontype/Newsreader) and [Instrument Serif](https://github.com/Instrument/instrument-serif) (both SIL Open Font License), all included in `vendor/`. The 3D map is drawn with [three.js](https://threejs.org) (MIT), also in `vendor/`.
