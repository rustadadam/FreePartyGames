// Server-side game registry. Adding a game = one import + one entry here, and one line in registry.client.ts.
import type { GameRegistry } from '../core/game';
import tapDuel from './_template/logic';
import forgery from './forgery/logic';
import comicStripClub from './comic-strip-club/logic';
import wikiWhat from './wiki-what/logic';
import crackedCookbook from './cracked-cookbook/logic';
import secondWitness from './second-witness/logic';
import alphabetSoup from './alphabet-soup/logic';
import redHanded from './red-handed/logic';
import royalDecree from './royal-decree/logic';
import putItBack from './put-it-back/logic';
import conspiracyBoard from './conspiracy-board/logic';
import courtOfCurses from './court-of-curses/logic';
import libraryLiars from './library-liars/logic';

export const serverGames: GameRegistry = {
  [tapDuel.manifest.id]: tapDuel,
  [forgery.manifest.id]: forgery,
  [comicStripClub.manifest.id]: comicStripClub,
  [wikiWhat.manifest.id]: wikiWhat,
  [crackedCookbook.manifest.id]: crackedCookbook,
  [secondWitness.manifest.id]: secondWitness,
  [alphabetSoup.manifest.id]: alphabetSoup,
  [redHanded.manifest.id]: redHanded,
  [royalDecree.manifest.id]: royalDecree,
  [putItBack.manifest.id]: putItBack,
  [conspiracyBoard.manifest.id]: conspiracyBoard,
  [courtOfCurses.manifest.id]: courtOfCurses,
  [libraryLiars.manifest.id]: libraryLiars,
};
