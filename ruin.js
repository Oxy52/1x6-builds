/* «Кто заруинил?» — разбор проигранного матча Dota 2: кто сильнее всех потянул команду вниз.
   Данные — открытая статистика OpenDota через наш /api/dota (кеш на Vercel). Оценка — подсказка, а не приговор. */
const RUIN = (() => {
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const mmss = t => { t = Math.max(0, Math.round(+t || 0)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
  const k1 = v => v >= 10000 ? (v / 1000).toFixed(v >= 100000 ? 0 : 1).replace(".0", "") + "k" : String(Math.round(v || 0));
  const pct = v => Math.round((v || 0) * 100) + "%";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const POS = { 1: "керри (1)", 2: "мидер (2)", 3: "оффлейнер (3)", 4: "поддержка (4)", 5: "полная поддержка (5)" };
  let built = false, box, out, HS = [], HB = {}, cur = null, poll = 0, fieldStop = null, rot = 0;

  /* ---------- герои ---------- */
  async function heroes(){ if (HS.length) return; HS = (await D2.loadHeroes()) || []; HB = Object.fromEntries(HS.map(h => [h.id, h])); }
  const site = h => h && typeof HEROES !== "undefined" ? HEROES.find(x => norm(x.en) === norm(h.localized_name)) : null;
  const hname = id => { const h = HB[id]; if (!h) return "Герой #" + id; const s = site(h); return s ? s.ru : h.localized_name; };
  const hicon = id => { const h = HB[id]; return h ? D2.img(h.icon || h.img) : ""; };
  const himg = id => { const h = HB[id]; return h ? D2.img(h.img) : ""; };
  const hbust = id => { const s = site(HB[id]); return s ? `/bg/hd2/${s.slug}.webp` : himg(id); };
  const short = id => { const h = HB[id]; return h ? String(h.name || "").replace("npc_dota_hero_", "") : ""; };

  /* ---------- ввод: матч, профиль или ссылка ---------- */
  function parseInput(v){
    v = String(v || "").trim(); let m;
    if ((m = /(?:dotabuff\.com|opendota\.com|stratz\.com)\/matches\/(\d+)/i.exec(v))) return { match: m[1] };
    if ((m = /(?:dotabuff\.com|opendota\.com|stratz\.com)\/players\/(\d+)/i.exec(v))) return { player: m[1] };
    if ((m = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(v))) return { player: String(BigInt(m[1]) - 76561197960265728n) };
    if (/steamcommunity\.com\/id\//i.test(v)) return { err: "Ссылка вида steamcommunity.com/id/… не подходит — открой профиль на Dotabuff или OpenDota и вставь ссылку оттуда, или вставь номер матча." };
    if (/^\d{17}$/.test(v)) return { player: String(BigInt(v) - 76561197960265728n) };
    if (/^\d{1,12}$/.test(v)) return +v > 4294967295 ? { match: v } : { player: v, maybeMatch: v };
    return { err: "Вставь номер матча (например 8012345678) или ссылку на матч / профиль с Dotabuff или OpenDota." };
  }
  const api = (q, id, bust) => fetch(`/api/dota?q=${q}&id=${id}${bust ? "&t=" + Date.now() : ""}`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });

  /* ---------- разметка ---------- */
  function shell(){
    box.innerHTML = `<div class="ru-hero" id="ruHero">
        <canvas class="ru-f" aria-hidden="true"></canvas><img class="ru-art" alt="" aria-hidden="true"><img class="ru-art" alt="" aria-hidden="true">
        <div class="ru-in">
          <span class="ru-tag">Разбор матча</span>
          <h2>Кто заруинил?</h2>
          <p>Вставь номер проигранного матча — посчитаем, кто сильнее всех потянул команду вниз: фарм, смерти, участие в драках, урон и ключевые моменты.</p>
          <form class="ru-form" id="ruForm"><input id="ruQ" inputmode="numeric" autocomplete="off" placeholder="Номер матча или ссылка на профиль" aria-label="Номер матча или ссылка на профиль"><button type="submit" class="btn btn-primary">Анализировать</button></form>
          <small class="ru-hint">Номер матча — в Доте: Профиль → Последние матчи → матч, цифры вверху. Вставишь ссылку на профиль Dotabuff/OpenDota — покажем последние игры. В настройках Доты должна быть включена «Общедоступная история матчей».</small>
        </div>
      </div>
      <div id="ruOut" class="ru-out"></div>`;
    out = box.querySelector("#ruOut");
    box.querySelector("#ruForm").onsubmit = e => { e.preventDefault(); go(box.querySelector("#ruQ").value); };
    field(box.querySelector(".ru-f"));
    rotate();
  }
  // фон шапки — как на главной: пиксельное поле с искрами и большой герой, сменяется раз в 5 секунд
  function field(cv){
    const g = cv.getContext("2d"), still = matchMedia("(prefers-reduced-motion: reduce)").matches; let W = 0, H = 0, t = 0, sp = [], raf = 0, last = 0, col = [232, 86, 74];
    const spawn = any => ({ x: Math.floor(Math.random() * W / 4) * 4, y: any ? Math.random() * H : H + 8, s: 2 + Math.floor(Math.random() * 3) * 2, v: .3 + Math.random() * .7, p: Math.random() * 6.3, gold: Math.random() < .3 });
    const size = () => { const d = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; if (!W || !H) return; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); sp = Array.from({ length: Math.round(W * H / 6000) }, () => spawn(true)); };
    const frame = () => { g.clearRect(0, 0, W, H); const [r, gg, b] = col, C = 14;
      for (let y = 0; y < Math.ceil(H / C); y++) for (let x = 0; x < Math.ceil(W / C); x++){ const w = Math.sin(x * .2 + t * .9) * Math.cos(y * .27 - t * .6) + Math.sin((x + y) * .1 - t * .4), a = Math.max(0, w) * .2 + .045 + (x / (W / C)) * .05; if (a < .06) continue; g.fillStyle = `rgba(${r},${gg},${b},${a.toFixed(3)})`; g.fillRect(x * C + 5, y * C + 5, 4, 4); }
      for (const q of sp){ q.y -= q.v; q.p += .08; if (q.y < -10) Object.assign(q, spawn(false)); const a = .45 + .4 * Math.sin(q.p); g.fillStyle = q.gold ? `rgba(243,195,90,${a.toFixed(3)})` : `rgba(${r},${gg},${b},${Math.min(1, a + .15).toFixed(3)})`; g.fillRect(q.x, Math.round(q.y / 2) * 2, q.s, q.s); } };
    const loop = ts => { raf = 0; if (!cv.isConnected || document.hidden || cv.closest("[hidden]")) return; if (ts - last > 33){ last = ts; t += .033; frame(); } raf = requestAnimationFrame(loop); };
    const go2 = () => { if (!raf && !still) raf = requestAnimationFrame(loop); };
    size(); frame(); go2(); new ResizeObserver(() => { size(); frame(); }).observe(cv); document.addEventListener("visibilitychange", go2);
    fieldStop = go2;
  }
  let artI = 0;
  function art(src, ruiner){
    const a = [...box.querySelectorAll(".ru-art")], nw = a[artI], old = a[1 - artI]; artI = 1 - artI;
    const im = new Image(); im.onload = () => { nw.src = src; nw.className = "ru-art on" + (ruiner ? " bad" : ""); old.className = "ru-art out"; }; im.src = src;
  }
  function rotate(){ clearInterval(rot); const pool = (typeof HEROES !== "undefined" ? HEROES : []).map(h => h.slug).sort(() => Math.random() - .5); let i = 0;
    const step = () => { if (!pool.length) return; art(`/bg/hd2/${pool[i++ % pool.length]}.webp`); }; step(); rot = setInterval(() => { if (!document.hidden && box.offsetParent) step(); }, 5000); }

  /* ---------- оценка ---------- */
  function analyze(m){
    const P = m.players.map((p, i) => ({ ...p, i, rad: p.player_slot < 128 })), lostRad = !m.rw;
    const team = r => P.filter(p => p.rad === r), L = team(lostRad), Wn = team(!lostRad);
    // богатство: если OpenDota не отдал (бывает 0–1 у ливнувших и коротких игр) — считаем по GPM
    P.forEach(p => { p.nw = (p.net_worth || 0) > 500 ? p.net_worth : Math.round((p.gold_per_min || 0) * (m.dur || 0) / 60); });
    const prep = T => { const kills = T.reduce((a, p) => a + (p.kills || 0), 0), nw = T.reduce((a, p) => a + p.nw, 0), avgD = T.reduce((a, p) => a + (p.deaths || 0), 0) / Math.max(1, T.length);
      // кор или поддержка: по заработанному золоту и добитым крипам + роли героя (Лич — саппорт, Бист — кор)
      const lhMax = Math.max(1, ...T.map(p => p.last_hits || 0)), byG = [...T].sort((a, b) => b.nw - a.nw);
      T.forEach(p => { const r = (HB[p.hero_id] || {}).roles || [], sup = r.includes("Support") && !r.includes("Carry");
        p.cs = (4 - byG.indexOf(p)) + 2 * (p.last_hits || 0) / lhMax + (r.includes("Carry") ? 1 : 0) - (sup ? 2.5 : 0) - (p.is_roaming ? 1.5 : 0) + ((p.obs_placed || 0) + (p.sen_placed || 0) >= 8 ? -1.5 : 0); });
      const byC = [...T].sort((a, b) => b.cs - a.cs);
      // позиция по линии в этой игре: лёгкая — 1 и 5, мид — 2, сложная — 3 и 4; кто фармил больше на линии — кор
      const farm = p => p.nw + (p.last_hits || 0) * 40, lanes = { 1: [], 2: [], 3: [] }, pool = [];
      T.forEach(p => { const l = p.lane_role; if (!p.is_roaming && lanes[l]) lanes[l].push(p); else pool.push(p); });
      Object.values(lanes).forEach(a => a.sort((x, y) => farm(y) - farm(x)));
      const pos = new Map(), take = (p, n) => pos.set(p, n);
      if (lanes[1][0]) take(lanes[1][0], 1); if (lanes[2][0]) take(lanes[2][0], 2); if (lanes[3][0]) take(lanes[3][0], 3);
      lanes[1].slice(1).forEach(p => pool.push(Object.assign(p, { _pref: 5 }))); lanes[2].slice(1).forEach(p => pool.push(p)); lanes[3].slice(1).forEach(p => pool.push(Object.assign(p, { _pref: 4 })));
      pool.sort((x, y) => farm(y) - farm(x));
      [1, 2, 3].forEach(n => { if ([...pos.values()].includes(n)) return; const i = pool.findIndex(p => !p._pref); const q = i >= 0 ? pool.splice(i, 1)[0] : null; if (q) take(q, n); });
      pool.forEach(p => { const free = [4, 5].filter(n => ![...pos.values()].includes(n)); take(p, p._pref && free.includes(p._pref) ? p._pref : free[0] || p._pref || 5); });
      const hasLanes = T.some(p => p.lane_role);
      T.forEach(p => { p.pos = hasLanes ? pos.get(p) : (byC.indexOf(p) < 3 ? byC.indexOf(p) + 1 : byC.indexOf(p) + 1); delete p._pref; });
      T.forEach(p => { p.core = p.pos <= 3; p.kp = ((p.kills || 0) + (p.assists || 0)) / Math.max(1, kills); p.nwShare = p.nw / Math.max(1, nw); p.avgD = avgD; });
      return { kills, nw }; };
    const tl = prep(L), tw = prep(Wn);
    // ---- «игра на герое»: 0–100, насколько хорошо сыграл именно этот игрок ----
    const M = Math.max(10, (m.dur || 0) / 60);
    const opp = p => { const want = { 1: 3, 2: 2, 3: 1, 4: 5, 5: 4 }[p.pos]; return P.find(q => q.rad !== p.rad && q.pos === want) || null; };
    P.forEach(p => {
      const b = p.bench || {}, sup = !p.core;
      // 1) сравнение с другими игроками на этом же герое (перцентили OpenDota), веса — по роли
      const W = sup ? { xp_per_min: .2, hero_damage_per_min: .25, kills_per_min: .15, gold_per_min: .1, tower_damage: .05, hero_healing_per_min: (p.hero_healing || 0) > 1500 ? .2 : 0 }
        : { gold_per_min: .22, last_hits_per_min: .16, xp_per_min: .14, hero_damage_per_min: .2, tower_damage: .12, kills_per_min: .1, hero_healing_per_min: (p.hero_healing || 0) > 3000 ? .08 : 0 };
      let sw = 0, sv = 0; for (const [k, w] of Object.entries(W)) if (w && b[k] != null){ sw += w; sv += w * b[k]; }
      const bench = sw ? sv / sw : null;
      // 2) выживаемость: смерти на 10 минут игры
      const dr = (p.deaths || 0) / (M / 10), surv = clamp(1 - (dr - (sup ? 1.6 : 1.1)) / 3.6, 0, 1);
      // 3) участие в убийствах команды
      const part = clamp(p.kp / (sup ? .62 : .68), 0, 1);
      // 4) роль: кору — доля богатства команды, саппорту — варды и стаки (если реплей разобран)
      const share = { 1: .27, 2: .25, 3: .21 }[p.pos] || .2;
      const role = p.core ? clamp(p.nwShare / share, 0, 1.15) / 1.15
        : m.parsed ? clamp(((p.obs_placed || 0) + (p.sen_placed || 0) * .6) / (M / 10) / (p.pos === 5 ? 3.4 : 2.6), 0, 1) * .75 + clamp((p.camps_stacked || 0) / 4, 0, 1) * .25 : null;
      // 5) линия: золото/опыт к 10-й минуте против прямого соперника
      const o = opp(p); let lane = null, laneTxt = "";
      if (p.l10 && o && o.l10){ const dg = p.l10[0] - o.l10[0], dx = p.l10[1] - o.l10[1];
        lane = clamp(.5 + (sup ? dx / 2200 : dg / 2600 + dx / 6000), 0, 1); p.laneOpp = o;
        laneTxt = `${dg >= 0 ? "+" : "−"}${k1(Math.abs(dg))} золота и ${dx >= 0 ? "+" : "−"}${k1(Math.abs(dx))} опыта к 10 мин против ${hname(o.hero_id)}`; p.laneDg = dg; }
      p.parts = [["Против игроков на этом герое", bench, .45], ["Выживаемость", surv, .18], ["Участие в драках", part, .15], [p.core ? "Фарм для своей роли" : "Варды и стаки", role, .1], ["Линия", lane, .12]];
      let tw2 = 0, tv = 0; p.parts.forEach(([, v, w]) => { if (v != null){ tw2 += w; tv += w * v; } });
      p.play = Math.round(100 * tv / Math.max(.01, tw2)); p.perf = bench == null ? .5 : bench; p.laneTxt = laneTxt; p.dr = dr;
      p.grade = p.play >= 75 ? ["Отлично", "g5"] : p.play >= 60 ? ["Хорошо", "g4"] : p.play >= 45 ? ["Средне", "g3"] : p.play >= 30 ? ["Слабо", "g2"] : ["Плохо", "g1"];
    });
    // вред поражению: чем хуже сыграл и чем важнее позиция, тем больше вклад в поражение
    const posW = { 1: 1.12, 2: 1.12, 3: 1, 4: .9, 5: .85 };
    P.forEach(p => { p.harm = clamp(Math.round((100 - p.play) * (posW[p.pos] || 1)), 0, 100); p.c = p.parts; });
    const rank = [...L].sort((a, b) => b.harm - a.harm), gap = rank[0].harm - (rank[1] ? rank[1].harm : 0);
    const full = L.filter(p => p.bench && p.bench.gold_per_min != null).length / Math.max(1, L.length);
    const best = [...P].sort((a, b) => b.play - a.play)[0];
    return { P, L, Wn, rank, best, conf: clamp(Math.round(48 + gap * 2.4 + (m.parsed ? 6 : 0) + full * 6), 51, 96), tl, tw, lostRad };
  }
  function why(p, m){
    const TX = { "Против игроков на этом герое": () => `сыграл хуже, чем ${pct(1 - p.perf)} игроков на этом герое`,
      "Выживаемость": () => `умер ${p.deaths} раз (${p.dr.toFixed(1)} за 10 минут)${p.deaths >= p.avgD * 1.3 ? " — больше всех в команде" : ""}`,
      "Участие в драках": () => `участвовал только в ${pct(p.kp)} убийств команды`,
      "Фарм для своей роли": () => `для ${POS[p.pos] || "кора"} мало золота — ${pct(p.nwShare)} богатства команды`,
      "Варды и стаки": () => `поставил всего ${(p.obs_placed || 0) + (p.sen_placed || 0)} вардов`,
      "Линия": () => `проиграл линию: ${p.laneTxt}` };
    // в объяснение идут только реально слабые стороны (ниже половины), иначе — самая слабая
    const all = p.parts.filter(([, v]) => v != null).sort((a, b) => a[1] - b[1]), weak0 = all.filter(([k, v]) => v < (k === "Линия" ? .42 : .5));
    const weak = (weak0.length ? weak0 : all).slice(0, 2).filter(([k, v]) => k !== "Линия" || v < .5);
    if (!weak.length) return "сыграл в целом ровно, но слабее остальных в команде.";
    return weak.map(([k]) => TX[k]()).join(", ") + ".";
  }
  function mistakes(p, m){
    const bad = [], good = [], b = p.bench || {}, dur = m.dur || 1;
    if ((p.deaths || 0) >= Math.max(7, p.avgD * 1.4)) bad.push(`Много смертей: ${p.deaths} (в среднем в команде ${p.avgD.toFixed(1)})`);
    if (p.kp < .45) bad.push(`Мало участия в драках: ${pct(p.kp)} убийств команды`);
    if (p.core && b.gold_per_min != null && b.gold_per_min < .35) bad.push(`Слабый фарм: GPM ${p.gold_per_min} — хуже, чем у ${pct(1 - b.gold_per_min)} игроков на этом герое`);
    if (b.hero_damage_per_min != null && b.hero_damage_per_min < .3) bad.push(`Мало урона по героям: ${k1(p.hero_damage)}`);
    if (p.core && (p.tower_damage || 0) < 800 && dur > 1500) bad.push(`Почти не бил строения: ${k1(p.tower_damage)} урона`);
    if (!p.core && m.parsed && (p.obs_placed || 0) + (p.sen_placed || 0) < 6 && dur > 1500) bad.push(`Мало вардов: ${p.obs_placed || 0} обсерверов и ${p.sen_placed || 0} сентри`);
    if (m.parsed && p.life_state_dead && p.life_state_dead / dur > .18) bad.push(`Провёл мёртвым ${pct(p.life_state_dead / dur)} игры`);
    if (p.laneDg != null && p.laneDg < -1500) bad.push(`Проиграл линию: ${p.laneTxt}`);
    if (p.laneDg != null && p.laneDg > 1500) good.push(`Выиграл линию: ${p.laneTxt}`);
    if (p.kp >= .65) good.push(`Был почти во всех драках: ${pct(p.kp)}`);
    if (b.gold_per_min != null && b.gold_per_min >= .65) good.push(`Хороший фарм: GPM ${p.gold_per_min}`);
    if (b.hero_damage_per_min != null && b.hero_damage_per_min >= .65) good.push(`Много урона: ${k1(p.hero_damage)}`);
    if ((p.deaths || 0) <= 3) good.push(`Мало смертей: ${p.deaths}`);
    return { bad, good };
  }
  function moments(p, m, A){
    if (!m.parsed || !m.tf.length) return [];
    const out2 = [], mates = A.P.filter(x => x.rad === p.rad).map(x => x.i), foes = A.P.filter(x => x.rad !== p.rad), me = short(p.hero_id);
    m.tf.forEach(([st, en, , pl]) => { const s = pl[p.i]; if (!s) return; const td = mates.reduce((a, i) => a + ((pl[i] || [])[1] || 0), 0);
      if (s[0] > 0 && s[1] < td * .12) out2.push([st, -1, `Умер в драке и почти не нанёс урона (${k1(s[1])} из ${k1(td)} урона команды)`]);
      else if (s[0] > 0 && s[4] >= 1) out2.push([st, 1, `Умер, но забрал ${s[4]} ${s[4] === 1 ? "героя" : "героев"} и нанёс ${k1(s[1])} урона`]);
      else if (s[4] >= 2 || (td > 0 && s[1] >= td * .35 && s[1] > 2000)) out2.push([st, 1, `Сильная драка: ${s[4]} убийств, ${k1(s[1])} урона`]);
      else if (s[0] === 0 && s[1] === 0 && s[4] === 0 && td > 3000) out2.push([st, -1, `Команда дралась без него`]); });
    // смерти вне драк — по логам убийств врагов
    const inTf = t => m.tf.some(([st, en]) => t >= st - 6 && t <= en + 6);
    foes.forEach(f => (f.kl || []).forEach(([t, v]) => { if (v === me && !inTf(t)) out2.push([t, -1, `Умер вне драки — лёгкое золото врагу (${hname(f.hero_id)})`]); }));
    return out2.sort((a, b) => a[0] - b[0]).slice(0, 14);
  }

  /* ---------- вывод ---------- */
  // «Игра на герое»: общий процент и из чего он сложился
  const playBox = p => `<div class="ru-play ${p.grade[1]}"><div class="ru-pv"><b>${p.play}%</b><span>${p.grade[0]}</span><small>игра на ${esc(hname(p.hero_id))}</small></div>
      <div class="ru-pp">${p.parts.map(([k, v]) => v == null ? "" : `<div><small>${esc(k)}</small><span class="ru-pb" style="--v:${Math.round(v * 100)}%"><i></i></span><b>${Math.round(v * 100)}</b></div>`).join("")}</div></div>`;
  const metric = (l, v) => `<div class="ru-m"><small>${l}</small><b>${v}</b></div>`;
  function card(p, m, A, main){
    const mk = mistakes(p, m), nm = p.personaname || "Аноним";
    return `<article class="ru-card${main ? " main" : ""}">
      <div class="ru-ch"><img class="ru-hi" alt="" src="${esc(main ? himg(p.hero_id) : hicon(p.hero_id))}"><div><span class="ru-lbl">${main ? "Главный руинер" : "Второе место"}</span><b translate="no">${esc(nm)}</b><small>${esc(hname(p.hero_id))} · ${POS[p.pos] || (p.core ? "кор" : "поддержка")}</small></div>
        <div class="ru-score"><b>${p.harm}</b><small>влияние на поражение</small></div></div>
      ${playBox(p)}
      ${main ? `<p class="ru-why">По статистике сильнее всех потянул вниз: ${esc(why(p, m))} Уверенность модели — <b>${A.conf}%</b>.</p>` : ""}
      <div class="ru-ms">${metric("K / D / A", `${p.kills}/${p.deaths}/${p.assists}`)}${metric("GPM / XPM", `${p.gold_per_min} / ${p.xp_per_min}`)}${metric("Богатство", k1(p.nw))}${metric("Добито крипов", p.last_hits)}${metric("Участие в драках", pct(p.kp))}${metric("Урон по строениям", k1(p.tower_damage))}</div>
      ${mk.bad.length ? `<ul class="ru-l bad">${mk.bad.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${mk.good.length && main ? `<ul class="ru-l good">${mk.good.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    </article>`;
  }
  function table(T, m, A, lost){
    const rows = (lost ? [...T].sort((a, b) => b.harm - a.harm) : T).map(p => `<tr class="ru-row${p.i === cur.me ? " me" : ""}" data-i="${p.i}" tabindex="0" aria-expanded="false" title="Нажми — слоты и тайминги предметов"><td class="ru-th"><img alt="" loading="lazy" src="${esc(hicon(p.hero_id))}"><span><b translate="no">${esc(p.personaname || "Аноним")}</b><small>${esc(hname(p.hero_id))}${p.pos ? " · поз. " + p.pos : ""}</small></span></td>
      <td>${p.kills}/${p.deaths}/${p.assists}</td><td>${p.gold_per_min}</td><td>${p.xp_per_min}</td><td>${k1(p.hero_damage)}</td><td>${k1(p.nw)}</td><td><span class="ru-pl ${p.grade[1]}" title="${esc(p.grade[0])}">${p.play}%</span></td>${lost ? `<td><span class="ru-bar" style="--v:${p.harm}%"><i></i><b>${p.harm}</b></span></td>` : ""}</tr>`).join("");
    return `<div class="ru-tw"><table class="ru-t"><thead><tr><th>Игрок</th><th>K/D/A</th><th>GPM</th><th>XPM</th><th>Урон</th><th>Богатство</th><th title="Насколько хорошо сыграл на своём герое, 0–100%">Игра</th>${lost ? "<th>Вред</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  // раскрытая строка игрока: 6 слотов, рюкзак и нейтралка с минутой сборки, плюс порядок крупных покупок
  function slots(p, nc){
    const tm = t => t == null ? "" : mmss(t), it = (iid, cls) => { const o = D2.itemById(iid); if (!o) return `<span class="ru-it e ${cls || ""}"><i></i><small></small></span>`;
      const t = cls === "nt" ? null : D2.buyTime(p.pl, o.key); return `<span class="ru-it ${cls || ""}" title="${esc(o.name)}"><img alt="" loading="lazy" src="${esc(o.img)}"><small>${tm(t)}</small></span>`; };
    const big = (p.pl || []).map(([t, k]) => { const o = D2.items() && D2.items()[k]; return o && o.cost >= 1400 ? [t, k, o] : null; }).filter(Boolean);
    const seen = new Set(), tl = big.filter(([, k]) => !seen.has(k) && seen.add(k));
    return `<tr class="ru-x"><td colspan="${nc}"><div class="ru-xc"><div class="ru-sl">${[0, 1, 2, 3, 4, 5].map(i => it(p["item_" + i])).join("")}<span class="ru-sep"></span>${[0, 1, 2].map(i => it(p["backpack_" + i], "bp")).join("")}<span class="ru-sep"></span>${it(p.item_neutral, "nt")}</div>
      ${tl.length ? `<div class="ru-tl">${tl.map(([t, k, o]) => `<span title="${esc(o.dname || k)}"><img alt="" loading="lazy" src="${esc(D2.img(o.img))}">${mmss(t)}</span>`).join("")}</div>` : (cur.m && !cur.m.parsed ? `<p class="ru-nt">Тайминги появятся после разбора реплея.</p>` : "")}
      ${p.account_id && p.account_id !== 4294967295 ? `<div class="ru-xa"><button type="button" class="btn btn-ghost" data-acc="${p.account_id}">Профиль игрока</button></div>` : ""}</div></td></tr>`;
  }
  function bindRows(){
    out.querySelectorAll(".ru-row").forEach(tr => { const tog = () => { const nx = tr.nextElementSibling; if (nx && nx.classList.contains("ru-x")){ nx.remove(); tr.classList.remove("open"); tr.setAttribute("aria-expanded", "false"); return; }
        const p = cur.A.P[+tr.dataset.i]; tr.insertAdjacentHTML("afterend", slots(p, tr.children.length)); tr.classList.add("open"); tr.setAttribute("aria-expanded", "true");
        const b = tr.nextElementSibling.querySelector("[data-acc]"); if (b) b.onclick = e => { e.stopPropagation(); D2.player(b.dataset.acc); }; };
      tr.onclick = tog; tr.onkeydown = e => { if (e.key === "Enter" || e.key === " "){ e.preventDefault(); tog(); } }; });
  }
  function render(m){
    const A = analyze(m), top = A.rank[0], sec = A.rank[1];
    cur.A = A; if (cur.acc != null){ const me = A.P.find(p => p.account_id === +cur.acc); cur.me = me ? me.i : -1; } else cur.me = -1;
    clearInterval(rot); art(hbust(top.hero_id), true);
    const gap = Math.abs((m.gold || []).slice(-1)[0] || 0), rosh = m.obj.filter(o => o[1] === "CHAT_MESSAGE_ROSHAN_KILL").length, bld = m.obj.filter(o => o[1] === "building_kill").length;
    const mo = moments(top, m, A);
    out.innerHTML = `
      <div class="ru-sum"><span>Матч <b translate="no">${m.id}</b></span><span>${mmss(m.dur)}</span><span>Победа: <b class="${m.rw ? "rad" : "dire"}">${m.rw ? "Свет" : "Тьма"}</b></span><span>${m.rs} : ${m.ds}</span></div>
      ${cur.me >= 0 ? `<p class="ru-you">${A.L.some(p => p.i === cur.me) ? (top.i === cur.me ? "😬 По статистике руинер — это ты. Бывает! Ниже — что пошло не так." : "Ты был в проигравшей команде — смотри, кто тебя подвёл 👇") : "Ты выиграл этот матч 🎉 Ниже — кто руинил у соперников."}</p>` : ""}
      ${A.best ? `<p class="ru-mvp"><span>🏅 Лучшая игра в матче —</span> <b translate="no">${esc(A.best.personaname || "Аноним")}</b> на ${esc(hname(A.best.hero_id))}: <b>${A.best.play}%</b></p>` : ""}
      <div class="ru-grid">${card(top, m, A, true)}${sec ? card(sec, m, A, false) : ""}</div>
      <h3 class="ru-h3">Матч в цифрах</h3>
      <div class="ru-nums">${metric("Длительность", mmss(m.dur))}${metric("Победила", m.rw ? "Свет" : "Тьма")}${metric("Разница в золоте", k1(gap))}${metric("Драк", m.parsed ? m.tf.length : "—")}${metric("Снесено строений", m.parsed ? bld : "—")}${metric("Рошанов", m.parsed ? rosh : "—")}</div>
      <h3 class="ru-h3">Ключевые моменты — ${esc(hname(top.hero_id))}</h3>
      ${m.parsed ? (mo.length ? `<ol class="ru-mo">${mo.map(([t, s, x]) => `<li class="${s > 0 ? "good" : "bad"}"><time>${mmss(t)}</time><i>${s > 0 ? "+" : "−"}</i><span>${esc(x)}</span></li>`).join("")}</ol>` : `<p class="gempty">Особых моментов не нашли.</p>`)
        : `<div class="ru-parse"><p>Реплей этого матча ещё не разобран — драки, смерти по таймингам и варды появятся после разбора. Обычно это занимает 1–3 минуты.</p><button type="button" class="btn btn-ghost" id="ruParse">Разобрать реплей</button></div>`}
      <h3 class="ru-h3">Проигравшие — ${A.lostRad ? "Свет" : "Тьма"} <small class="ru-hh">нажми на игрока — слоты и тайминги</small></h3>${table(A.L, m, A, true)}
      <h3 class="ru-h3">Победители — ${A.lostRad ? "Тьма" : "Свет"}</h3>${table(A.Wn, m, A, false)}
      <p class="db-note">Оценка — подсказка по статистике, а не приговор: она не видит, кто ошибся на драфте, кто отдал линию и кто кому кричал в микрофон. «Игра на герое» (0–100%) — насколько хорошо игрок сыграл: сравнение с другими игроками на этом же герое (бенчмарки OpenDota, веса зависят от роли), смерти за 10 минут, участие в убийствах, фарм для своей позиции или варды и стаки, а в разобранных матчах — линия против прямого соперника к 10-й минуте. «Влияние на поражение» — обратная величина с поправкой на позицию: ошибки кора стоят дороже. Данные — <a href="https://www.opendota.com/matches/${m.id}" target="_blank" rel="noopener">OpenDota</a>.</p>`;
    const pb = out.querySelector("#ruParse"); if (pb) pb.onclick = () => parse(m.id, pb);
    cur.m = m; bindRows();
    try { localStorage.setItem("ub-ruin", String(m.id)); } catch(e) {}
  }
  async function parse(id, b){
    b.disabled = true; b.textContent = "Разбираем реплей…";
    try { await api("parse", id); } catch(e) {}
    let n = 0; clearInterval(poll);
    poll = setInterval(async () => { n++; try { const m = await api("ruin", id, true); if (m.parsed){ clearInterval(poll); if (cur && cur.id == id) render(m); return; } } catch(e) {}
      if (n >= 12){ clearInterval(poll); if (b.isConnected){ b.disabled = false; b.textContent = "Разобрать реплей"; PROF.toast("Реплей пока не разобран — попробуй через пару минут. Очень старые матчи разобрать нельзя."); } } }, 15000);
  }
  async function analyzeMatch(id, acc){
    clearInterval(poll); cur = { id, acc }; out.innerHTML = `<div class="feed-sk"></div><div class="feed-sk"></div>`;
    try { await Promise.all([heroes(), D2.itemsMeta()]); const m = await api("ruin", id); if (cur.id !== id) return;
      if (m && m.players && m.players.length && m.players.every(p => !p.hero_id)){ out.innerHTML = `<div class="gempty">Матч ещё идёт или данных пока нет. Попробуй после окончания игры.</div>`; return; }
      if (!m || !m.players || m.players.length < 10){ out.innerHTML = `<div class="gempty">В этом матче нет данных об игроках. Проверь номер.</div>`; return; }
      render(m); out.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch(e) { if (cur.id === id) out.innerHTML = `<div class="gempty">${String(e.message) === "404" ? "Матч не найден. Проверь номер." : "Не удалось загрузить матч. Попробуй ещё раз через минуту."}</div>`; }
  }
  async function recent(acc, maybeMatch){
    cur = { acc }; out.innerHTML = `<div class="feed-sk"></div>`;
    try { await heroes(); const list = await api("recent", acc);
      if (!Array.isArray(list) || !list.length){ if (maybeMatch) return analyzeMatch(maybeMatch); out.innerHTML = `<div class="gempty">У игрока нет открытых матчей. Включи в Доте «Общедоступная история матчей».</div>`; return; }
      out.innerHTML = `<h3 class="ru-h3">Последние матчи — выбери проигранный</h3><div class="ru-rec">${list.slice(0, 12).map(x => { const win = (x.player_slot < 128) === x.radiant_win;
        return `<button type="button" class="ru-r ${win ? "w" : "l"}" data-id="${x.match_id}"><img alt="" loading="lazy" src="${esc(hicon(x.hero_id))}"><span><b>${esc(hname(x.hero_id))}</b><small>${x.kills}/${x.deaths}/${x.assists} · ${mmss(x.duration)} · ${new Date(x.start_time * 1000).toLocaleDateString()}</small></span><em>${win ? "Победа" : "Поражение"}</em></button>`; }).join("")}</div>`;
      out.querySelectorAll(".ru-r").forEach(b => b.onclick = () => analyzeMatch(b.dataset.id, acc));
    } catch(e) { if (maybeMatch) return analyzeMatch(maybeMatch); out.innerHTML = `<div class="gempty">Не удалось загрузить профиль. Проверь ссылку.</div>`; }
  }
  function go(v){ const r = parseInput(v); if (r.err){ out.innerHTML = `<div class="gempty">${esc(r.err)}</div>`; return; } if (r.match) analyzeMatch(r.match); else recent(r.player, r.maybeMatch); }

  function open(){
    box = document.getElementById("ruinBox"); if (!box) return;
    if (!built){ built = true; shell(); const q = new URLSearchParams(location.search).get("match"); let last = ""; try { last = localStorage.getItem("ub-ruin") || ""; } catch(e) {}
      if (q && /^\d+$/.test(q)){ box.querySelector("#ruQ").value = q; analyzeMatch(q); } else if (last) box.querySelector("#ruQ").value = last; }
    else if (fieldStop) fieldStop();
  }
  setTimeout(() => { if (typeof curTab !== "undefined" && curTab === "ruin") open(); }, 0);
  function load(id){ open(); const q = box && box.querySelector("#ruQ"); if (q) q.value = id; analyzeMatch(String(id)); }
  return { open, load };
})();
