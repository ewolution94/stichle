// What Folio's browser-test runner needs to know about Stichle (folio/e2e/README.md). From development/:
//   node folio/e2e/run.mjs stichle            [--grep words] [--browser webkit]
// Local only, never in CI. The rules and the bots are tested in tests/*.mjs, a whole game with
// pictures of every phase in tools/qa.mjs; here is what only shows in a browser.
import assert from 'node:assert/strict';

const json = { 'content-type': 'application/json' };
const api = async (base, path, body, token) => {
  const r = await fetch(`${base}/api/rooms${path}`, { method: 'POST', headers: { ...json, ...(token ? { 'x-stichle-token': token } : {}) }, body: JSON.stringify(body ?? {}) });
  const answer = r.status === 204 ? null : await r.json();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${answer?.error}`);
  return answer;
};

/** A table made on the server: `people` humans and `bots` bots, started if asked. */
async function table(base, { people = ['Anna'], bots = 0, start = false, settings } = {}) {
  const host = await api(base, '', { name: people[0], avatar: [1, 2, 3] });
  const seats = [host];
  const act = (action, body, seat = host) => api(base, `/${host.code}/${action}`, body, seat.token);
  for (const name of people.slice(1)) seats.push(await api(base, `/${host.code}/join`, { name, avatar: [4, 5, 6] }));
  for (let i = 0; i < bots; i++) await act('bot', { add: true });
  if (settings) await act('settings', settings);
  if (start) await act('start');
  return { code: host.code, seats, act };
}
/** Everyone's own view, kept open: a seat without a page would be played by the bot after 12 s. */
async function sit(base, tb) {
  const views = [];
  await Promise.all(
    tb.seats.map(async (seat, i) => {
      const r = await fetch(`${base}/api/rooms/${tb.code}/events?p=${encodeURIComponent(seat.player)}`);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      const read = async () => {
        const { done, value } = await reader.read();
        if (done) return false;
        text += value;
        for (let end; (end = text.indexOf('\n\n')) >= 0; text = text.slice(end + 2)) {
          const data = /^event: view\ndata: (.*)$/m.exec(text.slice(0, end));
          if (data) views[i] = JSON.parse(data[1]);
        }
        return true;
      };
      while (!views[i]) await read();
      void (async () => { while (await read()); })().catch(() => {});
    }),
  );
  return views;
}
/** Plays everyone's moves over the API until `stop(view, seat in turn)`. */
async function playUntil(tb, views, stop) {
  for (const until = Date.now() + 25_000; Date.now() < until; await new Promise((r) => setTimeout(r, 25))) {
    const g = views[0].game;
    const i = tb.seats.findIndex((_, k) => views[k].me === g.seats[g.turn]);
    if (views.some((v) => v.version !== views[0].version)) continue;
    if (stop(views[0], i)) return;
    const move =
      g.phase === 'scored' ? null
      : g.stage === 'trump' ? ['trump', { suit: 'water' }]
      : g.stage === 'bid' ? ['bid', { n: Math.min(1, g.round) }]
      : g.stage === 'play' && views[i].game.legal.length ? ['play', { card: views[i].game.legal[0] }] : undefined;
    if (move === undefined) continue;
    if (move) await tb.act(...move, tb.seats[i]).catch(() => {});
    else for (const s of tb.seats) await tb.act('next', {}, s).catch(() => {});
  }
  throw new Error('the table for the pages did not get there');
}
/** What a page keeps to come back to its chair. */
const chair = (seat) => ({ [`stichle:seat:${seat.code}`]: JSON.stringify({ player: seat.player, token: seat.token, at: Date.now() }) });
const record = (more = {}) => ({
  v: 1, games: 12, wins: 4, rounds: 90, met: 41, streak: 1, bestStreak: 6,
  earned: { firstWin: 1_760_000_000_000, tenGames: 1_760_000_100_000, streak5: 1_760_000_200_000 },
  counted: [], look: { back: 'bordeaux', table: 'millefleurs', edge: 'plain' }, ...more,
});
/** A table where the first card of round 1 is out for everyone and it's Anna's (the first seat's) turn. */
async function myMove(t) {
  const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
  const views = await sit(t.base, tb);
  await playUntil(tb, views, (v, i) => v.game.stage === 'play' && i === 0);
  return { tb, views };
}
const kept = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
/** A page of someone with a seat, at its table. */
async function at(t, tb, i = 0, options = {}) {
  const page = await t.page({ storage: chair(tb.seats[i]), ...options });
  await page.goto(`${options.base ?? t.base}/${tb.code}`);
  return page;
}
const settings = (page) => page.locator('ewo-settings-button button').first();
/** Two taps on the same spot, as a finger does by accident on a phone. */
const tapTwice = async (page, locator) => { const b = await locator.boundingBox(); await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2, { delay: 30 }); };
const HAND = '.hand .slot';

export default {
  seed: { 'stichle:guide': '1' },
  async setup({ base }) {
    const people = ['Anna', 'Benedikt der Gro', 'Christiane-Marie', 'Wilhelmine Weiß'];
    const settings = { length: 'half', tempo: 'fast', bidding: 'uneven' };
    const [lobby, empty, play, end] = await Promise.all([
      table(base, { people: people.slice(0, 2), bots: 3 }),
      table(base),
      table(base, { people, start: true, settings }),
      table(base, { people, start: true, settings }),
    ]);
    const views = await Promise.all([lobby, empty, play, end].map((tb) => sit(base, tb)));
    await Promise.all([
      // Round 3 (five cards), two cards on the table, and it's Anna's turn or someone's after her.
      playUntil(play, views[2], (v) => v.game.no === 3 && v.game.stage === 'play' && v.game.trick.cards.length === 2),
      playUntil(end, views[3], (v) => v.game.no === 3).then(() => end.act('stop')),
    ]);
    // Every page of a run is Anna's: she has a chair at each of these tables.
    for (const tb of [lobby, play, end]) for (const [k, v] of Object.entries(chair(tb.seats[0]))) this.seed[k] = v;
    return { lobby, empty, play, end };
  },
  align: ['.bar', 'main'],
  pages: [
    { name: 'home', path: '/', ready: '.home h1' },
    { name: 'join', path: (d) => `/${d.empty.code}`, ready: '.join h1', offline: false },
    { name: 'lobby', path: (d) => `/${d.lobby.code}`, ready: '.lobby [data-seat]', offline: false },
    { name: 'table', align: 'the table fills the screen', path: (d) => `/${d.play.code}`, ready: '.hand .slot', offline: false },
    { name: 'the end', path: (d) => `/${d.end.code}`, ready: '.final .standings li', offline: false },
    { name: 'big screen', align: 'a big screen, read from across the room', path: (d) => `/${d.play.code}/screen`, ready: '.screen .seat, .small .code', offline: false },
    { name: 'big screen, lobby', align: 'a big screen, read from across the room', path: (d) => `/${d.lobby.code}/screen`, ready: '.screen .chairs li, .small .code', offline: false },
  ],
  storage: [
    {
      key: 'stichle:profile', value: record(), precious: true,
      // Choosing a look saves the record again.
      save: async (page) => {
        await page.locator('.more .btn.ghost').nth(1).click();
        await page.getByRole('radio', { name: /^(Look|Aussehen)$/ }).click();
        await page.locator('.table[aria-checked]').first().click();
      },
    },
    // Three numbers that only mean something together: a damaged seal is replaced by a new whole one.
    { key: 'stichle:avatar', value: [3, 4, 5], id: () => 'a seal' },
  ],
  sheets: [
    { name: 'settings', opener: settings },
    { name: 'collection', opener: (page) => page.locator('.more .btn.ghost').nth(1) },
    { name: 'your seal', page: 'lobby', opener: (page) => page.locator('.seat.me .player') },
    { name: 'a player’s sheet', page: 'lobby', opener: (page) => page.locator('[data-seat] .player').nth(1) },
    { name: 'settings at the table', page: 'table', opener: settings },
    { name: 'the score pad', page: 'table', opener: (page) => page.getByRole('button', { name: 'Score pad' }).first() },
  ],
  // Names people typed.
  sameWords: /^Benedikt der Gro$/,
  skip: { 'blocked storage': 'a chair lives in the storage, so tables ask for a name again; own test below' },
  tests: {
    'on a wide screen the lobby stands in two columns, Start in sight': async (t) => {
      const page = await t.page({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${t.base}/${t.data.lobby.code}`);
      const box = (selector) => page.locator(`.lobby ${selector}`).boundingBox();
      await page.locator('.lobby .go .btn').waitFor();
      const [seats, setup, start] = [await box('.seats'), await box('.setup'), await box('.go .btn')];
      assert.ok(setup.x >= seats.x + seats.width, 'the settings stand beside the table');
      assert.ok(start.y + start.height <= 900, `Start ends at ${start.y + start.height} px`);
      await page.setViewportSize({ width: 1099, height: 900 });
      assert.equal((await box('.setup')).x, (await box('.seats')).x, 'one column below 1100 px');
    },
    'the big screen on a phone says where it belongs, and leads back': async (t) => {
      const page = await t.page({ viewport: { width: 390, height: 844 } });
      const asked = [];
      page.on('request', (r) => r.url().includes('/events') && asked.push(r.url()));
      await page.goto(`${t.base}/${t.data.lobby.code}/screen`);
      await page.locator('.small .code').waitFor();
      assert.equal(await page.locator('.small .code').innerText(), t.data.lobby.code);
      assert.equal(await page.locator('.screen').count(), 0);
      assert.deepEqual(asked, [], 'no live connection for a page that only points elsewhere');
      // On a bigger window it's the big screen again, and the other way round.
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.locator('.screen .chairs li').first().waitFor();
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator('.small .btn').click();
      await page.locator('.join h1, .lobby').first().waitFor();
      assert.equal(new URL(page.url()).pathname, `/${t.data.lobby.code}`);
    },
    'nobody else’s stream shows a hand': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
      const page = await at(t, tb, 1);
      await page.locator(HAND).first().waitFor();
      // Ben's page knows every player's id. None of them opens that player's cards.
      const seen = await page.evaluate(async (code) => {
        const view = (q) => new Promise((done) => {
          const es = new EventSource(`/api/rooms/${code}/events${q}`);
          es.addEventListener('view', (e) => (es.close(), done(JSON.parse(e.data))));
        });
        const ids = (await view('')).players.map((p) => p.id);
        const out = [];
        for (const id of ids) out.push((await view(`?p=${encodeURIComponent(id)}`)).game.hand);
        return out;
      }, tb.code);
      assert.deepEqual(seen, [null, null, null]);
    },
    'a new table, two bots, a round': async (t) => {
      const page = await t.page(t.PHONE);
      await t.open(page, { path: '/', ready: '.home h1' });
      await page.locator('input[autocomplete=nickname]').fill('Anna');
      await page.locator('.home .btn.primary').click();
      await page.locator('.lobby').waitFor();
      const add = page.getByRole('button', { name: 'Add a bot' });
      await add.click();
      await page.locator('[data-seat]').nth(1).waitFor();
      await add.click();
      await page.locator('[data-seat]').nth(2).waitFor();
      await page.locator('.go .btn.primary').click();
      await page.locator(HAND).first().waitFor();
      for (const until = Date.now() + 30_000; ; ) {
        assert.ok(Date.now() < until, 'the first round did not end in 30 s');
        if (await page.locator('.result').count()) break;
        if (await page.locator('.panel .suitbtn').count()) await page.locator('.panel .suitbtn').first().click({ timeout: 800 }).catch(() => {});
        else if (await page.locator('.panel.bid .btn.primary:not([disabled])').count()) await page.locator('.panel.bid .btn.primary').click({ timeout: 800 }).catch(() => {});
        else if (await page.locator(`${HAND}[aria-disabled=false]:not(.air)`).count()) await page.locator(`${HAND}[aria-disabled=false]`).first().press('Enter', { timeout: 800 }).catch(() => {});
        await page.waitForTimeout(150);
      }
      assert.equal(await page.locator('.result li').count(), 3);
      assert.equal((await kept(page, 'stichle:profile')).rounds, 1, 'the round counts in the record');
    },
    'a table with the storage blocked': async (t) => {
      const page = await t.page({ prefs: false });
      await page.addInitScript(() => {
        for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, name, { get: () => { throw new DOMException('e2e', 'SecurityError'); } });
      });
      await page.goto(t.base);
      await page.locator('input[autocomplete=nickname]').fill('Anna');
      await page.locator('.home .btn.primary').click();
      await page.locator('.lobby').waitFor();
      for (const n of [1, 2]) {
        await page.getByRole('button', { name: 'Bot dazu' }).click();
        await page.locator('[data-seat]').nth(n).waitFor();
      }
      await page.locator('.go .btn.primary').click();
      await page.locator(HAND).first().waitFor();
    },
    'a slow server doesn’t cost you your chair': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
      const page = await t.page({ storage: chair(tb.seats[0]) });
      let times = 0;
      await page.route('**/join', (route) => (++times <= 2 ? route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }) : route.continue()));
      t.quiet(/502/);
      await page.goto(`${t.base}/${tb.code}`);
      await page.locator(HAND).first().waitFor({ timeout: 12_000 });
    },
    'Back while a table opens stays on the page before': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
      const page = await t.page({ storage: chair(tb.seats[0]) });
      await page.goto(t.base);
      await page.locator('.home h1').waitFor();
      await page.route('**/join', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue().catch(() => {}); });
      await page.locator('.input.code').fill(tb.code);
      await page.locator('.join .btn').click();
      await page.waitForTimeout(300);
      await page.goBack();
      await page.locator('.home h1').waitFor();
      await page.waitForTimeout(2600);
      assert.equal(new URL(page.url()).pathname, '/');
      assert.ok(await page.locator('.home h1').isVisible());
    },
    'Back and Forward at a table': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
      const page = await t.page({ storage: chair(tb.seats[0]) });
      await page.goto(t.base);
      await page.locator('.input.code').fill(tb.code);
      await page.locator('.join .btn').click();
      await page.locator(HAND).first().waitFor();
      await page.goBack();
      await page.locator('.home h1').waitFor();
      await page.goForward();
      await page.locator(HAND).first().waitFor();
      await page.reload();
      await page.locator(HAND).first().waitFor();
    },
    'the connection drops and comes back': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
      const gate = await t.gate();
      t.quiet(/^console: Failed to load resource/); // the cut stream itself
      const page = await at(t, tb, 0, { base: gate.base });
      await page.locator(HAND).first().waitFor();
      const card = await page.locator(HAND).first().getAttribute('aria-label');
      gate.cut();
      await page.locator('ewo-connection[state=reconnecting]').waitFor({ state: 'attached', timeout: 8000 });
      gate.restore();
      await page.locator('ewo-connection[state=online]').waitFor({ state: 'attached', timeout: 20_000 });
      assert.equal(await page.locator(HAND).first().getAttribute('aria-label'), card);
    },
    'two tabs keep one record': async (t) => {
      const page = await t.page({ storage: { 'stichle:profile': JSON.stringify(record({ look: { back: 'ultramarin', table: 'spieltisch', edge: 'plain' } })) } });
      await page.goto(t.base);
      await page.locator('.home h1').waitFor();
      const other = await page.context().newPage();
      await other.goto(t.base);
      await other.locator('.home h1').waitFor();
      // The other tab counts a game (as its Tracker does), then this one changes the table's look.
      const more = record({ games: 13, wins: 5, look: { back: 'ultramarin', table: 'spieltisch', edge: 'plain' } });
      await other.evaluate((v) => localStorage.setItem('stichle:profile', JSON.stringify(v)), more);
      await page.waitForTimeout(300);
      await page.locator('.more .btn.ghost').nth(1).click();
      await page.getByRole('radio', { name: 'Look', exact: true }).click();
      await page.getByRole('radio', { name: /^Millefleurs/ }).click();
      const now = await kept(page, 'stichle:profile');
      assert.equal(now.look.table, 'millefleurs');
      assert.equal(now.games, 13, 'the other tab’s game is still counted');
    },
    'the host drags a seat, and moves it with the keys': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'] });
      const [page, ben] = [await at(t, tb), await at(t, tb, 1)];
      const names = (p) => p.locator('[data-seat] .name').allInnerTexts();
      await page.locator('[data-seat]').nth(2).waitFor();
      await ben.locator('[data-seat]').nth(2).waitFor();
      const box = async (i) => { const b = await page.locator('.grip').nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      await page.locator('.grip').nth(2).scrollIntoViewIfNeeded();
      await t.drag(page, await box(0), await box(2));
      for (const p of [page, ben]) await t.until(async () => (await names(p)).join() === 'Ben,Cem,Anna', 'the dragged order');
      await page.locator('.grip').nth(2).focus();
      await page.keyboard.press('ArrowUp');
      for (const p of [page, ben]) await t.until(async () => (await names(p)).join() === 'Ben,Anna,Cem', 'the order after the arrow key');
    },
    'a finger flicks a card onto the table': {
      only: 'chromium',
      run: async (t) => {
        const { tb, views } = await myMove(t);
        const page = await at(t, tb, 0, t.PHONE);
        const slot = page.locator(`${HAND}[aria-disabled=false]`).first();
        await slot.waitFor();
        await t.still(page);
        const b = await slot.boundingBox();
        const [x, y] = [b.x + b.width / 2, b.y + b.height / 3];
        const touch = await t.touches(page);
        await touch('touchStart', [{ x, y }]);
        for (let i = 1; i <= 8; i++) {
          await touch('touchMove', [{ x, y: y - i * 26 }]);
          await page.waitForTimeout(12);
        }
        await touch('touchEnd');
        await t.until(() => views[0].game.counts[views[0].game.seats.indexOf(views[0].me)] === 0, 'the card on the table');
      },
    },
    'a number key plays a card, and a refused move comes back': async (t) => {
      const { tb, views } = await myMove(t);
      const page = await at(t, tb);
      await page.locator(`${HAND}[aria-disabled=false]`).first().waitFor();
      // The first try is refused by a server in trouble: the card must come back and still be playable.
      let once = true;
      t.quiet(/503/);
      await page.route('**/play', (route) => (once ? ((once = false), route.fulfill({ status: 503, body: '' })) : route.continue()));
      await page.keyboard.press('1');
      await page.locator('[role=alert]').first().waitFor();
      await page.waitForTimeout(700);
      assert.equal(await page.locator(`${HAND}[aria-disabled=false]:not(.air)`).count(), 1);
      await page.keyboard.press('1');
      await t.until(() => views[0].game.counts[views[0].game.seats.indexOf(views[0].me)] === 0, 'the card on the table');
    },
    'loading a record code doesn’t count the same game again': async (t) => {
      const page = await t.page();
      await page.goto(`${t.base}/${t.data.end.code}`);
      await page.locator('.final').waitFor();
      await t.until(async () => (await kept(page, 'stichle:profile'))?.rounds === 2, 'the two rounds played');
      await settings(page).click();
      await page.locator('button.collection').first().click();
      await page.getByRole('radio', { name: 'Stats' }).click();
      await page.locator('.load input').fill(btoa(JSON.stringify(record())));
      await page.locator('.load button').click();
      await page.locator('.hint[role=status]').waitFor();
      assert.equal((await kept(page, 'stichle:profile')).rounds, 90);
      // The room says something new, and the page looks at the game once more.
      await t.data.end.act('avatar', { avatar: [6, 6, 6] }, t.data.end.seats[2]);
      await page.waitForTimeout(500);
      assert.equal((await kept(page, 'stichle:profile')).rounds, 90);
    },
    'the host leaves, the table goes on': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem'], start: true });
      const [anna, ben] = [await at(t, tb, 0, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), await at(t, tb, 1)];
      await ben.locator(HAND).first().waitFor();
      await anna.locator(HAND).first().waitFor();
      await settings(anna).click();
      // "Yes, end it" comes up where "End the game" was: a double tap only asks.
      await anna.waitForTimeout(600);
      await tapTwice(anna, anna.locator('ewo-sheet[open] .game .pair button').first());
      await anna.waitForTimeout(700);
      await anna.getByRole('button', { name: 'Keep playing' }).click();
      await anna.getByRole('button', { name: 'Leave', exact: false }).first().click();
      await anna.waitForTimeout(600);
      await anna.locator('.danger-fill').click();
      await anna.locator('.home h1').waitFor();
      assert.equal(await kept(anna, `stichle:seat:${tb.code}`), null);
      await settings(ben).click();
      await ben.getByRole('button', { name: /End/ }).first().click();
      await ben.waitForTimeout(600);
      await ben.locator('.danger-fill').click();
      await ben.locator('.final').waitFor();
    },
    'a table that is gone says so': async (t) => {
      const page = await t.page({ storage: chair({ code: 'BCDF', player: 'x', token: 'y' }) });
      t.quiet(/404/);
      await page.goto(`${t.base}/BCDF`);
      await page.locator('.gone .btn').click();
      await page.locator('.home h1').waitFor();
    },
  },
};
