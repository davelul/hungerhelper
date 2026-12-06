# Hunger Helper

An unofficial, fan-made interactive map for HUNGER by GOOD FUN CORPORATION.
Mark containers, spawns, enemies and extraction points, record spawn rates, and attach screenshots or clips that show the exact spot.

Not affiliated with or endorsed by GOOD FUN CORPORATION. Map artwork belongs to its owners.

## What it does

- Smooth, continuous zoom and pan on the in-game maps.
- Right-click (long-press on touch) anywhere on a map to add a point and pick its type.
- Each point can have a name, a spawn chance, a loot list with chances, screenshots, clips and notes.
- A loot list can also be shared by every point of a type, for example everything a cabinet can contain.
- Search for an item such as `eggs` to see every point that can hold it, on every map.
- Enemy spawns: a point of the type "Enemy spawn" lists which enemies can appear there and shows what each of them drops.
- A legend with a filter per type, and a link you can copy for any point.
- A route planner and a page per item (see below).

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

Points made in local mode can be moved over: Export in local mode, switch to shared mode, sign in, Import.

## Changing the content

- `data/maps.json` lists the maps and their image sizes. Map images live in `maps/`.
- `data/categories.json` lists the point types, their icons and colours.
- `data/loot.json` holds the container and enemy types with their loot tables, item chances and spawn chances. It is generated from the game's own data, so regenerate it after a game patch instead of editing it by hand. A type's `spawn` is the default for that type; a single spot in the game can differ.
- `data/items.json` lists every item with its description, rarity, base value and picture, plus the recipes, quests, cosmetics, shops and gathering spots that use it. `icons/` holds the item pictures. Both are generated from the game's own data, like `loot.json`. A type's `img` names the picture shown on the map; the game has no picture of a container, so a type borrows the picture of an item that fits it.
- An item has its own page at `#/item/<id>`, for example `#/item/bronze-key`.
- A type with `locked` (doors, dungeon entrances) asks for the key it needs, and a type with `spawnPoint` (Enemy spawn) asks which enemies appear there. Both are kept with the point, next to its media, so they need no change to the database.
- The route planner (`js/route.js`) takes a list of items, picks the placed points on the current map that can hold them (spawn chance times loot chance) and orders them into the shortest straight-line walk.

Positions are stored as fractions of the map image, so a map image can be replaced by a sharper one with the same framing without moving any points.

## Design

The look is kept in `css/app.css`: a near-black ground, one cream and one gold, and paper "plates" (point header, route summary, item hero) that echo the title plate engraved on the maps. Text is set in Newsreader and names in Instrument Serif; both fonts are served from `vendor/fonts/`.

A pin is a dark stamp with the type's picture. Its shape tells the class (round for containers, a diamond for enemies, a square for extractions, doors and quests), and the colour and style of its ring tell the group: a plain ring, a double ring for military and dungeon types, a broken ring for things gathered in the wild. Small and large kinds of one container are drawn smaller and larger. These are set in `GROUP_COLORS` and `GROUP_RINGS` in `js/app.js`.

## Credits

[Leaflet](https://leafletjs.com) (BSD-2-Clause) and [supabase-js](https://github.com/supabase/supabase-js) (MIT), and the fonts [Newsreader](https://github.com/productiontype/Newsreader) and [Instrument Serif](https://github.com/Instrument/instrument-serif) (both SIL Open Font License), all included in `vendor/`.
