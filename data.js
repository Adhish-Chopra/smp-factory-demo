// Demo connection: a private copy of the real database running inside this browser.
// When the online account exists, only this file changes. Screens and rules stay the same.
import { PGlite } from './pglite/index.js';
const NAME = 'smp-demo-2';
let db, me = 1;
const get = f => fetch('./db/' + f).then(r => { if (!r.ok) throw Error('Missing ' + f); return r.text(); });
export async function open() {
  if (!await new Promise(ok => navigator.locks.request(NAME, { ifAvailable: true }, l => { ok(!!l); return l && new Promise(() => {}); }))) throw Error('The demo is already open in another tab. Close that one first.');
  db = new PGlite('idb://' + NAME, { relaxedDurability: true });
  const has = (await db.query("select to_regclass('public.staff') is not null as y")).rows[0].y;
  if (!has) for (const f of ['00_local_only.sql', '01_schema.sql', '90_sample_data.sql']) await db.exec(await get(f));
}
export const setUser = k => { me = k; };
export async function reset() { await db.close(); await new Promise((y, n) => { const r = indexedDB.deleteDatabase('/pglite/' + NAME); r.onsuccess = y; r.onerror = n; r.onblocked = y; }); location.reload(); }
const run = (q, a = []) => db.transaction(async t => {
  await t.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: '00000000-0000-0000-0000-00000000000' + me })]);
  await t.exec('set local role authenticated');
  return (await t.query(q, a)).rows;
});
export const read = (table, order = '1', limit = 5000) => run(`select * from ${table} order by ${order} limit ${limit}`);
export const call = (fn, args = {}) => { const k = Object.keys(args); return run(`select * from ${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(',')})`, Object.values(args)); };
export const value = async (fn, args) => Object.values((await call(fn, args))[0])[0];
