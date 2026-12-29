-- Shree Meenakshi Polymers factory system: tables, rules and permissions.
-- Every change goes through a function in "public" that checks the person's role.
-- Internal helpers live in "app", which the outside world cannot call.
create schema if not exists app;

-- ---------- tables ----------
create table factories (id int generated always as identity primary key, code text unique not null, name text not null);

create table staff (
  id uuid primary key, name text not null check (length(trim(name)) > 0),
  role text not null default 'worker' check (role in ('founder','manager','sales','store','worker','quality')),
  factory_id int references factories, active boolean not null default false);

create table items (
  id int generated always as identity primary key, code text unique not null, name text not null,
  grade text not null, shape text not null, size text not null default '',
  length_mm numeric check (length_mm > 0),           -- full length of one piece, for rods, tubes and strips
  unit text not null default 'pcs' check (unit in ('pcs','kg')),
  kind text not null check (kind in ('raw','stock','part')),
  min_qty numeric not null default 0 check (min_qty >= 0),
  restock_days int not null default 7 check (restock_days >= 0),
  active boolean not null default true,
  unique (grade, shape, size, length_mm, name),
  check (unit = 'pcs' or length_mm is null));

create table item_prices (item_id int primary key references items, rate numeric not null check (rate >= 0));

create table item_inputs (                            -- recipe: what one piece uses
  item_id int references items, input_id int references items,
  qty_per numeric check (qty_per > 0), cut_mm numeric check (cut_mm > 0),
  primary key (item_id, input_id), check (item_id <> input_id), check ((qty_per is null) <> (cut_mm is null)));

create table item_steps (                             -- making steps and standard times
  item_id int references items, seq int, name text not null, grp text not null,
  setup_min numeric not null default 0 check (setup_min >= 0),
  min_per_piece numeric not null check (min_per_piece >= 0),
  wait_hours numeric not null default 0 check (wait_hours >= 0),
  primary key (item_id, seq));

create table machines (
  id int generated always as identity primary key, factory_id int not null references factories,
  name text not null, grp text not null, hours_per_day numeric not null default 8 check (hours_per_day > 0 and hours_per_day <= 24),
  active boolean not null default true, unique (factory_id, name));

create table lots (
  id int generated always as identity primary key, item_id int not null references items,
  factory_id int not null references factories, rack text not null, batch text not null default '',
  length_mm numeric, qty numeric not null default 0 check (qty >= 0));
create unique index lots_same on lots (item_id, factory_id, rack, batch, coalesce(length_mm, 0));

create table moves (                                  -- permanent stock ledger, never edited
  id bigint generated always as identity primary key, at timestamptz not null default now(), by uuid,
  lot_id int not null references lots, qty numeric not null, kind text not null, ref text, note text);
create index on moves (lot_id);

create table customers (id int generated always as identity primary key, name text unique not null check (length(trim(name)) > 0), phone text, city text);

create table quotes (
  id int generated always as identity primary key, customer_id int not null references customers,
  status text not null default 'open' check (status in ('open','won','lost')),
  created_at timestamptz not null default now(), by uuid, note text);
create table quote_lines (
  id int generated always as identity primary key, quote_id int not null references quotes,
  item_id int not null references items, qty numeric not null check (qty > 0), rate numeric not null check (rate >= 0));

create table orders (
  id int generated always as identity primary key, quote_id int unique not null references quotes,
  customer_id int not null references customers, factory_id int not null references factories,
  promised date not null, status text not null default 'open' check (status in ('open','done','cancelled')),
  created_at timestamptz not null default now(), by uuid, closed_at timestamptz);
create table order_lines (
  id int generated always as identity primary key, order_id int not null references orders,
  item_id int not null references items, qty numeric not null check (qty > 0),
  reserved numeric not null default 0 check (reserved >= 0), shipped numeric not null default 0 check (shipped >= 0),
  check (reserved + shipped <= qty));

create table jobs (
  id int generated always as identity primary key, order_line_id int references order_lines,
  item_id int not null references items, factory_id int not null references factories,
  qty numeric not null check (qty > 0), status text not null default 'open' check (status in ('open','done','cancelled')),
  consumed boolean not null default false, replaces int references jobs, created_at timestamptz not null default now(), by uuid);
create table job_steps (
  id int generated always as identity primary key, job_id int not null references jobs, seq int not null,
  name text not null, grp text not null, planned_min numeric not null, wait_hours numeric not null default 0,
  staff_id uuid references staff, status text not null default 'waiting' check (status in ('waiting','ready','running','done','cancelled')),
  started_at timestamptz, finished_at timestamptz, good numeric, rejects numeric, note text, unique (job_id, seq));
create index on job_steps (status, grp);

create table audit_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(), by uuid,
  tbl text not null, action text not null, row_id text, detail jsonb);

-- ---------- helpers ----------
create function app.uid() returns uuid language sql stable as
$$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
create function app.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function app.my_role() returns text language sql stable security definer set search_path = public as
$$ select role from staff where id = app.uid() and active $$;

create function app.need(p_roles text[], p_factory int default null) returns void language plpgsql stable security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = app.uid() and active;
  if s.id is null or not (s.role = any (p_roles)) then raise exception 'You do not have permission to do this'; end if;
  if p_factory is not null and s.role <> 'founder' and s.factory_id is not null and s.factory_id <> p_factory then
    raise exception 'This belongs to the other factory'; end if;
end $$;

create function app.audit() returns trigger language plpgsql security definer set search_path = public as $$
declare n jsonb; o jsonb; d jsonb;
begin
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k.key, jsonb_build_array(o->k.key, k.value)) into d
      from jsonb_each(n) k where k.value is distinct from o->k.key;
    if d is null then return null; end if;
  else d := coalesce(n, o); end if;
  insert into audit_log (by, tbl, action, row_id, detail)
    values (app.uid(), tg_table_name, lower(tg_op), coalesce(n, o)->>'id', d);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['staff','items','item_prices','item_inputs','item_steps','machines','customers','quotes','quote_lines','orders','order_lines','jobs','job_steps'] loop
    execute format('create trigger audit after insert or update or delete on %I for each row execute function app.audit()', t);
  end loop; end $$;

create function app.add_workdays(p_from date, p_days int) returns date language plpgsql immutable as $$
declare d date := p_from; n int := p_days;
begin  -- Monday to Saturday
  while n > 0 loop d := d + 1; if extract(isodow from d) <> 7 then n := n - 1; end if; end loop;
  if extract(isodow from d) = 7 then d := d + 1; end if;
  return d;
end $$;
create function app.kerf() returns numeric language sql immutable as $$ select 3::numeric $$;  -- mm lost per saw cut
create function app.cuts(p_len numeric, p_cut numeric) returns numeric language sql immutable as
$$ select floor((p_len + app.kerf()) / (p_cut + app.kerf())) $$;

-- ---------- stock ----------
create function app.book(p_lot int, p_qty numeric, p_kind text, p_ref text, p_note text) returns void language plpgsql set search_path = public as $$
begin
  if p_qty = 0 then return; end if;
  update lots set qty = qty + p_qty where id = p_lot;
  insert into moves (by, lot_id, qty, kind, ref, note) values (app.uid(), p_lot, p_qty, p_kind, p_ref, p_note);
end $$;

create function app.put(p_item int, p_factory int, p_rack text, p_batch text, p_len numeric, p_qty numeric, p_kind text, p_ref text, p_note text)
returns int language plpgsql set search_path = public as $$
declare l int; r text := upper(trim(coalesce(p_rack,''))); b text := upper(trim(coalesce(p_batch,'')));
begin
  if r = '' then raise exception 'Rack is needed'; end if;
  insert into lots (item_id, factory_id, rack, batch, length_mm) values (p_item, p_factory, r, b, p_len)
    on conflict (item_id, factory_id, rack, batch, coalesce(length_mm, 0)) do update set rack = excluded.rack returning id into l;
  perform app.book(l, p_qty, p_kind, p_ref, p_note);
  return l;
end $$;

-- full pieces (or kg) in the factory; offcuts are not counted
create function app.on_hand(p_item int, p_factory int) returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(l.qty), 0) from lots l join items i on i.id = l.item_id
  where l.item_id = p_item and l.factory_id = p_factory and (i.length_mm is null or l.length_mm >= i.length_mm) $$;
create function app.reserved(p_item int, p_factory int) returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(ol.reserved), 0) from order_lines ol join orders o on o.id = ol.order_id
  where ol.item_id = p_item and o.factory_id = p_factory and o.status = 'open' $$;

-- material already spoken for by jobs that have not started. kg/pcs, or mm for cut material
create function app.committed(p_item int, p_factory int, p_upto int default null) returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(j.qty * coalesce(ii.qty_per, ii.cut_mm + app.kerf())), 0)
  from jobs j join item_inputs ii on ii.item_id = j.item_id
  where ii.input_id = p_item and j.factory_id = p_factory and j.status = 'open' and not j.consumed and (p_upto is null or j.id <= p_upto) $$;

-- how much of an input is spare: kg/pcs, or number of cuts when p_cut is given
create function app.slack(p_item int, p_factory int, p_cut numeric, p_upto int default null) returns numeric language sql stable set search_path = public as $$
  select case when p_cut is null
    then app.on_hand(p_item, p_factory) - app.reserved(p_item, p_factory) - app.committed(p_item, p_factory, p_upto)
    else (select coalesce(sum(l.qty * app.cuts(l.length_mm, p_cut)), 0) from lots l where l.item_id = p_item and l.factory_id = p_factory)
       - app.reserved(p_item, p_factory) * app.cuts((select length_mm from items where id = p_item), p_cut)
       - ceil(app.committed(p_item, p_factory, p_upto) / (p_cut + app.kerf())) end $$;

-- pieces that can be sold right now
create function app.free(p_item int, p_factory int) returns numeric language sql stable set search_path = public as $$
  select greatest(0, app.on_hand(p_item, p_factory) - app.reserved(p_item, p_factory) -
    case when i.length_mm is null then app.committed(p_item, p_factory)
         else ceil(app.committed(p_item, p_factory) / i.length_mm) end)
  from items i where i.id = p_item $$;

create function app.guard(p_item int, p_factory int) returns void language plpgsql set search_path = public as $$
begin
  if app.on_hand(p_item, p_factory) < app.reserved(p_item, p_factory) then
    raise exception 'Not allowed: % is reserved for customer orders', (select code from items where id = p_item); end if;
end $$;

create function app.take(p_item int, p_factory int, p_qty numeric, p_kind text, p_ref text) returns void language plpgsql set search_path = public as $$
declare l record; need numeric := p_qty; t numeric;
begin
  for l in select lo.* from lots lo join items i on i.id = lo.item_id where lo.item_id = p_item and lo.factory_id = p_factory and lo.qty > 0
      and (i.length_mm is null or lo.length_mm >= i.length_mm) order by lo.id for update of lo loop
    exit when need <= 0;
    t := least(l.qty, need); perform app.book(l.id, -t, p_kind, p_ref, null); need := need - t;
  end loop;
  if need > 0 then raise exception 'Not enough % in this factory. Short by %', (select code from items where id = p_item), need; end if;
end $$;

-- cut pieces out of the shortest length that fits, and put the offcut back in stock
create function app.take_cuts(p_item int, p_factory int, p_cut numeric, p_pieces numeric, p_ref text) returns void language plpgsql set search_path = public as $$
declare l lots; need numeric := p_pieces; k numeric; rest numeric;
begin
  while need > 0 loop
    select * into l from lots where item_id = p_item and factory_id = p_factory and qty > 0 and length_mm >= p_cut order by length_mm, id limit 1 for update;
    if l.id is null then raise exception 'Not enough % in this factory. Short by % pieces of % mm', (select code from items where id = p_item), need, p_cut; end if;
    k := least(need, app.cuts(l.length_mm, p_cut));
    rest := l.length_mm - k * (p_cut + app.kerf());
    perform app.book(l.id, -1, 'used', p_ref, k || ' x ' || p_cut || ' mm');
    if rest >= 50 then perform app.put(p_item, p_factory, l.rack, l.batch, rest, 1, 'offcut', p_ref, null); end if;
    need := need - k;
  end loop;
end $$;

create function receive_stock(p_item int, p_factory int, p_rack text, p_qty numeric, p_batch text default '', p_length numeric default null, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare i items; len numeric;
begin
  perform app.need(array['founder','manager','store'], p_factory);
  select * into i from items where id = p_item and active;
  if i.id is null then raise exception 'Choose a product'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  if i.unit = 'pcs' and p_qty <> trunc(p_qty) then raise exception 'Pieces must be a whole number'; end if;
  if i.length_mm is not null then len := coalesce(p_length, i.length_mm); if len <= 0 then raise exception 'Length must be more than 0'; end if; end if;
  return app.put(p_item, p_factory, p_rack, p_batch, len, p_qty, 'received', null, p_note);
end $$;

create function count_stock(p_lot int, p_counted numeric, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare l lots;
begin
  select * into l from lots where id = p_lot for update;
  perform app.need(array['founder','manager','store'], l.factory_id);
  if p_counted is null or p_counted < 0 then raise exception 'Enter the counted quantity'; end if;
  if (select unit from items where id = l.item_id) = 'pcs' and p_counted <> trunc(p_counted) then raise exception 'Pieces must be a whole number'; end if;
  if p_counted <> l.qty and coalesce(trim(p_reason),'') = '' then raise exception 'Write a reason, because the count is different'; end if;
  perform app.book(p_lot, p_counted - l.qty, 'count', null, p_reason);
end $$;

create function cut_stock(p_lot int, p_cut_mm numeric, p_pieces numeric) returns void language plpgsql security definer set search_path = public as $$
declare l lots; rest numeric;
begin
  select * into l from lots where id = p_lot for update;
  perform app.need(array['founder','manager','store'], l.factory_id);
  if l.length_mm is null then raise exception 'This product is not sold by length'; end if;
  if l.qty < 1 then raise exception 'Nothing left on this rack'; end if;
  if p_cut_mm is null or p_cut_mm <= 0 or p_pieces is null or p_pieces < 1 or p_pieces <> trunc(p_pieces) then raise exception 'Enter length and number of pieces'; end if;
  if p_cut_mm >= l.length_mm or p_pieces > app.cuts(l.length_mm, p_cut_mm) then raise exception 'One piece of % mm gives at most % cuts of % mm', l.length_mm, app.cuts(l.length_mm, p_cut_mm), p_cut_mm; end if;
  rest := l.length_mm - p_pieces * (p_cut_mm + app.kerf());
  perform app.book(l.id, -1, 'cut', null, p_pieces || ' x ' || p_cut_mm || ' mm');
  perform app.put(l.item_id, l.factory_id, l.rack, l.batch, p_cut_mm, p_pieces, 'cut', null, null);
  if rest >= 50 then perform app.put(l.item_id, l.factory_id, l.rack, l.batch, rest, 1, 'offcut', null, null); end if;
  perform app.guard(l.item_id, l.factory_id);
end $$;

create function move_stock(p_lot int, p_factory int, p_rack text, p_qty numeric) returns void language plpgsql security definer set search_path = public as $$
declare l lots;
begin
  select * into l from lots where id = p_lot for update;
  perform app.need(array['founder','manager','store'], l.factory_id);
  if p_qty is null or p_qty <= 0 or p_qty > l.qty then raise exception 'You can move up to %', l.qty; end if;
  if (select unit from items where id = l.item_id) = 'pcs' and p_qty <> trunc(p_qty) then raise exception 'Pieces must be a whole number'; end if;
  perform app.book(l.id, -p_qty, 'moved out', null, null);
  perform app.put(l.item_id, p_factory, p_rack, l.batch, l.length_mm, p_qty, 'moved in', null, null);
  perform app.guard(l.item_id, l.factory_id);
end $$;

-- ---------- time and delivery dates ----------
-- minutes per piece: the standard, or the real average after 5 same-day runs (kept within 0.3x to 3x of standard)
create function app.piece_min(p_item int, p_seq int) returns numeric language sql stable set search_path = public as $$
  select case when r.n >= 5 then least(greatest(r.m, s.min_per_piece * 0.3), s.min_per_piece * 3) else s.min_per_piece end
  from item_steps s, lateral (
    select count(*) n, (sum(x.mins) - count(*) * s.setup_min) / nullif(sum(x.pcs), 0) m from (
      select extract(epoch from js.finished_at - js.started_at) / 60 mins, js.good + js.rejects pcs
      from job_steps js join jobs j on j.id = js.job_id
      where j.item_id = p_item and js.seq = p_seq and js.status = 'done' and js.finished_at::date = js.started_at::date
      order by js.finished_at desc limit 10) x) r
  where s.item_id = p_item and s.seq = p_seq $$;

create function app.day_min(p_factory int, p_grp text) returns numeric language sql stable set search_path = public as
$$ select coalesce(sum(hours_per_day), 0) * 60 from machines where factory_id = p_factory and grp = p_grp and active $$;
create function app.queue_days(p_factory int, p_grp text, p_before int default null) returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(js.planned_min), 0) / nullif(app.day_min(p_factory, p_grp), 0)
  from job_steps js join jobs j on j.id = js.job_id
  where j.factory_id = p_factory and js.grp = p_grp and j.status = 'open' and js.status in ('waiting','ready','running') and (p_before is null or j.id < p_before) $$;

create function app.estimate(p_item int, p_qty numeric, p_factory int) returns jsonb language plpgsql stable set search_path = public as $$
declare i items; stock numeric; make numeric; q numeric := 0; m numeric := 0; mat int := 0; qm numeric := 0; w numeric; safety int; total int; s record; one numeric; short jsonb := '[]'; bad text; busy text;
begin
  select * into i from items where id = p_item;
  stock := least(p_qty, app.free(p_item, p_factory)); make := p_qty - stock;
  if make = 0 then
    return jsonb_build_object('possible', true, 'from_stock', stock, 'to_make', 0, 'days', 1, 'total_days', 1, 'ready', app.today(), 'dispatch', app.add_workdays(app.today(), 1), 'short', short);
  end if;
  if i.kind = 'raw' then bad := 'Raw material is not sold';
  elsif not exists (select 1 from item_steps where item_id = p_item) then bad := 'Making steps are not recorded for this product'; end if;
  for s in select * from item_steps where item_id = p_item order by seq loop
    select max(hours_per_day) * 60 into one from machines where factory_id = p_factory and grp = s.grp and active;
    if one is null then bad := 'No ' || s.grp || ' in this factory'; exit; end if;
    if app.queue_days(p_factory, s.grp) > q then q := app.queue_days(p_factory, s.grp); busy := s.grp; end if;
    w := (s.setup_min + app.piece_min(p_item, s.seq) * make) / one + s.wait_hours / 24;
    m := m + w; if s.grp = 'Quality' then qm := qm + w; end if;
  end loop;
  if bad is not null then return jsonb_build_object('possible', false, 'reason', bad, 'from_stock', stock, 'to_make', make); end if;
  for s in select ii.*, x.code, x.unit, x.restock_days, app.slack(ii.input_id, p_factory, ii.cut_mm) sl from item_inputs ii join items x on x.id = ii.input_id where ii.item_id = p_item loop
    if s.sl < make * coalesce(s.qty_per, 1) then
      mat := greatest(mat, s.restock_days);
      short := short || jsonb_build_object('code', s.code, 'short', make * coalesce(s.qty_per, 1) - greatest(s.sl, 0), 'unit', case when s.cut_mm is null then s.unit else 'cuts' end, 'days', s.restock_days);
    end if;
  end loop;
  total := ceil(greatest(q, mat) + m); safety := greatest(1, ceil(total * 0.15));
  return jsonb_build_object('possible', true, 'from_stock', stock, 'to_make', make, 'material_days', mat, 'queue_days', round(q, 1), 'busy', busy,
    'make_days', round(m, 1), 'safety_days', safety, 'days', total + safety, 'total_days', total + safety + 1,
    'material_on', app.add_workdays(app.today(), mat), 'start_on', app.add_workdays(app.today(), ceil(greatest(q, mat))::int),
    'made_on', app.add_workdays(app.today(), ceil(greatest(q, mat) + m - qm)::int), 'checked_on', app.add_workdays(app.today(), total),
    'ready', app.add_workdays(app.today(), total + safety), 'dispatch', app.add_workdays(app.today(), total + safety + 1), 'short', short);
end $$;

create function check_delivery(p_item int, p_qty numeric) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager','sales']);
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  return (select jsonb_agg(app.estimate(p_item, p_qty, f.id) || jsonb_build_object('factory_id', f.id, 'factory', f.name) order by f.id) from factories f);
end $$;

-- usual making time of a product with nothing waiting: standard and real, per step
create function usual_time(p_item int) returns table (seq int, name text, grp text, setup_min numeric, standard numeric, used numeric, wait_hours numeric) language plpgsql stable security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager','sales','store','quality']);
  return query select s.seq, s.name, s.grp, s.setup_min, s.min_per_piece, round(app.piece_min(p_item, s.seq), 1), s.wait_hours from item_steps s where s.item_id = p_item order by s.seq;
end $$;

-- ---------- jobs ----------
create function app.make_job(p_item int, p_qty numeric, p_factory int, p_line int, p_replaces int default null) returns int language plpgsql set search_path = public as $$
declare j int;
begin
  if not exists (select 1 from item_steps where item_id = p_item) then raise exception 'Making steps are not recorded for this product'; end if;
  if exists (select 1 from item_steps s where s.item_id = p_item and app.day_min(p_factory, s.grp) = 0) then raise exception 'This factory does not have the machines for this product'; end if;
  insert into jobs (order_line_id, item_id, factory_id, qty, replaces, by) values (p_line, p_item, p_factory, p_qty, p_replaces, app.uid()) returning id into j;
  insert into job_steps (job_id, seq, name, grp, planned_min, wait_hours, status)
    select j, row_number() over (order by seq), name, grp, setup_min + app.piece_min(p_item, seq) * p_qty, wait_hours,
      case when row_number() over (order by seq) = 1 then 'ready' else 'waiting' end from item_steps where item_id = p_item;
  return j;
end $$;

create function create_job(p_item int, p_qty numeric, p_factory int) returns int language plpgsql security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager'], p_factory);
  if p_qty is null or p_qty <= 0 or p_qty <> trunc(p_qty) then raise exception 'Quantity must be a whole number above 0'; end if;
  return app.make_job(p_item, p_qty, p_factory, null);
end $$;

create function assign_step(p_step int, p_staff uuid) returns void language plpgsql security definer set search_path = public as $$
declare s record; w staff;
begin
  select js.*, j.factory_id into s from job_steps js join jobs j on j.id = js.job_id where js.id = p_step for update of js;
  perform app.need(array['founder','manager'], s.factory_id);
  if s.status in ('done','cancelled') then raise exception 'This step is already closed'; end if;
  if p_staff is not null then
    select * into w from staff where id = p_staff and active;
    if w.id is null then raise exception 'Choose an active person'; end if;
    if w.factory_id is not null and w.factory_id <> s.factory_id then raise exception '% works in the other factory', w.name; end if;
    if s.grp = 'Quality' and w.role <> 'quality' then raise exception 'Only quality staff can check quality'; end if;
    if s.grp <> 'Quality' and w.role <> 'worker' then raise exception 'Choose a worker'; end if;
  end if;
  update job_steps set staff_id = p_staff where id = p_step;
end $$;

create function app.my_step(p_step int) returns job_steps language plpgsql set search_path = public as $$
declare s job_steps; f int; r text := app.my_role();
begin
  select * into s from job_steps where id = p_step for update;
  if s.id is null then raise exception 'Step not found'; end if;
  select factory_id into f from jobs where id = s.job_id for update;
  perform app.need(case when s.grp = 'Quality' then array['quality','founder'] else array['worker','manager','founder'] end, f);
  if r in ('worker','quality') and s.staff_id is not null and s.staff_id <> app.uid() then raise exception 'This work is given to someone else'; end if;
  return s;
end $$;

create function start_step(p_step int) returns void language plpgsql security definer set search_path = public as $$
declare s job_steps; j jobs; ii item_inputs;
begin
  s := app.my_step(p_step);
  if s.status <> 'ready' then raise exception 'This step cannot be started now'; end if;
  select * into j from jobs where id = s.job_id;
  if not j.consumed then
    for ii in select * from item_inputs where item_id = j.item_id order by input_id loop
      perform 1 from items where id = ii.input_id for update;
      if ii.cut_mm is null then perform app.take(ii.input_id, j.factory_id, ii.qty_per * j.qty, 'used', 'J-' || j.id);
      else perform app.take_cuts(ii.input_id, j.factory_id, ii.cut_mm, j.qty, 'J-' || j.id); end if;
      perform app.guard(ii.input_id, j.factory_id);
    end loop;
    update jobs set consumed = true where id = j.id;
  end if;
  update job_steps set status = 'running', started_at = now(), staff_id = coalesce(staff_id, case when app.my_role() in ('worker','quality') then app.uid() end) where id = p_step;
end $$;

create function finish_step(p_step int, p_good numeric, p_rejects numeric, p_note text default null) returns text language plpgsql security definer set search_path = public as $$
declare s job_steps; j jobs; ol order_lines; o orders; came numeric; give numeric; short numeric; nj int; i items;
begin
  s := app.my_step(p_step);
  if s.status <> 'running' then raise exception 'Start this step first'; end if;
  select * into j from jobs where id = s.job_id;
  came := coalesce((select good from job_steps where job_id = j.id and seq = s.seq - 1), j.qty);
  if p_good is null or p_rejects is null or p_good < 0 or p_rejects < 0 or p_good <> trunc(p_good) or p_rejects <> trunc(p_rejects) then raise exception 'Enter good and rejected pieces'; end if;
  if p_good + p_rejects <> came then raise exception 'Good and rejected must add up to % pieces', came; end if;
  if p_rejects > 0 and coalesce(trim(p_note),'') = '' then raise exception 'Write why pieces were rejected'; end if;
  update job_steps set status = 'done', finished_at = now(), good = p_good, rejects = p_rejects, note = nullif(trim(p_note),'') where id = p_step;
  if p_good > 0 and exists (select 1 from job_steps where job_id = j.id and seq = s.seq + 1) then
    update job_steps set status = 'ready' where job_id = j.id and seq = s.seq + 1;
    return 'next';
  end if;
  update job_steps set status = 'cancelled' where job_id = j.id and status in ('waiting','ready');
  update jobs set status = 'done' where id = j.id;
  select * into i from items where id = j.item_id for update;
  if p_good > 0 then perform app.put(j.item_id, j.factory_id, 'READY', 'J-' || j.id, i.length_mm, p_good, 'made', 'J-' || j.id, null); end if;
  if j.order_line_id is not null then
    select * into ol from order_lines where id = j.order_line_id for update;
    select * into o from orders where id = ol.order_id;
    if o.status = 'open' then
      give := least(p_good, ol.qty - ol.reserved - ol.shipped);
      update order_lines set reserved = reserved + give where id = ol.id;
      short := ol.qty - ol.reserved - ol.shipped - give - coalesce((select sum(qty) from jobs where order_line_id = ol.id and status = 'open'), 0);
      if short > 0 then nj := app.make_job(j.item_id, short, j.factory_id, ol.id, j.id); return 'replacement J-' || nj; end if;
    end if;
  end if;
  return 'finished';
end $$;

create function my_work() returns table (id int, job_id int, seq int, steps int, step text, grp text, status text, item text, code text, grade text, qty numeric, planned_min numeric, promised date, started_at timestamptz, mine boolean, done_today numeric, rejects_today numeric)
language sql stable security definer set search_path = public as $$
  with me as (select * from staff where staff.id = app.uid() and active),
  d as (select coalesce(sum(js.good), 0) g, coalesce(sum(js.rejects), 0) r from job_steps js, me where js.staff_id = me.id and js.status = 'done' and (js.finished_at at time zone 'Asia/Kolkata')::date = app.today())
  select js.id, js.job_id, js.seq, (select count(*)::int from job_steps z where z.job_id = js.job_id), js.name, js.grp, js.status, i.name, i.code, i.grade,
    coalesce((select p.good from job_steps p where p.job_id = js.job_id and p.seq = js.seq - 1), j.qty), js.planned_min,
    o.promised, js.started_at, js.staff_id is not null, d.g, d.r
  from me cross join d left join (job_steps js join jobs j on j.id = js.job_id join items i on i.id = j.item_id
    left join order_lines ol on ol.id = j.order_line_id left join orders o on o.id = ol.order_id)
    on js.status in ('ready','running') and (js.staff_id = me.id or (js.staff_id is null and (me.factory_id is null or j.factory_id = me.factory_id)))
      and ((me.role = 'quality') = (js.grp = 'Quality')) and me.role in ('worker','quality')
  order by js.status = 'running' desc, js.staff_id is null, o.promised nulls last, js.id $$;

-- ---------- quotes and orders ----------
create function add_customer(p_name text, p_phone text, p_city text) returns int language plpgsql security definer set search_path = public as $$
declare c int;
begin
  perform app.need(array['founder','sales']);
  if coalesce(trim(p_name),'') = '' then raise exception 'Customer name is needed'; end if;
  if exists (select 1 from customers where lower(name) = lower(trim(p_name))) then raise exception 'This customer already exists'; end if;
  insert into customers (name, phone, city) values (trim(p_name), nullif(trim(p_phone),''), nullif(trim(p_city),'')) returning id into c; return c;
end $$;

create function create_quote(p_customer int, p_lines jsonb, p_note text default null) returns int language plpgsql security definer set search_path = public as $$
declare q int; l record;
begin
  perform app.need(array['founder','sales']);
  if not exists (select 1 from customers where id = p_customer) then raise exception 'Choose a customer'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'Add at least one product'; end if;
  insert into quotes (customer_id, by, note) values (p_customer, app.uid(), nullif(trim(p_note),'')) returning id into q;
  for l in select * from jsonb_to_recordset(p_lines) as x(item_id int, qty numeric, rate numeric) loop
    if not exists (select 1 from items where id = l.item_id and active and kind <> 'raw') then raise exception 'Choose a product'; end if;
    if l.qty is null or l.qty <= 0 or l.qty <> trunc(l.qty) then raise exception 'Quantity must be a whole number above 0'; end if;
    if l.rate is null or l.rate <= 0 then raise exception 'Enter a price for every product'; end if;
    insert into quote_lines (quote_id, item_id, qty, rate) values (q, l.item_id, l.qty, l.rate);
  end loop;
  return q;
end $$;

create function lose_quote(p_quote int) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.need(array['founder','sales']);
  update quotes set status = 'lost' where id = p_quote and status = 'open';
  if not found then raise exception 'This quote is already closed'; end if;
end $$;

-- turns a quote into an order: reserves stock, creates jobs and fixes the promise date
create function confirm_quote(p_quote int, p_factory int, p_promised date default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare q quotes; o int; l quote_lines; e jsonb; ol int; ready date := app.today();
begin
  perform app.need(array['founder','sales']);
  select * into q from quotes where id = p_quote for update;
  if q.id is null or q.status <> 'open' then raise exception 'This quote is already closed'; end if;
  if not exists (select 1 from factories where id = p_factory) then raise exception 'Choose a factory'; end if;
  lock table order_lines, jobs in share row exclusive mode;   -- two orders can never take the same stock
  insert into orders (quote_id, customer_id, factory_id, promised, by) values (p_quote, q.customer_id, p_factory, app.today(), app.uid()) returning id into o;
  for l in select * from quote_lines where quote_id = p_quote order by id loop
    e := app.estimate(l.item_id, l.qty, p_factory);
    if not (e->>'possible')::boolean then raise exception '%: %', (select code from items where id = l.item_id), e->>'reason'; end if;
    ready := greatest(ready, (e->>'dispatch')::date);
    insert into order_lines (order_id, item_id, qty, reserved) values (o, l.item_id, l.qty, (e->>'from_stock')::numeric) returning id into ol;
    if (e->>'to_make')::numeric > 0 then perform app.make_job(l.item_id, (e->>'to_make')::numeric, p_factory, ol); end if;
  end loop;
  if p_promised is not null and p_promised < ready and app.my_role() <> 'founder' then
    raise exception 'Too early. The earliest safe date is %', to_char(ready, 'DD Mon YYYY'); end if;
  if p_promised < app.today() then raise exception 'The date is in the past'; end if;
  update orders set promised = coalesce(p_promised, ready) where id = o;
  update quotes set status = 'won' where id = p_quote;
  return jsonb_build_object('order_id', o, 'promised', coalesce(p_promised, ready), 'earliest', ready);
end $$;

create function dispatch_order(p_line int, p_qty numeric) returns void language plpgsql security definer set search_path = public as $$
declare ol order_lines; o orders;
begin
  select * into ol from order_lines where id = p_line for update;
  select * into o from orders where id = ol.order_id for update;
  perform app.need(array['founder','manager','store'], o.factory_id);
  if o.status <> 'open' then raise exception 'This order is closed'; end if;
  if p_qty is null or p_qty <= 0 or p_qty <> trunc(p_qty) then raise exception 'Quantity must be a whole number above 0'; end if;
  if p_qty > ol.reserved then raise exception 'Only % are ready to send', ol.reserved; end if;
  perform app.take(ol.item_id, o.factory_id, p_qty, 'dispatched', 'O-' || o.id);
  update order_lines set reserved = reserved - p_qty, shipped = shipped + p_qty where id = p_line;
  if not exists (select 1 from order_lines where order_id = o.id and shipped < qty) then update orders set status = 'done', closed_at = now() where id = o.id; end if;
end $$;

create function cancel_order(p_order int) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.need(array['founder']);
  update orders set status = 'cancelled', closed_at = now() where id = p_order and status = 'open';
  if not found then raise exception 'This order is closed'; end if;
  update order_lines set reserved = 0 where order_id = p_order;
  -- work already running carries on and goes to free stock; work not started is stopped
  update jobs set status = 'cancelled' where order_line_id in (select id from order_lines where order_id = p_order) and status = 'open' and not consumed;
  update job_steps set status = 'cancelled' where status in ('waiting','ready') and job_id in (select id from jobs where status = 'cancelled');
end $$;

-- working days before a job can move again: machines busy with earlier jobs, or material still to come
create function app.job_wait(p_job int) returns numeric language sql stable set search_path = public as $$
  select greatest(
      coalesce((select max(app.queue_days(j.factory_id, js.grp, j.id)) from job_steps js where js.job_id = j.id and js.status in ('waiting','ready')
        and not exists (select 1 from job_steps r where r.job_id = j.id and r.status = 'running')), 0),
      case when j.consumed then 0 else coalesce((select max(x.restock_days) from item_inputs ii join items x on x.id = ii.input_id
        where ii.item_id = j.item_id and app.slack(ii.input_id, j.factory_id, ii.cut_mm, j.id) < 0), 0) end)
  from jobs j where j.id = p_job $$;

-- each open step of a job with the working day it should finish
create function app.job_plan(p_job int) returns table (seq int, days numeric) language sql stable set search_path = public as $$
  select js.seq, app.job_wait(p_job) + sum(
      greatest(0, js.planned_min - case when js.status = 'running' and (js.started_at at time zone 'Asia/Kolkata')::date = app.today() then extract(epoch from now() - js.started_at) / 60 else 0 end)
      / nullif((select max(hours_per_day) * 60 from machines m where m.factory_id = j.factory_id and m.grp = js.grp and m.active), 0) + js.wait_hours / 24) over (order by js.seq)
  from job_steps js join jobs j on j.id = js.job_id where j.id = p_job and js.status in ('waiting','ready','running') $$;
create function app.job_days(p_job int) returns numeric language sql stable set search_path = public as $$ select max(days) from app.job_plan(p_job) $$;

-- day the whole order can leave: today if everything is ready, otherwise one day after the last job
create function app.order_expected(p_order int) returns date language sql stable set search_path = public as $$
  select app.add_workdays(app.today(), coalesce((select ceil(max(app.job_days(j.id)))::int + 1 from jobs j join order_lines ol on ol.id = j.order_line_id where ol.order_id = p_order and j.status = 'open'), 0)) $$;

create function order_list() returns table (id int, customer text, factory text, factory_id int, promised date, expected date, status text, created_at timestamptz, closed_at timestamptz, lines jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager','sales','store','quality']);
  return query select o.id, c.name, f.name, f.id, o.promised,
    case when o.status = 'open' then app.order_expected(o.id) end,
    o.status, o.created_at, o.closed_at,
    (select jsonb_agg(jsonb_build_object('id', ol.id, 'code', i.code, 'name', i.name, 'grade', i.grade, 'qty', ol.qty, 'ready', ol.reserved, 'shipped', ol.shipped,
       'jobs', (select jsonb_agg(j.id order by j.id) from jobs j where j.order_line_id = ol.id and j.status = 'open')) order by ol.id)
     from order_lines ol join items i on i.id = ol.item_id where ol.order_id = o.id)
  from orders o join customers c on c.id = o.customer_id join factories f on f.id = o.factory_id order by o.status = 'open' desc, o.promised, o.id;
end $$;

-- the full story of one order, from the day it came in to the day it leaves
create function order_timeline(p_order int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o record; ex date; d date;
begin
  perform app.need(array['founder','manager','sales','store','quality']);
  select x.*, c.name customer, f.name factory into o from orders x join customers c on c.id = x.customer_id join factories f on f.id = x.factory_id where x.id = p_order;
  if o.id is null then raise exception 'Order not found'; end if;
  ex := case when o.status = 'open' then app.order_expected(o.id) end; d := (o.created_at at time zone 'Asia/Kolkata')::date;
  return jsonb_build_object('id', o.id, 'customer', o.customer, 'factory', o.factory, 'status', o.status, 'promised', o.promised, 'expected', ex, 'came_in', d,
    'closed', (o.closed_at at time zone 'Asia/Kolkata')::date,
    'total_days', (select count(*) from generate_series(d + 1, coalesce(ex, (o.closed_at at time zone 'Asia/Kolkata')::date), interval '1 day') g where extract(isodow from g) <> 7),
    'lines', (select jsonb_agg(jsonb_build_object('id', ol.id, 'item_id', i.id, 'name', i.name, 'code', i.code, 'grade', i.grade, 'qty', ol.qty, 'ready', ol.reserved, 'shipped', ol.shipped,
      'jobs', (select jsonb_agg(jsonb_build_object('id', j.id, 'qty', j.qty, 'status', j.status, 'replaces', j.replaces, 'waits_material', not j.consumed and j.status = 'open' and exists (
            select 1 from item_inputs ii where ii.item_id = j.item_id and app.slack(ii.input_id, j.factory_id, ii.cut_mm, j.id) < 0),
          'steps', (select jsonb_agg(jsonb_build_object('name', js.name, 'status', js.status, 'person', s.name, 'good', js.good, 'rejects', js.rejects,
              'on', case when js.status = 'done' then (js.finished_at at time zone 'Asia/Kolkata')::date else app.add_workdays(app.today(), ceil(pl.days)::int) end) order by js.seq)
            from job_steps js left join staff s on s.id = js.staff_id left join app.job_plan(j.id) pl on pl.seq = js.seq where js.job_id = j.id and js.status <> 'cancelled')) order by j.id)
        from jobs j where j.order_line_id = ol.id and j.status <> 'cancelled')) order by ol.id)
      from order_lines ol join items i on i.id = ol.item_id where ol.order_id = o.id));
end $$;

create function material_short() returns table (code text, name text, factory text, short numeric, unit text, jobs text) language plpgsql stable security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager','store','sales']);
  return query select i.code, i.name, f.name, max(-app.slack(i.id, f.id, ii.cut_mm)), case when ii.cut_mm is null then i.unit else 'cuts of ' || ii.cut_mm || ' mm' end, string_agg(distinct 'J-' || j.id, ', ')
  from jobs j join item_inputs ii on ii.item_id = j.item_id join items i on i.id = ii.input_id join factories f on f.id = j.factory_id
  where j.status = 'open' and not j.consumed and app.slack(i.id, f.id, ii.cut_mm) < 0 group by i.id, i.code, i.name, f.name, ii.cut_mm, i.unit;
end $$;

create function machine_load() returns table (factory text, grp text, machines int, days numeric) language plpgsql stable security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager','sales']);
  return query select f.name, m.grp, count(*)::int, round(coalesce(app.queue_days(f.id, m.grp), 0), 1) from machines m join factories f on f.id = m.factory_id where m.active group by f.id, f.name, m.grp order by f.id, m.grp;
end $$;

create function item_stock() returns table (item_id int, factory_id int, on_hand numeric, reserved numeric, free numeric, offcuts numeric) language plpgsql stable security definer set search_path = public as $$
begin
  perform app.need(array['founder','manager','sales','store','quality']);
  return query select i.id, f.id, app.on_hand(i.id, f.id), app.reserved(i.id, f.id), app.free(i.id, f.id),
    (select coalesce(sum(l.qty), 0) from lots l where l.item_id = i.id and l.factory_id = f.id and l.length_mm < i.length_mm)
  from items i cross join factories f where i.active;
end $$;

-- ---------- products and people ----------
create function save_item(p jsonb) returns int language plpgsql security definer set search_path = public as $$
declare n int; g text := trim(p->>'grade'); sh text := trim(p->>'shape'); sz text := lower(regexp_replace(coalesce(p->>'size',''), '\s', '', 'g')); len numeric := nullif(p->>'length_mm','')::numeric; c text; x record; k int := 0;
begin
  perform app.need(array['founder','manager']);
  if coalesce(trim(p->>'name'),'') = '' or coalesce(g,'') = '' or coalesce(sh,'') = '' then raise exception 'Name, grade and shape are needed'; end if;
  c := upper(regexp_replace(concat_ws('-', left(regexp_replace(g, '[^A-Za-z0-9]', '', 'g'), 6), left(sh, 4), nullif(sz,''), case when len is not null then 'L' || trim_scale(len) end), '[^A-Za-z0-9.\-]', 'X', 'g'));
  if exists (select 1 from items where code = c) then raise exception 'This product already exists: %', c; end if;
  insert into items (code, name, grade, shape, size, length_mm, unit, kind, min_qty, restock_days)
    values (c, trim(p->>'name'), g, sh, sz, len, coalesce(p->>'unit','pcs'), p->>'kind', coalesce(nullif(p->>'min_qty','')::numeric, 0), coalesce(nullif(p->>'restock_days','')::int, 7)) returning id into n;
  for x in select * from jsonb_to_recordset(coalesce(p->'inputs','[]')) as t(input_id int, qty_per numeric, cut_mm numeric) loop
    if x.cut_mm is not null and coalesce((select length_mm from items where id = x.input_id), 0) < x.cut_mm then raise exception 'The cut is longer than the material'; end if;
    insert into item_inputs values (n, x.input_id, x.qty_per, x.cut_mm); end loop;
  for x in select * from jsonb_to_recordset(coalesce(p->'steps','[]')) as t(name text, grp text, setup_min numeric, min_per_piece numeric, wait_hours numeric) loop
    k := k + 1; insert into item_steps values (n, k, coalesce(nullif(trim(x.name),''), x.grp), x.grp, coalesce(x.setup_min,0), coalesce(x.min_per_piece,0), coalesce(x.wait_hours,0)); end loop;
  if k > 0 then insert into item_steps values (n, k + 1, 'Quality check', 'Quality', 0, coalesce(nullif(p->>'qc_min','')::numeric, 1), 0); end if;   -- always last, cannot be skipped
  return n;
end $$;

create function set_price(p_item int, p_rate numeric) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.need(array['founder']);
  if p_rate is null or p_rate < 0 then raise exception 'Enter a price'; end if;
  insert into item_prices values (p_item, p_rate) on conflict (item_id) do update set rate = excluded.rate;
end $$;

create function set_staff(p_id uuid, p_role text, p_factory int, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.need(array['founder']);
  if p_id = app.uid() and (p_role <> 'founder' or not p_active) then raise exception 'You cannot remove your own access'; end if;
  update staff set role = p_role, factory_id = p_factory, active = p_active where id = p_id;
end $$;

-- ---------- who can read what ----------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated', t);
  end loop; end $$;
create policy r on factories for select to authenticated using (app.my_role() is not null);
create policy r on items for select to authenticated using (app.my_role() is not null);
create policy r on item_steps for select to authenticated using (app.my_role() is not null);
create policy r on item_inputs for select to authenticated using (app.my_role() is not null);
create policy r on machines for select to authenticated using (app.my_role() is not null);
create policy r on staff for select to authenticated using (id = app.uid() or app.my_role() <> 'worker');
create policy r on lots for select to authenticated using (app.my_role() <> 'worker');
create policy r on moves for select to authenticated using (app.my_role() <> 'worker');
create policy r on jobs for select to authenticated using (app.my_role() <> 'worker');
create policy r on job_steps for select to authenticated using (app.my_role() <> 'worker');
create policy r on orders for select to authenticated using (app.my_role() <> 'worker');
create policy r on order_lines for select to authenticated using (app.my_role() <> 'worker');
create policy r on customers for select to authenticated using (app.my_role() in ('founder','sales'));
create policy r on item_prices for select to authenticated using (app.my_role() in ('founder','sales'));
create policy r on quotes for select to authenticated using (app.my_role() in ('founder','sales'));
create policy r on quote_lines for select to authenticated using (app.my_role() in ('founder','sales'));
create policy r on audit_log for select to authenticated using (app.my_role() = 'founder');

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on all functions in schema app from public;
grant usage on schema app to authenticated;
grant execute on function app.my_role(), app.uid() to authenticated;
