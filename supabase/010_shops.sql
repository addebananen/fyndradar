-- Butiker som släpper in en ärlig hämtning av produktsidor (robots.txt läst 2026-12-26). Webhallen, NetOnNet, Mio, Elgiganten,
-- Inet, Proshop, Gear4music och HiFi-klubben säger nej till automatiska besök och finns därför inte med.
insert into fynd.shops (host, name, delay) values
 ('www.power.se','Power',1),('www.komplett.se','Komplett',1),('www.elon.se','Elon',1),('www.dustinhome.se','Dustin Home',1),('www.maxgaming.se','MaxGaming',1),('www.kjell.com','Kjell & Company',1),
 ('www.tele-ha.se','Tele-Hå',1),('www.hages.se','Hages',1),('www.euronics.se','Euronics',1),('www.scandinavianphoto.se','Scandinavian Photo',10),
 ('www.hembiobutiken.se','Hembiobutiken',1),('www.ljudmakarn.se','Ljudmakarn',1),('www.ljudfokus.se','Ljudfokus',1),('www.audioconcept.se','Audio Concept',1),
 ('www.thomann.se','Thomann',1),('www.djservice.se','DJ-Service',1),
 ('jysk.se','JYSK',1),('www.ikea.com','IKEA',1),('www.sova.se','Sova',1),('www.trademax.se','Trademax',1),('www.chilli.se','Chilli',1),('www.furniturebox.se','Furniturebox',1),('www.bygghemma.se','Bygghemma',1),
 ('www.svenskahem.se','Svenska Hem',1),('www.homeroom.se','Homeroom',1),('www.ellos.se','Ellos',1),('www.sleepo.se','Sleepo',1),('www.soffadirekt.se','Soffadirekt',1),('www.sweef.se','Sweef',1),('www.lannamobler.se','Länna Möbler',1),
 ('www.nordicnest.se','Nordic Nest',1),('royaldesign.se','Royal Design',1),('www.nordiskagalleriet.se','Nordiska Galleriet',1),('www.hemtex.se','Hemtex',1),('www.lamp24.se','Lamp24',1),
 ('www.cervera.se','Cervera',1),('www.kitchenlab.se','KitchenLab',1),('www.kitchentime.se','KitchenTime',1),('www.knivshop.se','Knivshop',1),('www.bagarenochkocken.se','Bagaren och Kocken',1)
on conflict do nothing;
insert into fynd.shops (host, name, compare) values ('www.pricerunner.se','PriceRunner',true) on conflict do nothing;

select cron.schedule('fynd-check', '7 * * * *', 'select fynd.recheck()');
