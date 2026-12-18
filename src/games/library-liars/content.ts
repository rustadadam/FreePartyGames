// Library Liars article pack: strange-but-real topics, each tied to an English Wikipedia article.
//
// Every briefing is 2-3 short sentences in original wording and uses only the facts of its source
// row in the original Wiki-what pack (question, correct answer, fun fact), so it is exactly as
// accurate as that pack. A Scholar reads it in about 20 seconds and then talks about the topic.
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
];

/** The shown title: the article title with a trailing "(...)" disambiguation removed, unless overridden. */
const stripBracket = (article: string): string => article.replace(/\s*\([^)]*\)\s*$/, '');

export const ARTICLES: readonly Article[] = ROWS.map(([article, briefing, title]) => ({
  article,
  title: title ?? stripBracket(article),
  briefing,
}));
