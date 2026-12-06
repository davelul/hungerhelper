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
- Filters per type, and a link you can copy for any point.

## Running it

It is a static site with no build step. Serve the folder with any web server:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

On GitHub Pages: Settings > Pages > Deploy from a branch > `main` / root.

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
- A type with `badge` shows a second small picture of what is inside, and a type with `locked` (doors, dungeon entrances) asks for the key it needs.
- The route planner (`js/route.js`) takes a list of items, picks the placed points on the current map that can hold them (spawn chance times loot chance) and orders them into the shortest straight-line walk.

Positions are stored as fractions of the map image, so a map image can be replaced by a sharper one with the same framing without moving any points.

## Credits

[Leaflet](https://leafletjs.com) (BSD-2-Clause) and [supabase-js](https://github.com/supabase/supabase-js) (MIT), both included in `vendor/`.
