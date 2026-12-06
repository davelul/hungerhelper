// Storage for markers, shared category loot tables and media.
// Two interchangeable backends: LocalStore (this browser only) and SupabaseStore (shared).
//
// Marker: { id, mapId, x, y, categoryId, title, spawnChance, keyItem, enemies, quest, notes, loot, media, createdAt, updatedAt }
//   x, y        position as a fraction (0..1) of the map image, from the top-left corner
//   loot        [{ item, chance }]  chance is a percentage or null
//   media       [{ id, kind: 'image' | 'video' | 'link', src?, blobId?, path?, thumb?, thumbId?, thumbPath? }]
//               thumb is a small picture for lists; the full file is only fetched when someone opens it

class Emitter {
  constructor() {
    this.listeners = new Set();
  }
  on(fn) {
    this.listeners.add(fn);
  }
  emit(event) {
    for (const fn of this.listeners) fn(event);
  }
}

/* ---------------------------------------------------------------- local */

const DB_NAME = 'hungerhelper';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('markers', { keyPath: 'id' });
      db.createObjectStore('media', { keyPath: 'id' });
      db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class LocalStore extends Emitter {
  mode = 'local';
  user = null;
  urls = new Map();

  async init() {
    this.db = await openDb();
  }

  run(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  canEdit() {
    return true;
  }

  listMarkers() {
    return this.run('markers', 'readonly', (s) => s.getAll());
  }

  async saveMarker(marker) {
    const now = new Date().toISOString();
    const saved = { ...marker, createdAt: marker.createdAt || now, updatedAt: now };
    await this.run('markers', 'readwrite', (s) => s.put(saved));
    return saved;
  }

  deleteMarker(id) {
    return this.run('markers', 'readwrite', (s) => s.delete(id));
  }

  async getCategoryLoot() {
    return (await this.run('kv', 'readonly', (s) => s.get('categoryLoot'))) || {};
  }

  async saveCategoryLoot(categoryId, loot) {
    const all = await this.getCategoryLoot();
    all[categoryId] = loot;
    await this.run('kv', 'readwrite', (s) => s.put(all, 'categoryLoot'));
  }

  async uploadMedia(blob, kind, _markerId, thumb) {
    const id = crypto.randomUUID();
    await this.run('media', 'readwrite', (s) => s.put({ id, blob }));
    if (!thumb) return { id, kind, blobId: id };
    await this.run('media', 'readwrite', (s) => s.put({ id: `${id}.t`, blob: thumb }));
    return { id, kind, blobId: id, thumbId: `${id}.t` };
  }

  async thumbUrl(item) {
    if (!item.thumbId) return item.kind === 'image' ? this.mediaUrl(item) : '';
    if (this.urls.has(item.thumbId)) return this.urls.get(item.thumbId);
    const row = await this.run('media', 'readonly', (s) => s.get(item.thumbId));
    if (!row) return item.kind === 'image' ? this.mediaUrl(item) : '';
    const url = URL.createObjectURL(row.blob);
    this.urls.set(item.thumbId, url);
    return url;
  }

  async mediaBlob(item) {
    if (!item.blobId) return null;
    const row = await this.run('media', 'readonly', (s) => s.get(item.blobId));
    return row ? row.blob : null;
  }

  async mediaUrl(item) {
    if (item.src) return item.src;
    if (this.urls.has(item.blobId)) return this.urls.get(item.blobId);
    const blob = await this.mediaBlob(item);
    if (!blob) return '';
    const url = URL.createObjectURL(blob);
    this.urls.set(item.blobId, url);
    return url;
  }

  async deleteMedia(item) {
    if (!item.blobId) return;
    await this.run('media', 'readwrite', (s) => s.delete(item.blobId));
    if (item.thumbId) await this.run('media', 'readwrite', (s) => s.delete(item.thumbId));
  }
}

/* ------------------------------------------------------------- supabase */

const BUCKET = 'media';

// Extra fields of a point (the key it costs to open, the enemies of a spawn, the quest it belongs to, the game spot it is a note on) travel as one { kind: 'meta' } entry in
// the media column. That way a new field needs no change to the database.
const metaOf = (m) => {
  const meta = {};
  if (m.keyItem) meta.keyItem = m.keyItem;
  if (m.enemies && m.enemies.length) meta.enemies = m.enemies;
  if (m.quest) meta.quest = m.quest;
  if (m.spot) meta.spot = m.spot;
  return Object.keys(meta).length ? [{ kind: 'meta', ...meta }] : [];
};
const readMeta = (media) => (media || []).find((x) => x && x.kind === 'meta') || {};
const realMedia = (media) => (media || []).filter((x) => x && x.kind !== 'meta');

const toRow = (m) => ({
  id: m.id,
  map_id: m.mapId,
  x: m.x,
  y: m.y,
  category_id: m.categoryId,
  title: m.title || '',
  spawn_chance: m.spawnChance ?? null,
  notes: m.notes || '',
  loot: m.loot || [],
  media: [...realMedia(m.media), ...metaOf(m)],
});

const fromRow = (r) => ({
  id: r.id,
  mapId: r.map_id,
  x: r.x,
  y: r.y,
  categoryId: r.category_id,
  title: r.title || '',
  spawnChance: r.spawn_chance === null ? null : Number(r.spawn_chance),
  notes: r.notes || '',
  loot: r.loot || [],
  media: realMedia(r.media),
  keyItem: readMeta(r.media).keyItem || null,
  enemies: Array.isArray(readMeta(r.media).enemies) ? readMeta(r.media).enemies : [],
  quest: typeof readMeta(r.media).quest === 'string' ? readMeta(r.media).quest : null,
  // a note on a spot of the game files names the spot it sits on
  ...(typeof readMeta(r.media).spot === 'string' ? { spot: readMeta(r.media).spot } : {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const EXTENSIONS = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

export class SupabaseStore extends Emitter {
  mode = 'supabase';
  user = null;

  constructor(url, key) {
    super();
    this.sb = window.supabase.createClient(url, key);
  }

  async init() {
    const { data } = await this.sb.auth.getSession();
    this.user = data.session ? data.session.user : null;
    this.sb.auth.onAuthStateChange((_event, session) => {
      const next = session ? session.user : null;
      const changed = (next && next.id) !== (this.user && this.user.id);
      this.user = next;
      if (changed) this.emit({ type: 'auth' });
    });

    this.sb
      .channel('hungerhelper')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'markers' }, (p) => {
        if (p.eventType === 'DELETE') this.emit({ type: 'marker-delete', id: p.old.id });
        else this.emit({ type: 'marker-upsert', marker: fromRow(p.new) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'category_loot' }, (p) => {
        if (p.eventType !== 'DELETE') {
          this.emit({ type: 'category-loot', categoryId: p.new.category_id, loot: p.new.loot || [] });
        }
      })
      .subscribe();
  }

  canEdit() {
    return Boolean(this.user);
  }

  async signIn(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async signOut() {
    await this.sb.auth.signOut();
  }

  async listMarkers() {
    const all = [];
    const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await this.sb
        .from('markers')
        .select('*')
        .order('created_at')
        .range(from, from + page - 1);
      if (error) throw error;
      all.push(...data.map(fromRow));
      if (data.length < page) return all;
    }
  }

  async saveMarker(marker) {
    const { data, error } = await this.sb.from('markers').upsert(toRow(marker)).select().single();
    if (error) throw error;
    return fromRow(data);
  }

  async deleteMarker(id) {
    const { error } = await this.sb.from('markers').delete().eq('id', id);
    if (error) throw error;
  }

  async getCategoryLoot() {
    const { data, error } = await this.sb.from('category_loot').select('*');
    if (error) throw error;
    return Object.fromEntries(data.map((r) => [r.category_id, r.loot || []]));
  }

  async saveCategoryLoot(categoryId, loot) {
    const { error } = await this.sb.from('category_loot').upsert({ category_id: categoryId, loot });
    if (error) throw error;
  }

  async uploadMedia(blob, kind, markerId, thumb) {
    const id = crypto.randomUUID();
    const put = async (path, file) => {
      const { error } = await this.sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000' });
      if (error) throw error;
      return this.sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    };
    const ext = EXTENSIONS[blob.type] || (kind === 'video' ? 'mp4' : 'webp');
    const path = `${markerId}/${id}.${ext}`;
    const out = { id, kind, src: await put(path, blob), path };
    if (thumb) {
      // A missing thumbnail only costs speed, so it never stops the upload.
      try {
        out.thumbPath = `${markerId}/${id}.t.${EXTENSIONS[thumb.type] || 'webp'}`;
        out.thumb = await put(out.thumbPath, thumb);
      } catch {
        delete out.thumbPath;
      }
    }
    return out;
  }

  async thumbUrl(item) {
    return item.thumb || (item.kind === 'image' ? item.src || '' : '');
  }

  async mediaBlob() {
    return null;
  }

  async mediaUrl(item) {
    return item.src || '';
  }

  async deleteMedia(item) {
    if (!item.path) return;
    await this.sb.storage.from(BUCKET).remove([item.path, ...(item.thumbPath ? [item.thumbPath] : [])]);
  }
}

export function createStore(config) {
  if (config.supabaseUrl && config.supabaseKey && window.supabase) {
    return new SupabaseStore(config.supabaseUrl, config.supabaseKey);
  }
  return new LocalStore();
}
