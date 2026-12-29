import { open, setUser, reset, read, call, value } from './data.js';
import { HI, RX } from './hindi.js';
const $ = (s, e = document) => e.querySelector(s), app = $('#app'), dlg = $('#dlg');
const ls = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, keep = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
let lang = ls('lang', 'en'), who = +ls('who', 1), me, facs = [], items = [], page = '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const t = s => { if (lang === 'en') return s; if (HI[s]) return HI[s]; for (const [r, h] of RX) if (r.test(s)) return s.replace(r, h); return s; };
const T = s => esc(t(s)), num = x => Number(x ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }), rs = x => '₹' + num(Math.round(x));
const asDate = d => d instanceof Date ? d : new Date(d), iso = d => typeof d === 'string' ? d.slice(0, 10) : asDate(d).toISOString().slice(0, 10);
const day = d => d ? new Date(iso(d) + 'T00:00:00Z').toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-GB', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' }) : '';
const clock = d => asDate(d).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const G = { 'PA6 Natural': '#E7C5A1', 'Oilon Green': '#7D8A3C', 'MoS2 Black': '#23252A', 'HS Blue': '#2163AB' };
const prod = i => `<span class="dot" style="background:${G[i.grade] ?? '#C9CCD2'}"></span>${esc(i.name)}<span class="code">${esc(i.code)}</span>`;
const is = (...r) => r.includes(me.role), item = id => items.find(i => i.id === id) ?? {}, fac = id => facs.find(f => f.id === id)?.name ?? '';
const toast = m => { const e = $('#toast'); e.textContent = t(m); e.classList.add('on'); clearTimeout(toast.x); toast.x = setTimeout(() => e.classList.remove('on'), 3500); };
const table = (heads, rows, empty = 'Nothing found.') => rows.length ? `<div class="scroll"><table class="stack"><thead><tr>${heads.map(h => `<th class="${h[1] ?? ''}">${T(h[0])}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, k) => `<td class="${heads[k][1] ?? ''}"${k && heads[k][0] ? ` data-l="${T(heads[k][0])}"` : ''}>${heads[k][1] === 'act' ? c : `<div>${c}</div>`}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="muted">${T(empty)}</p>`;
const opt = (list, sel, blank) => (blank ? `<option value="">${T(blank)}</option>` : '') + list.map(o => `<option value="${esc(o[0])}"${String(o[0]) === String(sel ?? '') ? ' selected' : ''}>${esc(o[1])}</option>`).join('');
const F = (label, name, attrs = '', val = '') => `<label>${T(label)}<input name="${name}" value="${esc(val)}" ${attrs}></label>`;
const S = (label, name, opts, attrs = '') => `<label>${T(label)}<select name="${name}" ${attrs}>${opts}</select></label>`;
const NUM = 'type="number" min="0" step="any" inputmode="decimal"', INT = 'type="number" min="0" step="1" inputmode="numeric"';
const head = (h, btn = '', sub = '') => `<div class="head"><div><h1>${T(h)}</h1>${sub ? `<p>${T(sub)}</p>` : ''}</div><div>${btn}</div></div>`;
const btn = (label, act, data = '', cls = 's') => `<button class="btn ${cls}" data-do="${act}" ${data}>${T(label)}</button>`;

function form(title, body, save, label = 'Save', done = 'Saved') {
  dlg.innerHTML = `<form><h2>${esc(t(title))}</h2><div class="err" role="alert"></div>${body}<div class="foot"><button type="button" class="btn" value="x">${T('Cancel')}</button><button class="btn p">${T(label)}</button></div></form>`;
  const f = $('form', dlg), b = $('.btn.p', f);
  $('[value=x]', f).onclick = () => dlg.close();
  f.onsubmit = async e => {
    e.preventDefault(); b.disabled = true; $('.err', f).textContent = '';
    try { const m = await save(Object.fromEntries(new FormData(f)), f); dlg.close(); toast(typeof m === 'string' ? m : done); await draw(); }
    catch (x) { $('.err', f).textContent = t(x.message); b.disabled = false; $('.err', f).scrollIntoView({ block: 'nearest' }); }
  };
  if (!dlg.open) dlg.showModal(); return f;
}
const N = v => v === '' || v == null ? null : Number(v);

// ---------- screens ----------
const pages = {
  home: ['Home', ['founder', 'manager'], async () => {
    const [d, ld] = await Promise.all([load(), call('machine_load')]), n = k => QUICK[k].rows(d).length, op = d.orders.filter(o => o.status === 'open');
    const hr = +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()), max = Math.max(5, ...ld.map(l => +l.days));
    const tile = (k, bad) => { const c = n(k); return `<button class="tile ${bad && c ? 'bad' : ''}" data-do="quick" data-k="${k}"><b>${c}</b><span>${T(QUICK[k].title)}</span></button>`; };
    return `<section class="hero"><h1>${T(hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening')}</h1><p>${T('What do you want to find?')}</p>${searchBox()}</section>
      <div id="found" aria-live="polite"></div><div id="calm"><div class="tiles">${tile('late', 1)}${tile('low', 1)}${tile('running')}${tile('ready')}${is('founder') ? tile('quotes') : ''}</div>
      <section class="card"><h2>${T('Open orders')}</h2>${op.length ? op.map(orderRow).join('') : `<p class="muted">${T('No open orders.')}</p>`}</section>
      <section class="card"><h2>${T('How busy are the machines?')}</h2><div class="load">${ld.map(l => `<div><span>${T(l.grp)} <small>${esc(l.factory)}</small></span><div class="bar"><i style="width:${l.days / max * 100}%"></i></div><b>${num(l.days)} ${T('days')}</b></div>`).join('')}</div></section></div>`;
  }],
  work: ['My work', ['worker', 'quality'], async () => {
    const all = await call('my_work'), w = all.filter(x => x.id), a = all[0] ?? {};
    return head('My work') + `<div class="tiles"><div class="tile"><b>${num(a.done_today)}</b><span>${T('Good pieces today')}</span></div><div class="tile"><b>${num(a.rejects_today)}</b><span>${T('Rejected today')}</span></div><div class="tile"><b>${w.length}</b><span>${T('Jobs waiting')}</span></div></div>
      <div class="jobs">${w.map(s => `<article class="job ${s.status === 'running' ? 'run' : ''}"><span class="tag">J-${s.job_id}, ${T('Step')} ${s.seq} ${T('of')} ${s.steps}</span><div class="big">${T(s.step)}</div><p>${prod({ name: s.item, code: s.code, grade: s.grade })}</p><p><b>${num(s.qty)} ${T('pieces')}</b></p>
        <p class="muted sm">${s.promised ? T('Due') + ' ' + day(s.promised) : T('For stock')} · ${T('About')} ${num(s.planned_min / 60)} h${s.mine ? '' : ' · ' + T('Not assigned yet')}${s.started_at ? ` · ${T('Running since')} ${clock(s.started_at)}` : ''}</p>
        ${s.status === 'running' ? btn('Finish', 'finish', `data-id="${s.id}" data-q="${s.qty}"`, 'p') : btn('Start', 'start', `data-id="${s.id}"`, '')}</article>`).join('')}</div>${w.length ? '' : `<p class="card">${T('No work is waiting for you.')}</p>`}`;
  }],
  check: ['Order time', ['founder', 'manager', 'sales'], async () => head('How long will an order take?', '', 'From the order coming in to dispatch, using live stock, material, machine queues and usual making times') +
    `<form class="card" data-form="check"><div class="row">${S('Product', 'i', opt(sell(), '', 'Choose a product'), 'required')}${F('Quantity', 'q', INT + ' required')}</div><button class="btn p">${T('Show time')}</button></form><div class="out" aria-live="polite"></div>`],
  quotes: ['Quotes', ['founder', 'sales'], async () => {
    const [q, l, c] = await Promise.all([read('quotes', "status='open' desc, id desc"), read('quote_lines'), read('customers')]);
    return head('Quotes', btn('New customer', 'customer', '', '') + ' ' + btn('New quote', 'quote', '', 'p')) + `<div class="card">${table([['Quote'], ['Customer'], ['Products'], ['Value', 'n'], ['Status'], ['', 'act']], q.map(x => { const li = l.filter(y => y.quote_id === x.id); return [`Q-${x.id}<span class="code">${day(new Date(+asDate(x.created_at) + 198e5))}</span>`, esc(c.find(y => y.id === x.customer_id)?.name), li.map(y => `${num(y.qty)} x ${esc(item(y.item_id).name)}`).join('<br>'), rs(li.reduce((a, y) => a + y.qty * y.rate, 0)), `<span class="tag ${x.status === 'won' ? 'ok' : ''}">${T(x.status)}</span>`, x.status === 'open' ? btn('Make order', 'confirm', `data-id="${x.id}"`) + ' ' + btn('Lost', 'lost', `data-id="${x.id}"`) : '']; }))}</div>`;
  }],
  orders: ['Orders', ['founder', 'manager', 'sales', 'store'], async () => {
    const o = await call('order_list');
    return head('Orders') + `<div class="card">${table([['Order'], ['Products'], ['Promised'], ['Expected'], ['Status'], ['', 'act']], o.map(x => [`<button class="link" data-do="order" data-id="${x.id}">O-${x.id} ${esc(x.customer)}</button><span class="code">${esc(x.factory)}</span>`,
      x.lines.map(l => `${num(l.qty)} x ${esc(l.name)}<span class="code">${T('Ready')} ${num(l.ready)}, ${T('Sent')} ${num(l.shipped)}${l.jobs ? `, ${T('Being made')} ${l.jobs.map(j => 'J-' + j).join(' ')}` : ''}</span>`).join(''), day(x.promised), day(x.expected),
      x.status !== 'open' ? `<span class="tag">${T(x.status)}</span>` : risk(x) ? `<span class="tag bad">${T('Late risk')}</span>` : `<span class="tag ok">${T('On time')}</span>`,
      x.status !== 'open' ? '' : (is('founder', 'manager', 'store') ? x.lines.filter(l => l.ready > 0).map(l => btn(x.lines.length > 1 ? `${t('Dispatch')}: ${l.name}` : 'Dispatch', 'dispatch', `data-id="${l.id}" data-q="${l.ready}" data-n="${esc(l.name)}"`)).join(' ') : '') + (is('founder') ? ' ' + btn('Cancel order', 'cancel', `data-id="${x.id}"`) : '')]))}</div>`;
  }],
  jobs: ['Work', ['founder', 'manager'], async () => {
    const [j, s, p] = await Promise.all([read('jobs', 'id desc'), read('job_steps', 'job_id, seq'), read('staff', 'name')]);
    return head('Work', btn('Make for stock', 'job', '', 'p'), 'Give each step to a person. The next step opens by itself.') + j.filter(x => x.status === 'open').reverse().map(x => `<section class="card"><h2>J-${x.id}: ${num(x.qty)} x ${esc(item(x.item_id).name)}</h2><p class="muted sm">${esc(fac(x.factory_id))} · ${x.order_line_id ? T('Customer order') : T('For stock')}${x.replaces ? ` · ${T('Replaces rejects from')} J-${x.replaces}` : ''}</p>
      ${table([['Step'], ['Status'], ['Good', 'n'], ['Rejected', 'n'], ['Person']], s.filter(y => y.job_id === x.id).map(y => [`${y.seq}. ${T(y.name)}`, `<span class="tag ${{ done: 'ok', running: 'warn' }[y.status] ?? ''}">${T(y.status)}</span>`, y.good == null ? '' : num(y.good), y.rejects == null ? '' : num(y.rejects) + (y.note ? `<span class="code">${esc(y.note)}</span>` : ''),
        ['done', 'cancelled'].includes(y.status) ? esc(p.find(z => z.id === y.staff_id)?.name) : `<select aria-label="${T('Person')}" data-assign="${y.id}">${opt(p.filter(z => z.active && z.role === (y.grp === 'Quality' ? 'quality' : 'worker') && (!z.factory_id || z.factory_id === x.factory_id)).map(z => [z.id, z.name]), y.staff_id, 'Not assigned')}</select>`]))}</section>`).join('');
  }],
  stock: ['Stock', ['store', 'founder', 'manager', 'sales', 'quality'], async () => {
    const [st, lots] = await Promise.all([call('item_stock'), read('lots', 'factory_id, rack')]), low = new Set(lowItems(st).map(l => l.i.id)), can = is('founder', 'manager', 'store');
    const q = (pages.q ?? '').toLowerCase(), f = pages.f ?? '';
    const rows = items.filter(i => `${i.name} ${i.code} ${i.grade}`.toLowerCase().includes(q)).map(i => ({ i, s: st.filter(x => x.item_id === i.id && (!f || x.factory_id == f)), l: lots.filter(l => l.item_id === i.id && +l.qty > 0 && (!f || l.factory_id == f)) }));
    const sum = (r, k) => r.s.reduce((a, x) => a + +x[k], 0);
    return head('Stock', can ? btn('Receive stock', 'receive', '', 'p') : '') + `<div class="filters"><input data-filter="q" type="search" placeholder="${T('Search name, code or grade')}" aria-label="${T('Search name, code or grade')}" value="${esc(pages.q ?? '')}"><select data-filter="f" aria-label="${T('Factory')}">${opt(facs.map(x => [x.id, x.name]), f, 'All factories')}</select></div>
      <div class="card">${table([['Product'], ['In stock', 'n'], ['Reserved', 'n'], ['Free to sell', 'n'], ['Where it is kept']], rows.map(r => [`<button class="link" data-do="product" data-id="${r.i.id}">${prod(r.i)}</button>` + (low.has(r.i.id) ? `<span class="tag bad">${T('Low')}, ${T('Minimum')} ${num(r.i.min_qty)}</span>` : ''), `${num(sum(r, 'on_hand'))} ${esc(r.i.unit)}`, num(sum(r, 'reserved')), `<b>${num(sum(r, 'free'))}</b>`,
        r.l.map(l => { const off = l.length_mm && +l.length_mm < +r.i.length_mm, x = `${fac(l.factory_id)}, ${l.rack}: ${num(l.qty)}${l.length_mm ? ` x ${num(l.length_mm)} mm` : ''}${off ? ` (${t('offcut')})` : ''}`; return can ? btn(x, 'lot', `data-id="${l.id}"`) : `<span class="tag">${esc(x)}</span>`; }).join(' ')]))}</div>`;
  }],
  products: ['Products', ['founder', 'manager'], async () => {
    const [st, inp, pr] = await Promise.all([read('item_steps', 'item_id, seq'), read('item_inputs'), read('item_prices')]);
    return head('Products', btn('New product', 'item', '', 'p'), 'Each product has one code, one recipe and one set of making steps') + `<div class="card">${table([['Product'], ['Made from, per piece'], ['Making steps'], ...(is('founder') ? [['Price', 'n'], ['', 'act']] : [])], items.map(i => [prod(i), inp.filter(x => x.item_id === i.id).map(x => `${esc(item(x.input_id).name)}: ${x.cut_mm ? num(x.cut_mm) + ' mm' : num(x.qty_per) + ' ' + esc(item(x.input_id).unit)}`).join('<br>') || T('Bought'),
      st.filter(x => x.item_id === i.id).map(x => `${T(x.name)} <span class="muted sm">${num(x.min_per_piece)} min</span>`).join('<br>'), ...(is('founder') ? [i.kind === 'raw' ? '' : rs(pr.find(p => p.item_id === i.id)?.rate ?? 0), i.kind === 'raw' ? '' : btn('Set price', 'price', `data-id="${i.id}"`)] : [])]))}</div>`;
  }],
  people: ['People', ['founder'], async () => head('People', '', 'Each person sees only what their role needs') + `<div class="card">${table([['Name'], ['Role'], ['Factory'], ['Access'], ['', 'act']], (await read('staff', 'id')).map(p => [esc(p.name), T(p.role), esc(p.factory_id ? fac(p.factory_id) : t('Both')), `<span class="tag ${p.active ? 'ok' : 'bad'}">${T(p.active ? 'On' : 'Off')}</span>`, btn('Change', 'staff', `data-id="${p.id}"`)]))}</div>`],
  log: ['Activity', ['founder'], async () => {
    const [a, m, p, l] = await Promise.all([read('audit_log', 'id desc', 150), read('moves', 'id desc', 150), read('staff'), read('lots')]), nm = id => esc(p.find(x => x.id === id)?.name ?? '');
    const show = d => Object.entries(d ?? {}).filter(([k]) => !['id', 'by', 'at', 'created_at'].includes(k)).slice(0, 5).map(([k, v]) => `${esc(k.replace(/_/g, ' '))}: ${Array.isArray(v) ? `${esc(v[0] ?? 'empty')} to ${esc(v[1] ?? 'empty')}` : esc(v)}`).join(', ');
    return head('Activity', '', 'A permanent record of every change. Nobody can edit or delete it from the app.') + `<div class="two"><section class="card"><h2>${T('Stock movements')}</h2>${table([['When'], ['Product'], ['Change', 'n'], ['Person']], m.map(x => { const o = l.find(y => y.id === x.lot_id) ?? {}; return [clock(x.at), `${esc(item(o.item_id).name)}<span class="code">${esc(x.kind)} ${esc(x.ref)} ${esc(x.note)}</span>`, (x.qty > 0 ? '+' : '') + num(x.qty), nm(x.by)]; }))}</section>
      <section class="card"><h2>${T('Other changes')}</h2>${table([['When'], ['What'], ['Person']], a.map(x => [clock(x.at), `${esc(x.tbl.replace(/_/g, ' '))} ${esc(x.row_id)} ${esc(x.action)}<span class="code">${show(x.detail)}</span>`, nm(x.by)]))}</section></div>`;
  }]
};
const MORE = ['products', 'people', 'log'];
const doneShare = o => { const q = o.lines.reduce((a, l) => a + l.qty, 0); return Math.round(o.lines.reduce((a, l) => a + l.ready + l.shipped, 0) / q * 100); };
const orderRow = o => { const p = doneShare(o); return `<button class="orow" data-do="order" data-id="${o.id}"><span class="who"><b>${esc(o.customer)}</b><small>O-${o.id} · ${o.lines.map(l => `${num(l.qty)} x ${esc(l.name)}`).join(', ')}</small></span>
  <span class="prog"><span class="bar"><i style="width:${p}%"></i></span><small>${p}% ${T('ready')}</small></span><span class="when"><b>${day(o.status === 'open' ? o.expected : o.closed_at)}</b><small>${T(o.status === 'open' ? 'expected to leave' : o.status)}</small></span>${o.status === 'open' ? `<span class="tag ${risk(o) ? 'bad' : 'ok'}">${T(risk(o) ? 'Late risk' : 'On time')}</span>` : ''}</button>`; };

// ---------- search (plain lookup, no AI) ----------
const searchBox = () => `<div class="search"><input id="q" type="search" autocomplete="off" placeholder="${T('Search a product, order, customer, person or rack')}" aria-label="${T('Search')}"></div><div class="chips">${Object.entries(QUICK).filter(([k, v]) => (!v.who || is(...v.who)) && !(k === 'open' && is('founder', 'manager'))).map(([k, v]) => `<button class="chip" data-do="quick" data-k="${k}">${T(v.title)}</button>`).join('')}</div>`;
async function load() {
  const [orders, stock, lots, jobs, steps, staff, short] = await Promise.all([call('order_list'), call('item_stock'), read('lots', 'rack'), read('jobs'), read('job_steps', 'id desc'), read('staff'), call('material_short')]);
  const [quotes, ql, cust] = is('founder', 'sales') ? await Promise.all([read('quotes', 'id desc'), read('quote_lines'), read('customers')]) : [[], [], []];
  return { orders, stock, lots: lots.filter(l => +l.qty > 0), jobs, steps, staff, short, quotes, ql, cust };
}
const ist = x => iso(new Date(+asDate(x) + 198e5)), person = (d, id) => d.staff.find(p => p.id === id)?.name;
const R = (title, sub, right, go, id) => ({ title, sub, right, go, id, text: `${title} ${sub}`.toLowerCase() });
const itemRow = (d, i) => { const f = d.stock.filter(x => x.item_id === i.id).reduce((a, x) => a + +x.free, 0); return R(i.name, i.code + ' ' + i.grade, `${num(f)} ${i.unit} ${t('free')}`, 'product', i.id); };
const stepRow = (d, s, right) => { const j = d.jobs.find(x => x.id === s.job_id); return R(`${t(s.name)}: ${num(j?.qty)} x ${item(j?.item_id).name}`, `J-${s.job_id} · ${fac(j?.factory_id)} · ${person(d, s.staff_id) ?? t('Not assigned')}${s.note ? ' · ' + s.note : ''}`, right, 'product', j?.item_id); };
const ordRow = (o, right) => R(`O-${o.id} ${o.customer}`, o.lines.map(l => `${num(l.qty)} x ${l.name}`).join(', ') + ' · ' + o.factory, right ?? (o.status === 'open' ? `${t('leaves')} ${day(o.expected)}` : t(o.status)), 'order', o.id);
const quoteRow = (d, q) => { const l = d.ql.filter(x => x.quote_id === q.id); return R(`Q-${q.id} ${d.cust.find(c => c.id === q.customer_id)?.name}`, l.map(x => `${num(x.qty)} x ${item(x.item_id).name}`).join(', '), `${rs(l.reduce((a, x) => a + x.qty * x.rate, 0))} · ${t(q.status)}`, 'goto', 'quotes'); };
const isToday = s => s.status === 'done' && s.finished_at && ist(s.finished_at) === ist(new Date());
const QUICK = {
  late: { title: 'Late orders', words: ['late', 'delay', 'delayed', 'overdue', 'देर', 'देरी'], rows: d => d.orders.filter(o => o.status === 'open' && risk(o)).map(o => ordRow(o, `${t('promised')} ${day(o.promised)}, ${t('leaves')} ${day(o.expected)}`)) },
  low: { title: 'Low stock', words: ['low', 'short', 'shortage', 'buy', 'reorder', 'कम', 'कमी'], rows: d => { const s = d.short.map(x => { const i = items.find(i => i.code === x.code); return R(x.name, `${x.factory} · ${t('Needed for')} ${x.jobs}`, `${t('short by')} ${num(x.short)} ${x.unit}`, 'product', i?.id); }), k = new Set(s.map(x => x.id)); return [...s, ...lowItems(d.stock).filter(l => !k.has(l.i.id)).map(l => R(l.i.name, l.i.code, `${num(l.free)} ${t('free')}, ${t('Minimum')} ${num(l.i.min_qty)}`, 'product', l.i.id))]; } },
  running: { title: 'Running now', words: ['running', 'now', 'working', 'work', 'happening', 'making', 'चल', 'काम', 'अभी'], rows: d => d.steps.filter(s => s.status === 'running').map(s => stepRow(d, s, `${t('since')} ${clock(s.started_at)}`)) },
  ready: { title: 'Ready to dispatch', words: ['ready', 'dispatch', 'send', 'deliver', 'तैयार', 'डिस्पैच'], rows: d => d.orders.filter(o => o.status === 'open' && o.lines.some(l => l.ready > 0)).map(o => ordRow(o, o.lines.filter(l => l.ready > 0).map(l => `${num(l.ready)} ${t('ready')}`).join(', '))) },
  today: { title: 'Finished today', words: ['today', 'finished', 'done', 'completed', 'आज', 'पूरा'], rows: d => d.steps.filter(isToday).map(s => stepRow(d, s, `${num(s.good)} ${t('good')}, ${num(s.rejects)} ${t('rejected')}`)) },
  rejects: { title: 'Rejected pieces', words: ['reject', 'rejected', 'rejects', 'rejection', 'waste', 'bad', 'खराब'], rows: d => d.steps.filter(s => +s.rejects > 0).slice(0, 50).map(s => stepRow(d, s, `${num(s.rejects)} ${t('rejected')}`)) },
  quotes: { title: 'Quotes waiting', who: ['founder', 'sales'], words: ['quote', 'quotes', 'quotation', 'quotations', 'कोटेशन'], rows: d => d.quotes.filter(q => q.status === 'open').map(q => quoteRow(d, q)) },
  open: { title: 'Open orders', words: ['order', 'orders', 'open', 'pending', 'ऑर्डर'], rows: d => d.orders.filter(o => o.status === 'open').map(o => ordRow(o)) }
};
const FILLER = new Set('what whats is are the a an of in for me show find which who all any my our we to and do does how many much stock please right currently going on क्या है का की के में'.split(' '));
function find(d, text) {
  const words = text.toLowerCase().replace(/[?,!]/g, ' ').split(/\s+/).filter(Boolean), all = [], hit = rows => w => rows.filter(r => w.every(x => x.length > 2 ? r.text.includes(x) : (' ' + r.text.replace(/[^\p{L}\p{M}\p{N}]/gu, ' ')).includes(' ' + x)));
  const core = words.filter(w => !FILLER.has(w)), quick = Object.entries(QUICK).filter(([, v]) => (!v.who || is(...v.who)) && core.some(w => v.words.includes(w))), rest = core.filter(w => !quick.some(([, v]) => v.words.includes(w)));
  if (/happening|चल रहा/.test(text.toLowerCase())) for (const k of ['late', 'ready', 'low']) if (!quick.some(q => q[0] === k)) quick.push([k, QUICK[k]]);
  for (const [, v] of quick) { const r = hit(v.rows(d))(rest); if (r.length || !rest.length) all.push([v.title, r]); }
  if (!core.length || (quick.length && !rest.length)) return all;
  const w = quick.length ? rest : core;
  all.push(['Products', hit(items.map(i => itemRow(d, i)))(w)], ['Orders', hit(d.orders.map(o => ordRow(o)))(w)], ['Quotes', hit(d.quotes.map(q => quoteRow(d, q)))(w)],
    ['People', hit(d.staff.map(p => { const s = d.steps.find(x => x.staff_id === p.id && x.status === 'running'), n = d.steps.filter(x => x.staff_id === p.id && isToday(x)); return R(p.name, t(p.role) + (p.factory_id ? ' · ' + fac(p.factory_id) : ''), s ? `${t(s.name)} J-${s.job_id}` : `${num(n.reduce((a, x) => a + +x.good, 0))} ${t('good today')}`, 'goto', is('founder', 'manager') ? 'jobs' : page); }))(w)],
    ['Work', hit(d.steps.filter(s => ['running', 'ready'].includes(s.status)).map(s => stepRow(d, s, t(s.status))))(w)],
    ['Racks', hit(d.lots.map(l => R(`${fac(l.factory_id)}, ${l.rack}`, `${item(l.item_id).name} ${l.batch}`, `${num(l.qty)}${l.length_mm ? ` x ${num(l.length_mm)} mm` : ''}`, 'product', l.item_id)))(w)]);
  return all.filter(x => x[1].length);
}
const results = g => `<div class="results">${g.map(([h, r]) => `<section class="card"><h2>${T(h)} <small>${r.length}</small></h2>${r.length ? r.slice(0, 12).map(x => `<button class="res" data-do="${x.go}" data-id="${esc(x.id)}"><span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><em>${esc(x.right)}</em></button>`).join('') : `<p class="muted">${T('Nothing here right now.')}</p>`}${r.length > 12 ? `<p class="muted sm">${T('Showing the first 12. Type more to narrow it down.')}</p>` : ''}</section>`).join('') || `<section class="card"><p>${T('Nothing found. Try a product name, a code, O-1, a customer or a rack.')}</p></section>`}</div>`;
let sq = 0;
async function search(text) {
  const me2 = ++sq, out = $('#found'), calm = $('#calm'); if (!out) return;
  if (!text.trim()) { out.innerHTML = ''; if (calm) calm.hidden = false; return; }
  const d = await load(); if (me2 !== sq) return; out.innerHTML = results(find(d, text)); if (calm) calm.hidden = true;
}
const risk = o => o.expected && iso(o.expected) > iso(o.promised);
const lowItems = st => items.map(i => ({ i, free: st.filter(x => x.item_id === i.id).reduce((a, x) => a + +x.free, 0) })).filter(x => +x.i.min_qty > 0 && x.free < +x.i.min_qty);
const sell = () => items.filter(i => i.kind !== 'raw').map(i => [i.id, `${i.name} (${i.code})`]);
const stage = (label, date, note = '', cls = '') => `<li class="${cls}"><span>${T(label)}${note ? `<small>${note}</small>` : ''}</span><b>${date}</b></li>`;
const plan = (e, best) => !e.possible ? `<div class="card dim"><h2>${esc(e.factory)}</h2><p>${T('Cannot be made here')}: ${T(e.reason)}</p>${+e.from_stock ? `<p class="muted">${T('From stock')}: ${num(e.from_stock)}</p>` : ''}</div>` : `<div class="card ${best ? 'best' : ''}"><h2>${esc(e.factory)}${best ? ` <span class="tag ok">${T('Fastest')}</span>` : ''}</h2><p class="huge">${num(e.total_days)} ${T(+e.total_days === 1 ? 'working day' : 'working days')}</p><p class="muted">${T('From order to dispatch')}</p>
  <ol class="line2">${stage('Order comes in', day(new Date(Date.now() + 198e5)), `${num(e.from_stock)} ${T('from stock')}, ${num(e.to_make)} ${T('to make')}`, 'done')}${+e.to_make ? stage('Material in hand', day(e.material_on), e.short.length ? e.short.map(x => `${T('Short by')} ${num(x.short)} ${esc(x.unit)} ${esc(x.code)}`).join('<br>') : T('Already in stock'), e.short.length ? 'warn' : '') + stage('Work starts', day(e.start_on), +e.queue_days >= .1 && e.busy ? `${T('Queue')}: ${T(e.busy)}, ${num(e.queue_days)} ${T('days')}` : T('Machines are free')) + stage('Making finished', day(e.made_on)) + stage('Quality checked', day(e.checked_on)) : ''}${stage('Fully ready', day(e.ready), +e.to_make ? `${T('Includes a safety margin of')} ${num(e.safety_days)} ${T(+e.safety_days === 1 ? 'day' : 'days')}` : '')}${stage('Dispatch', day(e.dispatch), '', 'end')}</ol></div>`;

// ---------- actions ----------
const act = {
  goto: d => { dlg.close(); if (location.hash === '#' + d.id) return draw(); location.hash = d.id; },
  async quick(d) { const q = $('#q'); if (!q) return; q.value = ''; sq++; const x = await load(); $('#found').innerHTML = results([[QUICK[d.k].title, QUICK[d.k].rows(x)]]); const c = $('#calm'); if (c) c.hidden = false; $('#found').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); },
  async order(d) {
    const o = await value('order_timeline', { p_order: +d.id }), end = o.expected ?? o.closed, late = o.expected && o.expected > o.promised;
    dlg.innerHTML = `<p class="code">O-${o.id} · ${esc(o.factory)}</p><h1>${esc(o.customer)}</h1><p class="huge">${o.total_days ? `${num(o.total_days)} ${T(o.total_days === 1 ? 'working day' : 'working days')}` : T('Same day')}</p><p class="muted">${T('From order to dispatch')} · ${T('Promised')} ${day(o.promised)} ${o.status === 'open' ? `<span class="tag ${late ? 'bad' : 'ok'}">${T(late ? 'Late risk' : 'On time')}</span>` : `<span class="tag">${T(o.status)}</span>`}</p>
      <ol class="line2">${stage('Order came in', day(o.came_in), '', 'done')}${o.lines.map(l => `<li class="${l.ready + l.shipped >= l.qty ? 'done' : ''} grp"><span>${num(l.qty)} x ${esc(l.name)}<small>${T('Ready')} ${num(l.ready)} · ${T('Sent')} ${num(l.shipped)}</small></span><b></b></li>${(l.jobs ?? []).map(j => (j.waits_material ? stage('Waiting for material', '', 'J-' + j.id, 'warn') : '') + (j.steps ?? []).map(s => stage(s.name, day(s.on), [`J-${j.id}`, `${num(j.qty)} ${T('pieces')}`, s.person && esc(s.person), T(s.status), +s.rejects ? `${num(s.rejects)} ${T('rejected')}` : ''].filter(Boolean).join(' · '), 'sub ' + ({ done: 'done', running: 'now' }[s.status] ?? ''))).join('')).join('')}`).join('')}${stage(o.status === 'cancelled' ? 'Cancelled' : 'Dispatch', day(end), '', 'end ' + (o.status === 'done' ? 'done' : ''))}</ol><div class="foot"><button class="btn" data-do="close">${T('Close')}</button></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  },
  async product(d) {
    const i = item(+d.id), [x, u] = await Promise.all([load(), call('usual_time', { p_item: +d.id })]), st = x.stock.filter(s => s.item_id === i.id), sum = k => st.reduce((a, s) => a + +s[k], 0), wait = u.reduce((a, s) => a + +s.wait_hours, 0);
    const mins = n => u.reduce((a, s) => a + +s.setup_min + s.used * n, 0), hrs = m => m < 60 ? `${num(Math.round(m))} min` : `${num(Math.round(m / 6) / 10)} h`, ords = x.orders.filter(o => o.status === 'open' && o.lines.some(l => l.code === i.code)), real = u.some(s => +s.used !== +s.standard);
    dlg.innerHTML = `<h1>${prod(i)}</h1><div class="tiles three"><div class="tile"><b>${num(sum('on_hand'))}</b><span>${T('In stock')} (${esc(i.unit)})</span></div><div class="tile"><b>${num(sum('reserved'))}</b><span>${T('Reserved')}</span></div><div class="tile"><b>${num(sum('free'))}</b><span>${T('Free to sell')}</span></div></div>
      <h2>${T('Where it is kept')}</h2><p>${x.lots.filter(l => l.item_id === i.id).map(l => `<span class="tag">${esc(fac(l.factory_id))}, ${esc(l.rack)}: ${num(l.qty)}${l.length_mm ? ` x ${num(l.length_mm)} mm` : ''}</span>`).join(' ') || T('None in stock')}</p>
      ${u.length ? `<h2>${T('Usual time to make')}</h2><div class="tiles three">${[1, 10, 100].map(n => `<div class="tile"><b>${hrs(mins(n))}</b><span>${n} ${T(n === 1 ? 'piece' : 'pieces')}</span></div>`).join('')}</div><p class="muted sm">${u.map(s => `${T(s.name)} ${num(s.used)} min`).join(' · ')}${wait ? ` · ${T('plus')} ${num(wait)} h ${T('cooling')}` : ''}. ${T(real ? 'Based on real recorded times.' : 'Based on standard times until 5 real runs are recorded.')}</p>` : ''}
      ${i.kind !== 'raw' && is('founder', 'manager', 'sales') ? `<h2>${T('How long would an order take?')}</h2><form data-form="check" class="ask"><input type="hidden" name="i" value="${i.id}"><input name="q" ${INT} required placeholder="${T('Quantity')}" aria-label="${T('Quantity')}"><button class="btn p">${T('Show time')}</button></form><div class="out"></div>` : ''}
      ${ords.length ? `<h2>${T('Open orders')}</h2>${ords.map(orderRow).join('')}` : ''}<div class="foot"><button class="btn" data-do="close">${T('Close')}</button></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  },
  close: () => dlg.close(),
  async start(d) { await call('start_step', { p_step: +d.id }); toast('Started'); await draw(); },
  finish: d => form('Finish', `<p>${T('pieces')}: <b>${num(d.q)}</b></p><br><div class="row">${F('Good pieces', 'g', INT + ' required', d.q)}${F('Rejected pieces', 'r', INT + ' required', 0)}</div>${F('Why were pieces rejected?', 'n')}`, async v => {
    const r = await value('finish_step', { p_step: +d.id, p_good: N(v.g), p_rejects: N(v.r), p_note: v.n }); return r === 'next' ? 'Next step is ready' : r === 'finished' ? 'Job finished and added to stock' : 'A replacement job was created'; }, 'Finish'),
  receive: () => form('Receive stock', S('Product', 'i', opt(items.map(i => [i.id, `${i.name} (${i.code})`]), '', 'Choose a product'), 'required') + `<div class="row">${S('Factory', 'f', opt((me.factory_id ? facs.filter(f => f.id === me.factory_id) : facs).map(f => [f.id, f.name])))}${F('Rack', 'r', 'required')}${F('Quantity', 'q', NUM + ' required')}${F('Batch', 'b')}${F('Length mm', 'l', NUM + ` placeholder="${T('Full length')}"`)}</div>`, v => call('receive_stock', { p_item: +v.i, p_factory: +v.f, p_rack: v.r, p_qty: N(v.q), p_batch: v.b, p_length: N(v.l) })),
  async lot(d) {
    const l = (await read('lots')).find(x => x.id === +d.id), i = item(l.item_id);
    dlg.innerHTML = `<h2>${esc(i.name)}</h2><p>${esc(fac(l.factory_id))}, ${esc(l.rack)}: ${num(l.qty)}${l.length_mm ? ` x ${num(l.length_mm)} mm` : ''}</p><p class="code">${esc(i.code)} ${esc(l.batch)}</p><div class="foot">${['Count', ...(l.length_mm ? ['Cut'] : []), 'Move'].map(x => `<button class="btn" data-k="${x}">${T(x)}</button>`).join('')}<button class="btn" data-k="">${T('Cancel')}</button></div>`;
    dlg.showModal(); dlg.querySelectorAll('[data-k]').forEach(b => b.onclick = () => ({ '': () => dlg.close(),
      Count: () => form('Count', F('Counted quantity', 'q', NUM + ' required') + F('Reason, if different', 'r'), v => call('count_stock', { p_lot: l.id, p_counted: N(v.q), p_reason: v.r })),
      Cut: () => form('Cut', `<div class="row">${F('Cut length mm', 'c', NUM + ' required')}${F('Number of pieces', 'n', INT + ' required', 1)}</div>`, v => call('cut_stock', { p_lot: l.id, p_cut_mm: N(v.c), p_pieces: N(v.n) })),
      Move: () => form('Move', `<div class="row">${S('Factory', 'f', opt(facs.map(f => [f.id, f.name]), l.factory_id))}${F('New rack', 'r', 'required')}${F('Quantity', 'q', NUM + ' required', l.qty)}</div>`, v => call('move_stock', { p_lot: l.id, p_factory: +v.f, p_rack: v.r, p_qty: N(v.q) })) })[b.dataset.k]());
  },
  customer: () => form('New customer', F('Name', 'n', 'required') + `<div class="row">${F('Phone', 'p', 'type="tel"')}${F('City', 'c')}</div>`, v => call('add_customer', { p_name: v.n, p_phone: v.p, p_city: v.c })),
  async quote() {
    const [c, pr] = await Promise.all([read('customers', 'name'), read('item_prices')]);
    const line = () => `<div class="line">${S('Product', 'i', opt(sell(), '', 'Choose a product'), 'required')}<div class="row">${F('Quantity', 'q', INT + ' required')}${F('Price each ₹', 'r', NUM + ' required')}</div></div>`;
    const f = form('New quote', S('Customer', 'c', opt(c.map(x => [x.id, x.name]), '', 'Choose a customer'), 'required') + `<div id="lines">${line()}</div><button type="button" class="btn s" id="more">${T('Add product')}</button>`, (v, f) => call('create_quote', { p_customer: +v.c, p_lines: [...f.querySelectorAll('.line')].map(l => ({ item_id: +$('[name=i]', l).value, qty: N($('[name=q]', l).value), rate: N($('[name=r]', l).value) })) }));
    $('#more', f).onclick = () => $('#lines', f).insertAdjacentHTML('beforeend', line());
    f.onchange = e => { if (e.target.name === 'i') $('[name=r]', e.target.closest('.line')).value = Number(pr.find(p => p.item_id === +e.target.value)?.rate ?? '') || ''; };
  },
  lost: d => form(`Mark Q-${d.id} as lost?`, '', () => call('lose_quote', { p_quote: +d.id }), 'Mark as lost'),
  async confirm(d) {
    const l = (await read('quote_lines')).filter(x => x.quote_id === +d.id), e = await Promise.all(l.map(x => value('check_delivery', { p_item: x.item_id, p_qty: x.qty })));
    const o = facs.map((f, k) => { const p = e.map(x => x[k]); return { f, no: p.find(x => !x.possible), ready: p.map(x => x.dispatch).sort().at(-1) }; }), ok = o.filter(x => !x.no).sort((a, b) => a.ready < b.ready ? -1 : 1);
    if (!ok.length) return toast(`${t('Cannot be made in one factory')}: ${t(o[0].no.reason)}`);
    form(`Make order from Q-${d.id}`, S('Factory', 'f', opt(ok.map(x => [x.f.id, `${x.f.name}: ${day(x.ready)}`]))) + F('Promise date (leave empty for the earliest safe date)', 'd', 'type="date"') + `<p class="muted sm">${T('This reserves stock and creates the jobs.')}</p>`, async v => { const r = await value('confirm_quote', { p_quote: +d.id, p_factory: +v.f, p_promised: v.d || null }); return `O-${r.order_id}: ${t('Promised')} ${day(r.promised)}`; }, 'Make order');
  },
  dispatch: d => form(`${t('Dispatch')}: ${d.n}`, F('Quantity', 'q', INT + ' required', d.q), v => call('dispatch_order', { p_line: +d.id, p_qty: N(v.q) }), 'Dispatch', 'Dispatched'),
  cancel: d => form(`Cancel order O-${d.id}?`, `<p>${T('Reserved stock becomes free and jobs that have not started are stopped.')}</p>`, () => call('cancel_order', { p_order: +d.id }), 'Cancel order'),
  job: () => form('Make for stock', S('Product', 'i', opt(sell(), '', 'Choose a product'), 'required') + `<div class="row">${S('Factory', 'f', opt(facs.map(f => [f.id, f.name])))}${F('Quantity', 'q', INT + ' required')}</div>`, v => call('create_job', { p_item: +v.i, p_qty: N(v.q), p_factory: +v.f })),
  price: d => form(item(+d.id).name, F('Price each ₹', 'p', NUM + ' required'), v => call('set_price', { p_item: +d.id, p_rate: N(v.p) })),
  async staff(d) { const p = (await read('staff')).find(x => x.id === d.id); form(p.name, `<div class="row">${S('Role', 'r', opt(['founder', 'manager', 'sales', 'store', 'worker', 'quality'].map(r => [r, t(r)]), p.role))}${S('Factory', 'f', opt(facs.map(f => [f.id, f.name]), p.factory_id, 'Both'))}${S('Access', 'a', opt([['1', t('On')], ['', t('Off')]], p.active ? '1' : ''))}</div>`, v => call('set_staff', { p_id: p.id, p_role: v.r, p_factory: N(v.f), p_active: !!v.a })); },
  async item() {
    const grps = [...new Set((await read('machines')).map(m => m.grp))].filter(g => g !== 'Quality');
    const step = () => `<div class="line"><div class="row">${S('Machine type', 'sg', opt(grps.map(g => [g, t(g)]), '', 'None'))}${F('Setup min', 'ss', NUM)}${F('Min per piece', 'sm', NUM)}${F('Cooling hours', 'sw', NUM)}</div></div>`;
    const f = form('New product', F('Name', 'name', 'required') + `<div class="row">${F('Grade', 'grade', 'required list="gr"')}${F('Shape', 'shape', 'required')}${F('Size mm', 'size')}${F('Full length mm', 'length_mm', NUM)}</div><datalist id="gr">${[...new Set(items.map(i => i.grade))].map(g => `<option>${esc(g)}`).join('')}</datalist><div class="row">${S('Type', 'kind', opt([['part', t('Finished part')], ['stock', t('Rod, sheet or tube')], ['raw', t('Raw material')]]))}${S('Unit', 'unit', opt([['pcs', 'pcs'], ['kg', 'kg']]))}${F('Minimum stock', 'min_qty', NUM)}${F('Days to restock', 'restock_days', INT)}</div>
      <h2>${T('Made from')}</h2><div class="row">${S('Material', 'mi', opt(items.map(i => [i.id, `${i.name} (${i.code})`]), '', 'None'))}${F('Quantity or cut mm, per piece', 'mq', NUM)}</div><h2>${T('Making steps')}</h2><div id="lines">${step()}</div><button type="button" class="btn s" id="more">${T('Add step')}</button><p class="muted sm">${T('Quality check is always added as the last step.')}</p>`, async (v, f) => {
      const m = item(+v.mi), k = m.length_mm ? 'cut_mm' : 'qty_per'; await value('save_item', { p: { ...v, inputs: v.mi ? [{ input_id: +v.mi, [k]: N(v.mq) }] : [], steps: [...f.querySelectorAll('.line')].map(l => ({ grp: $('[name=sg]', l).value, setup_min: N($('[name=ss]', l).value), min_per_piece: N($('[name=sm]', l).value), wait_hours: N($('[name=sw]', l).value) })).filter(s => s.grp) } }); });
    $('#more', f).onclick = () => $('#lines', f).insertAdjacentHTML('beforeend', step());
  }
};

// ---------- shell ----------
let people = [];
async function draw() {
  me = (await read('staff')).find(p => p.id.endsWith('00' + who)) ?? { role: 'none', name: '' };
  items = await read('items', "kind='raw', kind, grade, name"); facs = await read('factories'); document.documentElement.lang = lang;
  const nav = Object.entries(pages).filter(([, p]) => Array.isArray(p) && p[1].includes(me.role)); page = location.hash.slice(1);
  if (!nav.some(n => n[0] === page)) page = nav.some(n => n[0] === 'stock') && me.role === 'store' ? 'stock' : nav[0]?.[0];
  const body = page ? await pages[page][2]() : `<p class="card">${T('Your access is switched off. Ask the founder.')}</p>`;
  app.innerHTML = `<div class="demo"><button class="menu" data-do="menu">${T('Menu')}</button><span><b>${T('Sample data')}</b></span><label style="margin:0;white-space:nowrap;display:flex;align-items:center;gap:8px">${T('View as')}<select id="who" style="margin:0;font-size:14px">${opt(people.map((p, k) => [k + 1, p]), who)}</select></label><button data-do="lang">${lang === 'en' ? 'हिंदी' : 'English'}</button><button data-do="reset">${T('Reset demo')}</button></div>
    <div class="shell"><nav><img src="logo.png" alt="Shree Meenakshi Polymers">${[...nav.filter(n => !MORE.includes(n[0])), ...nav.filter(n => MORE.includes(n[0]))].map(([k, p]) => `<a href="#${k}" class="${k === page ? 'on' : ''}${k === 'products' ? ' sep' : ''}"${k === page ? ' aria-current="page"' : ''}>${T(p[0])}</a>`).join('')}</nav><main>${page !== 'home' && is('sales', 'store') ? `<div class="mini">${searchBox()}</div><div id="found"></div>` : ''}${body}</main></div>`;
}
act.menu = () => $('nav').classList.toggle('open');
act.lang = () => { lang = lang === 'en' ? 'hi' : 'en'; keep('lang', lang); return draw(); };
act.reset = () => form('Reset demo', `<p>${T('This erases what you tried in the demo and brings back the sample data.')}</p>`, () => reset(), 'Reset demo');
document.addEventListener('click', async e => { const b = e.target.closest('[data-do]'); if (!b) return; b.disabled = true; try { await act[b.dataset.do](b.dataset); } catch (x) { toast(x.message); } b.disabled = false; });
document.addEventListener('change', async e => {
  if (e.target.id === 'who') { who = +e.target.value; keep('who', who); setUser(who); history.replaceState(null, '', '#'); await draw(); }
  if (e.target.dataset.assign) { try { await call('assign_step', { p_step: +e.target.dataset.assign, p_staff: e.target.value || null }); toast('Saved'); } catch (x) { toast(x.message); await draw(); } }
  if (e.target.dataset.filter === 'f') { pages.f = e.target.value; await draw(); }
});
let typing, st2; document.addEventListener('input', e => { if (e.target.id === 'q') { clearTimeout(st2); st2 = setTimeout(() => search(e.target.value).catch(x => toast(x.message)), 180); return; } if (e.target.dataset.filter !== 'q') return; pages.q = e.target.value; clearTimeout(typing); typing = setTimeout(async () => { await draw(); const i = $('[data-filter=q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); });
document.addEventListener('submit', async e => { if (e.target.dataset.form !== 'check') return; e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); try { const r = await value('check_delivery', { p_item: +v.i, p_qty: N(v.q) }), best = r.filter(x => x.possible).sort((a, b) => a.total_days - b.total_days)[0]; $('.out', e.target.parentElement).innerHTML = `<div class="two">${[...r].sort((a, b) => (b === best) - (a === best)).map(x => plan(x, x === best)).join('')}</div>`; } catch (x) { toast(x.message); } });
addEventListener('hashchange', () => { draw(); scrollTo(0, 0); });
try { await open(); setUser(1); people = (await read('staff', 'id')).map(p => p.name); setUser(who); await draw(); } catch (x) { app.innerHTML = `<p class="boot">${esc(x.message)}</p>`; console.error(x); }
