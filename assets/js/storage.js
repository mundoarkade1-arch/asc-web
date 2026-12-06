// Persistência local (IndexedDB). Falhas de armazenamento não quebram o app.
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open('asc-player', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
export async function idbGet(k) {
  try {
    const db = await open();
    return await new Promise((res, rej) => {
      const q = db.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  } catch { return undefined; }
}
export async function idbSet(k, v) {
  try {
    const db = await open();
    await new Promise((res, rej) => {
      const t = db.transaction('kv', 'readwrite');
      t.objectStore('kv').put(v, k);
      t.oncomplete = res;
      t.onerror = () => rej(t.error);
    });
  } catch { /* sem persistência */ }
}
