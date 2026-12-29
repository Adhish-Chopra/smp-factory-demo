-- MADE-UP sample data. Product families come from the website; every quantity, price, time and name is invented.
do $$
declare
  u uuid[]; f1 int; f2 int; i jsonb; q int; r jsonb; s record; ids jsonb := '{}'; k text; n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001"}', true);
  insert into factories (code, name) values ('F1','Factory 1') returning id into f1;
  insert into factories (code, name) values ('F2','Factory 2') returning id into f2;
  insert into staff values
    ('00000000-0000-0000-0000-000000000001','Founder (sample)','founder',null,true),
    ('00000000-0000-0000-0000-000000000002','Production manager (sample)','manager',null,true),
    ('00000000-0000-0000-0000-000000000003','Sales desk (sample)','sales',null,true),
    ('00000000-0000-0000-0000-000000000004','Inventory manager (sample)','store',null,true),
    ('00000000-0000-0000-0000-000000000005','Worker A (sample)','worker',f1,true),
    ('00000000-0000-0000-0000-000000000006','Worker B (sample)','worker',f1,true),
    ('00000000-0000-0000-0000-000000000007','Worker C (sample)','worker',f2,true),
    ('00000000-0000-0000-0000-000000000008','Quality checker (sample)','quality',null,true);
  insert into machines (factory_id, name, grp, hours_per_day) values
    (f1,'Casting line 1','Casting',8),(f1,'Casting line 2','Casting',8),(f1,'Lathe 1','CNC lathe',8),(f1,'Lathe 2','CNC lathe',8),(f1,'VMC 1','VMC',8),(f1,'Quality desk 1','Quality',8),
    (f2,'Moulding 1','Moulding',10),(f2,'Lathe 3','CNC lathe',8),(f2,'VMC 2','VMC',8),(f2,'Quality desk 2','Quality',8);

  -- raw materials, then stock shapes, then finished parts
  for s in select * from (values
    ('capro','{"name":"Caprolactam","grade":"Raw","shape":"Flakes","unit":"kg","kind":"raw","min_qty":400,"restock_days":6}'::jsonb),
    ('oil','{"name":"Lubricant oil for Oilon","grade":"Raw","shape":"Oil","unit":"kg","kind":"raw","min_qty":25,"restock_days":5}'),
    ('mos','{"name":"MoS2 powder","grade":"Raw","shape":"Powder","unit":"kg","kind":"raw","min_qty":10,"restock_days":8}'),
    ('abs','{"name":"ABS granules","grade":"ABS","shape":"Granules","unit":"kg","kind":"raw","min_qty":100,"restock_days":4}')) v(k, j) loop
    ids := ids || jsonb_build_object(s.k, save_item(s.j)); end loop;
  for s in select * from (values
    ('nat50','Cast nylon rod 50 mm','PA6 Natural','50',2.4,'capro',null,null),('nat100','Cast nylon rod 100 mm','PA6 Natural','100',9.4,'capro',null,null),
    ('oil80','Cast nylon rod 80 mm','Oilon Green','80',5.8,'capro','oil',0.3),('mos150','Cast nylon rod 150 mm','MoS2 Black','150',21,'capro','mos',0.4),
    ('blue60','Cast nylon rod 60 mm','HS Blue','60',3.4,'capro',null,null)) v(k,nm,g,sz,kg,a,b,bq) loop
    ids := ids || jsonb_build_object(s.k, save_item(jsonb_build_object('name',s.nm,'grade',s.g,'shape','Rod','size',s.sz,'length_mm',1000,'kind','stock','min_qty',8,'restock_days',5,'qc_min',2,
      'inputs', jsonb_build_array(jsonb_build_object('input_id',ids->s.a,'qty_per',s.kg)) || case when s.b is null then '[]' else jsonb_build_array(jsonb_build_object('input_id',ids->s.b,'qty_per',s.bq)) end,
      'steps', jsonb_build_array(jsonb_build_object('name','Cast and cool','grp','Casting','setup_min',45,'min_per_piece',12,'wait_hours',12))))); end loop;
  for s in select * from (values
    ('gear','Nylon gear 90 mm','PA6 Natural','Gear','90x40','nat100',44,8,14),('bush','Oilon bush 75 mm','Oilon Green','Bush','75x60','oil80',64,9,0),
    ('pulley','Wire-rope pulley 145 mm','MoS2 Black','Pulley','145x50','mos150',54,12,10),('roller','HS Blue roller 55 mm','HS Blue','Roller','55x120','blue60',124,7,0),
    ('slip','TMT slipper pad','PA6 Natural','Pad','95x30','nat100',34,4,9)) v(k,nm,g,sh,sz,a,cut,lathe,vmc) loop
    ids := ids || jsonb_build_object(s.k, save_item(jsonb_build_object('name',s.nm,'grade',s.g,'shape',s.sh,'size',s.sz,'kind','part','min_qty',10,
      'inputs', jsonb_build_array(jsonb_build_object('input_id',ids->s.a,'cut_mm',s.cut)),
      'steps', jsonb_build_array(jsonb_build_object('name','Turning','grp','CNC lathe','setup_min',30,'min_per_piece',s.lathe))
        || case when s.vmc > 0 then jsonb_build_array(jsonb_build_object('name','Milling','grp','VMC','setup_min',40,'min_per_piece',s.vmc)) else '[]' end))); end loop;
  ids := ids || jsonb_build_object('ring', save_item(jsonb_build_object('name','ABS ring for steel plants','grade','ABS','shape','Ring','size','520x60','kind','part','min_qty',100,
    'inputs', jsonb_build_array(jsonb_build_object('input_id',ids->'abs','qty_per',0.9)), 'steps','[{"name":"Moulding","grp":"Moulding","setup_min":60,"min_per_piece":3}]'::jsonb)));

  for s in select * from (values ('nat50',420),('nat100',1650),('oil80',1240),('mos150',4100),('blue60',690),('gear',380),('bush',290),('pulley',620),('roller',240),('slip',210),('ring',260)) v(k,p) loop
    perform set_price((ids->>s.k)::int, s.p); end loop;

  for s in select * from (values
    ('capro',1,'R1',620,null),('capro',2,'R1',150,null),('oil',1,'R2',18,null),('mos',1,'R2',24,null),('abs',2,'R1',380,null),
    ('nat50',1,'A1',22,null),('nat100',1,'A2',14,null),('nat100',2,'A1',9,null),('nat100',1,'A2',1,430),('oil80',1,'A3',11,null),('oil80',1,'A3',2,310),('mos150',1,'B1',5,null),('blue60',1,'B2',4,null),('blue60',2,'A2',6,null),
    ('gear',1,'C1',25,null),('bush',1,'C2',60,null),('pulley',1,'C3',4,null),('roller',2,'C1',30,null),('slip',2,'C2',80,null),('ring',2,'C3',140,null)) v(k,f,rk,qt,len) loop
    perform receive_stock((ids->>s.k)::int, case s.f when 1 then f1 else f2 end, s.rk, s.qt, 'OPENING', s.len, 'Opening stock'); end loop;

  perform add_customer('Sample Steel Works','0000000001','Sample City'); perform add_customer('Sample Crane Company','0000000002','Sample City');
  perform add_customer('Sample Packaging Ltd','0000000003','Sample City'); perform add_customer('Sample Textile Mill','0000000004','Sample City');

  q := create_quote(1, jsonb_build_array(jsonb_build_object('item_id',ids->'slip','qty',60,'rate',210),jsonb_build_object('item_id',ids->'ring','qty',200,'rate',255))); perform confirm_quote(q, f2);
  q := create_quote(2, jsonb_build_array(jsonb_build_object('item_id',ids->'pulley','qty',40,'rate',610))); r := confirm_quote(q, f1);
  q := create_quote(4, jsonb_build_array(jsonb_build_object('item_id',ids->'gear','qty',70,'rate',375))); perform confirm_quote(q, f1, app.add_workdays(app.today(), 2));
  q := create_quote(3, jsonb_build_array(jsonb_build_object('item_id',ids->'bush','qty',35,'rate',290))); perform confirm_quote(q, f1);
  q := create_quote(3, jsonb_build_array(jsonb_build_object('item_id',ids->'roller','qty',90,'rate',235)));
  q := create_quote(1, jsonb_build_array(jsonb_build_object('item_id',ids->'nat50','qty',12,'rate',415),jsonb_build_object('item_id',ids->'oil80','qty',6,'rate',1220)));
  update quotes set created_at = now() - interval '6 days' where id = q;
  perform create_job((ids->>'mos150')::int, 6, f1);

  -- put some work in progress
  for s in select js.id, js.grp, j.factory_id from job_steps js join jobs j on j.id = js.job_id where js.status = 'ready' order by js.id loop
    perform assign_step(s.id, case when s.factory_id = f2 then '00000000-0000-0000-0000-000000000007' when s.grp = 'Casting' then '00000000-0000-0000-0000-000000000006' else '00000000-0000-0000-0000-000000000005' end::uuid); end loop;
  select min(id) into n from job_steps where grp = 'Moulding' and status = 'ready';
  perform start_step(n); update job_steps set started_at = now() - interval '4 hours' where id = n;
end $$;
