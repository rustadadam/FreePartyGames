// Wiki-what question pack: strange-but-real facts, each tied to an English Wikipedia article.
//
// Every row is a fill-in-the-blank prompt (`___` marks the blank) whose answer cannot be guessed
// from the prompt: one to five words, specific, never a famous fact, never named in the prompt and
// never a two-way choice. Players write fibs having seen only the prompt, so a prompt must stand
// on its own.
//
// Row: [article, prompt, answer, [three house fibs], optional fun fact, optional alts].
//  - The three house fibs top an option list up to four when too few guests wrote one, so they
//    must be as believable as the answer (and false, even by a stretch of the facts).
//  - `alts` are other accepted spellings or phrasings of the answer. A fib that matches the answer
//    or an alt (see `normalize` in rules.ts) is refused when it is written.
//  - Facts are reworded from the previous pack's rows; nothing new is claimed.
//
// The articles of the previous pack's sections "Wars, feuds and history's odd moments", "Hoaxes,
// forgeries and tricks" and "2026-11-29 additions, round 2" belong to Library Liars and are not
// used here (tests/wiki-what.test.ts keeps that list). Pure data: no imports.

export interface Question {
  id: string;
  /** English Wikipedia article title the prompt is drawn from. */
  article: string;
  /** The prompt, with one `___` blank. */
  prompt: string;
  /** The true answer. */
  answer: string;
  /** Other accepted spellings of the answer. */
  alts: string[];
  /** Exactly three believable false answers. */
  fibs: string[];
  /** Optional one-line fun fact, shown after the reveal. */
  fact?: string;
}

type Row = [article: string, prompt: string, answer: string, fibs: [string, string, string], fact?: string, alts?: string[]];

const ROWS: Row[] = [
  // ---- Food and drink ----
  ['Hákarl', 'Iceland’s hákarl is fermented, dried meat from the ___ shark.', 'Greenland', ['basking', 'porbeagle', 'thresher'], 'The meat is poisonous fresh, so it is fermented and dried first.', ['Greenland shark']],
  ['Casu marzu', 'The Sardinian cheese casu marzu is eaten while it still holds live ___.', 'fly larvae', ['ant eggs', 'cheese mites', 'tiny beetles'], 'It is not legal to sell it in many places.', ['maggots', 'larvae', 'fly maggots', 'fly grubs']],
  ['Century egg', 'Chinese century eggs are preserved in a mix of clay, ash, salt and ___.', 'quicklime', ['rice wine', 'sawdust', 'tea leaves'], 'They are not actually a hundred years old: it takes weeks or months.', ['lime']],
  ['Hawaiian pizza', 'Hawaiian pizza was invented in the 1960s by a Greek-born restaurateur in ___.', 'Canada', ['Australia', 'Greece', 'the United States'], 'It was an experiment with tinned pineapple.'],
  ['Caesar salad', 'The Caesar salad was invented in the city of ___.', 'Tijuana', ['Havana', 'Chicago', 'San Diego'], 'It is named after restaurateur Caesar Cardini, not an emperor.'],
  ['Kopi luwak', 'Kopi luwak coffee beans are collected after they have passed through a ___.', 'palm civet', ['fruit bat', 'wild boar', 'mongoose'], undefined, ['civet', 'civet cat']],
  ['Edible bird’s nest', 'Edible bird’s nests used for soup are made mostly of hardened ___.', 'swiftlet saliva', ['woven grass', 'river clay', 'fish bones'], undefined, ['saliva', 'swiftlet spit', 'bird saliva', 'bird spit']],
  ['Fortune cookie', 'Fortune cookies are linked with Chinese restaurants in the US, but they most likely come from ___.', 'Japan', ['Korea', 'Mexico', 'the Philippines'], 'Bakers near Kyoto made a similar cracker in the 1800s.'],
  ['Popsicle', 'The Popsicle was invented by an 11-year-old who left a cup of ___ with a stirring stick in it outside on a cold night.', 'soda', ['lemonade', 'cream', 'tea'], 'Frank Epperson patented it 18 years later.', ['soda pop', 'pop', 'fizzy drink', 'soft drink']],
  ['Play-Doh', 'Before it was a children’s toy, Play-Doh was sold as a ___.', 'wallpaper cleaner', ['denture glue', 'window putty', 'boot polish'], 'Soot from coal fires left marks that it lifted off walls.', ['wall cleaner', 'wallpaper cleaning putty']],
  ['Bubble Wrap', 'Before it found its use in packaging, bubble wrap was tried out as greenhouse ___.', 'insulation', ['glass', 'netting', 'shading'], undefined, ['insulating', 'heat insulation', 'insulator', 'insulation material']],
  ['Listerine', 'Before it was sold as a mouthwash, Listerine was sold as a surgical antiseptic and as a ___.', 'floor cleaner', ['hair tonic', 'cough syrup', 'paint thinner'], undefined, ['cleaner', 'floor cleaning liquid']],
  ['Ketchup', 'In the 1830s, tomato ketchup was sold in the United States as a ___.', 'medicine', ['hair dye', 'rust remover', 'writing ink'], undefined, ['medicinal tonic', 'cure', 'remedy', 'patent medicine']],
  ['Sylvester Graham', 'Graham crackers are named after Sylvester Graham, a preacher who believed a plain ___ diet would calm people down.', 'vegetarian', ['all-bread', 'porridge-only', 'raw-food'], undefined, ['veggie', 'meatless', 'meat-free', 'no meat']],
  ['Sweetbread', 'Sweetbreads are not bread at all, but ___ from a calf or lamb.', 'glands', ['tongues', 'kidneys', 'tendons'], undefined, ['gland']],
  ['Kiviak', 'The Greenlandic dish kiviak is made by fermenting small seabirds called auks inside a ___.', 'sealskin', ['hollow log', 'ice cave', 'clay pot'], 'It ferments for months.', ['seal skin', 'seal', 'a seal', 'seal hide', 'seal carcass', 'seal’s skin']],
  ['Garum', 'Ancient Romans loved a sauce called garum, which was made from ___.', 'fermented fish', ['crushed roses', 'boiled olives', 'honey and mustard'], undefined, ['fish', 'rotten fish', 'rotting fish', 'fish guts', 'salted fish', 'fish sauce']],
  ['Surströmming', 'Tins of Sweden’s famously smelly fermented herring, surströmming, ___ as fermentation continues inside.', 'bulge', ['leak', 'rust', 'rattle'], undefined, ['swell', 'swell up', 'puff up', 'balloon', 'expand', 'bloat', 'inflate', 'bulge out']],
  ['Welsh rarebit', 'Welsh rabbit, also called Welsh rarebit, has no rabbit in it. It is cheese sauce poured over ___.', 'toast', ['noodles', 'mashed potato', 'leeks'], undefined, ['a slice of toast', 'slices of toast', 'buttered toast', 'toasted bread', 'bread']],
  ['Rocky Mountain oysters', 'Rocky Mountain oysters, served in the American West, are made from ___.', 'bull calf testicles', ['freshwater snails', 'trout eggs', 'mountain mushrooms'], 'They are usually breaded and deep-fried.', ['testicles', 'calf testicles', 'bull testicles', 'bull balls', 'calf balls']],
  ['Häagen-Dazs', 'The ice cream brand Häagen-Dazs, whose name was made up to sound Danish, was founded in ___.', 'the Bronx', ['Copenhagen', 'Minneapolis', 'Brooklyn'], undefined, ['Bronx', 'the Bronx, New York', 'Bronx, New York', 'Bronx New York']],
  ['Nokia', 'Nokia, the phone maker, started out in 1865 as ___.', 'a paper mill', ['a shipyard', 'a brewery', 'a fishing fleet'], undefined, ['paper mill', 'paper factory', 'paper']],

  // ---- Places and phenomena ----
  ['Kentucky meat shower', 'In 1876, chunks of ___ fell from the sky over Kentucky.', 'meat', ['fish', 'ash', 'frogs'], undefined, ['raw meat', 'flesh', 'beef']],
  ['Blood Falls', 'The water of Antarctica’s Blood Falls runs red because salty water rich in ___ meets the air.', 'iron', ['red algae', 'copper', 'manganese'], 'Scientists once guessed algae, but it is rust.', ['rust', 'iron oxide']],
  ['Giant’s Causeway', 'Irish legend says the giant ___ built the Giant’s Causeway to reach Scotland.', 'Fionn mac Cumhaill', ['Cú Chulainn', 'Balor', 'Oisín'], 'The real cause is cooling lava that cracked into columns.', ['Finn McCool', 'Finn MacCool', 'Fionn MacCumhaill', 'Finn mac Cumhaill', 'Fionn McCool', 'Finn']],
  ['Dancing House', 'Prague’s Dancing House is nicknamed after a famous dancing pair: ___.', 'Fred and Ginger', ['Gene and Debbie', 'Vernon and Irene', 'Romeo and Juliet'], undefined, ['Ginger and Fred', 'Fred Astaire and Ginger Rogers']],
  ['Bir Tawil', 'Bir Tawil, on the border of Egypt and Sudan, is claimed by ___.', 'neither country', ['both countries', 'only Sudan', 'a mining company'], 'Both countries prefer the other, bigger, disputed area nearby.', ['nobody', 'no one', 'neither', 'neither of them', 'no country']],
  ['Brinicle', 'A brinicle, a tube of ice that grows under sea ice, is nicknamed the “icicle of ___”.', 'death', ['doom', 'the deep', 'darkness']],
  ['Socotra', 'The island of Socotra, famous for its umbrella-shaped dragon blood trees, belongs to ___.', 'Yemen', ['Oman', 'Somalia', 'Eritrea'], 'The trees ooze a deep red resin.'],
  ['Darvaza gas crater', 'The burning “Door to Hell” gas crater lies in the country of ___.', 'Turkmenistan', ['Kazakhstan', 'Uzbekistan', 'Iran'], 'It has been burning for decades.'],
  ['Lake Hillier', 'Australia’s Lake Hillier stays ___ even when its water is scooped into a bottle.', 'pink', ['neon green', 'black', 'orange']],
  ['Sedlec Ossuary', 'The Sedlec Ossuary, a chapel decorated with human bones, is in the ___.', 'Czech Republic', ['Poland', 'Austria', 'Hungary'], undefined, ['Czechia', 'Czech Rep']],
  ['Göbekli Tepe', 'The enormous carved stone circles of Göbekli Tepe, older than Stonehenge by thousands of years, are in ___.', 'Turkey', ['Iraq', 'Syria', 'Egypt']],
  ['Catatumbo lightning', 'Catatumbo lightning storms strike almost nightly at the mouth of a river in ___.', 'Venezuela', ['Colombia', 'Brazil', 'Ecuador']],
  ['Woolly mammoth', 'Woolly mammoths were still alive on Wrangel Island while the ___ was being built.', 'Great Pyramid of Giza', ['Colosseum', 'Parthenon', 'Great Wall of China'], 'The last mammoths died out there about 4,000 years ago.', ['Great Pyramid', 'Giza pyramid', 'the pyramids', 'pyramids', 'Pyramid of Giza', 'the Great Pyramid', 'Pyramid of Khufu']],
  ['Oxford Electric Bell', 'The Oxford Electric Bell has rung almost continuously since 1840, powered by a pair of ___.', 'dry piles', ['steel springs', 'copper coils', 'quartz crystals'], 'The bell is still going, but it is kept behind glass because its tiny ring is too quiet to hear.', ['dry pile', 'dry cells', 'dry cell batteries']],
  ['Lake Peigneur', 'In 1980 an oil-drilling rig accidentally broke through the roof of a ___ beneath Lake Peigneur.', 'salt mine', ['lava tube', 'water pipeline', 'gas cavern'], 'The lake drained into the mine, while barges, a tugboat and the drilling rig were pulled into the sinkhole.', ['mine']],
  ['Novarupta', 'Alaska’s 1912 Novarupta eruption left behind a landscape called the Valley of ___.', 'Ten Thousand Smokes', ['a Thousand Fires', 'Seven Geysers', 'Burning Stones'], 'It was the largest volcanic eruption of the twentieth century.', ['10,000 Smokes', 'Ten Thousand Smoke']],
  ['Devil’s Kettle', 'Water seemed to vanish down Minnesota’s Devil’s Kettle waterfall, but hydrologists found it again ___.', 'in the river below', ['in Lake Superior', 'in an underground lake', 'inside the bedrock'], 'They compared water flow above and below the falls and found no mysterious loss.', ['back in the river', 'in the river below the falls', 'back in the river below', 'below the falls', 'downstream']],
  ['Surtsey', 'Visits to Iceland’s Surtsey island are tightly restricted so scientists can study natural ___.', 'colonization', ['erosion', 'volcanic cooling', 'wildlife migration'], 'The island rose from the sea during eruptions in the 1960s.', ['colonisation', 'colonization of new land', 'colonisation of new land', 'colonizing']],
  ['Lake Nyos', 'Before Lake Nyos released a deadly cloud in 1986, ___ had built up in its deep water.', 'carbon dioxide', ['methane', 'chlorine gas', 'hydrogen sulfide'], 'Engineers later used a pipe to vent gas from the lake bottom.', ['CO2']],
  ['Great Hedge of India', 'The Great Hedge of India, a thorny barrier, was built to help enforce a colonial tax on ___.', 'salt', ['tea', 'opium', 'cotton'], 'The thorn barrier was eventually abandoned in 1879.'],
  ['London Necropolis Railway', 'The London Necropolis Railway carried funeral parties to ___ Cemetery.', 'Brookwood', ['Highgate', 'Kensal Green', 'Abney Park'], 'The cemetery was roughly 25 miles from London.', ['Brookwood Cemetery']],
  ['Principality of Sealand', 'The self-declared micronation of Sealand is built on an old wartime ___.', 'sea fort', ['oil platform', 'lighthouse', 'cargo ship'], 'It stands in the North Sea off the coast of England.', ['fort', 'naval fort', 'military fort', 'wartime fort', 'anti-aircraft fort']],
  ['Palais idéal', 'The French postman Ferdinand Cheval built his Ideal Palace from stones he picked up on his ___.', 'mail rounds', ['seaside holidays', 'trips to market', 'Sunday walks'], 'It took him 33 years.', ['rounds', 'postal rounds', 'postal round', 'delivery rounds', 'delivery round', 'mail round', 'mail route', 'postal route', 'post rounds', 'daily rounds', 'route', 'deliveries']],
  ['Whittier, Alaska', 'Almost everyone in the town of Whittier, Alaska lives in ___.', 'one building', ['on boats', 'underground', 'a former prison'], 'The tower also holds the post office, a store and the police station.', ['a single building', 'one tower', 'a tower', 'a single tower', 'a building', 'one big building', 'one apartment building', 'an apartment building', 'a tower block', 'the same building', 'one block', 'one high-rise', 'a high-rise']],
  ['Monowi, Nebraska', 'Monowi, Nebraska had just one resident at the 2010 census, and that person ran the tavern and the ___.', 'library', ['post office', 'church', 'bank'], undefined, ['town library', 'the library']],
  ['Haskell Free Library and Opera House', 'The Haskell Free Library and Opera House is unusual because it sits across ___.', 'the US-Canada border', ['a frozen lake', 'a railway line', 'a geological fault'], 'A black line on the floor shows where the border runs.', ['the border', 'a border', 'the Canada-US border', 'the Canadian border', 'the US border', 'the border between the US and Canada', 'the border between Canada and the US', 'the US/Canada border', 'the Canada/US border', 'an international border', 'two countries', 'the border between two countries', 'the border of two countries']],
  ['Centralia, Pennsylvania', 'Almost everyone has moved out of Centralia, Pennsylvania, because a ___ fire has been burning beneath the town since 1962.', 'coal mine', ['gas pipeline', 'oil well', 'landfill'], 'The fire is still burning.', ['coal', 'coal seam', 'mine', 'a mine', 'underground coal', 'coal mine fire']],
  ['Derinkuyu', 'The underground city of Derinkuyu, with many levels carved into rock, was rediscovered in 1963 when someone knocked down a wall while renovating a ___.', 'home', ['barn', 'church', 'shop'], undefined, ['house', 'houses', 'family home', 'old house', 'residence']],
  ['Petrichor', 'The pleasant smell of rain on dry earth is called ___.', 'petrichor', ['ozonite', 'terraline', 'nimbusine'], 'The word was coined in 1964 by two Australian scientists.'],
  ['Fata Morgana (mirage)', 'The Fata Morgana mirage is named after a figure of legend, Morgan ___.', 'le Fay', ['la Belle', 'du Lac', 'le Noir'], undefined, ['Le Fay', 'Morgan le Fay']],
  ['Mary Celeste', 'When the ship Mary Celeste was found drifting in 1872, it was seaworthy, but nobody was aboard and its ___ was missing.', 'lifeboat', ['anchor', 'mainsail', 'captain’s log'], 'The crew was never found.', ['life boat', 'boat', 'a boat', 'dinghy', 'the lifeboat', 'small boat', 'rowing boat']],

  // ---- Animals ----
  ['Cassowary', 'The helmet-like crest on a cassowary’s head is called a ___.', 'casque', ['bonnet', 'cowl', 'visor'], 'It also has a dagger-like claw on each foot.'],
  ['Platypus', 'A male platypus has a venomous ___ on each hind leg.', 'spur', ['claw', 'barb', 'stinger'], 'The platypus belongs to a small group of egg-laying mammals called monotremes.', ['venomous spur']],
  ['Sloth', 'Roughly once a week, a sloth climbs down from its tree to ___.', 'go to the toilet', ['hunt for insects', 'drink from a stream', 'look for a mate'], undefined, ['poop', 'use the toilet', 'go to the bathroom', 'defecate', 'pee', 'poo', 'go to the loo', 'relieve itself']],
  ['Hoatzin', 'The South American hoatzin is nicknamed the “stinkbird” because it smells like ___.', 'manure', ['rotten eggs', 'wet dog', 'burnt rubber'], 'Its chicks have little claws on their wings.', ['dung', 'cow manure', 'cow dung', 'poop']],
  ['Nils Olav', 'A king penguin named Nils Olav, who lives at Edinburgh Zoo, was knighted by the King’s Guard of ___.', 'Norway', ['Denmark', 'Sweden', 'Iceland']],
  ['Cymothoa exigua', 'The parasite Cymothoa exigua replaces a fish’s ___.', 'tongue', ['eyeball', 'swim bladder', 'gills']],
  ['Mimic octopus', 'The mimic octopus can imitate a venomous ___.', 'lionfish', ['pufferfish', 'stonefish', 'pistol shrimp'], undefined, ['a lionfish']],
  ['Wood frog', 'An Alaskan wood frog survives freezing winters because a burst of ___ protects its cells.', 'glucose', ['fat', 'salt', 'alcohol'], 'Some remain frozen for months before thawing in spring.', ['sugar', 'blood sugar']],
  ['Scarabaeus satyrus', 'A ball-rolling dung beetle keeps a straight course at night by looking at the ___.', 'Milky Way', ['North Star', 'Southern Cross', 'planet Venus'], 'It is one of the few animals known to orient by starlight.', ['Milky Way galaxy', 'the galaxy']],
  ['Ophiocordyceps unilateralis', 'The “zombie-ant fungus” makes infected ants clamp their jaws onto a ___.', 'plant leaf', ['rock', 'feather', 'pebble'], undefined, ['leaf', 'stem', 'plant stem', 'a leaf or stem', 'plant leaf or stem']],
  ['Fainting goat', 'When a “fainting goat” is startled it does not truly faint. Instead, its muscles ___.', 'stiffen and lock', ['go limp', 'twitch wildly', 'tremble violently'], undefined, ['stiffen', 'lock up', 'lock', 'freeze up', 'stiffen and freeze', 'lock and stiffen']],
  ['Lord Byron', 'Because Cambridge banned dogs, the poet Lord Byron kept a pet ___ instead.', 'bear', ['monkey', 'fox', 'falcon']],
  ['Pistol shrimp', 'A pistol shrimp snaps its claw to make a ___ that collapses with a flash of light.', 'bubble', ['vacuum', 'plasma ball', 'foam cloud'], 'The pop is among the loudest sounds in the sea.', ['cavitation bubble', 'air bubble']],
  ['Mantis shrimp', 'When a mantis shrimp strikes, ___ bubbles form and collapse in the water around it.', 'cavitation', ['plasma', 'steam', 'vacuum'], 'The collapsing bubbles add a second burst of force.', ['cavitation bubbles']],
  ['Leafy sea dragon', 'A male leafy sea dragon carries fertilized eggs on a patch on the underside of his ___.', 'tail', ['belly', 'snout', 'fins'], 'Unlike seahorses, sea dragons do not have a brood pouch.'],
  ['Lyrebird', 'The lyrebird can imitate camera shutters and ___.', 'chainsaws', ['church bells', 'trumpets', 'ship horns'], undefined, ['a chainsaw', 'chainsaw', 'chain saws']],
  ['Hagfish', 'A hagfish grabbed by a predator can release enough slime to fill a ___ in minutes.', 'bucket', ['bathtub', 'wine barrel', 'teacup']],
  ['Alligator snapping turtle', 'An alligator snapping turtle uses a ___ on its tongue as a fishing lure.', 'wormlike appendage', ['glowing patch', 'vibrating flap', 'bubble stream'], 'It can wait almost motionless with its mouth open.', ['worm', 'a worm', 'worm-like appendage', 'wormlike lure', 'worm-like lure', 'pink worm', 'fake worm']],
  ['Great frigatebird', 'A great frigatebird can sleep while it flies, using only one ___ at a time.', 'brain hemisphere', ['wing', 'eye', 'lung'], 'Scientists have recorded them sleeping for brief periods in flight.', ['hemisphere', 'half of its brain', 'half its brain', 'half a brain', 'brain half', 'half of the brain']],
  ['Elysia chlorotica', 'The sea slug Elysia chlorotica keeps making use of sunlight because it holds on to the ___ of the algae it eats.', 'chloroplasts', ['seeds', 'genes', 'spores'], 'The stolen chloroplasts can keep photosynthesizing inside the slug.'],
  ['Fusarium xyrophilum', 'The fungus Fusarium xyrophilum attracts insects to spread its spores by making fake ___.', 'flowers', ['fruit', 'berries', 'honeycombs'], 'The fungus can sterilize the host plant’s real flowers.'],
  ['Amorphophallus titanum', 'The titan arum reeks of rotting flesh to attract ___-feeding pollinators.', 'carrion', ['nectar', 'blood', 'dung'], 'The flowering structure can also generate heat.', ['carrion feeding', 'meat', 'flesh', 'dead animal', 'dead meat']],
  ['Dracula ant', 'A Dracula ant strikes with jaws that snap shut like a ___.', 'spring', ['mousetrap', 'whip', 'catapult'], 'The strike helps it hunt centipedes.', ['coiled spring']],
  ['California sea lion', 'An older California sea lion’s teeth can look black because of a protective coating of ___.', 'bacteria', ['algae', 'squid ink', 'iron oxide'], 'The dark color is not necessarily a sign of tooth decay.', ['bacterial coating']],
  ['Goblin shark', 'A goblin shark’s skin can look ___ because it is translucent.', 'pink', ['yellow', 'bluish', 'silver']],
  ['Mike the Headless Chicken', 'After his head was cut off in 1945, Mike, a Colorado chicken, kept on living and was fed through his neck with an ___.', 'eyedropper', ['funnel', 'turkey baster', 'rubber tube'], 'He lived for about 18 months.', ['eye dropper', 'eye-dropper', 'dropper', 'a dropper']],
  ['Zond 5', 'In 1968 the first animals to fly around the Moon and come back alive were ___.', 'tortoises', ['mice', 'fruit flies', 'rabbits'], 'They came back hungry and a little lighter, but alive.', ['turtles']],
  ['Tamworth Two', 'The Tamworth Two made the news in 1998 by escaping from a slaughterhouse in England. They were a pair of ___.', 'pigs', ['cows', 'goats', 'sheep'], 'They swam a river and hid in a garden for a week.'],
  ['Stephens Island wren', 'The tiny Stephens Island wren of New Zealand was wiped out soon after people arrived, mostly by ___.', 'cats', ['rats', 'egg collectors', 'a forest fire'], 'It was one of the very few songbirds that could not fly.', ['house cats', 'feral cats', 'a lighthouse keeper’s cat', 'lighthouse cats']],
  ['Okunoshima', 'Before the small Japanese island of Okunoshima became overrun with ___, it hid a secret poison gas factory.', 'rabbits', ['cats', 'deer', 'macaques'], undefined, ['bunnies']],
  ['Ilha da Queimada Grande', 'Brazil’s Ilha da Queimada Grande is closed to the public, and it is the only home of the golden ___ viper.', 'lancehead', ['arrowhead', 'bushmaster', 'rattlehead'], undefined, ['golden lancehead', 'lance head']],
  ['Starfish', 'A starfish eats a mussel by pushing its ___ out of its body.', 'stomach', ['tongue', 'arms', 'teeth'], 'The stomach slips into the shell and digests the mussel there.'],
  ['Koala', 'Koalas have ___ that are almost impossible to tell apart from a human’s.', 'fingerprints', ['teeth', 'earlobes', 'knuckles']],
  ['Cockroach', 'A cockroach can live for about a week without its head, and then it dies of ___.', 'thirst', ['hunger', 'cold', 'shock'], 'It breathes through holes in its body, so its head is not needed for air.', ['dehydration', 'lack of water', 'no water', 'being thirsty', 'dehydrated']],
  ['Pangolin', 'A pangolin’s scales are made of the same material as human ___.', 'fingernails', ['teeth', 'bones', 'tendons'], undefined, ['nails', 'toenails', 'keratin']],
  ['Sea cucumber', 'When threatened, some sea cucumbers push their ___ out of their bodies, and then grow them back.', 'internal organs', ['ink', 'poisonous spines', 'stinging tentacles'], 'Some push them out through their rear end.', ['organs', 'guts', 'insides', 'innards', 'intestines', 'entrails', 'their organs', 'their guts', 'internal organ', 'sticky organs']],
  ['Hippopotamus', 'A hippo oozes a red-orange fluid, nicknamed “blood sweat”, that works like ___.', 'sunscreen', ['glue', 'perfume', 'camouflage paint'], 'It is not actually blood.', ['sun cream', 'suncream', 'sunblock', 'sun block', 'sun lotion', 'sun protection', 'sun screen']],
  ['Aye-aye', 'An aye-aye uses its extra-long middle finger to scoop food out of ___.', 'coconuts', ['snail shells', 'crab shells', 'seed pods'], 'It also taps wood with that finger to find insect grubs and pull them out.', ['coconut', 'a coconut', 'coconut shells', 'coconut shell', 'coconut husks']],
  ['Turritopsis dohrnii', 'When stressed, the “immortal jellyfish” can ___.', 'revert to an earlier stage', ['split into two adults', 'grow a second bell', 'turn invisible'], undefined, ['revert to an earlier life stage', 'return to an earlier life stage', 'go back to an earlier life stage', 'go back to an earlier stage', 'return to an earlier stage', 'grow younger', 'get younger', 'turn back into a baby', 'become a baby again', 'age backwards', 'become young again', 'turn back into a polyp', 'revert to a polyp', 'reverse its aging', 'reverse aging']],
  ['Shoebill', 'The shoebill, a huge swamp bird with a clog-shaped beak, has the scientific name Balaeniceps, which points to a ___.', 'whale', ['walrus', 'shark', 'seal'], undefined, ['a whale']],
  ['Okapi', 'The okapi, with its striped legs, is the closest living relative of the ___.', 'giraffe', ['zebra', 'horse', 'tapir'], undefined, ['a giraffe']],
  ['Félicette', 'In 1963, France sent a ___ into space and brought it back alive.', 'cat', ['rabbit', 'monkey', 'guinea pig'], 'The flight lasted about 15 minutes.', ['a cat', 'kitten']],
  ['Narwhal', 'A narwhal’s long spiral “tusk” is really a ___.', 'tooth', ['horn', 'fused whisker', 'bone spike'], 'Medieval merchants sold them as unicorn horns.', ['a tooth', 'giant tooth', 'long tooth']],
  ['Wombat', 'Wombat droppings are shaped like ___.', 'cubes', ['spheres', 'triangles', 'spirals'], 'The cubes do not roll away when stacked as markers.', ['cube', 'little cubes', 'dice', 'squares']],
  ['Unsinkable Sam', 'A WWII ship’s cat nicknamed Unsinkable Sam reportedly survived three sinkings, among them the German battleship ___.', 'Bismarck', ['Tirpitz', 'Scharnhorst', 'Graf Spee'], undefined, ['the Bismarck']],
  ['Paul the Octopus', 'During the 2010 football World Cup, Paul the Octopus “predicted” matches by choosing between two boxes of food, each marked with a team’s ___.', 'flag', ['shirt', 'anthem', 'mascot'], undefined, ['national flag', 'country flag', 'team flag']],

  // ---- Plants ----
  ['Pando (tree)', 'Pando, a candidate for the heaviest organism on Earth, is a colony of ___ trees sharing one root system.', 'aspen', ['birch', 'willow', 'maple'], 'It stands in Utah.', ['quaking aspen']],
  ['Welwitschia', 'A Welwitschia, a desert plant of the Namib, grows only two leaves in its whole life, and they keep growing and ___.', 'fray into ribbons', ['curl into spirals', 'harden into bark', 'shrink back'], undefined, ['fray', 'fray into strips', 'fray into shreds', 'split into ribbons', 'split into strips', 'shred into ribbons', 'shred', 'split', 'tear into ribbons']],
  ['Armillaria ostoyae', 'The “Humongous Fungus” in Oregon is one connected individual of a ___ fungus.', 'honey', ['bracket', 'puffball', 'oyster'], 'Its underground network covers about 2,385 acres in Malheur National Forest.', ['honey fungus', 'a honey fungus']],

  // ---- Language, words and wordplay ----
  ['Quipu', 'The Inca kept records with knotted cords called ___.', 'quipu', ['quilca', 'tocapu', 'chasqui'], undefined, ['khipu', 'quipus']],
  ['Dord', 'In a 1934 dictionary, the made-up word “dord” was listed as meaning ___.', 'density', ['a fool', 'a ship’s rope', 'a type of oat'], 'It came from a card that read “D or d”, short for density.'],
  ['Ghoti', 'The joke spelling “ghoti” is meant to be read as the word “___”.', 'fish', ['ghost', 'goat', 'photo'], 'It uses gh from “enough”, o from “women” and ti from “nation”.'],
  ['ʻOumuamua', 'The interstellar visitor ʻOumuamua has a Hawaiian name that roughly means “a ___ from afar”.', 'scout', ['stranger', 'whisper', 'gift'], undefined, ['messenger', 'scout or messenger', 'messenger or scout', 'a messenger']],
  ['Googol', 'The word “googol”, for a 1 followed by 100 zeros, was suggested by a ___.', 'child', ['poet', 'professor', 'sailor'], undefined, ['kid', 'young child', 'little boy', 'young boy', 'boy', 'girl', 'little girl', 'toddler']],
  ['Kryptos', 'The sculpture Kryptos, whose coded message is still partly unsolved, stands on the grounds of ___.', 'the CIA', ['NASA', 'the Smithsonian', 'the Library of Congress'], undefined, ['Central Intelligence Agency', 'the Central Intelligence Agency', 'CIA headquarters', 'the CIA headquarters']],
  ['Ice-cream headache', 'Brain freeze has a very long medical name: “___”.', 'sphenopalatine ganglioneuralgia', ['trigeminal frostitis', 'glacial cephalgia', 'cryocephalic neuralgia']],
  ['Swatch Internet Time', 'Swatch Internet Time splits the day into 1,000 ___.', 'beats', ['ticks', 'clicks', 'pulses']],
  ['Charles Boycott', 'The word “boycott” comes from Charles Boycott, a ___ whom his neighbours in Ireland shunned in 1880.', 'land agent', ['parish priest', 'tax collector', 'shopkeeper'], undefined, ['landlord’s agent', 'estate agent', 'agent']],
  ['John Montagu, 4th Earl of Sandwich', 'The sandwich is named after an earl who supposedly wanted to eat without leaving his ___.', 'card table', ['saddle', 'writing desk', 'ship’s deck'], undefined, ['card game', 'card games', 'gaming table', 'cards', 'game of cards']],

  // ---- Science, maths and thought experiments ----
  ['Streisand effect', 'The Streisand effect takes its name from Streisand’s 2003 attempt to suppress a photograph of her ___.', 'house', ['tour bus', 'Oscar', 'dog'], undefined, ['home', 'mansion']],
  ['Bloop', 'The ultra-loud 1997 underwater sound called the Bloop was most likely made by ___.', 'cracking ice', ['a giant squid', 'an undersea volcano', 'a submarine'], undefined, ['ice', 'an icequake', 'icequake', 'breaking ice', 'ice cracking', 'icebergs', 'glaciers']],
  ['UVB-76', 'The Russian radio station UVB-76 is known for mostly broadcasting a repetitive ___.', 'buzzing tone', ['church bell', 'ticking clock', 'folk song'], undefined, ['buzz', 'buzzer', 'buzzing', 'buzzing sound', 'a buzz', 'tone', 'buzzing noise']],
  ['Arecibo message', 'The 1974 Arecibo message was beamed toward a star cluster in the constellation ___.', 'Hercules', ['Orion', 'Lyra', 'Cygnus'], 'It will take about 25,000 years to arrive.'],
  ['Lycurgus Cup', 'The Roman Lycurgus Cup changes colour in different light because it holds tiny particles of gold and ___.', 'silver', ['copper', 'tin', 'lead']],
  ['Diogenes', 'To mock Plato’s definition of a man as a “featherless biped”, Diogenes presented a plucked ___.', 'chicken', ['goose', 'turkey', 'peacock'], undefined, ['rooster', 'cockerel', 'cock', 'hen', 'fowl']],
  ['Tycho Brahe', 'The astronomer Tycho Brahe lost part of his nose in a duel over ___.', 'a mathematical formula', ['a horse race', 'a card game', 'an inheritance'], 'He reportedly wore a metal replacement nose and kept a pet elk.', ['a maths formula', 'a math formula', 'a formula', 'mathematics', 'maths', 'math', 'an equation', 'a mathematical equation']],
  ['Wow! signal', 'On a printout of a strong 1977 radio signal, astronomer Jerry Ehman circled it and scribbled ___.', '“Wow!”', ['“Again!”', '“Hello?”', '“Aliens”'], 'The signal lasted 72 seconds and was never heard again.', ['Wow']],
  ['Mauveine', 'William Perkin accidentally discovered the dye mauveine while trying to make ___.', 'quinine', ['laudanum', 'camphor', 'ether'], 'The discovery helped launch the synthetic dye industry.'],
  ['Lunar soil', 'Apollo astronauts said Moon dust smelled like ___.', 'spent gunpowder', ['burnt toast', 'wet cement', 'old pennies'], undefined, ['gunpowder', 'burnt gunpowder', 'gun powder', 'spent gun powder', 'used gunpowder']],
  ['Apollo 14', 'In 1971 astronaut Alan Shepard hit golf shots on the Moon with a club head he had smuggled aboard in a ___.', 'sock', ['glove', 'lunch box', 'boot'], undefined, ['a sock', 'his sock']],
  ['John Aaron', 'During the Apollo 12 launch emergency, flight controller John Aaron told the crew to switch to ___.', 'SCE auxiliary', ['backup guidance', 'abort mode', 'manual override'], 'The uncommon switch setting restored useful system readings.', ['SCE to aux', 'SCE aux', 'SCE to auxiliary']],
  ['Lascaux Cave', 'Four teenagers found the Lascaux Cave paintings when their ___ investigated a hole.', 'dog', ['goat', 'ferret', 'donkey'], 'The cave contains thousands of prehistoric images.'],
  ['Robert Plot', 'In 1677 Robert Plot suggested that a large fossil bone belonged to a ___.', 'giant', ['sea serpent', 'dragon', 'whale'], 'It is now recognized as a dinosaur bone.', ['a giant', 'human giant', 'giant human']],
  ['Indiana Pi Bill', 'In 1897 the Indiana state legislature nearly passed a bill that would have rewritten the value of ___.', 'pi', ['the mile', 'the pound', 'gravity'], 'A visiting maths professor talked the senate out of it.', ['π']],
  ['Boaty McBoatface', 'After a public vote in 2016, the name Boaty McBoatface went not to a research ship but to a small robot ___.', 'submarine', ['buoy', 'sled', 'balloon'], 'The ship itself became the RRS Sir David Attenborough.', ['sub']],
  ['Smoot', 'The Harvard Bridge in Boston is measured in smoots, a unit based on the height of a ___.', 'student', ['professor', 'rower', 'sailor'], 'In 1958 Oliver Smoot was laid end to end across it: 364.4 smoots, plus an ear.', ['college student', 'university student', 'undergraduate']],
  ['Frank Hayes (jockey)', 'In 1923 jockey Frank Hayes won a race at Belmont Park, even though he was ___ by the finish.', 'dead', ['asleep', 'blindfolded', 'barefoot'], 'He had a heart attack mid-race and his horse carried him over the line.', ['deceased', 'already dead']],
  ['Mary Toft', 'In 1726, Mary Toft convinced several English doctors that she had given birth to ___.', 'rabbits', ['kittens', 'eels', 'frogs'], 'Even the king’s surgeon was taken in for a while.', ['bunnies']],
  ['Ben Franklin effect', 'To win over a rival, Benjamin Franklin asked to borrow a rare ___ from him.', 'book', ['coin', 'sword', 'telescope']],
  ['Software bug', 'In 1947 a real ___ was taped into a computer logbook next to the words “first actual case of bug being found”.', 'moth', ['beetle', 'fly', 'spider'], undefined, ['a moth', 'moths']],
  ['Slinky', 'The Slinky was invented by a naval engineer working on springs to steady ship instruments. He knocked one off a shelf and watched it ___.', 'walk', ['bounce', 'roll away', 'dance'], undefined, ['walk down', 'walk away', 'walk across', 'walk along', 'walking']],
  ['Banana equivalent dose', 'The “banana equivalent dose” is a playful unit for measuring ___.', 'radiation', ['ripeness', 'calories', 'slipperiness'], 'Bananas contain a little radioactive potassium.', ['radioactivity', 'radiation dose', 'radiation exposure', 'radioactive dose']],
  ['Venus de Milo', 'The Venus de Milo statue was found on the Greek island of Milos by a ___.', 'farmer', ['fisherman', 'priest', 'soldier'], 'Nobody is sure what its missing arms once held.', ['a farmer', 'peasant', 'farm worker', 'farmhand']],

  // ---- Culture, music, art ----
  ['Fountain (Duchamp)', 'Marcel Duchamp’s “Fountain” was a signed urinal. He signed it “R. ___”.', 'Mutt', ['Mudge', 'Moss', 'Muller'], undefined, ['R. Mutt', 'R Mutt']],
  ['Comedian (artwork)', 'Maurizio Cattelan’s artwork “Comedian” was a banana attached to a wall with ___.', 'duct tape', ['super glue', 'nails', 'a paper clip'], undefined, ['gaffer tape', 'tape', 'a strip of tape', 'sticky tape']],
  ['Dogs Playing Poker', 'The Dogs Playing Poker paintings were created to help advertise ___.', 'cigars', ['dog food', 'casinos', 'whiskey'], undefined, ['cigar']],
  ['Girl with Balloon', 'Just after it sold at auction in 2018, Banksy’s “Girl with Balloon” was partly ___.', 'shredded', ['set on fire', 'stolen', 'painted over'], undefined, ['cut up', 'sliced up', 'torn up', 'cut into strips', 'shredded up']],

  // ---- Sport and festivals ----
  ['Wife-carrying', 'In traditional wife-carrying races, the prize is the wife’s weight in ___.', 'beer', ['honey', 'flour', 'potatoes'], 'Wife-carrying races began in Finland.'],
  ['La Tomatina', 'La Tomatina, a giant street food fight, is held in the Spanish town of ___.', 'Buñol', ['Pamplona', 'Seville', 'Toledo']],
  ['Up Helly Aa', 'Shetland’s Up Helly Aa fire festival ends with the burning of a ___.', 'Viking longship', ['giant straw goat', 'wooden castle', 'stack of old boats'], undefined, ['longship', 'Viking ship', 'galley', 'a Viking ship', 'long ship']],
  ['Swan upping', 'In England, every unmarked mute swan on open water traditionally belongs to ___.', 'the monarch', ['the Church of England', 'the Royal Navy', 'whoever feeds them'], 'The swans on the Thames are counted every summer in a ceremony called swan upping.', ['monarch', 'the King', 'the Queen', 'the Crown', 'the King or Queen', 'the sovereign', 'the royal family', 'the monarchy', 'King Charles']],
  ['Krampus', 'In Alpine folklore, the horned Krampus accompanies ___ at Christmastime.', 'Saint Nicholas', ['Odin', 'Mother Holle', 'Baba Yaga'], undefined, ['St Nicholas', 'Santa', 'Santa Claus', 'Saint Nick', 'St Nick', 'Father Christmas']],
  ['Mari Lwyd', 'The Welsh winter tradition of the Mari Lwyd centres on a ___ carried on a pole.', 'horse skull', ['stuffed owl', 'ram’s head', 'carved turnip'], 'Visitors and householders trade rhymes in a verse battle.', ['skull', 'horses skull', 'a horse skull', 'horse’s skull']],
  ['Buzkashi', 'In the Central Asian sport of buzkashi, riders fight over a ___.', 'goat carcass', ['leather ball', 'silver cup', 'stuffed fox'], undefined, ['goat', 'dead goat', 'goat body', 'carcass']],
  ['Sepak takraw', 'Sepak takraw is a volleyball-like game played with a ball woven from ___.', 'rattan', ['bamboo', 'palm leaf', 'coconut husk']],
  ['Shin-kicking', 'At England’s Cotswold Olimpicks, shin-kicking contestants stuff ___ down their trousers for padding.', 'straw', ['newspaper', 'cotton wool', 'towels'], undefined, ['hay']],
  ['Gurning', 'In a gurning contest, people compete to pull the ugliest face while framed in a horse ___.', 'collar', ['bridle', 'blanket', 'saddle']],
  ['Hornussen', 'In the Swiss sport of Hornussen, fielders stop a flying puck with big wooden ___.', 'boards', ['nets', 'umbrellas', 'shields'], undefined, ['board', 'wooden boards']],
  ['Shanay-Timpishka', 'The Shanay-Timpishka river in the Peruvian Amazon is famous for being ___.', 'hot enough to scald', ['bright pink', 'fizzy like soda', 'flowing uphill'], 'Small animals that fall in can be cooked.', ['hot', 'boiling', 'scalding', 'boiling hot', 'scalding hot', 'very hot', 'extremely hot', 'steaming', 'hot enough to boil', 'hot enough to cook']],

  // ---- Calendars ----
  ['February 30', 'In 1712 the country of ___ actually had a February 30.', 'Sweden', ['Russia', 'Norway', 'Portugal'], 'It was added to fix an earlier calendar mistake.'],
  ['Paris syndrome', 'People with Paris syndrome, most often tourists from Japan, feel crushing ___ when they finally see the city.', 'disappointment', ['homesickness', 'envy', 'embarrassment'], undefined, ['disappointed']],
];

export const QUESTIONS: readonly Question[] = ROWS.map(([article, prompt, answer, fibs, fact, alts], i) => {
  const q: Question = { id: `ww-${String(i + 1).padStart(3, '0')}`, article, prompt, answer, alts: alts ?? [], fibs: [...fibs] };
  if (fact) q.fact = fact;
  return q;
});
