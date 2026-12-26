-- Thomann bad roboten ta det lugnare (429), så den väntar fem sekunder mellan sidorna.
update fynd.shops set delay = 5 where host = 'www.thomann.se';
