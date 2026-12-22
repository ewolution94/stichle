// The game over HTTP, on Folio's shared room API (vendor/ewo/server/room-api.mjs): the routes, body
// limits, errors and the event stream are there; here is what's Stichle's.
//
// The actions a page posts to /api/rooms/:code/<action>, with its token in `x-stichle-token`:
// settings, sit, move, shuffle, start, trump, bid, play, next, stop, rematch, bot, avatar, kick, leave.
//
// The stream's one event: `view` (the room as this page may see it, on every change). No emoji
// reactions: the user took them out of Stichle (2026-10-13).

import { GameError, BIDDINGS, CLOCKS, DEFAULT_SETTINGS, LENGTHS, LIMITS, MOVE_SECONDS, TEMPOS } from './game.mjs';
import { createRoomApi } from '../vendor/ewo/server/room-api.mjs';

/**
 * @param {{ games: ReturnType<typeof import('./game.mjs').createGames> }} options
 */
export function createApi({ games }) {
  return createRoomApi({
    games,
    token: 'x-stichle-token',
    errors: [GameError],
    config: () => ({
      clocks: CLOCKS,
      moveSeconds: MOVE_SECONDS,
      biddings: BIDDINGS,
      lengths: LENGTHS,
      tempos: TEMPOS,
      seats: { min: LIMITS.minSeats, max: LIMITS.seats },
      defaults: DEFAULT_SETTINGS,
    }),
  });
}
