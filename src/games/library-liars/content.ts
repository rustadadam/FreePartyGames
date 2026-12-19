// Library Liars article pack: strange-but-true stories, each tied to an English Wikipedia article.
//
// Every briefing is 2-3 short sentences in original wording. The first 70 rows reuse only the facts of
// their source row in the original Wiki-what pack. Rows from the "2026-12-18 additions" block on are
// any strange-but-true story (people, events, places, hoaxes, micronations, capers); each was checked
// against its English Wikipedia article (exact title, every fact in the briefing) and none appears in
// Wiki-what's pack. A Scholar reads a briefing in about 20 seconds and then talks about the topic.
// OWNER SPOT-CHECK: each row is [Wikipedia article title, briefing, optional display title]. A bare name
// ("Ali Dia") gets a display title that hints its field ("Ali Dia, footballer") from a fact in the row, so a
// bluffer has something to bluff from. Rows with only two facts (a thin briefing) are left out.
// `article` is the exact Wikipedia title (it is the "Source: Wikipedia, ..." line, and the key that
// keeps these articles out of Wiki-what's pack). Pure data: no imports.

export interface Article {
  /** The English Wikipedia article title, as shown in the source line at the reveal. */
  article: string;
  /** What the table sees: the article title without its disambiguation bracket, or a display title that hints its field. */
  title: string;
  /** 2-3 short sentences. Only the Scholar sees this until the reveal. */
  briefing: string;
}

type Row = [article: string, briefing: string, title?: string];

const ROWS: Row[] = [
  // ---- Wars, feuds and history's odd moments ----
  ["Great Emu War", "In 1932 the Australian military was sent to deal with emus. The soldiers carried machine guns and still mostly lost to the birds."],
  ["Defenestrations of Prague", "In 1618 two royal governors and a secretary were thrown out of a window in Prague. The Thirty Years' War followed. All three survived the fall."],
  ["Pig War (1859)", "The Pig War between Britain and the United States was named for its only casualty, a pig. The standoff over the San Juan Islands lasted years without a single human death.", "Pig War"],
  ["War of Jenkins' Ear", "In 1739 Britain and Spain went to war over an ear. Captain Robert Jenkins had shown Parliament his severed ear as proof of Spanish brutality."],
  ["War of the Bucket", "In 1325 Modena and Bologna went to war over a stolen wooden bucket. Modena still keeps the bucket in a tower."],
  ["Cadaver Synod", "In the year 897 a pope was put on trial, months after he had died. The corpse of Pope Formosus was propped up in a chair to hear the charges."],
  ["Tanganyika laughter epidemic", "In 1962 uncontrollable laughter spread from a school to nearby villages in Tanganyika. Schools had to close for months."],
  ["Toledo War", "In 1835 Michigan gave up a border strip to Ohio in the Toledo War. Michigan got the Upper Peninsula as a consolation. Almost no blood was spilled, and the worst of it was one sheriff's deputy being stabbed."],
  ["Emperor Norton", "In 1859 a San Francisco businessman declared himself Emperor of the United States. Local shops accepted the banknotes he printed himself."],
  ["Operation Mincemeat", "In 1943 British intelligence floated a dead man ashore in Spain carrying forged invasion plans. The fake plans pointed the Axis away from Sicily, the real target."],
  ["Project Habakkuk", "Britain's WWII Project Habakkuk planned an aircraft carrier made mostly of reinforced ice. The ice was mixed with wood pulp to make a tough material called pykrete."],
  ["Project Pigeon", "In WWII the psychologist B. F. Skinner trained pigeons to guide missiles. The birds pecked at a target image on a screen to steer."],
  ["Bat bomb", "During WWII the US military planned to strap tiny incendiary devices to bats. Escaped test bats reportedly set fire to part of an Army airfield."],
  ["Acoustic Kitty", "The CIA once tried to turn a cat into a listening device. The first outing reportedly ended badly when a taxi came along."],
  ["Ghost Army", "The US Ghost Army of WWII fooled the enemy with inflatable tanks. Sound trucks played recordings of marching columns too."],
  ["Great Stink", "London's Great Stink of 1858 pushed the city to build a modern sewer system. Engineer Joseph Bazalgette designed the sewers."],
  ["London Beer Flood", "In 1814 a burst vat flooded a London street with beer. Hundreds of thousands of gallons of porter poured out."],
  ["Year Without a Summer", "The 1815 eruption of Tambora helped cause the Year Without a Summer. The gloomy weather helped inspire Mary Shelley to write Frankenstein."],
  ["Carrington Event", "The Carrington Event of 1859 was the strongest solar storm on record. Telegraph operators saw sparks, and some could send messages without batteries.", "Carrington Event, 1859"],
  ["Roanoke Colony", "In 1590 the single word Croatoan was found carved into a post at the vanished Roanoke colony. The colonists were never seen again."],
  ["D. B. Cooper", "In 1971 a hijacker known as D. B. Cooper demanded a ransom of $200,000. He parachuted from the plane and was never identified.", "D. B. Cooper, hijacker"],
  ["Hiroo Onoda", "Japanese soldier Hiroo Onoda kept fighting in a Philippine jungle until 1974, about 29 years. He only stood down when his former commander came to tell him to.", "Hiroo Onoda, soldier"],
  ["Football War", "The 1969 Football War between El Salvador and Honduras followed World Cup qualifiers. The fighting lasted around a hundred hours."],
  ["Great Moon Hoax", "In 1835 a New York newspaper claimed astronomers had spotted winged humanoids on the Moon. Readers loved it, and the paper never really apologised."],
  ["Vespasian", "The Roman emperor Vespasian put a tax on collecting urine from public toilets. He is said to have answered critics that money does not stink.", "Vespasian, Roman emperor"],
  ["Animal trial", "Some medieval European courts held formal criminal trials, with lawyers, for animals. In one famous case the rats of Autun were summoned to court and failed to appear."],
  ["Fred Lorz", "Fred Lorz was stripped of his 1904 Olympic marathon win because he rode in a car for part of the race. He later said it was a joke that went too far.", "Fred Lorz, Olympic marathon"],
  ["Art competitions at the Summer Olympics", "From 1912 to 1948 the Olympics also awarded medals for art. Entries came in architecture, literature, music, painting and sculpture."],
  ["Wojtek (bear)", "During WWII Wojtek the bear helped Polish soldiers by carrying artillery ammunition. He was officially enlisted and given a rank.", "Wojtek, a WWII bear"],
  ["Mechanical Turk", "The 18th-century chess automaton known as the Turk secretly contained a human player. It beat many famous opponents before the trick was understood."],
  ["Vasa (ship)", "The Swedish warship Vasa sank on her maiden voyage in 1628 because she was top-heavy. She was raised in 1961 and is now in a museum.", "Vasa, Swedish warship"],
  ["Tsar Bell", "Moscow's Tsar Bell is the largest bell in the world, and it has never been rung. Before it was hung, the bell cracked after a fire, when water hit the hot metal. A big chunk broke off."],

  // ---- Hoaxes, forgeries and tricks ----
  ["Cottingley Fairies", "Arthur Conan Doyle believed photos of the Cottingley Fairies were real. The two girls who took them admitted decades later that they were cardboard cut-outs."],
  ["Piltdown Man", "The 1912 Piltdown Man hoax paired a human skull with the jaw of an orangutan. It fooled scientists for about 40 years."],
  ["Cardiff Giant", "The Cardiff Giant, unearthed in 1869, was presented as a petrified giant man. It was really a carved block of gypsum buried by a tobacconist."],
  ["Spaghetti-tree hoax", "In 1957 the BBC famously showed a family harvesting spaghetti from trees. Hundreds of viewers phoned in to ask how to grow their own."],
  ["Surgeon's Photograph", "The famous 1934 Surgeon's Photograph of the Loch Ness Monster was really a toy submarine with a sculpted head. One of the people involved confessed about 60 years later."],
  ["Pierre Brassau", "In 1964 a Swedish artist called Pierre Brassau fooled critics. He was really a chimpanzee, and some critics praised the brushwork.", "Pierre Brassau, Swedish artist"],
  ["Dihydrogen monoxide hoax", "A famous joke petition warns against the dangers of dihydrogen monoxide. It is really water, and people have signed petitions to ban it."],
  ["Atari video game burial", "Atari reportedly buried unsold copies of a game in a landfill in New Mexico. The landfill was dug up in 2014, and the carts were there."],
  ["Fictitious entry", "Lillian Virginia Mountweazel was a made-up photographer planted in an encyclopedia. Fake entries like hers help publishers catch copycats."],
  ["Sandy Island (New Caledonia)", "A phantom Sandy Island appeared on maps for over a century. In 2012 scientists found deep open ocean there, and it even showed on online maps until it was removed.", "Sandy Island"],

  // ---- 2026-11-29 additions, round 2: Wikipedia's "Unusual articles" list ----
  ["Bookland", "According to the barcodes on books, every book comes from a made-up country called Bookland. Book barcodes start with 978, the country code of Bookland.", "Bookland, a made-up country"],
  ["Pizza farm", "On a pizza farm every ingredient of a pizza is grown. Some are even laid out in the shape of pizza slices."],
  ["Gravity hill", "On a gravity hill, parked cars and balls seem to roll uphill. It is an optical illusion: the slope is really downhill."],
  ["Blue Desert", "In the Blue Desert of the Sinai, an artist painted boulders blue. The United Nations supplied several tons of blue paint for it.", "Blue Desert, Sinai"],
  ["Mauritania Railway", "The iron ore trains on the Mauritania Railway, among the longest in the world, can be about 3 kilometres long. It is the only railway in Mauritania."],
  ["Oklo", "Scientists discovered a natural nuclear reactor underground at Oklo in Gabon. It ran on its own about two billion years ago.", "Oklo, Gabon"],
  ["Villa Las Estrellas", "Villa Las Estrellas is a little town with a school and a post office. It is in Antarctica, one of only two civilian settlements on the continent.", "Villa Las Estrellas, a little town"],
  ["Mawson Peak", "The tallest mountain in Australian territory is Mawson Peak. It stands on Heard Island, a volcano in the Southern Ocean, over 3,800 km from the mainland."],
  ["McMurdo Dry Valleys", "The McMurdo Dry Valleys in Antarctica have had no rain for around two million years. They hold Don Juan Pond, one of the saltiest bodies of water on Earth."],
  ["Diomede Islands", "The two Diomede Islands are only about 4 km apart, but their clocks are 21 hours apart. One is Russian and one is American, with the International Date Line between them."],
  ["Omsk Metro", "The Omsk Metro in Russia has one station, and no trains. Building stopped in 2018 after 26 years, and the station works as a pedestrian underpass."],
  ["Rednaxela Terrace", "Hong Kong's Rednaxela Terrace is reportedly a mistake: the name was meant to be Alexander. It was written right to left, as Chinese sometimes was.", "Rednaxela Terrace, Hong Kong"],
  ["San Serriffe", "The island nation of San Serriffe was invented for an April Fools' newspaper hoax. Its places were named after printing terms.", "San Serriffe, an island nation"],
  ["Shani Shingnapur", "The Indian village of Shani Shingnapur is famous for houses without doors. Villagers trust a local deity to keep thieves away.", "Shani Shingnapur, Indian village"],
  ["Thames Town", "Thames Town, near Shanghai, is built to look like an English market town. It is popular for wedding photos."],
  ["X-Seed 4000", "The X-Seed 4000 was a skyscraper design, never built, that would have been about 4 kilometres tall. It was meant to house up to a million people.", "X-Seed 4000, a skyscraper"],
  ["Complaint tablet to Ea-nāṣir", "A clay tablet from ancient Babylon, often called the oldest written complaint, grumbles about poor-quality copper. It is about 3,750 years old.", "Ea-nāṣir tablet, ancient Babylon"],
  ["Silbannacus", "Historians know the Roman emperor Silbannacus existed from two coins. He was unknown until the coins turned up in the 20th century.", "Silbannacus, Roman emperor"],
  ["Glass delusion", "People with the Renaissance-era glass delusion believed that they were made of glass. King Charles VI of France is said to have had it."],
  ["Self-propelled barge T-36", "In 1960 four Soviet soldiers drifted on a small barge across the Pacific for 49 days. All four survived and were picked up by a US aircraft carrier.", "Barge T-36"],
  ["Seattle windshield pitting epidemic", "In 1954 people around Seattle panicked about tiny pits suddenly appearing in car windscreens. The pits had been there all along; people had just started looking."],
  ["Straw Hat Riot", "New York's Straw Hat Riot of 1922 started over men wearing straw hats too late in the year. An unwritten rule said straw hats came off by mid-September."],
  ["Mamihlapinatapai", "The Yahgan word mamihlapinatapai describes a look between two people who each want the other to make the first move. Guinness once listed it as the most succinct word.", "Mamihlapinatapai, a Yahgan word"],
  ["Bottle-kicking", "In the Easter Monday bottle-kicking contest in Hallaton, England, the bottles are really small wooden casks. Two of the three are filled with ale."],
  ["Teddy bear toss", "A teddy bear toss is an ice hockey game tradition. Fans throw teddy bears onto the ice when the home team scores its first goal. The bears are given to children's charities."],
  ["Eddie Gaedel", "Eddie Gaedel, 3 ft 7 in tall, came to bat once in Major League Baseball and walked on four pitches. His tiny strike zone was the whole point.", "Eddie Gaedel, baseball"],
  ["Eric Moussambani", "At the 2000 Olympics swimmer Eric Moussambani won his 100 m heat because the other two swimmers were disqualified. He had learned to swim only months before.", "Eric Moussambani, Olympic swimmer"],
  ["Ali Dia", "In 1996 Ali Dia played in the Premier League for Southampton. The club had taken a phone call from someone claiming to be the footballer George Weah. The caller said Dia was his cousin, and it was all a hoax.", "Ali Dia, footballer"],

  // ---- 2026-12-18 additions: any strange-but-true story, each checked against its English Wikipedia article ----
  // Micronations and odd places
  ["Principality of Sealand", "In 1967 a pirate radio owner named Roy Bates seized an abandoned Second World War sea fort off Suffolk from rival broadcasters. His family has since fought off intruders with firearms and petrol bombs, and still calls the fort a country."],
  ["Republic of Rose Island", "In 1968 an Italian engineer named Giorgio Rosa declared his platform in the Adriatic, 11 kilometres offshore, an independent republic with Esperanto as its official language. It had a bar, a nightclub and a post office. Italian police occupied it within two months, and it was demolished in 1969."],
  ["Kingdom of Araucanía and Patagonia", "In 1860 a French lawyer named Antoine de Tounens declared himself king of a South American kingdom, with the backing of some Mapuche leaders. Chile arrested him in 1862, and a court declared him insane. He was expelled to France and tried three times to return."],
  ["Republic of Minerva", "In 1972 a Las Vegas real estate millionaire named Michael Oliver built an artificial island on the Minerva Reefs, planning a libertarian nation with no taxes. In February 1972 Tonga claimed the reefs and sent an expedition, which arrived in June."],
  ["Talossa", "In 1979 a 14-year-old from Milwaukee named Robert Ben Madison founded a country that at first fitted inside his bedroom. He named it Talossa after learning that the word means inside the house in Finnish. It now claims a patch of Milwaukee."],
  ["Republic of Cospaia", "In 1440 a land sale between the Pope and Florence accidentally left out a small strip of Umbria, so its people declared themselves independent. The tiny republic lasted until 1826 and was an early centre of tobacco growing in Italy. Its last family heads gave it up for a silver coin."],
  ["Republic of Indian Stream", "From 1832 to 1835 a patch of land on the New Hampshire and Quebec border was an independent republic with its own constitution and about 300 citizens. Tax collectors from both sides of the border dispute arrived, and residents tired of paying twice. In 1835 New Hampshire's sheriff asked for the militia."],
  ["Neutral Moresnet", "From 1816 to 1920 a strip of land of just 3.5 square kilometres on the Belgian and German border was ruled jointly by its neighbours. Prussia and the Netherlands both wanted its valuable zinc mine and could not agree, so they shared it. Belgium became a third partner after 1830."],
  ["Ladonia (micronation)", "In 1996 the Swedish artist Lars Vilks proclaimed a country after a years-long court battle with local authorities over two sculptures in a nature reserve. One of them, called Nimis, is made of 75 tonnes of driftwood. The Ladonian language has just two words."],
  ["Bir Tawil", "A patch of land of 2,060 square kilometres on the border between Egypt and Sudan is claimed by neither country. Each state follows a different border line, one from 1899 and one from 1902, and each line leaves this land to the other. It is one of the few habitable places no government claims."],
  ["Point Roberts, Washington", "Point Roberts is a piece of Washington state that can be reached by land only by driving 25 miles through Canada. A treaty put the border on the 49th parallel, and the tip of the peninsula fell just south of it. Canadians cross to buy cheaper American gasoline."],
  ["Baarle-Hertog", "Baarle-Hertog is a Belgian municipality made mostly of small exclaves surrounded by the Netherlands. Its border with the Dutch town of Baarle-Nassau is complicated by medieval land swaps and sales. Dutch tourists come to buy fireworks there, because the rules are more lenient."],
  ["Kowloon Walled City", "Kowloon Walled City was an ungoverned Chinese enclave inside Hong Kong. By 1987 an estimated 33,000 people lived in its 2.6 hectares, one of the most crowded places on Earth. It was demolished in 1993 and 1994, and a park was built in its place."],
  ["Longyearbyen", "Many people claim that dying is illegal in this Arctic town in Svalbard, which is not quite true, but nobody can be buried there. The graveyard fell out of use after 1950 because the permafrost stopped bodies from decomposing. Visitors are advised to carry a rifle against polar bears.", "Longyearbyen, Arctic town"],
  ["Truth or Consequences, New Mexico", "In March 1950 the New Mexico town of Hot Springs renamed itself after a radio game show. People shorten the new name to T or C for convenience, and it often appears on lists of unusual place names. The town is built around natural geothermal hot springs."],
  ["Kingdom of Elleore", "In 1944, during the German occupation of Denmark, a group of Copenhagen schoolteachers bought an island for a summer camp. They declared it a kingdom as a gentle parody of the Danish monarchy. Earlier, in 1907, the island was the setting for a controversial film called Løvejagten."],

  // Wars, feuds and standoffs
  ["Cod Wars", "Between 1958 and 1976 Iceland and Britain clashed three times over fishing rights, with the Royal Navy escorting British trawlers. Icelandic Coast Guard ships tried to chase them away and used long cables to cut their nets. Iceland won each round, and it threatened to quit NATO along the way."],
  ["Hans Island", "Canada and Denmark argued for years over a barren Arctic island of 130 hectares between Ellesmere Island and Greenland. The row was nicknamed the Whisky War, and in 1984 a Danish minister planted a flag there and reportedly left schnapps. In 2022 the two countries split the island roughly in half.", "Hans Island, Arctic"],
  ["Kettle War", "On 8 October 1784 forces of the Habsburg monarchy and the Dutch republic clashed over the Scheldt river, which had been closed to trade since 1585. The only shot fired hit a soup kettle, which gave the war its name."],
  ["Battle of Karánsebes", "In September 1788 an Austrian army of about 100,000 men camped near Karánsebes. According to one account, drunken hussars refused to share their schnapps with the infantry, a shot rang out, and cries of Turks sent everyone fleeing. The Ottomans then captured the town."],
  ["Anglo-Zanzibar War", "On 27 August 1896 Britain went to war with the Sultanate of Zanzibar after a sultan took the throne without British permission. The fighting lasted between 38 and 45 minutes, the shortest war on record. The sultan's side suffered around 500 casualties, and one British sailor was injured."],
  ["Pastry War", "In 1838 French warships blockaded Mexican ports after complaints about the mistreatment of French nationals, including a pastry chef. The French captured San Juan de Ulúa at Veracruz. A British-brokered peace ended the war in March 1839."],
  ["Honey War", "In 1839 Iowa Territory and Missouri nearly came to blows over a strip of border land 9.5 miles wide. Militias faced each other, a Missouri sheriff was jailed, and three trees with beehives were cut down to seize honey instead of taxes. Nobody was killed, and the Supreme Court sided with Iowa."],
  ["Rum Rebellion", "In January 1808 about 400 soldiers marched on Government House in Sydney and arrested the governor, William Bligh, whose crew had mutinied on the Bounty. The army officers were angry that he threatened their monopoly on the rum trade. Bligh was confined for two years, and it remains Australia's only military coup."],
  ["Aroostook War", "In 1838 and 1839 militias from Maine and New Brunswick were called out over a border dispute between the United States and Britain. Nobody fought a real battle, yet it is also known as the Pork and Beans War. A treaty in 1842 settled the border."],

  // Odd events, accidents and mysteries
  ["Mad Gasser of Mattoon", "In September 1944 more than two dozen people in Mattoon, Illinois reported attacks by a gas that caused leg paralysis, coughing and nausea. Police doubted the stories, blaming things like spilled nail polish, and no one died. The case is widely seen as mass hysteria."],
  ["Lead masks case", "In 1966 two Brazilian electronics technicians were found dead on a hill in Niterói, near Rio de Janeiro. They wore suits and eye masks made of lead, and a notebook nearby held cryptic instructions about swallowing capsules at set times. Their cause of death has never been determined."],
  ["Stone of Scone", "On Christmas Day 1950 four Scottish students removed the coronation stone from Westminster Abbey, and it broke in two. They buried the bigger part in a Kent field, and later left it on the altar of Arbroath Abbey. It was officially returned to Scotland in 1996."],
  ["Tay Whale", "In 1883 a humpback whale swam into Scotland's Firth of Tay, was harpooned, escaped, and was found dead off Stonehaven a week later. A showman towed it to Dundee and toured it around Scotland and England by train. The poet William McGonagall wrote a notoriously bad poem about it."],
  ["Disco Demolition Night", "On 12 July 1979 the Chicago White Sox let fans in for 98 cents if they brought a disco record to be blown up between games. Officials hoped for 20,000 people, but at least 50,000 came. Fans rushed the field after the explosion, and the White Sox had to forfeit the second game."],
  ["SS Baychimo", "A Hudson's Bay Company cargo steamer, Baychimo, was trapped in Arctic ice in 1931 and abandoned by her crew. She never sank, and for decades people spotted her drifting along the Alaska coast. The last recorded sighting was by Inuit in 1969, 38 years later."],
  ["Flannan Isles Lighthouse", "On 26 December 1900 a relief ship reached a lighthouse in the Outer Hebrides, off Scotland, and found nobody there. The three keepers had vanished, though the lamps had been cleaned and refilled, and a set of oilskins was left behind. No bodies were ever found."],
  ["Burke and Wills expedition", "In 1860 an expedition of nineteen men with camels set off from Melbourne to cross Australia to the Gulf of Carpentaria. When leader Robert Burke's party reached their supply depot at Cooper Creek, they found it had been abandoned just hours earlier. Burke and William Wills died around 30 June 1861."],
  ["Andrée's Arctic balloon expedition", "In 1897 three Swedes set off from Svalbard in a hydrogen balloon, hoping to drift over the North Pole. They did not make it back from the ice and died on White Island. Their fate was a mystery for 33 years, until their last camp was found by chance in 1930."],
  ["Darien scheme", "In the late 1690s Scottish investors backed a colony called New Caledonia in the Darién region of Panama. It was meant to control an overland route between two oceans. The venture failed, and more than 80 percent of the participants died."],
  ["Great Stork Derby", "When the Toronto lawyer Charles Vance Millar died in 1926, his will gave most of his fortune to the woman in Toronto with the most children in ten years. The Supreme Court of Canada upheld the clause. Another clause gave a Jamaican holiday home to three men who detested each other."],

  // People, impostors and capers
  ["Tichborne case", "In 1866 a butcher from Wagga Wagga, Australia, claimed to be Roger Tichborne, an heir presumed lost at sea in 1854. His mother, Lady Tichborne, accepted him at once, but the courts did not. He was convicted of perjury and served 14 years in prison."],
  ["Roy Sullivan", "Between 1942 and 1977 a Virginia park ranger named Roy Sullivan was claimed to have survived being struck by lightning seven times. Guinness World Records recognises him as the person struck most often. His nicknames included the Human Lightning Rod.", "Roy Sullivan, park ranger"],
  ["Operation Bernhard", "In the Second World War Nazi Germany forced concentration camp prisoners at Sachsenhausen to forge British banknotes. Enough of the notes reached circulation that the Bank of England stopped issuing new ones and brought out a new design. At the war's end much of the output was dumped into Austrian lakes."],
  ["Operation Cornflakes", "In the Second World War the American Office of Strategic Services planted fake mail to spread anti-Nazi propaganda in Germany. Planes dropped bags of properly addressed letters near bombed mail trains. The hope was that postal workers would mistake them for real mail and deliver them."],
  ["Han van Meegeren", "A Dutch painter named Han van Meegeren sold a forged Vermeer to the Nazi leader Hermann Göring during the occupation. After the war he was arrested for selling cultural property to the Nazis. Facing a possible death penalty, he confessed the painting was a fake, and he died within two months of his sentence.", "Han van Meegeren, Dutch painter"],
  ["Princess Caraboo", "In 1817 a young woman in Gloucestershire spoke an unknown language and called herself Caraboo. A Portuguese sailor translated that she was a princess from the island of Javasu who had escaped from pirates. She fooled local dignitaries for ten weeks, until a boarding-house keeper recognised her from a picture in a newspaper."],
  ["Charles Joughin", "Charles Joughin was the chief baker aboard the Titanic. He claimed to have survived over two hours in the freezing water with almost no ill effects, after drinking alcohol before the ship went down.", "Charles Joughin, a Titanic baker"],
  ["Violet Jessop", "Violet Jessop was an ocean liner stewardess nicknamed Miss Unsinkable. She was aboard the Olympic when it collided with a warship in 1911. She then survived the sinking of the Titanic in 1912 and of the Britannic in 1916.", "Violet Jessop, stewardess"],
  ["Vesna Vulović", "In 1972 a Yugoslav airliner blew up over Czechoslovakia, apparently from a briefcase bomb. Flight attendant Vesna Vulović was the only survivor, falling 10,160 metres without a parachute, a record. She spent days in a coma and was temporarily paralysed.", "Vesna Vulović, flight attendant"],
  ["Rosie Ruiz", "Rosie Ruiz was declared the women's winner of the 1980 Boston Marathon. Eight days later her title was stripped after officials found she had not run the whole course. She is believed to have jumped onto the course about half a mile from the finish.", "Rosie Ruiz, marathon winner"],
  ["Roy Riegels", "In the 1929 Rose Bowl, Roy Riegels scooped up a fumble, got turned around, and ran 69 yards the wrong way. His team conceded a safety and lost 8 to 7. Distraught, he had to be talked into returning for the second half.", "Roy Riegels, college footballer"],
  ["Douglas Corrigan", "In 1938 the pilot Douglas Corrigan flew from New York to Ireland after filing a flight plan for California. He blamed cloud and a misread compass, though he had modified his plane to prepare it for an ocean crossing. He was nicknamed Wrong Way.", "Douglas Corrigan, pilot"],
  ["Thomas Blood", "In 1671 a self-styled colonel named Thomas Blood tried to steal the Crown Jewels, dressed as a parson, and flattened the crown with a mallet. He was caught, but King Charles II pardoned him and gave him Irish land worth 500 pounds a year.", "Thomas Blood, a colonel"],
  ["Zheng Yi Sao", "Zheng Yi Sao took over her husband's pirate confederation in 1807, a fleet of around 400 junks and tens of thousands of pirates. In 1810 she negotiated a surrender to the Qing authorities that let her keep 24 ships and avoid prosecution.", "Zheng Yi Sao, pirate leader"],
  ["Ferdinand Waldo Demara", "Ferdinand Demara impersonated a civil engineer, a sheriff's deputy, a lawyer, a monk and many others. In the Korean War he served as a ship's doctor aboard the destroyer HMCS Cayuga, using the name of a real surgeon, Joseph Cyr. The film The Great Impostor was loosely based on his life.", "Ferdinand Demara, naval surgeon"],

  // Animals with a story
  ["Stubbs (cat)", "Stubbs was the honorary mayor of Talkeetna, Alaska, from 1997 until his death in 2017. He drew 30 to 40 tourists a day. Each afternoon he drank water mixed with catnip from a wine glass at a nearby restaurant.", "Stubbs, honorary mayor"],
  ["Nils Olav", "A king penguin at Edinburgh Zoo is officially Major General Sir Nils Olav III, mascot of the Norwegian King's Guard. The Guard adopted a penguin in 1972, and the name and ranks have passed through three king penguins since.", "Nils Olav"],
  ["Clever Hans", "In the early 1900s a German horse named Clever Hans appeared to do arithmetic and other clever tasks at shows. In 1907 the psychologist Oskar Pfungst showed that the horse was reading involuntary cues from his trainer's body language."],

  // Hoaxes and tricks
  ["Sokal affair", "In 1996 the physicist Alan Sokal sent a nonsense article to the cultural studies journal Social Text. He wanted to see if it would print something that sounded good and flattered its editors' views. The journal published it in a special issue on the Science Wars."],
  ["Kensington Runestone", "In 1898 a Swedish immigrant farmer in Minnesota, Olof Ohman, reported digging up a stone covered in runes. Its inscription claims to record Scandinavian explorers in 1362. Scholars regard it as a nineteenth-century hoax."],
  ["Disumbrationism", "In 1924 a Los Angeles novelist, Paul Jordan-Smith, took revenge on critics who had snubbed his wife's realistic paintings. He had never painted, but he daubed a woman holding a banana and exhibited it as the work of a Russian named Pavel Jerdanowitch. The critics praised it."],
  ["Ern Malley hoax", "In 1943 two conservative Australian poets invented a dead poet named Ern Malley and wrote his sixteen poems in one day, deliberately making them bad. They mailed them to the editor Max Harris, pretending to be Malley's sister. Harris devoted a whole issue of his journal to Malley, hailing him as a genius.", "Ern Malley, a poet"],
  ["Bielefeld conspiracy", "In 1994 a joke on German Usenet claimed that the city of Bielefeld does not exist. It says a group called SIE, German for they, fakes the city to mislead the public. The city later used the joke in its marketing, and Chancellor Angela Merkel alluded to it in a speech."],
  ["Koreshan Unity", "Cyrus Teed, who took the name Koresh, founded a communal utopia that settled in Estero, Florida. His followers believed the Earth is hollow and that people live on its inside surface. Teed offered a device he invented, the Rectilineator, as evidence."],
  ["Timothy Dexter", "Rivals advised the barely literate Massachusetts merchant Timothy Dexter to ship bed warmers to the tropical West Indies. His captain sold them as molasses ladles and made a profit. Dexter later faked his own death, and about 3,000 people attended his mock wake.", "Timothy Dexter, self-styled lord"],
  ["Annie Edson Taylor", "On her 63rd birthday, 24 October 1901, the schoolteacher Annie Edson Taylor became the first person to survive going over Niagara Falls in a barrel. Two days earlier a domestic cat was sent over the falls in her barrel to test it. The cat survived.", "Annie Edson Taylor, schoolteacher"],
  ["Lasseter's Reef", "In 1929 Harold Lasseter announced that he had found a fabulously rich gold reef in central Australia. On an expedition to relocate it, his companions decided he was a charlatan and ended the search. He pressed on with a dingo shooter and camels and died of exhaustion in 1931.", "Lasseter's Reef, Australia"],
  ["Principality of Seborga", "In 1963 a former flower grower named Giorgio Carbone claimed that his Italian hill town had never legitimately joined Italy. He was elected prince as His Tremendousness Giorgio I, minted a currency called the luigino, and chose the Latin motto Sit in the shade. Many see it as a ruse to attract tourists."],
  ["Akhzivland", "In 1970 the Israeli government sent bulldozers to demolish the home of a sailor named Eli Avivi on the northern coast. In protest he founded the micronation of Akhzivland in 1971. Its constitution says the president is elected by his own vote, and visitors have included Sophia Loren and Paul Newman."],
  ["Liberland", "In 2015 the Czech politician Vít Jedlička claimed an uninhabited stretch of Danube floodplain as a new libertarian country. He argues that a border dispute between Croatia and Serbia leaves it unclaimed. It covers about 7 square kilometres, and he sells purported passports for 10,000 dollars."],
  ["Sergeant Stubby", "Sergeant Stubby was the unofficial mascot of an American infantry regiment in the First World War. He served 18 months, joined 17 battles, and saved his regiment from surprise mustard gas attacks. He received a gold medal and two purple hearts."],
  ["Jeannette expedition", "In 1879 the American ship Jeannette sailed north through the Bering Strait, hoping a warm current would open a route to the North Pole. She was trapped by ice, drifted for nearly two years, and was crushed and sunk north of Siberia. Her crew of 33 then set off across the ice, dragging boats."],
];

/** The shown title: the article title with a trailing "(...)" disambiguation removed, unless overridden. */
const stripBracket = (article: string): string => article.replace(/\s*\([^)]*\)\s*$/, '');

export const ARTICLES: readonly Article[] = ROWS.map(([article, briefing, title]) => ({
  article,
  title: title ?? stripBracket(article),
  briefing,
}));
