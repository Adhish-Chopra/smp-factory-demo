// Demo connection: a private copy of the real database running inside this browser, filled with made-up work.
// When the online account exists, only this file changes. Screens and rules stay the same.
import { PGlite } from './pglite/index.js';
import { simulator, dayOf, nextDay } from './sim.js';
export const DEMO = true; export const signOut = () => { }; export const myId = async () => sid(me);
const NAME = 'smp-demo-5', sid = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
let db, me = 1, base = Date.now(), t0 = Date.now();
export const now = () => new Date(base + Date.now() - t0);
async function resume(at) { base = at; t0 = Date.now(); await db.query('update app.demo_clock set fixed = null, shift = $1::timestamptz - pg_catalog.now()', [new Date(at)]); }
export async function open() {
  if (!await new Promise(ok => navigator.locks.request(NAME, { ifAvailable: true }, l => { ok(!!l); return l && new Promise(() => {}); }))) throw Error('The demo is already open in another tab. Close that one first.');
  const old = (await indexedDB.databases()).some(d => d.name?.endsWith(NAME)); let snap;
  if (!old) { const r = await fetch('./demo-data.bin'); if (!r.ok) throw Error('Demo data is missing'); snap = await r.blob(); for (const d of ['smp-demo-1', 'smp-demo-2', 'smp-demo-3']) indexedDB.deleteDatabase('/pglite/' + d); }
  db = new PGlite('idb://' + NAME, { relaxedDurability: true, ...(snap ? { loadDataDir: snap } : {}) });
  const l = (await db.query("select greatest((select max(at) from audit_log), (select max(at) from moves), (select fixed from app.demo_clock)) t")).rows[0].t; await resume(+l + 1000);
}
export const setUser = k => { me = k; };
export async function reset() { await db.close(); await new Promise((y, n) => { const r = indexedDB.deleteDatabase('/pglite/' + NAME); r.onsuccess = y; r.onerror = n; r.onblocked = y; }); location.reload(); }
const as = (who, q, a = []) => db.transaction(async t => {
  await t.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: who })]);
  await t.exec('set local role authenticated');
  return (await t.query(q, a)).rows;
});
const fnq = (fn, args) => [`select * from ${fn}(${Object.keys(args).map((x, i) => `${x} => $${i + 1}`).join(',')})`, Object.values(args)];
const OPS = { eq: (k, v) => `${k} = '${v}'`, gt: (k, v) => `${k} > ${v}`, is: (k, v) => `${k} is ${v}`, in: (k, v) => `${k} in ${v}` };
export const read = (table, { where = {}, order = '', limit = 20000 } = {}) => as(sid(me), `select * from ${table}${Object.entries(where).map(([k, v], n) => (n ? ' and ' : ' where ') + OPS[v.split('.')[0]](k, v.slice(v.indexOf('.') + 1))).join('')} order by ${order ? order.split(',').map(o => o[0] === '-' ? o.slice(1) + ' desc' : o).join(', ') : '1'} limit ${limit}`);
export const call = (fn, args = {}) => as(sid(me), ...fnq(fn, args));
export const value = async (fn, args) => Object.values((await call(fn, args))[0])[0];
// Demo only: everybody works until tomorrow 11 am
export async function runDay(say) {
  let c = +now(); const setClock = async t => { c = t; await db.query('update app.demo_clock set fixed = $1', [new Date(t)]); };
  const s = simulator({ call: (w, fn, a = {}) => as(w, ...fnq(fn, a)), sql: async q => (await db.query(q)).rows, setClock, now: () => c });
  const d = dayOf(c), n = nextDay(d);
  try { await setClock(c); say('Finishing today'); await s.work(d); await s.evening(d); say('Starting the next morning'); await s.morning(n); await s.work(n, 11); } finally { await resume(c + 1000); }
}
