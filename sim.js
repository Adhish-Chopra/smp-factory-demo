// A made-up factory that works through the real system, using the same buttons people use.
// Runs in Node (to build six months of history) and in the browser (the "Run next day" button). Demo only.
const H = 3600e3, IST = 5.5 * H, DAY = 24 * H;
export const hash = (...a) => { let h = 2166136261; for (const c of a.join('|')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return ((h >>> 0) % 1e6) / 1e6; };
const pick = (a, r) => a[Math.min(a.length - 1, Math.floor(r * a.length))], wpick = (a, r) => { let s = a.reduce((x, y) => x + y[1], 0) * r; for (const [v, w] of a) if ((s -= w) <= 0) return v; return a.at(-1)[0]; };
export const at = (day, h) => Date.parse(day + 'T00:00:00Z') - IST + h * H, dayOf = t => new Date(t + IST).toISOString().slice(0, 10), sunday = d => new Date(d + 'T00:00:00Z').getUTCDay() === 0;
export const nextDay = d => { do d = dayOf(at(d, 36)); while (sunday(d)); return d; };
const SCALE = globalThis.process?.env?.SCALE ? +process.env.SCALE : 8;
const OPEN = 9, CLOSE = 17;
// clock time after working for "min" minutes inside 9:00 to 17:00, Monday to Saturday
export function workUntil(t, min) {
  let d = dayOf(t);
  for (;;) { if (sunday(d) || t >= at(d, CLOSE)) { d = nextDay(d); t = at(d, OPEN); } t = Math.max(t, at(d, OPEN)); const left = (at(d, CLOSE) - t) / 6e4; if (min <= left) return t + min * 6e4; min -= left; t = at(d, CLOSE); }
}
const CUSTOMERS = [['Aravalli Rolling Mills', 9], ['Kesar TMT Industries', 8], ['Nandan Crane Works', 7], ['Shivalik Conveyors', 6], ['Bharat Lift & Hoist', 5], ['Triveni Bottling Systems', 5], ['Ganga Textile Machinery', 4], ['Vindhya Mining Spares', 4], ['Deccan Packaging Lines', 3], ['Suryoday Steel Tubes', 3], ['Malwa Engineering Stores', 2], ['Narmada Water Projects', 2]];
// product, chance of being asked for, typical quantity, monthly growth
const DEMAND = [['TMT slipper pad', 16, 160, .05], ['ABS ring for steel plants', 12, 180, .02], ['Nylon gear 90 mm', 10, 32, .03], ['Wire-rope pulley 145 mm', 11, 26, .07], ['Oilon bush 75 mm', 9, 45, 0], ['HS Blue roller 55 mm', 6, 34, -.05], ['Crane pulley 190 mm', 7, 14, .06], ['Conveyor sprocket 120 mm', 6, 22, .01], ['UHMWPE wear strip', 6, 40, .02], ['Delrin bush 40 mm', 6, 70, .01], ['Cast nylon rod 50 mm', 5, 10, 0], ['Cast nylon rod 100 mm', 4, 6, 0], ['Cast nylon rod 80 mm', 3, 6, 0]];
const LOST = [['Price too high', 5], ['Delivery time too long', 3], ['Chose another supplier', 2], ['Not needed now', 2], ['No reply', 3]];
const STOPS = { VMC: [['Machine breakdown', 6], ['Power cut', 2], ['Worker absent', 2]], 'CNC lathe': [['Machine breakdown', 2], ['Power cut', 3], ['Worker absent', 3], ['Instructions unclear', 2]], Casting: [['Power cut', 5], ['Machine breakdown', 2], ['No material', 1]], Moulding: [['Machine breakdown', 3], ['Power cut', 3]], Quality: [['Worker absent', 1]] };
const BAD = { 'CNC lathe': [['Wrong size', 5], ['Surface damage', 2]], VMC: [['Wrong size', 4], ['Machine fault', 2]], Casting: [['Crack or bubble', 6], ['Material fault', 1]], Moulding: [['Crack or bubble', 3], ['Surface damage', 2]], Quality: [['Wrong size', 3], ['Crack or bubble', 2], ['Surface damage', 1]] };

export function simulator({ call, sql, setClock, now, log = () => { } }) {
  const st = { calls: 0, refused: {} };
  const go = async (who, fn, args) => { st.calls++; return call(who, fn, args); };
  const tryGo = async (who, fn, args) => { try { return { v: await go(who, fn, args) }; } catch (e) { const k = fn + ': ' + String(e.message).replace(/[\d.]+/g, '#').slice(0, 90); st.refused[k] = (st.refused[k] ?? 0) + 1; return { e }; } };
  const names = async () => { const s = await sql(`select id, role, factory_id, name from staff where active order by id`); return { list: s, by: r => s.find(x => x.role === r)?.id }; };

  async function morning(day) {
    let t = at(day, 9.05); const tick = async m => { t += m * 6e4; await setClock(t); }, r = (...a) => hash(day, ...a), S = await names(), store = S.by('store'), sales = S.by('sales'), man = S.by('manager');
    await tick(0);
    for (const m of await sql(`select id from machines where down_until <= app.today()`)) await go(man, 'set_machine_down', { p_machine: m.id, p_until: null });
    for (const p of await sql(`select p.*, i.unit, p.due::text d, s.name sup from purchases p join items i on i.id = p.item_id join suppliers s on s.id = p.supplier_id where p.status = 'open' order by p.id`)) {
      const late = hash('sup', p.id) < (p.sup.startsWith('Yamuna') ? .4 : .12) ? 1 + Math.floor(hash('supd', p.id) * 4) : 0; let d = p.d; for (let k = 0; k < late; k++) d = nextDay(d);
      if (day >= d) { await tick(1); await go(store, 'receive_purchase', { p_id: p.id, p_qty: Number(p.qty) - Number(p.received), p_rack: p.unit === 'kg' ? 'R' + (1 + p.item_id % 3) : 'A' + (1 + p.item_id % 4), p_batch: 'P' + p.id }); }
    }
    // stock warnings: buy or make what the system suggests
    const sup = await sql(`select id, name from suppliers order by id`);
    for (const x of await go(store, 'reorder_list', {})) {
      await tick(.5); const i = (await sql(`select kind, restock_days from items where id = ${x.item_id}`))[0];
      if (x.how === 'buy') { const due = (await sql(`select app.add_workdays(app.today(), ${i.restock_days})::text d`))[0].d; await go(store, 'create_purchase', { p_supplier: sup[x.item_id % sup.length].id, p_item: x.item_id, p_factory: x.factory_id, p_qty: Number(x.suggest), p_due: due }); }
      else if (Number(x.per_day) > 0 || Number(x.net) < 0 || i.kind === 'stock') await tryGo(man, 'create_job', { p_item: x.item_id, p_qty: Number(x.suggest), p_factory: x.factory_id });
    }
    // quotes: new ones come in, older ones are won or lost
    const cust = await sql(`select id, name from customers`), items = await sql(`select i.id, i.name, p.rate from items i join item_prices p on p.item_id = i.id`), month = (at(day, 0) - at('2026-07-01', 0)) / DAY / 30;
    const season = [0, 0, .06, .12, .1, -.04][Math.min(5, Math.floor(month))] ?? 0, count = Math.floor((SCALE + month * .22 + season * 4) * (.6 + r('n') * .8) + .5);
    for (let k = 0; k < count; k++) {
      await tick(2); const lines = [], n = r('l', k) < .28 ? 2 : 1, seen = new Set();
      for (let j = 0; j < n; j++) { const d = wpick(DEMAND.map(x => [x, x[1] * (1 + x[3]) ** month]), r('p', k, j)), it = items.find(i => i.name === d[0]); if (!it || seen.has(it.id)) continue; seen.add(it.id); const q = Math.max(2, Math.round(d[2] * (.4 + r('q', k, j) * 1.3) / 2) * 2); lines.push({ item_id: it.id, qty: q, rate: Math.round(it.rate * (.94 + r('d', k, j) * .1)) }); }
      const c = cust.find(c => c.name === wpick(CUSTOMERS, r('c', k))); if (c && lines.length) await go(sales, 'create_quote', { p_customer: c.id, p_lines: lines });
    }
    for (const q of await sql(`select id, app.local_day(created_at)::text d from quotes where status = 'open' order by id`)) {
      const age = Math.round((at(day, 0) - at(q.d, 0)) / DAY); if (age < 1 + hash('age', q.id) * 6) continue; await tick(1.5);
      if (hash('win', q.id) < .34) { await go(sales, 'lose_quote', { p_quote: q.id, p_reason: wpick(LOST, hash('why', q.id)) }); continue; }
      const li = await sql(`select item_id, qty from quote_lines where quote_id = ${q.id}`), f = new Map();
      for (const l of li) for (const e of (await go(sales, 'check_delivery', { p_item: l.item_id, p_qty: Number(l.qty) }))[0].check_delivery) { const x = f.get(e.factory_id) ?? { ok: true, days: 0 }; x.ok &&= e.possible; x.days = Math.max(x.days, e.total_days ?? 0); f.set(e.factory_id, x); }
      const best = [...f].filter(x => x[1].ok).sort((a, b) => a[1].days - b[1].days)[0];
      if (!best || best[1].days > 26) { await go(sales, 'lose_quote', { p_quote: q.id, p_reason: 'Delivery time too long' }); continue; }
      const o = (await go(sales, 'confirm_quote', { p_quote: q.id, p_factory: best[0], p_promised: null }))[0].confirm_quote;
      if (hash('urgent', q.id) < .04) await go(man, 'set_urgent', { p_order: o.order_id, p_urgent: true });
    }
    // stock count of the day
    for (const l of await go(store, 'count_today', {})) { await tick(2); const off = hash('cnt', day, l.lot_id) < .05 && Number(l.qty) > 3, q = Number(l.qty) - (off ? 1 + Math.floor(hash('cn', l.lot_id) * 2) : 0); await tryGo(store, 'count_stock', { p_lot: l.lot_id, p_counted: q, p_reason: off ? 'Entry was missed' : '' }); }
  }

  const people = (S, s) => S.list.filter(p => p.role === (s.grp === 'Quality' ? 'quality' : 'worker') && p.factory_id === s.factory_id);
  // how long a step really takes: a little different every time, and some products are always slower than their standard
  const real = s => { const slow = { 'Wire-rope pulley 145 mm': 1.22, 'Crane pulley 190 mm': 1.15, 'Delrin bush 40 mm': .86 }[s.item] ?? 1; return Math.max(5, (s.setup0 + s.qty * s.min0) * slow * (.88 + hash('dur', s.id) * .26)); };
  const stop = s => { const p = { VMC: .085, Moulding: .05, 'CNC lathe': .035, Casting: .03, Quality: .005 }[s.grp] ?? .03; return hash('stop', s.id) < p ? { reason: wpick(STOPS[s.grp], hash('sr', s.id)), min: 40 + hash('sm', s.id) ** 2 * 620 } : null; };

  async function work(day, untilHour = CLOSE) {
    const end = at(day, untilHour), S = await names(), man = S.by('manager'); let t = Math.max(now(), at(day, 9.6)); const cant = new Map();
    for (let guard = 0; guard < 900; guard++) {
      const steps = await sql(`select js.id, js.job_id, js.seq, js.grp, js.status, js.planned_min::float, st.setup0, st.min0, js.started_at, js.staff_id, js.due::text, j.rank, j.factory_id, i.name item, coalesce(p.good, j.qty)::float qty, p.finished_at pf, p.wait_hours::float pw,
        (select count(*) from problems pr where pr.step_id = js.id)::int probs, (select max(pr.id) from problems pr where pr.step_id = js.id and pr.solved_at is null) prob
        from job_steps js join jobs j on j.id = js.job_id join items i on i.id = j.item_id left join job_steps p on p.job_id = js.job_id and p.seq = js.seq - 1
        join item_steps z on z.item_id = j.item_id and z.seq = js.seq left join standards v on v.item_id = j.item_id and v.version = 1
        cross join lateral (select coalesce((v.detail->'steps'->(js.seq - 1)->>'setup_min')::float, z.setup_min::float) setup0, coalesce((v.detail->'steps'->(js.seq - 1)->>'min_per_piece')::float, z.min_per_piece::float) min0) st where js.status in ('ready','running') order by j.rank, js.due, js.id`);
      const mach = await sql(`select factory_id, grp, count(*) filter (where down_until is null or down_until <= app.today())::int n from machines where active group by 1, 2`);
      const ev = [], busy = new Map(), hands = new Set();
      for (const s of steps.filter(s => s.status === 'running')) {
        const k = s.factory_id + s.grp, z = stop(s), t0 = +new Date(s.started_at); busy.set(k, (busy.get(k) ?? 0) + 1); hands.add(s.staff_id);
        const d = real(s) + (z?.min ?? 0);
        if (z && !s.probs) ev.push([Math.max(t, workUntil(t0, real(s) * .4)), 'stop', s, z]); else if (z && s.prob) ev.push([Math.max(t, workUntil(t0, real(s) * .4 + z.min)), 'solve', s]); else ev.push([Math.max(t, workUntil(t0, d)), 'finish', s]);
      }
      for (const m of mach) {
        const k = m.factory_id + m.grp; if ((busy.get(k) ?? 0) >= m.n) continue;
        const free = people(S, m).filter(p => !hands.has(p.id)); if (!free.length) continue;
        const s = steps.filter(s => s.status === 'ready' && s.factory_id === m.factory_id && s.grp === m.grp && !(cant.get(s.id) > t)).map(s => [Math.max(t, s.pf ? +new Date(s.pf) + s.pw * H : 0), s]).sort((a, b) => a[0] - b[0])[0]; if (s) ev.push([s[0], 'start', s[1], free]);
      }
      ev.sort((a, b) => a[0] - b[0]); const e = ev[0]; if (!e || e[0] >= end) break;
      t = e[0] + 1000; await setClock(t); const s = e[2];
      if (e[1] === 'start') {
        let who = s.staff_id; if (!who || !e[3].some(p => p.id === who)) { who = e[3][Math.floor(hash('w', s.id) * e[3].length)].id; await go(man, 'assign_step', { p_step: s.id, p_staff: who }); }
        const r = await tryGo(who, 'start_step', { p_step: s.id }); if (r.e) cant.set(s.id, t + 2 * H);
      } else if (e[1] === 'stop') await go(s.staff_id, 'report_problem', { p_step: s.id, p_reason: e[3].reason });
      else if (e[1] === 'solve') await go(man, 'solve_problem', { p_id: s.prob });
      else {
        const p = { 'Wire-rope pulley 145 mm': .035, 'Nylon gear 90 mm': .022, 'ABS ring for steel plants': .03, 'Crane pulley 190 mm': .028 }[s.item] ?? .01; let bad = 0; for (let k = 0; k < s.qty; k++) if (hash('bad', s.id, k) < p * (s.grp === 'Quality' ? .8 : .6)) bad++;
        await go(s.staff_id, 'finish_step', { p_step: s.id, p_good: s.qty - bad, p_rejects: bad, p_note: bad ? wpick(BAD[s.grp], hash('br', s.id)) : null, p_late_reason: s.due && s.due < day && !s.probs ? wpick([['Earlier step was late', 5], ['Too much work', 4], ['No material', s.seq === 1 ? 5 : 1]], hash('lr', s.id)) : null });
      }
    }
    await setClock(Math.max(now(), end));
  }

  async function evening(day) {
    const S = await names(); let t = at(day, 17.1);
    for (const l of await sql(`select ol.id, ol.reserved::float r, ol.qty::float q, ol.shipped::float s, not exists (select 1 from order_lines z where z.order_id = o.id and z.reserved + z.shipped < z.qty) full, o.id o from order_lines ol join orders o on o.id = ol.order_id where o.status = 'open' and ol.reserved > 0 order by o.promised`))
      if (l.full && hash('truck', l.o, day) < .93) { t += 6e4; await setClock(t); await go(S.by('store'), 'dispatch_order', { p_line: l.id, p_qty: l.r }); }
  }
  return { morning, work, evening, stats: st, names };
}

export async function seed({ call, sql, setClock }, day) {
  await setClock(at(day, 8));
  const F = '00000000-0000-0000-0000-0000000000', fid = n => F + String(n).padStart(2, '0'), g = (fn, a) => call(fid(1), fn, a), val = async (fn, a) => Object.values((await g(fn, a))[0])[0];
  await sql(`insert into factories (code, name) values ('F1','Factory 1'), ('F2','Factory 2')`);
  const people = [['Founder', 'founder', 0], ['Rakesh Tomar', 'manager', 0], ['Neha Bansal', 'sales', 0], ['Sunil Rawat', 'store', 0], ['Imran Ali', 'worker', 1], ['Mahesh Pal', 'worker', 1], ['Dinesh Yadav', 'worker', 1], ['Pooja Saini', 'worker', 1], ['Santosh Giri', 'worker', 1], ['Ravi Kashyap', 'worker', 1], ['Anil Bhati', 'worker', 2], ['Geeta Chauhan', 'worker', 2], ['Vikram Nagar', 'worker', 2], ['Salim Khan', 'worker', 2], ['Kiran Negi', 'worker', 2], ['Deepak Mishra', 'quality', 1], ['Asha Verma', 'quality', 2]];
  await sql(`insert into staff values ${people.map((p, i) => `('${fid(i + 1)}','${p[0]}','${p[1]}',${p[2] || 'null'},true)`).join(',')}`);
  await sql(`insert into app.logins select id, id from staff`);
  await sql(`insert into machines (factory_id, name, grp) values (1,'Casting line 1','Casting'),(1,'Casting line 2','Casting'),(1,'Lathe 1','CNC lathe'),(1,'Lathe 2','CNC lathe'),(1,'VMC 1','VMC'),(1,'Quality desk 1','Quality'),(2,'Casting line 3','Casting'),(2,'Moulding 1','Moulding'),(2,'Lathe 3','CNC lathe'),(2,'VMC 2','VMC'),(2,'Quality desk 2','Quality')`);
  const id = {}, raw = [['capro', 'Caprolactam', 'Raw', 'Flakes', 'kg', 700, 6, 100, 185], ['oil', 'Lubricant oil for Oilon', 'Raw', 'Oil', 'kg', 20, 5, 10, 240], ['mos', 'MoS2 powder', 'Raw', 'Powder', 'kg', 15, 8, 5, 1450], ['abs', 'ABS granules', 'ABS', 'Granules', 'kg', 300, 4, 100, 135]];
  for (const [k, name, grade, shape, unit, min, rs, b, cost] of raw) { id[k] = await val('save_item', { p: { name, grade, shape, unit, kind: 'raw', min_qty: min, restock_days: rs, batch_qty: b } }); await g('set_cost', { p_item: id[k], p_cost: cost }); }
  for (const [k, name, grade, shape, size, rs, cost] of [['uh', 'UHMWPE sheet strip 100 mm', 'UHMWPE', 'Strip', '100x20', 7, 1150], ['del', 'Delrin rod 45 mm', 'Delrin', 'Rod', '45', 6, 980]]) { id[k] = await val('save_item', { p: { name, grade, shape, size, length_mm: 1000, kind: 'raw', min_qty: 12, restock_days: rs, batch_qty: 5 } }); await g('set_cost', { p_item: id[k], p_cost: cost }); }
  for (const [k, name, grade, size, kg, extra, eq, min] of [['n50', 'Cast nylon rod 50 mm', 'PA6 Natural', '50', 2.4, null, 0, 12], ['n100', 'Cast nylon rod 100 mm', 'PA6 Natural', '100', 9.4, null, 0, 20], ['n130', 'Cast nylon rod 130 mm', 'PA6 Natural', '130', 15.8, null, 0, 6], ['o80', 'Cast nylon rod 80 mm', 'Oilon Green', '80', 5.8, 'oil', .3, 8], ['m150', 'Cast nylon rod 150 mm', 'MoS2 Black', '150', 21, 'mos', .4, 8], ['m200', 'Cast nylon rod 200 mm', 'MoS2 Black', '200', 37, 'mos', .7, 4], ['b60', 'Cast nylon rod 60 mm', 'HS Blue', '60', 3.4, null, 0, 8]])
    id[k] = await val('save_item', { p: { name, grade, shape: 'Rod', size, length_mm: 1000, kind: 'stock', min_qty: min, restock_days: 4, batch_qty: 6, qc_min: 2, inputs: [{ input_id: id.capro, qty_per: kg }, ...(extra ? [{ input_id: id[extra], qty_per: eq }] : [])], steps: [{ name: 'Cast and cool', grp: 'Casting', setup_min: 40, min_per_piece: 9, wait_hours: 12 }] } });
  for (const [k, name, grade, shape, size, from, cut, lathe, vmc, min, batch] of [['gear', 'Nylon gear 90 mm', 'PA6 Natural', 'Gear', '90x40', 'n100', 44, 6, 9, 20, 20], ['bush', 'Oilon bush 75 mm', 'Oilon Green', 'Bush', '75x60', 'o80', 64, 6, 0, 30, 30], ['pul', 'Wire-rope pulley 145 mm', 'MoS2 Black', 'Pulley', '145x50', 'm150', 54, 8, 7, 10, 20], ['rol', 'HS Blue roller 55 mm', 'HS Blue', 'Roller', '55x120', 'b60', 124, 5, 0, 20, 20], ['slip', 'TMT slipper pad', 'PA6 Natural', 'Pad', '95x30', 'n100', 34, 1.6, 0, 100, 100], ['cr', 'Crane pulley 190 mm', 'MoS2 Black', 'Pulley', '190x60', 'm200', 64, 12, 10, 6, 10], ['spr', 'Conveyor sprocket 120 mm', 'PA6 Natural', 'Sprocket', '120x35', 'n130', 39, 6, 9, 10, 20], ['ws', 'UHMWPE wear strip', 'UHMWPE', 'Strip', '100x250', 'uh', 247, 0, 4, 20, 20], ['db', 'Delrin bush 40 mm', 'Delrin', 'Bush', '40x35', 'del', 38, 3, 0, 40, 50]])
    id[k] = await val('save_item', { p: { name, grade, shape, size, kind: 'part', min_qty: min, batch_qty: batch, restock_days: 6, inputs: [{ input_id: id[from], cut_mm: cut }], steps: [...(lathe ? [{ name: 'Turning', grp: 'CNC lathe', setup_min: 25, min_per_piece: lathe }] : []), ...(vmc ? [{ name: 'Milling', grp: 'VMC', setup_min: 30, min_per_piece: vmc }] : [])], qc_min: .5 } });
  id.ring = await val('save_item', { p: { name: 'ABS ring for steel plants', grade: 'ABS', shape: 'Ring', size: '520x60', kind: 'part', min_qty: 100, batch_qty: 100, restock_days: 4, qc_min: .3, inputs: [{ input_id: id.abs, qty_per: .9 }], steps: [{ name: 'Moulding', grp: 'Moulding', setup_min: 45, min_per_piece: 2 }] } });
  for (const [k, p] of Object.entries({ n50: 780, n100: 2750, n130: 4600, o80: 1890, m150: 7100, m200: 12300, b60: 1080, gear: 320, bush: 235, pul: 640, rol: 215, slip: 145, cr: 1240, spr: 365, ws: 430, db: 95, ring: 215 })) await g('set_price', { p_item: id[k], p_rate: p });
  for (const [k, p] of Object.entries({ Casting: 260, 'CNC lathe': 320, VMC: 480, Moulding: 300, Quality: 150 })) await g('set_rate', { p_grp: k, p_per_hour: p });
  for (const s of ['Yamuna Polychem', 'Doaba Plastics Supply', 'Satpura Chemicals']) await g('add_supplier', { p_name: s, p_phone: '', p_city: 'Sample' });
  for (const [c] of CUSTOMERS) await g('add_customer', { p_name: c, p_phone: '', p_city: 'Sample' });
  for (const [k, f, rack, q] of [['capro', 1, 'R1', 2600], ['capro', 2, 'R1', 1500], ['oil', 1, 'R2', 40], ['oil', 2, 'R2', 25], ['mos', 1, 'R2', 45], ['mos', 2, 'R2', 20], ['abs', 2, 'R3', 1300], ['uh', 1, 'A4', 20], ['uh', 2, 'A4', 14], ['del', 1, 'A5', 26], ['del', 2, 'A5', 14], ['n50', 1, 'A1', 26], ['n100', 1, 'A2', 34], ['n100', 2, 'A2', 24], ['n130', 1, 'A3', 12], ['n130', 2, 'A3', 6], ['o80', 1, 'B1', 16], ['m150', 1, 'B2', 14], ['m150', 2, 'B2', 8], ['m200', 1, 'B3', 8], ['b60', 1, 'B4', 14], ['gear', 1, 'C1', 40], ['bush', 1, 'C2', 60], ['pul', 1, 'C3', 30], ['rol', 1, 'C4', 40], ['slip', 1, 'C5', 220], ['slip', 2, 'C5', 180], ['ring', 2, 'C6', 260], ['ws', 2, 'C7', 30], ['db', 1, 'C8', 80]])
    await g('receive_stock', { p_item: id[k], p_factory: f, p_rack: rack, p_qty: q, p_batch: 'OPENING', p_length: null, p_note: 'Opening stock' });
}
