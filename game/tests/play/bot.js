// A robot that plays through the same buttons, prompts and paths as a person. Loaded into the page by the tests.
globalThis.bot = {
  log: [],
  say(...a) { this.log.push(a.join(' ')); },
  g: simsg.game,
  prompt: () => (document.querySelector('#prompt').hidden ? '' : document.querySelector('#prompt span')?.textContent ?? ''),
  toast: () => document.querySelector('#toast').textContent,
  async run(s, dt = 0.05) { for (let i = 0; i < s / dt; i++) { this.g.step(dt); if (i % 40 === 0) await new Promise((r) => setTimeout(r, 0)); } },
  async until(test, max = 900, dt = 0.05) { for (let i = 0; i < max / dt; i++) { this.g.step(dt); if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0)); if (i % 5 === 0 && test()) return true; } return false; },
  async idle(ms) { await new Promise((r) => setTimeout(r, ms)); await this.run(0.3); },
  use(match) {
    for (let i = 0; i < 9; i++) {
      if (match.test(this.prompt())) { this.g.press('use'); return true; }
      this.g.press('other');
    }
    return false;
  },
  /** Walk along the pavement to a place, by pushing the stick. */
  async walk(to, near = 3, max = 1500) {
    const g = this.g;
    await g.city.around(g.me, 330);
    const r = await g.city.route({ x: g.me.x, y: g.me.y, z: g.me.z }, to);
    if (!r) throw new Error(`No way to ${to.name ?? JSON.stringify(to)}`);
    let k = 1;
    let stuck = 0;
    let last = { x: g.me.x, z: g.me.z };
    const p = r.p;
    const n = p.length / 3;
    for (let i = 0; i < max / 0.05; i++) {
      const goal = k < n ? { x: p[k * 3], z: p[k * 3 + 2] } : to;
      const d = Math.hypot(goal.x - g.me.x, goal.z - g.me.z);
      if (Math.hypot(to.x - g.me.x, to.z - g.me.z) < near || (k >= n && d < near)) { g.input.stick = { x: 0, y: 0 }; await this.run(0.4); return r.metres; }
      if (d < 0.9 && k < n) { k++; continue; }
      if (k >= n && stuck > 3) { g.input.stick = { x: 0, y: 0 }; return r.metres; }
      g.cam.yaw = Math.atan2(goal.x - g.me.x, -(goal.z - g.me.z)) + (stuck ? (stuck % 2 ? 0.9 : -0.9) : 0);
      g.input.stick = { x: 0, y: 1 };
      g.step(0.05);
      if (i % 40 === 0) await new Promise((q) => setTimeout(q, 0));
      if (i % 60 === 59) {
        const m = Math.hypot(g.me.x - last.x, g.me.z - last.z);
        stuck = m < 0.7 ? stuck + 1 : 0;
        if (stuck > 12) { g.input.stick = { x: 0, y: 0 }; throw new Error(`Stuck at ${g.me.x.toFixed(1)}, ${g.me.y.toFixed(1)}, ${g.me.z.toFixed(1)} on the way to ${to.name ?? ''} (point ${k} of ${n}, ${d.toFixed(1)} m left)`); }
        if (stuck > 3 && k < n) k++;
        last = { x: g.me.x, z: g.me.z };
      }
    }
    throw new Error(`Walk took too long: point ${k} of ${n}, at ${g.me.x.toFixed(1)}, ${g.me.y.toFixed(1)}, ${g.me.z.toFixed(1)}`);
  },
  /** Walk to a shop: to its door, once the door is there. */
  async place(f) {
    const g = this.g;
    if (Math.hypot(f.x - g.me.x, f.z - g.me.z) > 60) await this.walk({ x: f.x, z: f.z, name: f.name || f.kind }, 45);
    for (let i = 0; i < 20 && !g.fronts.list.has(f); i++) await this.run(0.5);
    const q = g.fronts.list.get(f);
    if (!q) return this.walk({ x: f.x, z: f.z, name: f.name || f.kind }, 2.4);
    await this.walk({ x: q.x, y: q.y, z: q.z, name: f.name || f.kind }, 0.9);
    await this.run(0.5);
  },
  exit: (s, me) => s.exits.reduce((a, b) => (Math.hypot(a.x - me.x, a.z - me.z) < Math.hypot(b.x - me.x, b.z - me.z) ? a : b)),
  go(use) { const g = this.g; const s = g.spot; Object.assign(g.me, { x: s.o.x + use.x, z: s.o.z + use.z }); },
  /** Enter a station from the street and stand on the platform for a service. */
  async station(service, k) {
    const g = this.g;
    const st = g.play.stations[service.stops[k].place];
    if (g.spot.at === 'street') {
      const e = this.exit(st, g.me);
      await this.walk({ ...e, name: st.name }, 3.6);
      if (!this.use(/^Enter .* station/)) throw new Error(`No entrance prompt at ${st.name}: "${this.prompt()}"`);
      await this.idle(500);
    }
    if (g.spot.at === 'platform') { g.me.x = g.spot.kit.up.x; g.me.z = g.spot.kit.up.z; await this.run(0.4); if (!this.use(/Escalator/)) throw new Error('No escalator'); await this.idle(500); }
    if (g.spot.station !== service.stops[k].place) throw new Error('Wrong station');
    if (!g.spot.paid) { g.me.x = g.spot.o.x; g.me.z = g.spot.o.z + 2.4; g.cam.yaw = 0; await this.run(0.4); if (!this.use(/Tap in/)) throw new Error(`No gate: "${this.prompt()}"`); await this.run(0.3); if (!g.spot.paid) throw new Error(`Gate shut: ${this.toast()}`); }
    const u = g.spot.room.uses.find((q) => q.act === 'platform' && +q.arg === service.stops[k].plat);
    if (!u) throw new Error(`No escalator to the ${service.line} at ${st.name}`);
    this.go(u); await this.run(0.4);
    if (!this.use(/Escalator/)) throw new Error(`No platform prompt: "${this.prompt()}"`);
    await this.idle(600);
    if (g.spot.at !== 'platform') throw new Error('Not on the platform');
  },
  /** Wait for a train of this line that calls at the goal, board it and ride. */
  async train(service, a, b) {
    const g = this.g;
    await this.station(service, a);
    const goal = service.stops[b].place;
    const ok = await this.until(() => {
      for (const m of g.movers.list.values()) {
        if (m.service.kind !== 'train' || m.service.line !== service.line || m.at.at < 0 || m.open < 0.8 || m.service.stops[m.at.at].plat !== g.spot.id || !m.service.stops.some((s, k) => k > m.at.at && s.place === goal)) continue;
        const c = m.vehicle.coaches[1]; const d = c.doors.find((q) => Math.sign(q.x) === m.side);
        const w = g.movers.world(m, 1, d.x + m.side * 1.4, 0, d.z);
        Object.assign(g.me, { x: w.x, z: w.z });
        return true;
      }
      return false;
    }, 1500);
    if (!ok) throw new Error(`No ${service.line} train came at ${g.where()}`);
    await this.run(0.4);
    if (!this.use(/^Board the train/)) throw new Error(`No boarding prompt: "${this.prompt()}"`);
    await this.run(0.3);
    const m = g.spot.m;
    const stop = m.service.stops.findIndex((s, k) => k > m.at.at && s.place === goal);
    await this.until(() => m.at.at < 0, 200);
    g.clock.t = Math.max(g.clock.t, g.play.transit.eta(m.trip, stop) - 12);
    await this.until(() => m.at.at === stop && m.open > 0.8, 300);
    const c = m.vehicle.coaches[g.spot.car]; const d = c.doors.find((q) => Math.sign(q.x) === m.side);
    Object.assign(g.spot, { x: d.x * 0.6, z: d.z, seat: -1 });
    await this.run(0.4);
    if (!this.use(/^Get off/)) throw new Error(`Cannot get off: "${this.prompt()}"`);
    await this.run(0.3);
    this.say(`${service.line} ${m.service.stops[m.at.at < 0 ? stop : m.at.at] ? g.where() : ''}`);
  },
  /** Leave the platform and the station by the exit nearest to a place. */
  async out(to) {
    const g = this.g;
    if (g.spot.at === 'platform') { Object.assign(g.me, { x: g.spot.kit.up.x, z: g.spot.kit.up.z }); await this.run(0.4); if (!this.use(/Escalator/)) throw new Error(`No escalator up: "${this.prompt()}" ${JSON.stringify(g.me)} ${JSON.stringify(g.spot.kit.up)}`); await this.idle(500); }
    g.me.x = g.spot.o.x; g.me.z = g.spot.o.z + 0.8; await this.run(0.4);
    if (!this.use(/Tap out/)) throw new Error(`No way out: "${this.prompt()}"`);
    await this.run(0.3);
    if (g.spot.paid) throw new Error(`Gate shut: ${this.toast()}`);
    const st = g.play.stations[g.spot.station];
    const e = this.exit(st, to);
    const u = g.spot.room.uses.find((q) => q.act === 'exit' && +q.arg === st.exits.indexOf(e)) ?? g.spot.room.uses.find((q) => q.act === 'exit');
    this.go(u); await this.run(0.4);
    if (!this.use(/Exit/)) throw new Error(`No exit prompt: "${this.prompt()}"`);
    await this.idle(700);
    if (g.spot.at !== 'street') throw new Error('Still inside');
    await g.city.around(g.me, 330);
  },
  async bus(service, a, b) {
    const g = this.g;
    const stop = g.play.stops[service.stops[a].place];
    await this.walk({ ...stop }, 5);
    const goal = service.stops[b].place;
    const ok = await this.until(() => {
      for (const m of g.movers.list.values()) {
        if (m.service.kind !== 'bus' || m.service.line !== service.line || m.at.at < 0 || m.open < 0.8 || m.service.stops[m.at.at].place !== service.stops[a].place) continue;
        const d = m.vehicle.coaches[0].doors[0];
        const w = g.movers.world(m, 0, d.x + m.side * 1.3, 0, d.z);
        Object.assign(g.me, { x: w.x, z: w.z });
        return true;
      }
      return false;
    }, 2400);
    if (!ok) {
      const seen = [...g.movers.list.values()].filter((m) => m.service.kind === 'bus' && m.service.line === service.line).map((m) => ({ stop: m.at.at, next: m.at.next, open: +m.open.toFixed(2), away: Math.round(m.away), v: +m.v.toFixed(1), k: m.trip.k }));
      const due = g.play.transit.arrivals('bus', service.stops[a].place, g.clock.t, 9).map((q) => `${q.service.line} ${Math.round(q.eta - g.clock.t)} s`);
      throw new Error(`Bus ${service.line} did not come. I stand ${Math.hypot(stop.x - g.me.x, stop.z - g.me.z).toFixed(1)} m from the stop. Buses: ${JSON.stringify(seen)}. Due: ${due.join(', ')}`);
    }
    await this.run(0.4);
    if (!this.use(/^Board bus/)) throw new Error(`No bus prompt: "${this.prompt()}" ${g.spot.at} me ${[g.me.x, g.me.y, g.me.z].map((v) => v.toFixed(1))} ${JSON.stringify([...g.movers.list.values()].filter((m) => m.service.line === service.line).map((m) => [m.at, m.open, m.cars[0], m.side]))}`);
    await this.run(0.4);
    if (g.spot.at !== 'ride') throw new Error(`Not on the bus: ${this.toast()}`);
    const m = g.spot.m;
    const k = m.service.stops.findIndex((s, i) => i > m.at.at && s.place === goal);
    await this.until(() => m.at.at < 0, 200);
    g.clock.t = Math.max(g.clock.t, g.play.transit.eta(m.trip, k) - 25);
    await this.run(0.5);
    g.press('horn');
    if (!g.spot.bell) throw new Error('The bell does not work');
    await this.until(() => m.at.at === k && m.open > 0.8, 400);
    const d = m.vehicle.coaches[0].doors.at(-1);
    Object.assign(g.spot, { x: -0.4, z: d.z, deck: 0, seat: -1 });
    await this.run(0.4);
    if (!this.use(/^Tap out/)) throw new Error(`Cannot leave the bus: "${this.prompt()}"`);
    await this.run(0.4);
  },
  async follow(it) {
    const g = this.g;
    for (let i = 0; i < it.steps.length; i++) {
      const s = it.steps[i];
      const next = it.steps[i + 1];
      if (s.kind === 'train') {
        await this.train(s.service, s.a, s.b);
        const again = it.steps.slice(i + 1).find((q) => q.service);
        if (again?.kind === 'train' && g.play.stations[again.service.stops[again.a].place].name === g.play.stations[g.spot.kit.p.station].name) continue;
        await this.out(again ? again.from : it.steps.at(-1).to);
      } else if (s.kind === 'bus') await this.bus(s.service, s.a, s.b);
      else if (!next) await this.walk(s.to, 6);
    }
  },
  click(text) {
    const b = [...document.querySelectorAll('#layer button, #phone button')].find((q) => !q.disabled && q.textContent.trim().startsWith(text));
    if (!b) return false;
    b.click();
    return true;
  },
};
