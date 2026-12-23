// Server-side game registry. Adding a game = one import + one entry here, and one line in registry.client.ts.
import type { GameRegistry } from '../core/game';
import putItBack from './put-it-back/logic';
import secondWitness from './second-witness/logic';
import comicStripClub from './comic-strip-club/logic';
import wikiWhat from './wiki-what/logic';
import forgery from './forgery/logic';
import crackedCookbook from './cracked-cookbook/logic';
import alphabetSoup from './alphabet-soup/logic';
import redHanded from './red-handed/logic';
import royalDecree from './royal-decree/logic';
import conspiracyBoard from './conspiracy-board/logic';
import courtOfCurses from './court-of-curses/logic';
import libraryLiars from './library-liars/logic';
import tapDuel from './_template/logic';

/** The lobby lists games by fewest players, then name (programme() in Lobby.tsx), not in this order. */
export const serverGames: GameRegistry = {
  [putItBack.manifest.id]: putItBack,
  [secondWitness.manifest.id]: secondWitness,
  [comicStripClub.manifest.id]: comicStripClub,
  [wikiWhat.manifest.id]: wikiWhat,
  [forgery.manifest.id]: forgery,
  [crackedCookbook.manifest.id]: crackedCookbook,
  [alphabetSoup.manifest.id]: alphabetSoup,
  [redHanded.manifest.id]: redHanded,
  [royalDecree.manifest.id]: royalDecree,
  [conspiracyBoard.manifest.id]: conspiracyBoard,
  [courtOfCurses.manifest.id]: courtOfCurses,
  [libraryLiars.manifest.id]: libraryLiars,
  [tapDuel.manifest.id]: tapDuel,
};
