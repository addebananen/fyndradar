-- Vilka sidor roboten läser. Nya reasidor läggs till med insert into fynd.lists.
delete from fynd.shops where host in ('www.komplett.se','www.dustinhome.se','www.sweef.se','www.sova.se','jysk.se','www.sleepo.se','www.knivshop.se','www.audioconcept.se','www.hemtex.se','www.kitchenlab.se','www.bagarenochkocken.se','www.ikea.com');
insert into fynd.shops (host, name) values ('knivshop.se','Knivshop'), ('audioconcept.se','Audio Concept') on conflict do nothing;
update fynd.shops s set item_re = v.re from (values
 ('www.power.se','/p-\d+/?$'), ('www.elon.se','-\d{5,}$'), ('www.kjell.com','-p\d+$'), ('www.scandinavianphoto.se','-\d{6,}$'),
 ('www.maxgaming.se','/sv/(datorskarm|gamingdator|stationara?-?[a-z]*|gamingstolar?|headset|tangentbord|mus)/[a-z0-9-]+$'),
 ('www.tele-ha.se','/produkt/'), ('www.hages.se','/produkt/'), ('www.euronics.se','/produkt/'), ('www.ljudmakarn.se','/produkt/'), ('www.cervera.se','/produkt/'),
 ('www.hembiobutiken.se','/produkter/.+/\d{5,}-[^/]+/$'), ('www.ljudfokus.se','/sv/artiklar/[^/]+\.html$'), ('www.soffadirekt.se','/sv/artiklar/[^/]+\.html$'),
 ('www.thomann.se','^https://www\.thomann\.se/[a-z0-9_.]*\d[a-z0-9_.]*\.htm$'), ('www.djservice.se','/sv/artiklar/[^/]+\.html$'),
 ('www.furniturebox.se','-p\d+(-v\d+)?$'), ('www.trademax.se','-p\d+(-v\d+)?$'), ('www.chilli.se','-p\d+(-v\d+)?$'), ('www.bygghemma.se','/p-\d+(-\d+)?$'),
 ('www.svenskahem.se','/produkter/[^/]+/[^/]+/[^/]+$'), ('www.homeroom.se','/\d{7}-\d\d$'), ('www.ellos.se','/\d{7}-\d\d$'),
 ('www.nordicnest.se','variantId='), ('www.kitchentime.se','variantId='), ('royaldesign.se','\?p=\d+$'), ('www.nordiskagalleriet.se','variant='),
 ('www.lamp24.se','/p/.+\.html$'), ('www.lannamobler.se','variant='), ('knivshop.se','/products/')) v(host, re) where v.host = s.host;
insert into fynd.lists (url, area) values
 ('https://www.cervera.se/mellandagsrea','kök'), ('https://www.cervera.se/kampanjer','kök'), ('https://www.kitchentime.se/matlagning/koksknivar/','kök'), ('https://www.kitchentime.se/kampanjer/','kök'), ('https://www.cervera.se/kampanjer/vargen-thor','kök'),
 ('https://www.lamp24.se/c/inomhuslampor?is_discount=1','lampor'), ('https://www.furniturebox.se/belysning/lampor','lampor'), ('https://www.homeroom.se/belysning','lampor'), ('https://www.nordicnest.se/belysning/lampor/bordslampor/','lampor'), ('https://www.ellos.se/hem-inredning/belysning-lampor/bordslampor','lampor'),
 ('https://royaldesign.se/kampanjer/mellandagsrea','inredning'), ('https://royaldesign.se/kampanjer/mellandagsrea?page=2','inredning'), ('https://www.nordicnest.se/mellandagsrea/','inredning'), ('https://www.nordiskagalleriet.se/winter-sale','inredning'), ('https://www.homeroom.se/rea','inredning'),
 ('https://www.trademax.se/m%C3%B6bler/soffor','möbler'), ('https://www.trademax.se/kampanjer/veckans-klipp','möbler'), ('https://www.trademax.se/kampanjer/outlet','möbler'), ('https://www.chilli.se/kampanjer/veckans-utvalda','möbler'),
 ('https://www.furniturebox.se/mobler/vardagsrumsmobler/soffor/soffa-rea','möbler'), ('https://www.furniturebox.se/mobler/vardagsrumsmobler/soffor/3-sits-soffa','möbler'), ('https://www.furniturebox.se/mobler/sovrumsmobler/sangar/sang-rea','säng'), ('https://www.homeroom.se/mobler/soffor','möbler'), ('https://www.ellos.se/hem-inredning/deals/furniture-deals','möbler'), ('https://www.svenskahem.se/kampanjer/soffor-kampanj','möbler'), ('https://www.svenskahem.se/kampanjer/rea','möbler'),
 ('https://www.hembiobutiken.se/produkter/hogtalarpaket/51-paket/','hemmabio'), ('https://www.hembiobutiken.se/produkter/hogtalarpaket/atmos-paket/','hemmabio'), ('https://www.hembiobutiken.se/produkter/hogtalarpaket/50-paket/','hemmabio'), ('https://www.hembiobutiken.se/kampanjer/2481-mellandagsrea-2026/','ljud'), ('https://www.hembiobutiken.se/produkter/hogtalare/aktiva/','ljud'), ('https://www.ljudfokus.se/sv/artiklar/kampanj/mellandagsrea/index.html','ljud'), ('https://www.ljudmakarn.se/kategori/85/mellandagsrea','ljud'),
 ('https://www.elon.se/kampanjer/vinterrea/tv-ljud/tv','tv'), ('https://www.elon.se/','teknik'), ('https://www.maxgaming.se/sv/datortillbehor/bildskarmar/datorskarm','skärm'), ('https://www.kjell.com/se/kampanjer/mellandagsrea/alla-erbjudanden','teknik'), ('https://www.kjell.com/se/kampanjer/mellandagsrea/smarta-hem','teknik'), ('https://www.scandinavianphoto.se/kampanj/mellandagsrea','teknik'),
 ('https://www.thomann.se/dealometer.html','instrument'), ('https://www.thomann.se/hotdeals_GF_gitarrer_basar.html','instrument'), ('https://www.thomann.se/hotdeals_GF_tangentinstrument.html','instrument'), ('https://www.thomann.se/hotdeals_GF_studio_inspelning.html','instrument')
on conflict do nothing;
drop table if exists fynd.cand;

-- Klockan i cron är UTC. Funktionen körs bara när klockan är rätt i Sverige, så att sommartid inte spelar någon roll.
select cron.schedule('fynd-hunt-lists', '50 4,5,14,15 * * *', $$select fynd.hunt(0) where extract(hour from now() at time zone 'Europe/Stockholm') in (6, 16)$$);
select cron.schedule('fynd-hunt-items', '0,10,20 5,6,15,16 * * *', $$select fynd.hunt(1) where extract(hour from now() at time zone 'Europe/Stockholm') in (7, 17)$$);
