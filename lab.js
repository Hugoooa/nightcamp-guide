/* ห้องแล็บบิลด์ (สเปก .agent/spec/010-build-lab.md): ดาเมจ/วิ และ ฮีล/วิ ของบิลด์ คิดจากสูตรในโค้ดเกม
   ข้อมูล: lab-data.json (scripts/lab/build_lab_data.py) · สูตร: .agent/tmp/lab/formulas.md + ค่าสดจากเกม 2 ธ.ค. 2026
   (ค่าคงที่ซีซัน 2 จาก s2view.sw) + แพตช์ 4 ธ.ค. 2026
   ส่วนบน = LabEngine (คำนวณล้วน ไม่แตะหน้าเว็บ ใช้กับ node ได้) · ส่วนล่าง = LabUI (หน้าแท็บ #lab)
   ไม่มีการส่งข้อมูลออกจากเครื่อง: ลิงก์แชร์เก็บบิลด์ไว้ในลิงก์เอง ปุ่มดึงจากเกมแค่คัดลอกข้อความ
   ผู้ทำ: Claude sub-agent (จากสเปกของ Claude) · 4 ธ.ค. 2026 */
(function (root) {
  'use strict';
  const ST = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
  const CONF = { v: 'ตรวจกับเกมแล้ว', c: 'จากโค้ดเกม', e: 'ประมาณ' };
  const ACD_CLS = { s: [0.6, 'p'], a: [0.8, 'pa'], z: [1, 1], d: [0.4, 0.4], m: [1, 1], h: [0.8, 0.8], u: [0.5, 0.5], B: [1.2, 1.2], buff: [0.5, 0.5] };
  const INNATE = { water: 'fire', earth: 'wind', fire: 'earth', wind: 'water', holy: 'undead' };
  const MAGIC_WT = ['staff', 'orb', 'book', 'lantern', 'bell'];
  const SLOTS = ['weapon', 'shield', 'hat', 'glasses', 'top', 'pants', 'acc1', 'acc2', 'robe', 'cape'];

  // ====================================================================================================
  // LabEngine
  // ====================================================================================================
  // (the engine is a self-contained factory: the "บิวด์แนะนำ" search runs a copy of it in a Web Worker made from its own text)
  const makeEngine = function () {
    'use strict';
    const ST = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
    const CONF = { v: 'ตรวจกับเกมแล้ว', c: 'จากโค้ดเกม', e: 'ประมาณ' };
    const ACD_CLS = { s: [0.6, 'p'], a: [0.8, 'pa'], z: [1, 1], d: [0.4, 0.4], m: [1, 1], h: [0.8, 0.8], u: [0.5, 0.5], B: [1.2, 1.2], buff: [0.5, 0.5] };
    const INNATE = { water: 'fire', earth: 'wind', fire: 'earth', wind: 'water', holy: 'undead' };
    const SLOTS = ['weapon', 'shield', 'hat', 'glasses', 'top', 'pants', 'acc1', 'acc2', 'robe', 'cape'];
    let D = null, J = {}, MON = {};
    let P0 = null, OVR = {};
    const FK = { crit: 1.4 }; // (a critical's ×1.4 past DEF: stats.js heroHitFrame; the formulas tab may change it)
    function setData(d) {
      // (ตารางค้นด้วยรหัสที่มาจากนอก: ไม่มี prototype เลย ลิงก์ที่ใส่อาชีพ "constructor" หรือ "__proto__" จึงไม่เจออะไร)
      for (const k of Object.keys(d)) if (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) && Object.getPrototypeOf(d[k]) !== null) d[k] = Object.assign(Object.create(null), d[k]);
      D = d; J = Object.create(null); MON = Object.create(null);
      d.jobs.forEach((j) => { J[j.id] = j; });
      d.mons.forEach((m, i) => { m.key = m.id + '@' + i; MON[m.key] = m; });
      P0 = { sw: JSON.parse(JSON.stringify(d.sw)), et: JSON.parse(JSON.stringify(d.et)), ro: {}, st: d.status ? JSON.parse(JSON.stringify(d.status)) : null };
      for (const id in d.sk) P0.ro[id] = d.sk[id].ro;
      OVR = {}; FK.crit = 1.4;
      return d;
    }
    const data = () => D;
    const at = (arr, lv) => (arr && lv > 0 ? arr[Math.min(arr.length, lv) - 1] : null);
    const cap = (L) => Math.min(D.sw.capMax, D.sw.cap0 + D.sw.capLv * L);
    const eff = (v, L) => { const c = cap(L); return Math.min(v, c) + D.sw.over * Math.max(0, v - c); };
    const add = (m, o, k0) => { if (o) for (const k in o) if (typeof o[k] === 'number' && o[k]) m[k] = (m[k] || 0) + o[k] * (k0 || 1); };
    const sk = (id) => D.sk[id];
    const ptsAt = (lv) => { let n = 48; for (let L = 2; L <= lv; L++) n += Math.floor((L - 1) / 5) + 3; return n; };
    const cost1 = (x) => Math.floor((x - 1) / 10) + 2;
    const spent = (b) => ST.reduce((a, s) => { let t = 0; for (let x = 5; x < b[s]; x++) t += cost1(x); return a + t; }, 0);

    function lvOf(b, id) {
      const s = sk(id); if (!s) return 0;
      const v = b.sk && b.sk[id];
      if (v !== undefined && v !== null) return Math.max(0, Math.min(s.max, v | 0));
      return s.free ? 1 : 0;
    }
    function skillPts(b) {
      // แต้มสกิล = Job Lv − 1 + 9 (นักเดินทาง) + (Job สูงสุด − 1) ของอาชีพก่อนหน้า (game-facts: skilltree_core.js)
      const j = J[b.job]; if (!j) return { total: 0, used: 0 };
      let total = (b.jlv || 1) - 1;
      j.path.forEach((p, i) => { if (i < j.path.length - 1) total += (J[p] ? J[p].mj : 10) - 1; });
      let used = 0;
      j.sk.forEach((id) => { const s = sk(id); if (!s) return; used += Math.max(0, lvOf(b, id) - (s.free ? 1 : 0)); });
      return { total, used, left: total - used };
    }

    // ทำความสะอาดบิลด์ที่มาจากนอก (ลิงก์แชร์ รหัสจากเกม ที่เก็บในเครื่อง): ทุกช่องเป็นตัวเลข/รหัสที่รู้จักเท่านั้น
    function norm(b0) {
      const n = (v, lo, hi, d) => { v = +v; return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
      const o = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
      const b = o(b0); if (!J[b.job]) throw new Error('ไม่รู้จักอาชีพ');
      b.v = 1; b.lv = n(b.lv, 1, 99, 60) | 0; b.jlv = n(b.jlv, 1, 50, 1) | 0;
      const bs = o(b.base); b.base = {}; ST.forEach((k) => { b.base[k] = n(bs[k], 1, 99, 5) | 0; });
      const sk0 = o(b.sk); b.sk = {}; for (const k in sk0) if (D.sk[k]) b.sk[k] = n(sk0[k], 0, D.sk[k].max, 0) | 0;
      const ids = (a, ok) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && ok(x)) : []);
      b.auto = Array.isArray(b.auto) ? ids(b.auto, (x) => !!D.sk[x]) : null;
      b.off = ids(b.off, (x) => !!D.sk[x]); b.buffOff = ids(b.buffOff, (x) => !!D.sk[x]);
      const eq0 = o(b.eq); b.eq = {}; SLOTS.forEach((sl) => { if (typeof eq0[sl] === 'string' && D.items[eq0[sl]]) b.eq[sl] = eq0[sl]; });
      b.wdmg = Array.isArray(b.wdmg) && b.wdmg.length === 2 ? b.wdmg.map((x) => n(x, 1, 1e5, 1)) : undefined; if (!b.wdmg) delete b.wdmg;
      b.rows = (Array.isArray(b.rows) ? b.rows : []).filter((r) => r && SLOTS.includes(r.s) && D.opts[r.k])
        .map((r) => { const y = { s: r.s, k: r.k, v: n(r.v, -1e4, 1e4, 0) }; const O = D.opts[r.k];
          if (typeof r.sub === 'string' && (ST.includes(r.sub) || (O.sub && O.sub.includes(r.sub)) || (O.key === 'sk_' && D.sk[r.sub]) || /^[a-z]{2,12}$/.test(r.sub))) y.sub = r.sub;
          if (r.tier != null) y.tier = n(r.tier, 0, 2, 0) | 0; return y; });
      const rv0 = o(b.rv); b.rv = {}; SLOTS.forEach((sl) => { const x = o(rv0[sl]), y = {}; for (const k in x) if (/^[a-zA-Z_]+$/.test(k)) y[k] = n(x[k], -1e4, 1e4, 0); if (Object.keys(y).length) b.rv[sl] = y; });
      b.ref = { weapon: n(o(b.ref).weapon, 0, 20, 0) | 0 };
      const rn0 = o(b.runes); b.runes = {}; for (const k in rn0) if (D.sk[k] && Array.isArray(rn0[k])) b.runes[k] = rn0[k].filter((x) => Array.isArray(x) && D.runes.some((R0) => R0.n === x[0])).slice(0, 2).map((x) => [x[0], n(x[1], 0, 2, 0) | 0]);
      b.cards = (Array.isArray(b.cards) ? b.cards : []).slice(0, 3).map((x) => (D.cards.some((c) => c.id === x) ? x : undefined));
      const pb0 = o(b.pbuf); b.pbuf = {}; for (const k in pb0) if (D.sk[k]) b.pbuf[k] = n(pb0[k], 0, D.sk[k].max, 0) | 0;
      const ex0 = o(b.extra); b.extra = {}; for (const k in ex0) if (/^[a-zA-Z_]+$/.test(k)) { const v = n(ex0[k], -1e4, 1e4, 0); if (v) b.extra[k] = v; }
      const p = o(b.party); b.party = { n: n(p.n, 1, 5, 1) | 0, hurt: n(p.hurt, 0, 5, 1) | 0, hpF: n(p.hpF, 0, 1e7, 0), thr: n(p.thr, 10, 100, 90),
        dmgIn: p.dmgIn == null || p.dmgIn === '' ? null : n(p.dmgIn, 0, 1e7, null), mode: ['heal', 'dmg'].includes(p.mode) ? p.mode : undefined };
      const t = o(b.tgt); b.tgt = { mode: t.mode === 'mon' && MON[t.key] ? 'mon' : 'dummy', key: MON[t.key] ? t.key : '', n: n(t.n, 1, 5, 1) === 5 ? 5 : 1 };
      b.food = (Array.isArray(b.food) ? b.food : []).filter((x) => typeof x === 'string' && (D.dishes || []).some((f) => f.id === x)).slice(0, 2);
      if (!b.food.length) delete b.food;
      if (typeof b.coat !== 'string' || !D.el.includes(b.coat)) delete b.coat;
      // the bag from the import code (feature "จัดชุดจากของที่มี"): item id, refine, option rows [kind, value, sub, tier], its own rolls
      if (Array.isArray(b.bag)) b.bag = b.bag.filter((x) => x && typeof x.i === 'string' && D.items[x.i]).slice(0, 400).map((x) => {
        const y = { i: x.i, r: n(x.r, 0, 20, 0) | 0, o: (Array.isArray(x.o) ? x.o : []).filter((r) => Array.isArray(r) && D.opts[r[0]]).slice(0, 6).map((r) => [r[0], n(r[1], -1e4, 1e4, 0), typeof r[2] === 'string' && /^[a-z_]{2,16}$/.test(r[2]) ? r[2] : null, n(r[3], 0, 2, 0) | 0]) };
        if (x.rv && typeof x.rv === 'object') { const rv = {}; for (const k in x.rv) if (/^[a-zA-Z_]+$/.test(k)) rv[k] = n(x.rv[k], -1e4, 1e4, 0); y.rv = rv; }
        if (typeof x.u === 'string' || typeof x.u === 'number') y.u = String(x.u).slice(0, 40);
        return y; });
      else delete b.bag;
      b.stacks = b.stacks === 0 ? 0 : 1; b.mir = b.mir ? 1 : 0; b.awake = b.awake ? 1 : 0; b.rules = { prMatk: o(b.rules).prMatk === 0 ? 0 : 1 };
      if (b.live) { const L = o(b.live), y = {}; for (const k of ['matk', 'maxHp', 'healK', 'int']) if (L[k] != null) y[k] = Array.isArray(L[k]) ? L[k].slice(0, 2).map((x) => n(x, -1e9, 1e9, 0)) : n(L[k], -1e9, 1e9, 0); b.live = y; }
      return b;
    }
    function defaultBuild(jobId, lv) {
      const j = J[jobId] || D.jobs[0];
      const L0 = Math.max(j.t >= 3 ? 80 : 1, lv || 60); // (ขั้น 3 เปลี่ยนอาชีพได้ที่ Lv 80)
      const b = { v: 1, job: j.id, lv: L0, jlv: j.t >= 3 ? 20 : j.t === 2 ? 40 : j.t === 1 ? 30 : 10, base: { str: 5, agi: 5, vit: 5, int: 5, dex: 5, luk: 5 },
        sk: {}, auto: null, off: [], eq: {}, rows: [], runes: {}, cards: [], pbuf: {}, buffOff: [], extra: {},
        party: { n: 1, hurt: 1, hpF: 0, dmgIn: null, thr: 90 }, tgt: { mode: 'dummy', n: 1 }, mir: 0, awake: 0, rules: { prMatk: 1 } };
      return b;
    }

    // ---------------- what is in hand: the weapon type, one or two hands, a shield that counts (weapons.js loadout) ----------------
    function loadoutOf(b) {
      const W = b.eq && D.items[b.eq.weapon], t = (W && W.wt) || 'sword', T = (D.wtypes && D.wtypes[t]) || {}; // (มือเปล่า: เกมนับเป็นดาบ)
      const sh = !!(b.eq && D.items[b.eq.shield] && T.h !== 2);
      return { t, T, sh };
    }
    const tokOk = (tok, L) => (tok === 'shield' ? L.sh : tok === 'oneh' ? L.T.h === 1 && !!L.T.m : tok === 'free' ? L.T.h === 1 && !L.sh : tok === 'melee' ? !!L.T.m : L.t === tok);
    // สกิลที่ต้องใช้อาวุธบางแบบ: ถืออาวุธผิดแบบ เกมนับสกิลนั้นเป็นเลเวล 0 (ทั้งตัวสกิลและผลติดตัว)
    function weaponOk(b, id, L) { const R = D.wr && D.wr[id]; if (!R || !R.n || !R.n.length) return true; L = L || loadoutOf(b); return R.n.some((t) => tokOk(t, L)); }
    function weaponBonus(b, id, L) { const R = D.wr && D.wr[id]; if (!R || !R.b || !R.b.length) return false; L = L || loadoutOf(b); return weaponOk(b, id, L) && R.b.some((t) => tokOk(t, L)); }
    const lvU = (b, id) => (weaponOk(b, id) ? lvOf(b, id) : 0);

    // ---------------- gear ----------------
    function gearOf(b) {
      const g = {}, worn = [], setN = {}, L = loadoutOf(b);
      let W = null;
      for (const sl of SLOTS) {
        const id = b.eq && b.eq[sl]; const it = id && D.items[id]; if (!it) continue;
        worn.push({ sl, id, it });
        if (sl === 'weapon') W = it;
        if (it.set) setN[it.set] = (setN[it.set] || 0) + 1;
        if (sl === 'shield' && !L.sh) continue; // (อาวุธสองมือ: ค่าของโล่ไม่นับ)
        add(g, it.st); if (b.rv && b.rv[sl]) add(g, b.rv[sl]); // (ค่าสุ่มของชิ้นนี้ เช่น HP −4)
      }
      return { g, worn, W, setN, L };
    }

    // ---------------- every mod, with where it came from ----------------
    function modsOf(b, gear) {
      const m = {}, src = [], fx = [];
      const put = (o, from, k0) => { if (!o) return; add(m, o, k0); for (const k in o) if (typeof o[k] === 'number' && o[k]) src.push({ k, v: o[k] * (k0 || 1), from }); };
      const j = J[b.job], W = gear.W, wt = W && W.wt;
      // passives of every skill the character has (a skill locked by the weapon in hand counts 0)
      for (const id of j.sk) {
        const s = sk(id), lv = lvU(b, id); if (!s || !lv) continue;
        const full = b.stacks !== 0 && (s.passS || s.passSW); // (สกิลที่ขึ้นกับสแตก เช่น วิญญาณ: คิดตอนสแตกเต็ม)
        const P = full ? s.passS : s.pass, PW = full ? s.passSW : s.passW;
        if (P) put(at(P, lv), s.n + (full ? ' (สแตกเต็ม)' : ''));
        if (PW && wt && PW[wt]) put(at(PW[wt], lv), s.n + (full ? ' (สแตกเต็ม)' : ''));
      }
      // own buffs (on unless switched off) and friends' buffs (pbuf), blessing family never adds up
      const bufs = {};
      for (const id of j.sk) { const s = sk(id), lv = lvU(b, id); if (s && s.k === 'buff' && lv && !(b.buffOff || []).includes(id) && (s.buff || s.buffW || s.buffS || s.buffSW)) bufs[id] = { lv, who: 'self' }; }
      for (const id in (b.pbuf || {})) { const lv = b.pbuf[id] | 0; if (lv > 0 && sk(id) && (!bufs[id] || bufs[id].lv < lv)) bufs[id] = { lv, who: 'friend' }; }
      if (bufs.bi_clementia) delete bufs.blessing;
      if (bufs.bi_canto) delete bufs.pr_agi;
      for (const id in bufs) {
        const s = sk(id), lv = bufs[id].lv;
        const full = b.stacks !== 0 && (s.buffS || s.buffSW);
        const B0 = full ? s.buffS : s.buff, BW = full ? s.buffSW : s.buffW;
        let o = B0 ? at(B0, lv) : (BW && wt && BW[wt] ? at(BW[wt], lv) : null);
        if (!o) continue;
        o = Object.assign({}, o);
        if (s.p4 && b.rules && !b.rules.prMatk) delete o.matk; // (ก่อนแพตช์ 4 ธ.ค.)
        if (id === 'bi_clementia' || id === 'bi_canto') { const ex = Math.floor((bufs[id].who === 'self' ? b.jlv : 0) / 10); for (const k of ['str', 'int', 'dex', 'agi']) if (o[k]) o[k] += ex; }
        put(o, s.n + (bufs[id].who === 'friend' ? ' (เพื่อน)' : ''));
      }
      // gear option rows, as the game adds them up (gearopts.js rowMods + wbag.js rowEffects): only pieces that carry rows
      // (instance pieces) · STR..LUK rows of armour/hat/accessory capped together, the weapon's own rows whole
      const rm = {}, cap = D.rowCap || {};
      for (const r of (b.rows || [])) {
        const it = b.eq && D.items[b.eq[r.s]], O = D.opts[r.k];
        if (!r || !O || !it || it.ni) continue;
        const v = O.vals ? O.vals[Math.max(0, Math.min(O.vals.length - 1, r.tier | 0))] : (+r.v || 0);
        if (!O.key) { // (old kinds: on the weapon they act through its effects, on armour only STR..LUK counts)
          if (r.s === 'weapon') {
            if (r.k === 'atk' || r.k === 'crit') put({ [r.k]: +r.v || 0 }, 'ออฟอาวุธ ' + O.th);
            else if (r.k === 'aspd') put({ aspd: +r.v || 0 }, 'ออฟอาวุธ ' + O.th);
            else if (r.k === 'stat' && r.sub) put({ [r.sub]: +r.v || 0 }, 'ออฟอาวุธ ' + O.th);
            else if (r.k === 'race' && r.sub) fx.push({ t: 'vsRace', race: r.sub, pct: +r.v || 0 });
            else if (r.k === 'el' && r.sub) fx.push({ t: 'vsEl', els: [r.sub], pct: +r.v || 0 });
          } else if (r.k === 'stat' && r.sub) rm[r.sub] = (rm[r.sub] || 0) + (+r.v || 0);
          continue;
        }
        const k = O.key.endsWith('_') ? O.key + (r.sub || '') : O.key;
        rm[k] = (rm[k] || 0) + (O.key === 'imm_' ? 1 : v);
      }
      for (const k in cap) if (rm[k] > cap[k]) rm[k] = cap[k];
      put(rm, 'ออฟชั่นเสริมของชุด');
      // the weapon's own abilities (wabil.js): stat / mods / aspd change the numbers, the rest act on hits
      for (const a of ((W && W.ab) || [])) {
        if (a.t === 'aspd') put({ aspd: a.v }, 'ความสามารถอาวุธ');
        else if (a.t === 'stat' || a.t === 'mods') { const o = {}; for (const k in a) if (k !== 't') o[k] = a[k]; put(o, 'ความสามารถอาวุธ'); }
        else fx.push(a);
      }
      // refine: weapon ATK +4% a level (refine.js) · magic weapon MATK % (magicgear.js: 20 for each time over the type's first weapon, 4 a refine level)
      const ref = W && !W.ni ? (b.ref && b.ref.weapon) || 0 : 0; // (ตีบวกได้เฉพาะชิ้นที่เป็นของชิ้นจริง)
      if (W && ref) put({ atk: 4 * ref }, 'ตีบวกอาวุธ +' + ref);
      if (W && W.mg && W.dmg) {
        const a = (W.dmg[0] + W.dmg[1]) / 2, a0 = D.starter[wt] || a, pct = 20 * Math.max(0, a / a0 - 1) + 4 * ref;
        if (pct > 0) put({ matk: pct }, 'อาวุธเวท');
      }
      // outfit sets (outfits.js): the top and the trousers of one set, no long robe; with its accessory the bigger bonus
      { const e = b.eq || {}; for (const id in (D.of || {})) { const O = D.of[id]; if (!e.robe && e.top === O.top && e.pants === O.pants) { const two = e.acc1 === O.acc || e.acc2 === O.acc; put(O.bonus[two ? 1 : 0], 'ชุด ' + ((D.sets[id] && D.sets[id].tx) ? id : id) + (two ? ' ครบ 3 ชิ้น' : ' ครบ 2 ชิ้น')); break; } } }
      // sets: the line bonus by piece count and the set passive when every piece is worn
      for (const sid in gear.setN) {
        const S = D.sets[sid]; if (!S) continue; const n = gear.setN[sid];
        if (S.b) { const best = Object.keys(S.b).map(Number).filter((x) => x <= n).sort((a, c) => c - a)[0]; if (best) put(S.b[best], 'เซ็ต ' + sid + ' ' + best + ' ชิ้น'); }
        if (S.m && n >= 3) put(S.m, 'เซ็ต ' + sid + ' (ผลพิเศษ)');
      }
      // cards (P slots: the strongest of the same key only)
      const cm = {};
      for (const cid of (b.cards || []).slice(0, 3)) { const c = D.cards.find((x) => x.id === cid); if (c && c.m) for (const k in c.m) cm[k] = Math.max(cm[k] || 0, c.m[k]); }
      put(cm, 'การ์ด');
      // the awakening's perk (class 3) while awake
      const c3 = D.c3[b.job];
      if (b.awake && c3 && c3.perk) put(c3.perk, 'ร่างตื่น');
      // a meal and a drink (cooking.js DISHES: one food and one drink at a time; atk / matk %, taken, hpReg / spReg %)
      { const seen = {}; for (const id of (Array.isArray(b.food) ? b.food : [])) { const f = (D.dishes || []).find((x) => x.id === id); if (f && !seen[f.dr]) { seen[f.dr] = 1; put(f.b, 'อาหาร ' + f.n); } } }
      put(b.extra, 'ใส่เอง (อื่น ๆ)');
      return { m, src, fx };
    }

    // ---------------- line resonance (skilltree.js lineInfo): levels put into a line → tier I/II/III = +10/20/30% to its skills ----------------
    // บัฟที่เปลี่ยนธาตุการโจมตี (NC.SKILLS[id].enchant ในเกม 4 ธ.ค.)
    const ENCH = { pr_aspersio: 'holy', dk_fury: 'fire', as_edp: 'poison', pal_zeal: 'holy', bi_battlehymn: 'holy', lk_faith: 'holy' };
    function resOf(b, j) {
      const LN = D.lines; if (!LN || !LN.jobs[b.job]) return {};
      let job = b.job, JJ = LN.jobs[job];
      if (JJ.tier === 3 && JJ.from && LN.jobs[JJ.from]) { job = JJ.from; JJ = LN.jobs[job]; } // (ขั้น 3 ใช้สายของอาชีพขั้น 2)
      const F = JJ.tier === 2 ? JJ.from : null, lv = {};
      for (const id of j.sk) { const x = LN.sk[id]; if (!x || !x[1]) continue; const g = x[1] + ':' + x[0]; lv[g] = (lv[g] || 0) + lvOf(b, id); } // (ระดับดิบ: NC.lineInfo นับสกิลที่อาวุธล็อกด้วย)
      const lines = (jb) => ((LN.jobs[jb] && LN.jobs[jb].lines) || []).map((l) => jb + ':' + l[0]);
      const children = (g) => (JJ.tier === 2 ? (JJ.lines || []).filter((l) => l[1] && F + ':' + l[1] === g).map((l) => job + ':' + l[0]) : []);
      const all = [...lines(F || job), ...(F ? lines(job) : [])], tier = {};
      for (const g of all) {
        const [jb, key] = g.split(':'), L = (LN.jobs[jb].lines || []).find((l) => l[0] === key);
        let n = lv[g] || 0;
        if (L && L[1]) n += lv[F + ':' + L[1]] || 0; else { const c = children(g).map((x) => lv[x] || 0); if (c.length) n += Math.max(...c); }
        tier[g] = [15, 30, 45].filter((t) => n >= t).length;
      }
      const by = {};
      for (const id of j.sk) { const x = LN.sk[id]; if (!x || !x[1] || (x[1] !== job && x[1] !== F)) continue; by[id] = x[0] === 'multi' ? Math.max(0, ...all.map((g) => tier[g] || 0)) : tier[x[1] + ':' + x[0]] || 0; }
      return by;
    }

    // ---------------- derived numbers (season-2 sheet, as online): the season-1 frame + its wraps, then S2Sheet.apply ----------------
    const R = Math.round;
    function derive(b) {
      const j = J[b.job], L = b.lv | 0, gear = gearOf(b), { m, src, fx } = modsOf(b, gear), g0 = gear.g, sw = D.sw;
      const W = gear.W || { wt: (j.wt && j.wt[0]) || 'sword', dmg: [1, 1] };
      const wdmg = (b.wdmg && b.wdmg.length === 2 && b.wdmg[0] > 0) ? b.wdmg : (W.dmg || [1, 1]);
      const wt = W.wt || 'sword';
      // the mods folded into the gear's numbers (skilltree.js PRE_FLAT / PRE_PCT)
      const g = Object.assign({}, g0);
      for (const k of ['str', 'agi', 'vit', 'int', 'dex', 'luk', 'hit', 'flee', 'def', 'mdef', 'hp', 'sp']) if (m[k]) g[k] = (g[k] || 0) + m[k];
      for (const k of ['atk', 'skill', 'crit', 'spd', 'cdr']) if (m[k]) g[k] = (g[k] || 0) + m[k] / 100;
      const S = {};
      ST.forEach((k) => { S[k] = (b.base[k] || 5) + (g[k] || 0); });
      const ranged = W.ra != null ? !!W.ra : !!(W.rg && ['bow', 'xbow', 'pistol', 'shotgun'].includes(wt));
      const main = ranged ? 'dex' : 'str';
      const lvM = lvU(b, 'mastery'), lvBody = lvU(b, 'body'), lvMind = lvU(b, 'mind');
      const batk = R(sw.atk * eff(S[main], L) + sw.lv * L + lvM * 4 + R(m.batk || 0));
      const magicW = !!W.mg;
      const w1 = sw.w1 && sw.w1[wt];
      const watk = !magicW && w1 !== undefined && w1 !== 1 ? wdmg.map((x) => R(x * w1)) : wdmg.slice();
      const blessK = b.mir ? 1.15 : 1;
      const atkMul = (1 + (g.atk || 0)) * blessK;
      const skillMul = 1 + (g.skill || 0);
      // MATK: season-1 [INT + ⌊INT/7⌋², INT + ⌊INT/5⌋²] × (1 + MATK%) rounded, its ratio to the raw one carries every % into
      // the season-2 base (1.6 eff(INT) + 0.6 L) ±10% + weapon dmg × wm (s2sheet.js apply)
      const I = S.int, raw = [I + Math.floor(I / 7) ** 2, I + Math.floor(I / 5) ** 2];
      let s1 = m.matk ? raw.map((v) => R(v * (1 + m.matk / 100))) : raw.slice();
      if (blessK !== 1) s1 = s1.map((v) => R(v * blessK));
      const M = sw.matk * eff(S.int, L) + sw.lv * L;
      const wm = magicW ? 1 : ((sw.wm && sw.wm[wt]) || 0);
      const wavg = (wdmg[0] + wdmg[1]) / 2, a0 = D.starter[wt] || wavg;
      const wref = !W.ni ? (b.ref && b.ref.weapon) || 0 : 0;
      const wpct = !magicW && wm > 0 && W.dmg ? Math.max(0, (20 * Math.max(0, wavg / a0 - 1) + 4 * wref) * wm) : 0;
      const m0 = m.matk || 0, pk = wpct > 0 ? (1 + (m0 + wpct) / 100) / (1 + m0 / 100) : 1;
      const liveM = raw[0] + raw[1], mk = liveM > 0 ? (R(s1[0] * pk) + R(s1[1] * pk)) / liveM : 1;
      const mm = mk;
      const matk = [R((M * (1 - sw.matkRoll) + wdmg[0] * wm) * mk), R((M * (1 + sw.matkRoll) + wdmg[1] * wm) * mk)];
      // บวกตรงท้ายสูตร (s2sheet.js apply): ชำนาญคทา + ถือคทา/ลูกแก้ว = ATK ตัว × 2% × เลเวล · ตะเกียงแกว่ง + ถือตะเกียง = AGI ทั้งหมด
      const smLv = lvU(b, 'mg_staffmastery'), lsLv = lvU(b, 'wl_swing');
      if (smLv > 0 && (wt === 'staff' || wt === 'orb')) { const a = R(batk * 0.02 * smLv); matk[0] += a; matk[1] += a; }
      if (lsLv > 0 && wt === 'lantern') { const a = R(Math.max(0, S.agi)); matk[0] += a; matk[1] += a; }
      // HP: season-1 frame + flat HP, × HP% (skilltree.js), the newbie boost (newbie.js), then the S2 VIT soft cap
      const coreHp = (LL) => R((35 + LL * j.hp + LL * LL * 0.04) * (1 + S.vit / 100) * (1 + lvBody * 0.02));
      let hp = coreHp(L) + (g.hp || 0);
      const hp0 = hp; // (deriveFrame's maxHp: its natural recovery is worked out from this one)
      if (m.hpPct) hp = R(hp * (1 + m.hpPct / 100));
      const hpPre = hp;
      const NB = D.newbie || { full: 15, gone: 25, hp: 3, dmg: 2 };
      const share = (LL) => Math.min(1, Math.max(0, (NB.gone - LL) / (NB.gone - NB.full)));
      const nbHp = (LL) => 1 + (NB.hp - 1) * share(LL);
      { const core = coreHp(L); let boosted = core; const k = nbHp(L); if (k !== 1) boosted = R(core * k);
        if (L > NB.full) boosted = Math.max(boosted, R(coreHp(NB.full) * nbHp(NB.full)));
        if (boosted !== core) hp = hp + boosted - core; }
      const maxHp = R((hp * (1 + sw.hp * eff(S.vit, L))) / (1 + sw.hp * S.vit));
      // natural recovery a second (stats.js deriveFrame; × hpReg % skilltree.js; × the newbie boost's share newbie.js); half while fighting (entities.js)
      let hpRegen = ((1 + hp0 / 200 + S.vit / 5) / 6) * (1 + lvBody * 0.1);
      if (m.hpReg) hpRegen *= 1 + m.hpReg / 100;
      if (hp !== hpPre && hpPre > 0) hpRegen *= hp / hpPre;
      const newbieK = 1 + (NB.dmg - 1) * share(L);
      let maxSp = R((10 + L * j.sp + L * L * 0.01) * (1 + S.int / 100) * (1 + lvMind * 0.02)) + (g.sp || 0);
      let spRegen = ((1 + maxSp / 100 + S.int / 6) / 4) * (1 + lvMind * 0.1);
      if (m.spReg) spRegen *= 1 + m.spReg / 100;
      if (m.spPct) maxSp = R(maxSp * (1 + m.spPct / 100));
      // critical: season-1 (LUK × 0.3 + gear + the weapon's own), then LUK' in place of LUK
      const c1 = R(1 + S.luk * 0.3 + ((g.crit || 0) + (W.cr || 0)) * 100);
      const crit = R(c1 - 0.3 * S.luk + sw.crit * eff(S.luk, L));
      // attack speed: the stats' share (NC.ASPD_STAT) × aspd% (cap 2.5) × the free hand / paladin (weapons.js), then
      // the S2 share in place of the stats' one, all of it allAspdCap at most
      const AS = D.aspdStat || { agi: 0.004, dex: 0.001, cap: 1.5 }, ACAP = D.aspdCap || 2.5;
      const liveA = Math.min(AS.cap, 1 + S.agi * AS.agi + S.dex * AS.dex);
      let a1 = liveA;
      if (m.aspd) a1 = Math.min(ACAP, a1 * (1 + m.aspd / 100));
      let wk = 0; if (gear.L.T.h === 1 && gear.L.T.m && !gear.L.sh) wk += 5; if ((b.job === 'paladin' || j.path.includes('paladin')) && !gear.L.sh) wk += 10;
      if (wk) a1 = Math.min(ACAP, a1 * (1 + wk / 100));
      const newA = Math.min(sw.aspdCap, 1 + sw.aspd * eff(S.agi, L));
      const aspdMul = liveA > 0 ? Math.min(sw.allAspdCap, (a1 * newA) / liveA) : a1;
      const cdr = Math.min(0.6, g.cdr || 0);
      // (หัวใจเตาหลอม fm_forge: ร่ายเร็วขึ้น 0.25% ต่อ VIT ฐาน+ที่อัป+จากสกิล/ของ ไม่รวมสเตตัสชุด: jobs3_skills_a.js forgeVit)
      const castRed = Math.min(60, (m.castRed || 0) + (lvU(b, 'fm_forge') > 0 ? ((b.base.vit || 0) + (m.vit || 0)) * 0.25 : 0));
      const castRow = Math.min((D.rowCap && D.rowCap.cast) || 30, m.cast || 0);
      const acdCut = Math.min(0.5, cdr + (m.acd || 0) / 100);
      const healK = 1 + (m.heal || 0) / 100;
      const elDmg = {}; for (const k in m) if (k.startsWith('el_')) elDmg[k.slice(3)] = m[k];
      const powK = (D.jobPower && D.jobPower[b.job]) || 1;
      const bj = D.basicJob || {}, basicJobK = bj[b.job] != null ? bj[b.job] : (j.t >= 3 && bj[j.path[j.path.length - 2]] != null ? bj[j.path[j.path.length - 2]] : 1);
      // the worn weapon's carry for swing-only builds: +3.5% a refine level, +2 / 4 / 7% a row by its grade (rotiming.js carryOf)
      let carry = 0; if (gear.W && !gear.W.ni) { carry += ((b.ref && b.ref.weapon) || 0) * 0.035; for (const r of (b.rows || [])) if (r.s === 'weapon') carry += [0.02, 0.04, 0.07][r.tier | 0] || 0; }
      // ธาตุของการโจมตี: ธาตุอาวุธ → ลูกแก้วกับสกิลธาตุ (jobs3_skills_a) → บัฟเคลือบธาตุที่เปิดอยู่ทับทั้งหมด (skilltree.js enchant)
      let atkEl = (W && W.el) || 'neutral';
      if (wt === 'orb' && lvU(b, 'fm_orbfire') > 0) atkEl = 'fire';
      if (wt === 'orb' && lvU(b, 'im_winter') > 0) atkEl = 'water';
      for (const id of j.sk) { const en = ENCH[id], s = sk(id); if (en && s && lvU(b, id) > 0 && !(b.buffOff || []).includes(id)) atkEl = en; }
      for (const id in (b.pbuf || {})) if (ENCH[id] && b.pbuf[id]) atkEl = ENCH[id];
      // เคลือบอาวุธ (น้ำมันธาตุ bl_oil_<ธาตุ> online: the server's buff): the weapon's element while it lasts (ประมาณ: which one wins over a skill's enchant is the server's)
      if (b.coat && D.el.includes(b.coat)) atkEl = b.coat;
      // defence (stats.js deriveFrame, then season 2's sheet takes VIT's soft DEF and LUK's perfect dodge out: s2sheet.js apply)
      const robe = b.eq && D.items[b.eq.robe];
      const def = { flee: L + S.agi + (g.flee || 0), mdef: Math.min(90, g.mdef || 0), vdef: Math.max(0, m.vdef || 0), imdef: Math.floor(S.int * 0.5) + (m.imdef || 0),
        pdodge: Math.max(0, m.pdodge || 0), armorEl: (robe && robe.el) || 'neutral', hpRegen, spRegen,
        leechPct: (m.leech || 0) + fx.filter((a) => a.t === 'leech').reduce((a, c) => a + (+c.pct || 0), 0) };
      // ปลดขีดจำกัด (Breaking Point, skills_v21.js statDerive): no DEF, MDEF, soft DEF / MDEF and no natural HP recovery while it is on
      if (m.unlimit) { def.mdef = 0; def.vdef = 0; def.imdef = 0; def.hpRegen = 0; }
      // ตีธรรมดาที่เข้า: พาสซีฟชำนาญอาวุธคูณดาเมจ + ดาบออร่าบวกตรง (skills_v21.js NC.basicHits ที่ skilltree.js เรียกหลังตีเข้า ก่อนตัวคูณชั้นนอก;
      // jobs3: เชือกคม pp_edge ถือสายใย, ชำนาญคบไฟ lk_torchmastery ถือคบไฟ ×1.2 กับอมตะ/ผี/มืด)
      const bOn = (id) => { const s = sk(id); return !!s && s.k === 'buff' && lvU(b, id) > 0 && !(b.buffOff || []).includes(id) ? lvU(b, id) : 0; };
      const melee = !magicW && wt !== 'bow';
      const basicM = { k: 1, flat: 0, dark: 1, why: [] };
      { const add = (x, why) => { if (x && x !== 1) { basicM.k *= x; basicM.why.push(why); } };
        const ph = lvU(b, 'pal_holyblade'), sm = lvU(b, 'mg_staffmastery'), pm = lvU(b, 'pr_macemastery'), ab = bOn('kn_aurablade'); // (ระดับที่ใช้ได้กับอาวุธในมือ: NC.skillLv ของเกมมีตัวกรองอาวุธ)
        if (melee && ph) add(1 + ph * 0.04, 'ดาบศักดิ์สิทธิ์ +' + ph * 4 + '%');
        if (magicW && sm) add(1 + sm * 0.04, 'ชำนาญคทา +' + sm * 4 + '%');
        if (pm) add(1 + pm * 0.03, 'ชำนาญกระบอง +' + pm * 3 + '%');
        const pe = lvU(b, 'pp_edge'); if (pe && wt === 'wire') add(1 + pe * 0.04, 'เชือกคม +' + pe * 4 + '%');
        const tm = lvU(b, 'lk_torchmastery'); if (tm && wt === 'torch') { add(1 + tm * 0.03, 'ชำนาญคบไฟ +' + tm * 3 + '%'); basicM.dark = 1.2; }
        if (ab) basicM.flat = ab * 6 + Math.floor(L / 4);
        const ds = lvU(b, 'ar_doubleshot'); if (wt === 'bow' && ds >= 5) basicM.dblK = 1.1 * (ds >= 10 ? 0.9 + 0.1 * 1.5 : 1); // (ยิงเบิ้ลแรงขึ้น ×1.1, Lv10: 10% ของทีเบิ้ล ×1.5)
        const rv = lvU(b, 'ro_vital'); if (D.wtypes && D.wtypes[wt] && D.wtypes[wt].pair && rv >= 10) basicM.critK = 1.1; } // (มือคู่ คริ ×1.1)
      return {
        job: j, L, S, cap: cap(L), atkEl, eff: ST.reduce((o, k) => (o[k] = eff(S[k], L), o), {}), W, wt, wdmg, ranged, magicW,
        batk, watk, atkMul, skillMul, M, wm, wpct, mm, matk, matkAvg: (matk[0] + matk[1]) / 2, blessK,
        maxHp, maxSp, hit: L + S.dex + (g.hit || 0), crit, critDmg: Math.min(100, m.critDmg || 0),
        aspdMul, cdr, castRed, castRow, castFixed0: !!m.castFixed0, acdCut, acdRow: Math.min(50, m.acd || 0), healK, elDmg,
        pen: Math.min(50, m.pen || 0), mpen: Math.min(50, m.mpen || 0), bossDmg: m.bossDmg || 0,
        pierceDef: m.pierceDef || 0, pierceMdef: m.pierceMdef || 0, powK, newbieK, fx, loadout: gear.L, basicJobK, carry, basicM, res: resOf(b, j),
        taken: Math.min(80, m.taken || 0), def: m.unlimit ? 0 : Math.min(90, g.def || 0), vsDark: m.vsDark || 0, dbl: m.dbl || 0, leech: m.leech || 0,
        mods: m, src, gear, lv: { mastery: lvM, body: lvBody, mind: lvMind },
        flee: def.flee, mdef: def.mdef, vdef: def.vdef, imdef: def.imdef, pdodge: def.pdodge, armorEl: def.armorEl, hpRegen: def.hpRegen, spRegen: def.spRegen, leechPct: def.leechPct,
      };
    }

    // ---------------- the target (stats.js monsterStats + its wraps: fleeease, monscale, balance_1018, endgame_audit) ----------------
    function baseHp(lv) { const A = D.hpA; lv = Math.max(1, Math.min(99, lv)); for (let i = 1; i < A.length; i++) { const [l0, h0] = A[i - 1], [l1, h1] = A[i]; if (lv <= l1) return Math.round((h0 + (h1 - h0) * (lv - l0) / (l1 - l0)) / 5) * 5; } return A[A.length - 1][1]; }
    const along = (pts, lv) => { if (!pts || !pts.length) return 1; if (lv <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) { const [l1, k1] = pts[i], [l0, k0] = pts[i - 1]; if (lv <= l1) return k0 + ((k1 - k0) * (lv - l0)) / (l1 - l0); } return pts[pts.length - 1][1]; };
    // o: { lv, n } in place of the monster's own level and the swarm size (ยืนรับได้กี่วิ: 5 monsters of the hero's level)
    function targetOf(b, o) {
      const t = b.tgt || {}; let lv = b.lv, el = 'neutral', K = [1, 1, 1, 1, 1, 1], ar = null, n = t.n || 1, name = 'หุ่นทดสอบ', map = '', id = '', ae = 'neutral', ai = 'melee', mg = 0, ic = null;
      if (t.mode === 'mon' && MON[t.key]) { const mo = MON[t.key]; lv = Math.round((mo.lv[0] + mo.lv[1]) / 2); el = mo.el; K = mo.k; ar = mo.ar; name = mo.n; map = mo.map; id = mo.id; ae = mo.ae || 'neutral'; ai = mo.ai || 'melee'; mg = mo.mg || 0; ic = mo.ic; }
      if (o && o.lv) lv = o.lv; if (o && o.n) n = o.n;
      const [defK, mdefK, agiK, hpK, atkK] = K, dexK = K[5] != null ? K[5] : 1, chest = /^chest_/.test(id);
      const MS = D.monScale || {}, BL = D.bal1018 || {};
      let hp = Math.max(1, Math.round(hpK * baseHp(lv)));
      if (!chest) { hp = Math.max(1, Math.round(hp * along(MS.hp, lv) * (MS.all || 1))); const h = along(BL.HP, lv); if (h !== 1) hp = Math.max(1, Math.round(hp * h)); }
      const a = atkK * (6 + 2.2 * lv); let atk = [Math.round(a * 0.8), Math.round(a * 1.2)];
      if (!chest) { const k1 = along(BL.ATK, lv); if (k1 !== 1) atk = atk.map((v) => Math.max(1, Math.round(v * k1))); const k2 = along(MS.atk, lv); if (k2 !== 1) atk = atk.map((v) => Math.round(v * k2)); }
      return { name, map, id, lv, el, ar, n, def: Math.min(60, Math.round(defK * lv * 0.4)), vdef: Math.round(defK * lv * 0.3),
        mdef: Math.min(60, Math.round(mdefK * lv * 0.3)), imdef: Math.round(lv * 0.2), flee: Math.round(lv + lv * agiK * (D.monFleeK != null ? D.monFleeK : 0.7)),
        hp, atkR: atk, atk: (atk[0] + atk[1]) / 2, dummy: t.mode !== 'mon', hit: Math.round(lv + lv * dexK), atkEl: ae, ai, mg, ic };
    }
    function elMod(el, def, innate) {
      if (innate && INNATE[el] === def) return 1.5;
      const i = D.el.indexOf(el || 'neutral'), k = D.el.indexOf(def || 'neutral');
      return Math.max(0, (D.et[i < 0 ? 0 : i][k < 0 ? 0 : k]) / 100);
    }

    // ---------------- one hit (expected value), with every step labelled ----------------
    // the game: stats.js heroHitFrame (MATK roll / weapon roll, hit rate, critical ×1.4 past DEF) and its wraps on the damage:
    // skilltree (element %, critical %, vs dark, double basic hits), weapons (the weapon's skill bonus), wabil (vs element ...),
    // rotiming (the skill's hidden factor), rebalance (job power), gearopts (pierce, bosses, one skill's row), newbie
    function hitOf(d, tg, o) {
      // o: {mul, el, magic, skill, sid, ro, c3, label, hitBonus, sure}
      const steps = [], el = o.el || d.atkEl || 'neutral';
      const innate = !!o.sid && sk(o.sid) && sk(o.sid).el === el;
      const mod = elMod(el, tg.el, innate);
      const ark = tg.ar && D.arm.k[tg.ar] ? (o.magic ? D.arm.k[tg.ar].magic : 1) : 1;
      let pLand = 0;
      let v, rg = null; // (rg: the range one hit can land in before the wraps: [low, high] and a critical's [low, high])
      if (o.magic) {
        pLand = mod > 0 ? 1 : 0;
        v = d.matkAvg; steps.push(['MATK เฉลี่ย', Math.round(v)]);
        v *= o.mul; steps.push(['× สกิล ' + Math.round(o.mul * 100) + '%', Math.round(v)]);
        if (o.skill && d.skillMul !== 1) { v *= d.skillMul; steps.push(['× พลังสกิล ' + d.skillMul.toFixed(2), Math.round(v)]); }
        v *= mod; steps.push(['× ธาตุ ' + (D.elTh[el] || el) + '→' + (D.elTh[tg.el] || tg.el) + ' ' + Math.round(mod * 100) + '%', Math.round(v)]);
        if (ark !== 1) { v *= ark; steps.push(['× เกราะ ' + tg.ar + ' (เวท) ' + ark, Math.round(v)]); }
        const pk = (1 - d.mpen / 100) * (1 - Math.min(100, d.pierceMdef) / 100), md = tg.mdef * pk, im = tg.imdef * (1 - d.mpen / 100);
        v = v * (1 - md / 100) - im; steps.push(['× MDEF มอน ' + Math.round(md) + '% − ' + Math.round(im), Math.round(v)]);
        v = mod > 0 ? Math.max(1, v) : 0;
        const one = (x) => (mod > 0 ? Math.max(1, x * o.mul * (o.skill ? d.skillMul : 1) * mod * ark * (1 - md / 100) - im) : 0);
        rg = { lo: one(d.matk[0]), hi: one(d.matk[1]), clo: 0, chi: 0, pc: 0, ph: 1 };
      } else {
        const lo = d.watk[0] + (d.watk[1] - d.watk[0]) * Math.min(0.9, d.S.dex / 120), wroll = (lo + d.watk[1]) / 2;
        const A0 = d.atkMul * o.mul * (o.skill ? d.skillMul : 1) * mod;
        const A = (d.batk + wroll) * A0;
        steps.push(['ATK ตัว ' + d.batk + ' + อาวุธเฉลี่ย ' + Math.round(wroll), Math.round(d.batk + wroll)]);
        if (d.atkMul !== 1) steps.push(['× ATK% ' + d.atkMul.toFixed(2), Math.round((d.batk + wroll) * d.atkMul)]);
        steps.push(['× สกิล ' + Math.round(o.mul * 100) + '%' + (o.skill && d.skillMul !== 1 ? ' × พลังสกิล ' + d.skillMul.toFixed(2) : '') + ' × ธาตุ ' + Math.round(mod * 100) + '%', Math.round(A)]);
        const pc = Math.max(0, Math.min(1, d.crit / 100));
        const ph = o.sure ? 1 : Math.max(5, Math.min(100, 80 + d.hit + (o.hitBonus || 0) - tg.flee)) / 100;
        const pk = (1 - d.pen / 100) * (1 - Math.min(100, d.pierceDef) / 100), def = tg.def * pk, vdef = tg.vdef * (1 - d.pen / 100);
        // the roll is even between lo and hi: the mean of max(1, ATK × (1 − DEF) − VIT DEF) over it
        let nm = 0; const N = 24;
        for (let i = 0; i < N; i++) { const x = lo + (d.watk[1] - lo) * (i + 0.5) / N; nm += Math.max(1, (d.batk + x) * A0 * (1 - def / 100) - vdef); }
        nm /= N;
        const cr = A * FK.crit * (1 + d.critDmg / 100) * (!o.skill && d.basicM && d.basicM.critK ? d.basicM.critK : 1);
        v = mod > 0 ? pc * cr + (1 - pc) * ph * nm : 0;
        pLand = mod > 0 ? pc + (1 - pc) * ph : 0;
        const nrm = (x) => (mod > 0 ? Math.max(1, (d.batk + x) * A0 * (1 - def / 100) - vdef) : 0), crt = (x) => (mod > 0 ? (d.batk + x) * A0 * FK.crit * (1 + d.critDmg / 100) : 0);
        rg = { lo: nrm(lo), hi: nrm(d.watk[1]), clo: crt(lo), chi: crt(d.watk[1]), pc, ph };
        steps.push(['คริ ' + Math.round(pc * 100) + '% (×' + FK.crit + ' ไม่โดนเกราะ) · ตีโดน ' + Math.round(ph * 100) + '% · DEF มอน ' + Math.round(def) + '% − ' + Math.round(vdef), Math.round(v)]);
      }
      // the wraps on every hit that landed
      let k = 1; const kk = [];
      const mulBy = (x, why) => { if (x && x !== 1) { k *= x; kk.push(why); } };
      if (o.sid && d.res && d.res[o.sid]) mulBy(1 + [0, 10, 20, 30][d.res[o.sid]] / 100, 'เรโซแนนซ์สาย ขั้น ' + d.res[o.sid] + ' +' + [0, 10, 20, 30][d.res[o.sid]] + '%');
      mulBy(1 + (d.elDmg[el] || 0) / 100, 'ดาเมจธาตุ +' + (d.elDmg[el] || 0) + '%');
      if (d.vsDark && (tg.el === 'undead' || tg.el === 'shadow')) mulBy(1 + d.vsDark / 100, 'แรงขึ้นกับอมตะ/มืด +' + d.vsDark + '%');
      if (!o.skill && d.dbl) { const pd = Math.min(100, d.dbl) / 100, dk = (d.basicM && d.basicM.dblK) || 1; mulBy(1 - pd + pd * 2 * dk, 'ตีเบิ้ล ' + d.dbl + '%' + (dk !== 1 ? ' (ทีเบิ้ล ×' + dk.toFixed(3) + ')' : '')); }
      let kIn = 1, flat = 0; // (ดาบออร่า: บวกตรงหลังตัวคูณชั้นใน ก่อนตัวคูณชั้นนอก)
      if (!o.skill && d.basicM) {
        const bm = d.basicM, dk = bm.dark !== 1 && ['undead', 'ghost', 'shadow'].includes(tg.el) ? bm.dark : 1;
        if (bm.k !== 1) mulBy(bm.k * dk, bm.why.join(' · ') + (dk !== 1 ? ' · กับอมตะ/ผี/มืด ×1.2' : ''));
        if (bm.flat) { flat = bm.flat; kk.push('ดาบออร่า +' + flat + ' ต่อทีที่เข้า'); }
        kIn = k;
      }
      if (o.basic) { // (ตีธรรมดา: ×1.05 × ตัวคูณอาชีพ × (1 + พลังอาวุธเมื่อตีธรรมดาล้วน) rotiming.js basicCarry)
        mulBy(1.05 * d.basicJobK, 'ตีธรรมดา ×' + (1.05 * d.basicJobK).toFixed(3));
        if (o.carry && d.carry) mulBy(1 + d.carry, 'ตีธรรมดาล้วน: พลังอาวุธ +' + Math.round(d.carry * 100) + '%');
      }
      const rule = o.sid && D.wr && D.wr[o.sid];
      if (rule && rule.k && weaponBonus(null, o.sid, d.loadout)) mulBy(rule.k, 'โบนัสอาวุธ ×' + rule.k);
      for (const a of d.fx || []) {
        if (a.t === 'vsEl' && (a.els || []).includes(tg.el || 'neutral')) mulBy(1 + a.pct / 100, 'อาวุธแรงกับธาตุ ' + (D.elTh[tg.el] || tg.el) + ' +' + a.pct + '%');
        else if (a.t === 'lowHp') { /* (HP เต็ม: ไม่เพิ่ม) */ }
      }
      const wb = o.sid && wskOf(d, o.sid); if (wb && wb.dmg) mulBy(1 + wb.dmg / 100, 'อาวุธเสริมสกิลนี้ +' + wb.dmg + '%');
      if (o.ro && o.ro !== 1) mulBy(o.ro, 'ตัวคูณแฝงของสกิล ×' + o.ro);
      if (d.powK !== 1) mulBy(d.powK, 'พลังอาชีพ ×' + d.powK);
      if (o.sid && d.mods['sk_' + o.sid]) mulBy(1 + d.mods['sk_' + o.sid] / 100, 'ออฟสกิลนี้ +' + d.mods['sk_' + o.sid] + '%');
      if (d.newbieK > 1) mulBy(d.newbieK, 'มือใหม่ (เลเวลต่ำกว่า 25) ×' + d.newbieK.toFixed(2));
      if (o.c3 && o.c3 !== 1) mulBy(o.c3, 'พลังขั้น 3 ×' + o.c3.toFixed(3));
      const fo = flat ? flat * (k / kIn) : 0; // (ส่วนบวกตรงโดนเฉพาะตัวคูณชั้นนอก)
      if (k !== 1 || fo) { v = v * k + fo * pLand; steps.push(['× ' + kk.join(' × '), Math.round(v)]); }
      if (rg) { rg.lo = rg.lo * k + fo; rg.hi = rg.hi * k + fo; rg.clo = rg.clo * k + fo; rg.chi = rg.chi * k + fo; }
      return { v, steps, k, rg };
    }

    // ---------------- timing ----------------
    const wskOf = (d, id) => (d.W && d.W.wsk && d.W.wsk.find((o) => o.sid === id)) || null; // (อาวุธที่เสริมสกิลนี้: wskill.js)
    function castT(d, id, runes, lv) {
      const s = sk(id); const base = (s.ctL && lv ? at(s.ctL, lv) : s.ct) || 0; if (!base) return 0;
      const dex = d.S.dex || 1;
      let t = base * (0.8 * Math.max(0, 1 - dex / 150) + (d.castFixed0 ? 0 : 0.2)) * (1 - d.castRed / 100);
      const rule = D.wr && D.wr[id];
      if (t > 0 && rule && rule.cast && weaponBonus(null, id, d.loadout)) t *= rule.cast;
      const wb = wskOf(d, id); if (wb && wb.cast) t *= 1 - wb.cast / 100;
      if (d.castRow > 0 && t > 0) t = Math.max(t * (1 - d.castRow / 100), base * 0.15); // (ออฟร่ายไว: ไม่ต่ำกว่า 15% ของเวลาร่ายเดิม)
      return t < 0.05 ? 0 : t;
    }
    function clsOf(s) { return s.cls || (s.k === 'buff' ? 'buff' : s.ult ? 'B' : (s.cd || 0) >= 8 ? 'a' : 's'); }
    function delayOf(d, id, rf) {
      const s = sk(id), c = clsOf(s), magic = ['magic', 'heal', 'debuff'].includes(s.ty);
      let a = (ACD_CLS[c] || [0.5, 0.5])[magic ? 0 : 1];
      if (a === 'p') a = Math.max(0.25, Math.min(0.7, 0.7 / d.aspdMul));
      if (a === 'pa') a = Math.max(0.35, Math.min(0.9, 0.9 / d.aspdMul));
      let k = (1 - d.acdCut) * (1 - (d.acdRow || 0) / 100); // (ออฟดีเลย์หลังร่าย: เกมหักซ้ำอีกชั้น gearopts.js)
      if (rf) { if (rf.acd) k *= 1 - rf.acd / 100; if (rf.acdUp) k *= 1 + rf.acdUp / 100; }
      return +(a * k).toFixed(2);
    }
    function cdOf(d, id, rf, lv) {
      const s = sk(id); let c = ((s.cdL && lv ? at(s.cdL, lv) : s.cd) || 0) * (1 - d.cdr);
      const wb = wskOf(d, id); if (wb && wb.cd) c *= 1 - wb.cd / 100;
      if (rf && rf.cd) c *= 1 - rf.cd / 100; return c;
    }
    function runeFx(b, id) {
      const out = { dmg: 0, cd: 0, acd: 0, acdUp: 0, echo: 0, proj: 0, names: [] };
      for (const [n, t] of ((b.runes && b.runes[id]) || [])) {
        const R = D.runes.find((r) => r.n === n); if (!R) continue; const T = R.tiers[Math.min(R.tiers.length - 1, t | 0)];
        out.names.push(n + ' ' + T.t);
        for (const k in T.fx) if (typeof T.fx[k] === 'number') out[k] += T.fx[k];
      }
      return out;
    }

    // ---------------- what one cast of a skill does ----------------
    // ใครได้ฮีล (โค้ดเกม RUN.<id>, ตรวจ 5 ธ.ค. 2026): pr_heal ตัวเอง + ปาร์ตี้ในระยะ 440 · bi_heal ทุกคนในระยะ 520 · pal_layhands ตัวเอง + เพื่อนในระยะ 440
    // · lk_flare เพื่อนในระยะ 900 ที่ยืนในแสงตะเกียง · ws_burst เพื่อนในระยะ 150 รอบตัวที่ผูกไว้ · ws_latch ผูกคนเลือดน้อยสุดคนเดียว
    // → ทุกตัวยกเว้น ws_latch ฮีลทั้งปาร์ตี้ (lk_flare / ws_burst: เมื่อทุกคนยืนในวง = ประมาณ)
    const HEALS = {
      // (target maxHp share, MATK share, uses healK, K.heal so it feeds faith, who, conf)
      pr_heal: (d, lv) => ({ hp: at(sk('pr_heal').heal, lv) / 100, mk: 1.2 + 0.25 * lv, hk: false, kh: false, conf: 'c' }),
      bi_heal: (d, lv) => ({ hp: 0.10, mk: 1.5 + 0.3 * lv, hk: true, kh: true, conf: 'e' }),
      bi_sanctuary: (d, lv) => ({ hp: at(sk('bi_sanctuary').heal, lv) / 100, mk: 0, hk: true, kh: true, pulses: 16, every: 0.5, conf: 'v' }),
      bi_miracle: () => ({ hp: 0.6, mk: 0, hk: true, kh: true, conf: 'v' }),
      pal_layhands: (d, lv) => ({ hp: (at(sk('pal_layhands').heal, lv) || 0) / 100, mk: 0, hk: true, kh: true, conf: 'v' }),
      ws_burst: (d, lv) => ({ hp: 0, mk: 1.2 + 0.2 * lv, hk: true, kh: true, conf: 'v' }),
      ws_latch: (d, lv) => ({ hp: 0, mk: (0.15 + 0.03 * lv), hk: true, kh: true, pulses: 20, every: 1, one: true, conf: 'e' }),
      lk_flare: (d, lv) => ({ hp: 0, mk: 1.5 + 0.2 * lv, hk: true, kh: true, conf: 'e' }),
    };
    function c3Of(b, id) {
      const c = D.c3[b.job]; if (!c) return null;
      const E = c.enh.find((e) => e.of === id); if (!E) return null;
      const lv = lvOf(b, E.id); if (!lv) return null;
      const awLv = c.aw ? lvOf(b, c.aw) : 0;
      const powK = 1 + (E.trade ? 0 : lv * 0.025) + (b.awake ? 0.1 + awLv * 0.02 : 0);
      const n = (lv >= 10 ? 3 : lv >= 5 ? 2 : 1) + (b.awake ? 1 : 0);
      return { E, lv, powK, n, big: lv >= 5 || !!b.awake, pk: c.pk || 1 };
    }

    function castModel(b, d, tg, id) {
      const s = sk(id), lv = lvU(b, id), rf = runeFx(b, id), c3 = c3Of(b, id);
      const out = { id, n: s.n, lv, heal: null, dmg: 0, hitsEach: [], steps: [], conf: s.mulEst ? 'e' : 'v', notes: [], rf }; // ('v': ดาเมจต่อฮิตกับเวลาร่าย/ดีเลย์/คูลดาวน์ตรงกับเกมใน oracle.py · หลายฮิต/วงกว้าง/รูนลดเป็นประมาณด้านล่าง)
      const dmgK = (1 + rf.dmg / 100) * (1 + rf.echo / 100);
      // damage on monsters
      const mul = at(s.mul, lv);
      // แสงเยียวยาทำดาเมจเฉพาะมอนอมตะ/ธาตุมืด (class2_skills_c.js)
      const healHitsOnly = id === 'pr_heal' && !['undead', 'shadow'].includes(tg.el);
      if (mul && mul > 0 && !healHitsOnly && s.k !== 'buff' && ['magic', 'phys', 'best', 'hybrid', 'debuff', 'heal'].includes(s.ty || 'magic')) {
        const magic = s.ty !== 'phys' && !(s.ty === 'best' && d.job.main !== 'int');
        // ตัวคูณแฝง: k = DMG[สกิล] ถ้ามี ไม่งั้น c3k (rotiming.js:237) — c3k เป็น 1 สำหรับสกิลฐาน จึงไม่คูณพลังขั้น 3 ซ้ำที่ตัวสกิล
        const h = hitOf(d, tg, { mul, el: s.el || undefined, magic, skill: true, sid: id, ro: s.ro || 1 });
        const hits = s.hits || 1;
        let targets = 1;
        const area = (s.rk && s.rk.includes('r')) || id === 'bi_heal' || id === 'bi_sanctuary' || id === 'magnus';
        if (area) targets = tg.n; else if (rf.proj) targets = Math.min(tg.n, 1 + rf.proj);
        out.dmg = h.v * hits * targets * dmgK;
        out.hitV = h.v * dmgK; out.hits = hits; out.tgN = targets; out.el = s.el || d.atkEl || 'neutral'; out.rg = h.rg; out.magic = magic; out.dmgK = dmgK;
        out.steps = h.steps.concat([[(hits > 1 ? hits + ' ครั้ง × ' : '') + targets + ' ตัว' + (dmgK !== 1 ? ' × รูน ' + dmgK.toFixed(2) : ''), Math.round(out.dmg)]]);
        if (out.conf === 'v' && (hits > 1 || dmgK !== 1 || rf.proj)) out.conf = 'c'; // (จำนวนฮิตกับผลรูนมาจากโค้ดเกม ยังไม่ได้เทียบกับเกม)
        if (!s.hits && /ทุก [\d.]+ วิ/.test(s.d || '')) { out.conf = 'e'; out.notes.push('สกิลนี้ตีหลายครั้งแต่ยังนับเป็นครั้งเดียว'); }
        if (area && tg.n > 1) { out.notes.push('วงกว้าง: ถือว่าโดนทุกตัวในฝูง (ประมาณ ของจริงขึ้นกับมอนยืนชิดกันแค่ไหน)'); out.conf = 'e'; }
        if (c3 && c3.E.fx && c3.E.fx !== 'heal') {
          const share = Math.max(mul * (0.15 + c3.lv * 0.015), 0.4 + c3.lv * 0.04) / mul;
          out.dmg += h.v / (s.ro || 1) * share * c3.powK * c3.n * (c3.E.fx === 'nova' || c3.E.fx === 'rain' ? tg.n : 1);
          out.notes.push('ปลุกพลัง ' + sk(c3.E.id).n + ': เอฟเฟกต์เสริม ' + c3.n + ' ครั้ง (ประมาณ)');
          out.conf = 'e';
        }
      }
      // heal
      const H = HEALS[id];
      if (H && lv) {
        const f = H(d, lv), healK = f.hk ? d.healK : 1, pk = c3 ? c3.powK : 1;
        out.heal = { hp: f.hp, mk: f.mk, mkv: d.matkAvg * f.mk, k: healK * pk * (id === 'pr_heal' && b.awake && D.c3[b.job] && D.c3[b.job].perk ? 1 + (D.c3[b.job].perk.heal || 0) / 100 : 1),
          kh: f.kh, pulses: f.pulses || 1, every: f.every || 0, one: !!f.one, conf: f.conf, healK, pk };
        if (c3 && c3.E.fx === 'heal') out.heal.extra = { n: c3.n, amt: d.matkAvg * (0.6 + c3.lv * 0.06) * d.healK * (c3.big ? 1.3 : 1), name: sk(c3.E.id).n, lv: c3.lv };
      }
      return out;
    }

    // ---------------- 60-second rotation, the party's HP and the Star Saint's faith ----------------
    function autoList(b) {
      const j = J[b.job];
      const act = j.sk.filter((id) => { const s = sk(id); return s && (s.k === 'active' || s.k === 'buff') && lvU(b, id) > 0 && !['q', 'e'].includes(id) && !/^wp_/.test(id); });
      let order = Array.isArray(b.auto) ? b.auto.filter((id) => act.includes(id)) : null;
      if (!order || !order.length) {
        const score = (id) => { const s = sk(id); if (HEALS[id]) return 3; if (s.k === 'buff') return 2; return 1 + (at(s.mul, lvU(b, id)) || 0) / 100; };
        order = act.slice().sort((a, c) => score(c) - score(a));
      }
      return order.filter((id) => !(b.off || []).includes(id));
    }
    function incomingOf(b, d, tg) {
      // HP a hurt party member loses a second: the target monster's average hit (×0.8 hit chance) every 1.5 s, × attackers on them (ประมาณ)
      if (b.party && b.party.dmgIn != null && b.party.dmgIn !== '') return +b.party.dmgIn;
      if (tg.dummy) return 0; // (หุ่นทดสอบไม่ตีกลับ: ฮีลจริงเป็น 0 ใช้ "ฮีลเต็มกำลัง" แทน)
      const per = Math.max(1, tg.atk * 0.8 / 1.5);
      return Math.round(per * Math.max(1, Math.ceil(tg.n / Math.max(1, (b.party && b.party.hurt) || 1))));
    }

    // HP เพื่อนในปาร์ตี้ถ้าไม่ได้ใส่: สายแทงก์ทั่วไปเลเวลเท่าเรา (HP ต่อเลเวล 8, VIT ประมาณ 60) — ประมาณ ไม่ขึ้นกับบิลด์เรา
    const friendHp = (L) => Math.round((35 + L * 8 + L * L * 0.04) * 1.6);
    function simulate(b, d, tg) {
      const T = 60, dt = 0.05, list = autoList(b);
      const pty = b.party || {}, n = Math.max(1, Math.min(5, pty.n || 1)), hurtN = Math.max(0, Math.min(n, pty.hurt == null ? 1 : pty.hurt));
      const thr = (pty.thr || 90) / 100, inc = incomingOf(b, d, tg);
      const mode = pty.mode || (HEALS_IN(list) && inc > 0 ? 'heal' : 'dmg'); // (ไม่มีใครโดนตี = ตีมอนเต็มที่)
      const mem = []; for (let i = 0; i < n; i++) { const mx = i === 0 ? d.maxHp : (pty.hpF || friendHp(d.L)); mem.push({ mx, hp: mx, hurt: false, got: 0 }); }
      // the hurt ones: friends first (the tank), then the healer
      for (let k = 0, i = n - 1; k < hurtN && i >= 0; k++) { const idx = n > 1 ? (k < n - 1 ? 1 + k : 0) : 0; mem[idx].hurt = true; }
      const M = {}; list.forEach((id) => { M[id] = castModel(b, d, tg, id); M[id].casts = 0; M[id].dmgT = 0; M[id].healOut = 0; M[id].healGot = 0; M[id].faith = 0; });
      // per second (the 60 s graph) and every hit in order (the status simulation): { t, el, v (one hit on one monster), n hits, tg monsters, sk 1 = a skill }
      const secD = new Array(T).fill(0), secH = new Array(T).fill(0), ev = [], sec = (x) => Math.max(0, Math.min(T - 1, Math.floor(x)));
      const ready = {}, buffEnd = {}, pend = [];
      let t = 0, free = 0, basicT = 0, basicN = 0;
      const faithOn = d.job.id === 'starsaint' && lvOf(b, 'ss_faith') > 0;
      let faith = 0, busy = false, judg = 0, judgDmg = 0, extraHealOut = 0, extraHealGot = 0;
      const judgHit = faithOn ? hitOf(d, tg, { mul: at(sk('ss_faith').mul, lvOf(b, 'ss_faith')), el: 'holy', magic: true, skill: true, sid: 'ss_faith', ro: 1 }) : null;
      const heal = (who, amt, kh, row) => {
        const got = Math.max(0, Math.min(amt, who.mx - who.hp)); who.hp += got; secH[sec(t)] += got;
        if (row) { row.healOut += amt; row.healGot += got; }
        if (kh && faithOn) {
          const f = 3 + Math.max(0, amt - got) / who.mx * 100; faith = Math.min(100, faith + f); if (row) row.faith += f;
          // (one judgment at a time: p._ssBusy in class3_skills_c.js, faith goes back to 0 when it lands)
          if (faith >= 100 && !busy) { busy = true; pend.push({ at: t + 0.2, fn: () => { busy = false; faith = 0; judg++; const k3 = Math.min(Math.max(1, tg.n), 3); judgDmg += judgHit.v * k3; secD[sec(t)] += judgHit.v * k3; ev.push({ t, el: 'holy', v: judgHit.v, n: 1, tg: k3, sk: 1, sid: 'ss_faith' }); } }); }
        }
        return got;
      };
      const someoneLow = () => mem.some((x) => x.hp < x.mx * thr);
      const sw = (d.W.sw || 0.64) / ((d.W.as || 1) * d.aspdMul);
      // (BASIC_JOB: ขั้น 3 ใช้ค่าของอาชีพขั้น 2 ก่อนหน้า ขั้น 2 ไม่เอาค่าของขั้น 1 — rotiming.js)
      const bj = D.basicJob, k2 = d.job.t >= 3 ? bj[d.job.path[d.job.path.length - 2]] : undefined;
      const basicK = 1.05 * (bj[d.job.id] ?? k2 ?? 1);
      const basicHit = hitOf(d, tg, { mul: basicK, magic: false, skill: false }); // (the swing's element: the hero's attack element, enchant and coating included, as heroHit's d.atkElement)
      for (; t < T; t += dt) {
        for (const x of mem) if (x.hurt) x.hp = Math.max(1, x.hp - inc * dt * (1 - (x === mem[0] ? d.taken / 100 : 0)));
        if (pend.length) { const due = pend.filter((e) => e.at <= t); if (due.length) { pend.splice(0, pend.length, ...pend.filter((e) => e.at > t)); due.sort((x, y) => x.at - y.at).forEach((e) => e.fn()); } }
        if (t < free) continue;
        let pick = null;
        for (const id of list) {
          if ((ready[id] || 0) > t) continue;
          const s = sk(id), m = M[id];
          if (s.k === 'buff') { if ((buffEnd[id] || 0) > t + 1) continue; pick = id; break; }
          if (m.heal && !m.dmg) { if (someoneLow()) { pick = id; break; } continue; }
          if (m.heal && someoneLow()) { pick = id; break; }
          if (m.heal && mode === 'heal') continue;
          if (m.dmg > 0) { pick = id; break; }
        }
        if (!pick) {
          if (mode !== 'heal' && t >= basicT) { basicN++; basicT = t + sw; free = t + Math.min(sw, 0.25); secD[sec(t)] += basicHit.v; ev.push({ t, el: d.atkEl || 'neutral', v: basicHit.v, n: 1, tg: 1, sk: 0 }); }
          continue;
        }
        const m = M[pick], s = sk(pick), rf = m.rf, ct = castT(d, pick, null, m.lv), de = delayOf(d, pick, rf), cd = cdOf(d, pick, rf, m.lv);
        m.casts++; const tl = t + ct;
        free = tl + de; ready[pick] = t + Math.max(cd, 0) + ct;
        if (s.k === 'buff') { buffEnd[pick] = tl + (at(s.dur, m.lv) || 60); continue; }
        if (m.dmg) { m.dmgT += m.dmg; secD[sec(tl)] += m.dmg; if (m.hitV) ev.push({ t: tl, el: m.el, v: m.hitV, n: m.hits, tg: m.tgN, sk: 1, sid: pick }); }
        if (m.heal) {
          const H = m.heal, targets = H.one ? [mem.reduce((a, c) => (c.hp / c.mx < a.hp / a.mx ? c : a), mem[0])] : mem;
          for (let p = 0; p < H.pulses; p++) {
            pend.push({ at: tl + p * H.every, fn: () => { for (const w of targets) heal(w, (w.mx * H.hp + H.mkv) * H.k, H.kh, m); } });
          }
          if (H.extra) for (let e = 0; e < H.extra.n; e++) pend.push({ at: tl + e * 0.35, fn: () => { for (const w of mem) { const a = H.extra.amt, g = heal(w, a, true, null); extraHealOut += a; extraHealGot += g; } } });
        }
      }
      pend.sort((x, y) => x.at - y.at).forEach((p) => { if (p.at < T) p.fn(); }); // (ฮีลที่ตกหลังวินาทีที่ 60 ไม่นับ)
      const rows = list.map((id) => M[id]).filter((m) => m.casts > 0);
      return { rows, basicN, basicHit, sw, judg, judgDmg, judgHit, extraHealOut, extraHealGot, inc, mode, mem, faithOn, list, secD, secH, ev };
    }
    const HEALS_IN = (list) => list.some((id) => HEALS[id]);

    // ---------------- the whole picture ----------------
    function compute(b, tgIn) {
      const d = derive(b), tg = tgIn || targetOf(b), sim = simulate(b, d, tg), T = 60, warnings = [];
      const rows = [];
      for (const m of sim.rows) {
        const healGot = m.healGot, r = { id: m.id, n: m.n, lv: m.lv, casts: m.casts, dps: m.dmgT / T, hps: healGot / T, healOut: m.healOut / T,
          faith: m.faith / T, steps: m.steps, conf: m.heal ? m.heal.conf : m.conf, notes: m.notes.slice(), runes: m.rf.names, heal: m.heal };
        if (m.heal) {
          r.hsteps = [['HP สูงสุดของคนที่ฮีล × ' + Math.round(m.heal.hp * 1000) / 10 + '%', ''], ['+ MATK เฉลี่ย ' + Math.round(d.matkAvg) + ' × ' + m.heal.mk.toFixed(2), Math.round(m.heal.mkv)],
            ['× พลังฮีล ' + m.heal.healK.toFixed(2) + (m.heal.pk !== 1 ? ' × ปลุกพลัง ' + m.heal.pk.toFixed(3) : ''), ''], [m.heal.pulses > 1 ? m.heal.pulses + ' ครั้งต่อการร่าย' : '1 ครั้งต่อการร่าย', ''],
            ['ฮีลออก ' + Math.round(r.healOut) + '/วิ · ได้เลือดจริง ' + Math.round(r.hps) + '/วิ (ส่วนที่ล้นหลอดไม่นับ)', Math.round(r.hps)]];
          if (m.id === 'pr_heal') r.notes.push('แสงเยียวยาไม่คูณพลังฮีลและไม่ให้ศรัทธา (โค้ดเกม)');
        }
        rows.push(r);
      }
      if (sim.basicN > 0) rows.push({ id: 'basic', n: 'ตีธรรมดา', casts: sim.basicN, dps: sim.basicN * sim.basicHit.v / T, hps: 0, conf: 'e', steps: sim.basicHit.steps,
        notes: ['ความถี่ตีธรรมดาประมาณจากความเร็วอาวุธ ' + sim.sw.toFixed(2) + ' วิ/ที'] });
      if (sim.judg > 0 || sim.faithOn) rows.push({ id: 'judgment', n: 'ดาวพิพากษา (ศรัทธาแสงดาว)', casts: sim.judg, dps: sim.judgDmg / T, hps: 0, conf: 'e',
        steps: sim.judgHit ? sim.judgHit.steps.concat([['เสา 3 ต้น ตัวละต้น (ใกล้สุด 3 ตัว) × ' + sim.judg + ' ครั้ง/นาที', Math.round(sim.judgDmg)]]) : [], notes: ['ศรัทธา = 3 + ฮีลที่ล้น/HP สูงสุด × 100 ต่อการฮีล 1 คน (แพตช์ 4 ธ.ค.)'] });
      if (sim.extraHealOut > 0) rows.push({ id: 'c3heal', n: 'ก้อนฮีลปลุกพลัง (ขั้น 3)', casts: 0, dps: 0, hps: sim.extraHealGot / T, healOut: sim.extraHealOut / T, conf: 'e', steps: [], notes: ['MATK เฉลี่ย × (0.6 + 0.06 × เลเวลปลุกพลัง) × พลังฮีล × 1.3 (Lv 5+ หรือร่างตื่น)'] });
      if (d.leechPct > 0 && sim.basicN > 0) { const bd = sim.basicN * sim.basicHit.v / T; rows.push({ id: 'leech', n: 'ดูดเลือด (ตีธรรมดา)', casts: 0, dps: 0, hps: bd * d.leechPct / 100, conf: 'e', steps: [], notes: ['ดาเมจตีธรรมดา × ' + (Math.round(d.leechPct * 100) / 100) + '% (ออฟ/อาวุธดูดเลือด: ตีธรรมดาเท่านั้น สกิลไม่ดูด · gearopts.js / wabil.js)'] }); }
      const dps = rows.reduce((a, r) => a + r.dps, 0), hps = rows.reduce((a, r) => a + r.hps, 0);
      // ฮีลเต็มกำลัง: เล่นซ้ำ 60 วิ แบบทุกคนในปาร์ตี้เลือดพร่องตลอด นับก้อนฮีลเต็มก้อน — ใช้เทียบบิลด์ฮีลกันเมื่อฮีลจริงเท่ากับดาเมจที่ทีมโดน
      let hpsCap = 0;
      if (HEALS_IN(sim.list)) {
        const pc = Object.assign({}, b.party || {}); pc.hurt = Math.max(1, pc.n || 1); pc.dmgIn = 1e7; pc.thr = 100; pc.mode = 'heal';
        const sc = simulate(Object.assign({}, b, { party: pc }), d, tg);
        hpsCap = (sc.rows.reduce((a, m) => a + m.healOut, 0) + sc.extraHealOut) / T; // (ก้อนฮีลเต็ม ๆ ไม่ตัดส่วนล้น)
      }
      const share = (key) => { const tot = key === 'dps' ? dps : hps, o = { v: 0, c: 0, e: 0 }; if (tot > 0) rows.forEach((r) => { o[r.conf] = (o[r.conf] || 0) + r[key] / tot; }); return o; };
      rows.forEach((r) => { r.pd = dps > 0 ? r.dps / dps : 0; r.ph = hps > 0 ? r.hps / hps : 0; });
      rows.sort((a, c) => (c.dps + c.hps) - (a.dps + a.hps));
      const sp = skillPts(b), pts = ptsAt(b.lv) - spent(b.base);
      if (pts < 0) warnings.push('แต้มสเตตัสเกิน ' + (-pts) + ' แต้ม');
      if (sp.left < 0) warnings.push('แต้มสกิลเกิน ' + (-sp.left) + ' แต้ม');
      ST.forEach((s) => { if (d.S[s] > d.cap + 0.5 && b.base[s] > 5) warnings.push(s.toUpperCase() + ' รวม ' + d.S[s] + ' เกินเพดาน ' + Math.round(d.cap) + ' แต้มที่เกินได้ผล 40%'); });
      if (!d.gear.W) warnings.push('ยังไม่ได้เลือกอาวุธ: คิดอาวุธดาเมจ 1');
      if (OVR && Object.keys(OVR).length) warnings.push('ใช้สูตรที่แก้เอง (' + Object.keys(OVR).length + ' ค่า)');
      return { dps, hps, hpsCap, rows, derived: d, target: tg, sim: { judg: sim.judg, inc: sim.inc, mode: sim.mode, list: sim.list, secD: sim.secD, secH: sim.secH, ev: sim.ev, basicDps: sim.basicN * sim.basicHit.v / T },
        custom: !!(OVR && Object.keys(OVR).length),
        faith: sim.faithOn ? { perMin: sim.judg } : null, conf: { dps: share('dps'), hps: share('hps') }, warnings, statLeft: pts, skill: sp };
    }

    // ---------------- "ทำอะไรต่อให้แรงขึ้น" ----------------
    const clone = (o) => JSON.parse(JSON.stringify(o));
    // ถอดของชิ้นเก่าออกจากช่อง: ออฟ ค่าสุ่ม และตีบวกของชิ้นเก่าหายไปด้วย
    function swapSlot(b, sl, id) {
      if (id) b.eq[sl] = id; else delete b.eq[sl];
      b.rows = (b.rows || []).filter((r) => r.s !== sl);
      if (b.rv) delete b.rv[sl];
      if (sl === 'weapon') { delete b.wdmg; b.ref = { weapon: 0 }; }
      return b;
    }
    function suggest(b, opt) {
      const base = compute(b), out = [], tg = base.target, lim = (opt && opt.max) || 40;
      const cnt = {};
      const tryB = (label, nb, kind) => {
        if ((cnt[kind] = (cnt[kind] || 0) + 1) > lim) return; // (งบต่อหมวด: ทุกหมวดได้ลองเสมอ)
        let r; try { r = compute(nb, tg); } catch (e) { return; }
        const dd = base.dps > 0 ? r.dps / base.dps - 1 : (r.dps > 0 ? 1 : 0), dh = base.hpsCap > 0 ? r.hpsCap / base.hpsCap - 1 : (r.hpsCap > 0 ? 1 : 0);
        out.push({ label, kind, dd, dh, dps: r.dps, hps: r.hps, hpsCap: r.hpsCap, b: nb });
      };
      const j = J[b.job], sp = base.skill;
      // +1 skill level for each learnable skill
      if (sp.left > 0) for (const id of j.sk) {
        const s = sk(id), lv = lvOf(b, id); if (!s || lv >= s.max || ['q', 'e'].includes(id)) continue;
        if (s.req && s.req.some(([r, n]) => lvOf(b, r) < n)) continue;
        const nb = clone(b); nb.sk[id] = lv + 1; tryB('อัปสกิล ' + s.n + ' ' + lv + ' → ' + (lv + 1), nb, 'skill');
      }
      // move stat points (1 / 5 / 10) from one stat to another
      for (const k of [10, 5]) for (const a of ST) for (const c of ST) {
        if (a === c || b.base[a] - k < 5 || b.base[c] + k > 99) continue;
        const nb = clone(b); nb.base[a] -= k; nb.base[c] += k; if (spent(nb.base) > Math.max(ptsAt(b.lv), spent(b.base))) continue;
        tryB('ย้าย ' + k + ' แต้ม ' + a.toUpperCase() + ' → ' + c.toUpperCase() + ' (ต้องรีเซ็ตสเตตัส)', nb, 'stat');
      }
      if (base.statLeft > 0) for (const c of ST) { const nb = clone(b); let l = base.statLeft; while (l >= cost1(nb.base[c]) && nb.base[c] < 99) { l -= cost1(nb.base[c]); nb.base[c]++; } if (nb.base[c] > b.base[c]) tryB('ลงแต้มที่เหลือใน ' + c.toUpperCase() + ' (' + b.base[c] + ' → ' + nb.base[c] + ')', nb, 'stat'); }
      // a better weapon of the same type in the level band
      const W = base.derived.gear.W;
      if (W) {
        const cands = Object.entries(D.items).filter(([id, it]) => it.s === 'weapon' && it.wt === W.wt && it.lv <= b.lv && it.lv >= b.lv - 15 && it.dmg && id !== b.eq.weapon)
          .sort((x, y) => (y[1].dmg[0] + y[1].dmg[1]) - (x[1].dmg[0] + x[1].dmg[1])).slice(0, 3);
        for (const [id, it] of cands) { const nb = clone(b); swapSlot(nb, 'weapon', id); tryB('เปลี่ยนอาวุธเป็น ' + it.n + ' (Lv ' + it.lv + ')', nb, 'gear'); }
      }
      // each armour set the character can wear (3 pieces)
      const bySet = {};
      for (const [id, it] of Object.entries(D.items)) if (it.set && it.lv <= b.lv && ['top', 'pants', 'acc'].includes(it.s)) (bySet[it.set] = bySet[it.set] || []).push([id, it]);
      for (const sid in bySet) {
        const ps = bySet[sid], S = D.sets[sid]; if (!S || ps.length < 3 || (base.derived.gear.setN[sid] || 0) >= 3) continue;
        if (!S.b && !S.m) continue;
        const nb = clone(b); const accs = ps.filter(([, it]) => it.s === 'acc').map(([id]) => id);
        for (const [id, it] of ps) if (it.s !== 'acc') swapSlot(nb, it.s, id);
        // เครื่องประดับ: ชิ้นแรกลงช่อง 2 (ช่อง 1 เก็บของเดิมไว้) ถ้ามี 2 ชิ้นใช้ทั้งสองช่อง
        if (accs.length === 1) swapSlot(nb, 'acc2', accs[0]); else accs.slice(0, 2).forEach((id, i) => swapSlot(nb, i ? 'acc2' : 'acc1', id));
        tryB('ใส่เซ็ต ' + (ps[0][1].n || sid).split(' ')[0] + '… ครบ 3 ชิ้น (' + (S.tx || '') + ')', nb, 'gear');
      }
      // a rune on each AUTO skill (first slot)
      const runeOk = (s, R) => { const tgx = R.tg || ''; if (!s.rk) return false; if (/ลูกยิง/.test(tgx)) return s.rk.includes('p'); if (/พื้นที่/.test(tgx)) return s.rk.includes('r'); return true; };
      for (const id of base.sim.list.slice(0, 6)) {
        const s = sk(id); if (s.k === 'buff') continue;
        for (const R of D.runes) {
          const T = R.tiers[0]; if (!Object.keys(T.fx).length || !runeOk(s, R)) continue;
          const nb = clone(b); nb.runes = nb.runes || {}; const cur = nb.runes[id] || []; if (cur.some(([n]) => n === R.n) || cur.length >= 2) continue;
          nb.runes[id] = cur.concat([[R.n, 0]]); tryB('ใส่ ' + R.n + ' I ที่ ' + s.n, nb, 'rune');
        }
      }
      // toggle each skill in AUTO
      for (const id of base.sim.list) { const nb = clone(b); nb.off = (nb.off || []).concat([id]); tryB('ปิด ' + sk(id).n + ' ใน AUTO', nb, 'auto'); }
      for (const id of (b.off || [])) { const nb = clone(b); nb.off = nb.off.filter((x) => x !== id); tryB('เปิด ' + sk(id).n + ' ใน AUTO', nb, 'auto'); }
      // food: MATK/ATK +5% as a yardstick (the game's food numbers are not in our data)
      { const nb = clone(b); nb.extra = Object.assign({}, nb.extra); nb.extra.matk = (nb.extra.matk || 0) + 5; nb.extra.atk = (nb.extra.atk || 0) + 5; tryB('อาหาร/ยา ATK และ MATK +5% (ตัวอย่าง ใส่ค่าจริงเองได้)', nb, 'food'); }
      const dmg = out.filter((x) => x.dd > 0.0005).sort((x, y) => y.dd - x.dd);
      const heal = out.filter((x) => x.dh > 0.0005).sort((x, y) => y.dh - x.dh);
      return { base, dmg, heal, tried: out };
    }

    // ====================================================================================================
    // round 2 part C (spec 011): survive, numbers to expect, every element, statuses, owned set, build search, formulas
    // ====================================================================================================
    const clamp = (v, a, c) => Math.max(a, Math.min(c, v));
    const rng = (seed) => { let x = seed >>> 0; return () => { x = (x + 0x6D2B79F5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

    // ---------------- a monster's blow on the hero (stats.js monsterRollFrame + its wraps) ----------------
    // perfect dodge first, then the hit rate clamp(80 + HIT − FLEE, 5, 95), its element on the robe's, DEF % then soft DEF;
    // a magic monster (rebalance.js MAGIC_MONSTERS) meets min(90, MDEF + DEF/2) and INT's soft MDEF + soft DEF/2 and cannot miss but
    // the perfect dodge; a high monster cuts through part of the soft DEF (endgame_audit.js VIT pierce: none to Lv 60, all of it at Lv 99)
    function monHit(d, tg) {
      const magic = !!tg.mg;
      let def = d.def || 0, vdef = d.vdef || 0, flee = d.flee || 0;
      if (magic) { def = Math.min(90, (d.mdef || 0) + def / 2); vdef = (d.imdef || 0) + vdef / 2; flee = -1000; }
      else { const pk = Math.max(0, Math.min(1, along(D.pierce, tg.lv || 1) || 0)); if (vdef > 0 && pk > 0 && D.pierce) vdef *= 1 - pk; }
      const pd = clamp((d.pdodge || 0) / 100, 0, 1), ph = clamp(80 + (tg.hit || 0) - flee, 5, 95) / 100;
      const mod = elMod(tg.atkEl || 'neutral', d.armorEl || 'neutral');
      const [a0, a1] = tg.atkR || [tg.atk, tg.atk], N = 64, one = (x) => Math.max(1, Math.round(Math.max(1, x * mod * (1 - def / 100) - vdef)));
      let each = 0;
      if (mod > 0) { for (let i = 0; i < N; i++) each += one(a0 + (a1 - a0) * (i + 0.5) / N); each /= N; }
      return { magic, pd, ph, pLand: (1 - pd) * ph, each, mean: (1 - pd) * ph * each, mod, def, vdef, flee, lo: mod > 0 ? one(a0) : 0, hi: mod > 0 ? one(a1) : 0 };
    }
    // what is left of a landed blow (resist rows by element / melee / ranged, the weapon's resist effects; then DMG taken %)
    function guardK(d, tg) {
      const m = d.mods || {}, el = tg.atkEl || 'neutral'; let k = 1;
      if (m['rel_' + el]) k *= 1 - Math.min(50, m['rel_' + el]) / 100;
      for (const a of d.fx || []) if (a.t === 'resist' && (!a.el || a.el === el)) k *= 1 - Math.min(50, +a.pct || 0) / 100;
      const far = tg.ai === 'ranged', rr = far ? m.rrange : m.rmelee;
      if (rr) k *= 1 - Math.min(40, rr) / 100;
      return k * (1 - Math.min(80, d.taken || 0) / 100);
    }
    // how often one monster swings, by how it moves (entities.js: a hollow's wind-up 0.45 + strike 0.14 + recover 0.65 s, a slime's
    // rest 0.45–0.9 + hop 0.42 s; the other kinds' timings are the server's online) — ประมาณ
    const AI_GAP = { hop: 1.1, melee: 1.25, charge: 1.6, fly: 1.3, ranged: 1.6, shield: 1.4, burrow: 1.6, splitter: 1.25, healer: 1.8, leader: 1.4, bomber: 2, summoner: 2 };
    // ยืนรับได้กี่วิ: n monsters at the hero's own level (the chosen species, else a plain one) hit together; the hero never kills and
    // drinks nothing. A landed blow leaves the hero untouchable 0.55 s, a miss 0.3 s (entities.js heroHurt / monster attack). HP back:
    // natural recovery at half while fighting, lifesteal of the basic swings, the hero's own heals; the blood rune takes HP for SP.
    function survive(b, opt) {
      opt = opt || {};
      const N = opt.n || 5, d = opt.d || derive(b), tg = targetOf(b, { lv: b.lv, n: N }), h = monHit(d, tg), gk = guardK(d, tg);
      const gap = AI_GAP[tg.ai] || 1.3, rate = N / gap, q = h.pLand;
      const landed = q > 0 ? q / (1 / rate + q * 0.55 + (1 - q) * 0.3) : 0;
      const perLanded = h.each > 0 ? Math.max(1, h.each * gk) : 0, inDps = landed * perLanded;
      const r = opt.r || compute(b, tg);
      const regen = d.hpRegen * 0.5, leech = (r.sim.basicDps || 0) * (d.leechPct || 0) / 100;
      let selfHeal = 0;
      if (inDps > 0 && r.rows.some((x) => x.heal)) {
        const pc = { n: 1, hurt: 1, dmgIn: inDps / Math.max(0.2, 1 - Math.min(80, d.taken || 0) / 100), thr: 90, mode: 'heal' };
        try { selfHeal = Math.min(inDps, compute(Object.assign({}, b, { party: pc }), tg).hps); } catch (e) { selfHeal = 0; }
      }
      // blood rune (bl_runes.js): the skill's SP is paid as HP, ceil(SP × 2 / 2 / 1.5) a cast
      let blood = 0;
      for (const row of r.rows) {
        if (!row.casts || !b.runes || !b.runes[row.id]) continue;
        for (const [nm, ti] of b.runes[row.id]) {
          const R0 = D.runes.find((x) => x.n === nm); if (!R0 || R0.k !== 'blood') continue;
          const s = sk(row.id), sp = s && s.sp ? (Array.isArray(s.sp) ? at(s.sp, row.lv) : s.sp) : 0;
          blood += row.casts * Math.ceil((sp || 0) * ((R0.bloodHP || [2, 2, 1.5])[ti | 0] || 2)) / 60;
        }
      }
      const net = inDps + blood - regen - leech - selfHeal;
      const secs = net > 0 ? d.maxHp / net : Infinity;
      return { secs, n: N, tg, hit: h, guard: gk, gap, landed, perLanded, inDps, regen, leech, selfHeal, blood, net, maxHp: d.maxHp, conf: 'e' };
    }

    // ---------------- numbers you should see in game (feature 3): each skill's normal / critical range and mean, heal per target ----------------
    function expectOf(b, tgIn) {
      const d = derive(b), tg = tgIn || targetOf(b), out = [];
      for (const id of J[b.job].sk) {
        const s = sk(id), lv = lvU(b, id); if (!s || !lv || s.k !== 'active' || ['q', 'e'].includes(id) || /^wp_/.test(id)) continue;
        const m = castModel(b, d, tg, id), row = { id, n: s.n, lv, ic: s.ic };
        if (m.rg && m.hitV > 0) { const k = m.dmgK || 1; row.dmg = { lo: m.rg.lo * k, hi: m.rg.hi * k, clo: m.rg.clo * k, chi: m.rg.chi * k, pc: m.rg.pc, ph: m.rg.ph, mean: m.hitV, hits: m.hits, tgN: m.tgN, magic: m.magic, el: m.el }; }
        if (m.heal) { const H = m.heal, own = d.maxHp; row.heal = { lo: (own * H.hp + d.matk[0] * H.mk) * H.k, hi: (own * H.hp + d.matk[1] * H.mk) * H.k, mean: (own * H.hp + H.mkv) * H.k, pulses: H.pulses }; }
        if (row.dmg || row.heal) out.push(row);
      }
      const bj = D.basicJob || {}, k2 = d.job.t >= 3 ? bj[d.job.path[d.job.path.length - 2]] : undefined;
      const bh = hitOf(d, tg, { mul: 1.05 * (bj[d.job.id] ?? k2 ?? 1), magic: false, skill: false });
      if (bh.rg && bh.v > 0) out.push({ id: 'basic', n: 'ตีธรรมดา', lv: 0, dmg: { lo: bh.rg.lo, hi: bh.rg.hi, clo: bh.rg.clo, chi: bh.rg.chi, pc: bh.rg.pc, ph: bh.rg.ph, mean: bh.v, hits: 1, tgN: 1, magic: false, el: d.atkEl } });
      return { rows: out, target: tg, derived: d };
    }

    // ---------------- every element (feature 4): which weapon coating fits the chosen monster best ----------------
    function elementRank(b, tgIn) {
      const tg = tgIn || targetOf(b), base = compute(b, tg), out = [];
      for (const el of D.el) { let r; try { r = compute(Object.assign({}, b, { coat: el }), tg); } catch (e) { continue; } out.push({ el, th: (D.elTh && D.elTh[el]) || el, dps: r.dps, d: base.dps > 0 ? r.dps / base.dps - 1 : 0 }); }
      out.sort((x, y) => y.dps - x.dps);
      return { base: base.dps, cur: b.coat || null, list: out, target: tg };
    }

    // ---------------- statuses and reactions hit by hit over 60 s (feature 8: statuses.js hit wrap / reaction / ticks) ----------------
    const ST_OF_EL = { fire: 'burn', water: 'chill', wind: 'shock', earth: 'crack', shadow: 'curse', holy: 'purify' };
    const ST_TH = { burn: 'เผา', chill: 'เย็นเฉียบ', shock: 'ช็อต', crack: 'ร้าว', curse: 'คำสาป', purify: 'ชำระ', poison: 'พิษ', frozen: 'แช่แข็ง' };
    const RX_TH = { steam: 'ไอน้ำระเบิด', superconduct: 'ไฟฟ้าช็อตน้ำแข็ง', overload: 'โอเวอร์โหลด', poisonfire: 'พิษลุกไหม้', wildfire: 'ไฟลามทุ่ง', mist: 'หมอกเดือด', conduct: 'กระแสนำไฟ', cleanse: 'ชำระล้าง' };
    function statusSim(b, res, opt) {
      opt = opt || {};
      const S = D.status; if (!S) return null;
      res = res || compute(b);
      const d = res.derived, tg = res.target, T = 60, dt = 0.05, runs = opt.runs || 12, m = d.mods || {}, nT = Math.max(1, tg.n || 1);
      const share = d.job.id === 'firemage' ? S.burn.firemage : S.burn.all;
      const pow = Math.max(d.batk, d.matk[1]), boost = 1 + (m.react || 0) / 100;
      const chain5 = d.job.id === 'archmage' && lvOf(b, 'am_chainreact') >= 5;
      const evs = (res.sim.ev || []).slice().sort((x, y) => x.t - y.t);
      const A = {}; for (const k in ST_TH) A[k] = { app: 0, up: 0, dmg: 0 };
      const RX = {}; for (const k in RX_TH) RX[k] = { n: 0, dmg: 0 };
      let vulnUp = 0, crackUp = 0, cleanseHeal = 0;
      const undeadish = tg.el === 'undead' || tg.el === 'shadow';
      const rnd = rng(opt.seed || 20261204);
      for (let run = 0; run < runs; run++) for (let ti = 0; ti < nT; ti++) {
        const st = {}, e = { frozen: 0, poison: null, reactT: -1, vuln: null };
        let tnow = 0, ei = 0;
        const on = (k) => (st[k] && st[k].t > 0 ? st[k] : null);
        const vk = () => (e.vuln && e.vuln.until > tnow ? e.vuln.k : 1);
        const addSt = (k, dur, kk) => {
          const SS = S.st[k]; if (!SS) return;
          const cur = on(k), s0 = cur || (st[k] = { t: 0, n: 0, acc: 0, dmg: 0 });
          s0.t = Math.max(cur ? s0.t : 0, dur || SS.dur); s0.n = Math.min(SS.max, (cur ? s0.n : 0) + (k === 'burn' && m.burn2 ? 2 : 1)); A[k].app++;
          if (k === 'burn') s0.dmg = Math.max(cur ? s0.dmg : 0, Math.max(1, Math.round(pow * share * (kk || 1))));
          if (k === 'chill' && s0.n >= 3 && (m.iceStack || m.sureFreeze)) { e.frozen = S.rx.freezeT + (m.freezeT || 0); A.frozen.app++; s0.n = 0; s0.t = 0; }
          if (k === 'curse') e.vuln = { k: Math.max(vk(), S.rx.curseVuln), until: tnow + s0.t };
          if (k === 'purify' && undeadish) e.vuln = { k: Math.max(vk(), S.rx.purifyVuln), until: tnow + s0.t };
        };
        const hitOne = (ev) => {
          const dmg = ev.v; if (!(dmg > 0)) return;
          const v0 = vk(); if (v0 !== 1) vulnUp += dmg * (v0 - 1) / runs;
          const phys = !ev.sk || ((sk(ev.sid) || {}).ty === 'phys');
          if (on('crack') && phys) { const df = (tg.def || 0) / 100; if (df > 0 && df < 1) crackUp += dmg * ((1 - df * S.rx.crackDef) / (1 - df) - 1) / runs; }
          const el = ev.el; if (!el || el === 'neutral' || el === 'ghost' || el === 'undead') return;
          // a reaction from what the monster carries already, one every 0.4 s at most
          if (e.reactT <= tnow) {
            let name = null, extra = 0; const burn = on('burn');
            if (el === 'fire' && e.frozen > 0) { name = 'steam'; extra = dmg * boost + dmg * S.rx.steam * boost * (nT - 1); e.frozen = 0; }
            else if (el === 'wind' && (e.frozen > 0 || on('chill'))) { name = 'superconduct'; extra = dmg * S.rx.superK * boost * Math.min(S.rx.superN, nT - 1); if (st.chill) { st.chill.t = 0; st.chill.n = 0; } }
            else if (el === 'fire' && on('shock')) { name = 'overload'; extra = dmg * S.rx.overload * boost * nT; st.shock.t = 0; }
            else if (el === 'fire' && e.poison) { name = 'poisonfire'; extra = e.poison.dmg * S.rx.poisonFire * boost * nT; e.poison = null; }
            else if (el === 'wind' && burn) { name = 'wildfire'; extra = burn.dmg * burn.n * Math.floor(burn.t / 0.5) * (nT - 1); }
            else if (el === 'water' && burn && chain5) { name = 'mist'; const left = burn.dmg * burn.n * Math.floor(burn.t / 0.5); extra = left * (S.rx.mist - 1); burn.t = 0; burn.n = 0; }
            else if (el === 'water' && on('shock') && chain5) { name = 'conduct'; }
            else if (el === 'holy' && on('curse')) { name = 'cleanse'; extra = dmg * boost; st.curse.t = 0; cleanseHeal += d.maxHp * S.rx.cleanseHeal / runs; }
            if (name) { e.reactT = tnow + S.rx.gap; RX[name].n += 1 / runs; RX[name].dmg += extra * v0 / runs; }
          }
          // then the hit's own status: the skill's own [status, chance %, seconds, burn ×] or its element's; a swing gets half the chance
          const own = ev.sid && sk(ev.sid) && sk(ev.sid).st, kind = own ? own[0] : ST_OF_EL[el];
          if (kind && S.st[kind]) {
            let ch = own ? own[1] : S.st[kind].chance; if (!ev.sk) ch *= S.rx.weaponK; ch += m['st_' + kind] || 0;
            if (rnd() * 100 < ch) addSt(kind, own ? own[2] : S.st[kind].dur, own && own[3]);
          } else if (kind === 'poison' || el === S.poison.el) {
            let ch = S.poison.chance; if (!ev.sk) ch *= S.rx.weaponK; ch += m.st_poison || 0;
            if (rnd() * 100 < ch) { A.poison.app++; const pd = Math.max(1, Math.round(pow * S.poison.share)); e.poison = { t: Math.max(S.poison.dur, (e.poison && e.poison.t) || 0), dmg: Math.max(pd, (e.poison && e.poison.dmg) || 0), acc: (e.poison && e.poison.acc) || 0 }; }
          }
        };
        for (tnow = 0; tnow < T; tnow += dt) {
          while (ei < evs.length && evs[ei].t <= tnow) { const ev = evs[ei++]; if (ti < (ev.tg || 1)) for (let h = 0; h < (ev.n || 1); h++) hitOne(ev); }
          for (const k in st) {
            const s0 = st[k]; if (!(s0.t > 0)) continue; A[k].up += dt / runs;
            if (k === 'burn' && (s0.acc += dt) >= 0.5 - 1e-9) { s0.acc -= 0.5; A.burn.dmg += s0.dmg * s0.n * vk() / runs; }
            s0.t -= dt; if (s0.t <= 1e-9) { s0.t = 0; s0.n = 0; s0.acc = 0; }
          }
          if (e.poison) { A.poison.up += dt / runs; e.poison.t -= dt; e.poison.acc += dt; if (e.poison.acc >= 0.5 - 1e-9) { e.poison.acc -= 0.5; A.poison.dmg += e.poison.dmg * vk() / runs; } if (e.poison.t <= 1e-9) e.poison = null; }
          if (e.frozen > 0) { A.frozen.up += dt / runs; e.frozen -= dt; }
        }
      }
      const rows = Object.keys(ST_TH).filter((k) => A[k].app > 0).map((k) => ({ k, th: ST_TH[k], perMin: A[k].app / runs, up: A[k].up / (T * nT), dps: A[k].dmg / T }));
      const rx = Object.keys(RX_TH).filter((k) => RX[k].n > 0).map((k) => ({ k, th: RX_TH[k], perMin: RX[k].n, dps: RX[k].dmg / T }));
      const extra = rows.reduce((a, r) => a + r.dps, 0) + rx.reduce((a, r) => a + r.dps, 0) + vulnUp / T + crackUp / T;
      return { rows, rx, vulnDps: vulnUp / T, crackDps: crackUp / T, extra, base: res.dps, heal: cleanseHeal / T, nT, runs, src: S.src };
    }

    // ---------------- goals: one number to rank builds by ----------------
    // แรงสุด = damage · อึดสุด = seconds standing · สมดุล = 1% damage is worth 2% toughness (ln dps + ½ ln secs) · ฮีลแรงสุด = full-power heal
    const SURV_CAP = 3600;
    function evalB(b, goal, ctx) {
      const tg = (ctx && ctx.tg) || targetOf(b), r = compute(b, tg);
      let secs = 0;
      if (goal === 'tank' || goal === 'bal') { const tg5 = targetOf(b, { lv: b.lv, n: 5 }); secs = Math.min(SURV_CAP, survive(b, { d: r.derived, r: tg5.lv === tg.lv && tg5.n === tg.n ? r : compute(b, tg5) }).secs); }
      const score = goal === 'heal' ? r.hpsCap + r.dps * 1e-4 : goal === 'tank' ? secs + r.dps * 1e-6 : goal === 'bal' ? Math.log(Math.max(1, r.dps)) + 0.5 * Math.log(Math.max(1, secs)) : r.dps;
      return { score, dps: r.dps, hps: r.hps, hpsCap: r.hpsCap, secs };
    }
    // a piece from the bag (or the search's pick) into a slot, with its own refine, rows and rolls
    function equipPiece(b, sl, pc) {
      swapSlot(b, sl, pc.i);
      for (const o of pc.o || []) b.rows.push(Object.assign({ s: sl, k: o[0], v: o[1], tier: o[3] || 0 }, o[2] ? { sub: o[2] } : {}));
      if (pc.rv && Object.keys(pc.rv).length) { b.rv = b.rv || {}; b.rv[sl] = Object.assign({}, pc.rv); }
      if (sl === 'weapon') b.ref = { weapon: pc.r || 0 };
      return b;
    }
    const slotFits = (sl, it) => (sl.startsWith('acc') ? it.s === 'acc' : it.s === sl);
    const cl = (x) => JSON.parse(JSON.stringify(x));
    // ---------------- จัดชุดจากของที่มี (feature 5): the best set from the bag only, each piece with its real refine, rows and rolls ----------------
    // a generator (feature 5): each yield is { frac, msg }; budget = the most builds it scores (default 1500), so the page can show
    // progress and stop it, as searchGen
    function* searchOwnedGen(b0, goal, opt) {
      const budget = Math.max(10, ((opt && opt.budget) || 1500) | 0);
      const bag = b0.bag || [], j = J[b0.job];
      if (!bag.length) return { best: null, tried: 0, why: 'ยังไม่มีของในกระเป๋า: ดึงบิลด์จากเกมก่อน' };
      const worn = {}; for (const sl of SLOTS) if (b0.eq && b0.eq[sl]) worn[sl] = { i: b0.eq[sl], r: sl === 'weapon' ? (b0.ref && b0.ref.weapon) || 0 : 0, o: (b0.rows || []).filter((r) => r.s === sl).map((r) => [r.k, r.v, r.sub || null, r.tier || 0]), rv: b0.rv && b0.rv[sl], u: 'worn:' + sl };
      const pieces = bag.map((x, i) => Object.assign({ u: 'bag:' + i }, x)).concat(Object.values(worn));
      const fits = (sl, pc) => { const it = D.items[pc.i]; if (!it || !slotFits(sl, it) || it.lv > b0.lv) return false; if (sl === 'weapon' && !(j.wt || []).includes(it.wt)) return false; if (sl === 'shield' && b0.eq.weapon && ((D.wtypes[(D.items[b0.eq.weapon] || {}).wt] || {}).h === 2)) return false; return true; };
      const base = evalB(b0, goal);
      let best = cl(b0), bs = base, tried = 1;
      const usedBy = {}; for (const sl in worn) usedBy[sl] = worn[sl].u;
      const est = Math.min(budget, SLOTS.length * pieces.length * 3) || 1; let cut = false;
      for (let pass = 0; pass < 3 && !cut; pass++) {
        let moved = false;
        for (const sl of SLOTS) for (const pc of pieces) {
          if (tried >= budget) { cut = true; break; }
          if (!fits(sl, pc) || usedBy[sl] === pc.u || Object.keys(usedBy).some((s2) => s2 !== sl && usedBy[s2] === pc.u)) continue;
          const nb = equipPiece(cl(best), sl, pc); let sc; try { sc = evalB(nb, goal); } catch (e) { continue; } tried++;
          yield { frac: Math.min(0.99, tried / est), msg: 'ลองของ ' + tried + ' แบบ (รอบ ' + (pass + 1) + ')' };
          if (sc.score > bs.score + Math.abs(bs.score) * 1e-6 + 1e-9) { best = nb; bs = sc; usedBy[sl] = pc.u; moved = true; }
        }
        if (!moved) break;
      }
      return { best, score: bs, base, tried, cut, changed: SLOTS.filter((sl) => (best.eq[sl] || '') !== ((b0.eq && b0.eq[sl]) || '')) };
    }

    function searchOwned(b0, goal, opt) { const g = searchOwnedGen(b0, goal, opt); let x; do { x = g.next(); } while (!x.done); return x.value; }

    // ---------------- บิวด์แนะนำ (feature 1): a search over gear, sets, stats, skills, AUTO, runes, cards and option rows ----------------
    // a generator: each yield is { frac, msg } so a Web Worker (or the page, a slice at a time) can show progress and stop it; it returns
    // the ranked results. opt: { pool: 'mon' | 'boss' | 'all', runeTier 0-2, cardLv, rowTier 0-2, rowsN 0-3, lock (keep the worn gear), budget }
    function* searchGen(seeds, goal, opt) {
      opt = opt || {};
      const b0 = seeds[0], L = b0.lv, j = J[b0.job], budget = opt.budget || 2000;
      let evals = 0;
      const poolOk = (it) => { const s = it.src || 'o'; return opt.pool === 'all' ? true : opt.pool === 'boss' ? /[mbo]/.test(s) : /[mo]/.test(s); };
      const tg = targetOf(b0);
      const ev = (b) => { evals++; try { return evalB(b, goal, { tg }); } catch (e) { return { score: -Infinity }; } };
      const results = [];
      const stage = (msg, si) => ({ frac: Math.min(0.99, evals / budget), msg, seed: si });
      for (let si = 0; si < seeds.length; si++) {
        const cap = budget * (si + 1) / seeds.length, over = () => evals >= cap;
        let best = cl(seeds[si]), bs = ev(best);
        const better = (sc) => sc.score > bs.score + Math.abs(bs.score) * 1e-6 + 1e-9;
        const tryB = (nb) => { if (over()) return false; const sc = ev(nb); if (better(sc)) { best = nb; bs = sc; return true; } return false; };
        for (let round = 0; round < 2 && !over(); round++) {
          if (!opt.lock) {
            // weapons the job holds, the strongest few of each type
            const byT = {};
            for (const [id, it] of Object.entries(D.items)) if (it.s === 'weapon' && (j.wt || []).includes(it.wt) && it.lv <= L && it.dmg && poolOk(it)) (byT[it.wt] = byT[it.wt] || []).push([id, it]);
            for (const t in byT) for (const [id] of byT[t].sort((x, y) => (y[1].dmg[0] + y[1].dmg[1]) - (x[1].dmg[0] + x[1].dmg[1])).slice(0, 4)) if (id !== best.eq.weapon) tryB(swapSlot(cl(best), 'weapon', id));
            yield stage('อาวุธ', si);
            // armour: the highest pieces of each slot in the pool
            for (const sl of ['shield', 'hat', 'glasses', 'top', 'pants', 'acc1', 'acc2', 'cape']) {
              if (sl === 'shield' && ((D.wtypes[(D.items[best.eq.weapon] || {}).wt] || {}).h === 2)) continue;
              const cands = Object.entries(D.items).filter(([, it]) => slotFits(sl, it) && it.lv <= L && poolOk(it) && it.st && Object.keys(it.st).length).sort((x, y) => y[1].lv - x[1].lv).slice(0, 8);
              for (const [id] of cands) if (id !== best.eq[sl]) tryB(swapSlot(cl(best), sl, id));
            }
            yield stage('ชุดเกราะ', si);
            // whole sets (top + pants + accessories of one set)
            const bySet = {};
            for (const [id, it] of Object.entries(D.items)) if (it.set && it.lv <= L && poolOk(it)) (bySet[it.set] = bySet[it.set] || []).push([id, it]);
            for (const sid in bySet) {
              const ps = bySet[sid]; if (ps.length < 2) continue;
              const nb = cl(best); let a = 0;
              for (const [id, it] of ps) { if (it.s === 'acc') { if (a < 2) swapSlot(nb, a ? 'acc2' : 'acc1', id); a++; } else if (SLOTS.includes(it.s) && it.s !== 'weapon') swapSlot(nb, it.s, id); }
              tryB(nb);
            }
            yield stage('เซ็ต', si);
          }
          // stats: move 10 / 5 / 2 points between two stats while it helps, then spend what is left
          for (const k of [10, 5, 2]) {
            let moved = true, guard = 0;
            while (moved && guard++ < 6 && !over()) { moved = false; for (const a of ST) for (const c of ST) { if (a === c || best.base[a] - k < 5 || best.base[c] + k > 99) continue; const nb = cl(best); nb.base[a] -= k; nb.base[c] += k; if (spent(nb.base) > Math.max(ptsAt(L), spent(best.base))) continue; if (tryB(nb)) moved = true; } }
            yield stage('สเตตัส', si);
          }
          { const left = ptsAt(L) - spent(best.base); if (left > 0) for (const c of ST) { const nb = cl(best); while (nb.base[c] < 99 && spent(nb.base) + cost1(nb.base[c]) <= ptsAt(L)) nb.base[c]++; tryB(nb); } }
          // skills: the points left go where they help most, then one point moved from one skill to another
          const learn = j.sk.filter((id) => sk(id) && !['q', 'e'].includes(id));
          for (let g = 0; g < 60 && skillPts(best).left > 0 && !over(); g++) {
            let pick = null, ps = bs;
            for (const id of learn) { const s = sk(id), lv = lvOf(best, id); if (lv >= s.max || (s.req && s.req.some(([r0, n0]) => lvOf(best, r0) < n0))) continue; const nb = cl(best); nb.sk[id] = lv + 1; const sc = ev(nb); if (!pick || sc.score > ps.score) { ps = sc; pick = nb; } }
            if (!pick) break; best = pick; bs = ps;
          }
          yield stage('สกิล', si);
          const own = learn.filter((id) => lvOf(best, id) > (sk(id).free ? 1 : 0));
          for (const a of own) for (const c of learn) {
            if (a === c || over()) continue; const s = sk(c), lv = lvOf(best, c); if (lv >= s.max) continue;
            const nb = cl(best); nb.sk[a] = lvOf(best, a) - 1; nb.sk[c] = lv + 1;
            if ((s.req || []).some(([r0, n0]) => lvOf(nb, r0) < n0) || learn.some((x) => (sk(x).req || []).some(([r0, n0]) => r0 === a && lvOf(nb, x) > 0 && lvOf(nb, a) < n0))) continue;
            tryB(nb);
          }
          yield stage('ย้ายแต้มสกิล', si);
          // AUTO: each skill switched off, back on, a step up the order
          { for (const id of autoList(best)) { const nb = cl(best); nb.off = (nb.off || []).concat([id]); tryB(nb); }
            for (const id of (best.off || []).slice()) { const nb = cl(best); nb.off = nb.off.filter((x) => x !== id); tryB(nb); }
            const l2 = autoList(Object.assign({}, best, { off: [] })); for (let i = 1; i < l2.length; i++) { const o = l2.slice(); [o[i - 1], o[i]] = [o[i], o[i - 1]]; const nb = cl(best); nb.auto = o; tryB(nb); } }
          yield stage('ลำดับ AUTO', si);
          // food and drink (cooking.js DISHES: one food and one drink at a time)
          for (const f of D.dishes || []) { if (over()) break; const nb = cl(best); const keep = (nb.food || []).filter((x) => { const g = (D.dishes || []).find((y) => y.id === x); return g && !!g.dr !== !!f.dr; }); if ((nb.food || []).includes(f.id)) continue; nb.food = keep.concat([f.id]); tryB(nb); }
          yield stage('อาหาร', si);
          // runes on the AUTO's damage skills at the tier asked
          const rt = clamp(opt.runeTier == null ? 0 : opt.runeTier | 0, 0, 2);
          const fitsR = (s, R0) => { const t0 = R0.tg || ''; if (/ลูกยิง/.test(t0)) return !!(s.rk && s.rk.includes('p')); if (/พื้นที่|วง/.test(t0)) return !!(s.rk && (s.rk.includes('r') || s.rk.includes('a'))); return true; };
          for (const id of autoList(best).filter((x) => sk(x).k !== 'buff').slice(0, 4)) for (let slot = 0; slot < 2; slot++) {
            for (const R0 of D.runes) {
              if (over()) break; const T0 = R0.tiers[Math.min(R0.tiers.length - 1, rt)]; if (!T0 || !Object.keys(T0.fx || {}).length || !fitsR(sk(id), R0)) continue;
              const nb = cl(best); nb.runes = nb.runes || {}; const cur = (nb.runes[id] || []).slice(0, 2); if (cur.some(([n0], i) => n0 === R0.n && i !== slot)) continue;
              cur[slot] = [R0.n, rt]; nb.runes[id] = cur.filter(Boolean); tryB(nb);
            }
          }
          yield stage('รูน', si);
          // monster cards P1-P3 up to the card level asked: each card once in slot 1, the best few fill the three slots
          const cards = D.cards.filter((c) => c.m && Object.keys(c.m).length && (opt.cardLv == null || c.lv <= opt.cardLv));
          const sc1 = [];
          for (const c of cards) { if (over()) break; const nb = cl(best); nb.cards = [c.id].concat((nb.cards || []).slice(1, 3)); sc1.push([c.id, ev(nb).score]); }
          const top = sc1.sort((x, y) => y[1] - x[1]).slice(0, 4).map((x) => x[0]);
          for (let i = 0; i < 3; i++) for (const id of top) { if ((best.cards || []).includes(id)) continue; const nb = cl(best); nb.cards = (nb.cards || []).slice(); while (nb.cards.length < i) nb.cards.push(undefined); nb.cards[i] = id; tryB(nb); }
          yield stage('การ์ด', si);
          // option rows at the tier asked on every worn piece
          const rowsN = clamp(opt.rowsN == null ? 0 : opt.rowsN | 0, 0, 3), tier = clamp(opt.rowTier == null ? 0 : opt.rowTier | 0, 0, 2);
          if (rowsN && !opt.lock) for (const sl of SLOTS) {
            const it = best.eq[sl] && D.items[best.eq[sl]]; if (!it) continue;
            const on = sl === 'weapon' ? 'W' : ['hat', 'glasses'].includes(sl) ? 'H' : sl.startsWith('acc') ? 'A' : 'D';
            for (let k = (best.rows || []).filter((r) => r.s === sl).length; k < rowsN && !over(); k++) {
              let pick = null, ps = bs;
              for (const [ok, O] of Object.entries(D.opts)) {
                if (!O.on.includes(on) || !O.t || !O.t.length) continue;
                const subs = O.key === 'sk_' ? autoList(best).slice(0, 2) : O.sub ? (ok === 'stat' ? [j.main || 'str', 'int', 'dex', 'vit'] : O.sub.slice(0, 4)) : [undefined];
                for (const sub of subs) {
                  if (over()) break; const tr = O.t[Math.min(O.t.length - 1, tier)];
                  const nb = cl(best); nb.rows = (nb.rows || []).concat([Object.assign({ s: sl, k: ok, v: (tr[0] + tr[1]) / 2, tier }, sub ? { sub } : {})]);
                  const sc = ev(nb); if (better(sc) && (!pick || sc.score > ps.score)) { ps = sc; pick = nb; }
                }
              }
              if (!pick) break; best = pick; bs = ps;
            }
          }
          yield stage('ออฟชั่น', si);
        }
        results.push({ b: best, ev: bs, seed: si });
      }
      results.sort((x, y) => y.ev.score - x.ev.score);
      return { results, evals };
    }
    // the ranked table's numbers for one build: farm (5 of the chosen monster), boss (one, + boss damage %), survive, heal
    function rowNumbers(b) {
      const farm = compute(b, targetOf(b, { n: 5 })), boss = compute(b, targetOf(b, { n: 1 })), tg5 = targetOf(b, { lv: b.lv, n: 5 });
      const sv = survive(b, { d: farm.derived, r: compute(b, tg5) });
      return { farm: farm.dps, boss: boss.dps * (1 + (boss.derived.bossDmg || 0) / 100), secs: sv.secs, hps: farm.hpsCap, sv };
    }

    // ---------------- สูตร (feature 9): the main constants, editable and kept in this browser only ----------------
    function formulaList() {
      const sw = P0 ? P0.sw : D.sw;
      const L = [
        ['sw.atk', 'ATK ต่อ STR/DEX (ถึงเพดาน)', sw.atk], ['sw.matk', 'MATK ต่อ INT (ถึงเพดาน)', sw.matk], ['sw.lv', 'ATK/MATK ต่อเลเวล', sw.lv], ['sw.matkRoll', 'MATK แกว่ง ±', sw.matkRoll],
        ['sw.cap0', 'เพดานสเตตัส: ฐาน', sw.cap0], ['sw.capLv', 'เพดานสเตตัส: เพิ่มต่อเลเวล', sw.capLv], ['sw.capMax', 'เพดานสเตตัส: สูงสุด', sw.capMax], ['sw.over', 'ส่วนที่เกินเพดานได้ผล', sw.over],
        ['sw.crit', 'คริ % ต่อ LUK', sw.crit], ['sw.hp', 'HP % ต่อ VIT', sw.hp], ['sw.aspd', 'ความเร็วตีต่อ AGI', sw.aspd], ['sw.aspdCap', 'เพดานความเร็วจาก AGI', sw.aspdCap],
        ['crit', 'คริแรงกี่เท่า', 1.4], ['burn', 'ไฟเผา: ส่วนของ ATK/MATK ต่อชั้น', P0 && P0.st ? P0.st.burn.all : 0.36], ['poison', 'พิษ: ส่วนของ ATK/MATK', P0 && P0.st ? P0.st.poison.share : 0.25],
      ].filter((x) => typeof x[2] === 'number');
      return L.map(([key, th, def]) => ({ key, th, def, v: OVR[key] != null ? OVR[key] : def }));
    }
    function setFormula(ov) {
      OVR = {}; if (!P0) return 0;
      D.sw = cl(P0.sw); D.et = cl(P0.et); for (const id in P0.ro) if (D.sk[id]) D.sk[id].ro = P0.ro[id];
      if (P0.st && D.status) { D.status.burn.all = P0.st.burn.all; D.status.poison.share = P0.st.poison.share; }
      FK.crit = 1.4;
      for (const key in (ov || {})) {
        const v = +ov[key]; if (!Number.isFinite(v)) continue; const [a, b1, c] = key.split('.');
        if (a === 'sw' && Object.hasOwn(P0.sw, b1) && typeof P0.sw[b1] === 'number') { if (v === P0.sw[b1]) continue; D.sw[b1] = v; }
        else if (a === 'crit') { if (v === 1.4) continue; FK.crit = v; }
        else if (a === 'burn' && D.status) { if (v === P0.st.burn.all) continue; D.status.burn.all = v; }
        else if (a === 'poison' && D.status) { if (v === P0.st.poison.share) continue; D.status.poison.share = v; }
        else if (a === 'et') { const i = D.el.indexOf(b1), k = D.el.indexOf(c); if (i < 0 || k < 0 || v === P0.et[i][k]) continue; D.et[i][k] = v; }
        else if (a === 'ro' && Object.hasOwn(D.sk, b1) && D.sk[b1]) { if (v === (P0.ro[b1] || 1)) continue; D.sk[b1].ro = v; }
        else continue;
        OVR[key] = v;
      }
      return Object.keys(OVR).length;
    }

    // ---------------- share link / import ----------------
    function encode(b) {
      const s = JSON.stringify(b);
      const u = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : Buffer.from(s, 'utf8');
      let bin = ''; u.forEach((c) => { bin += String.fromCharCode(c); });
      return (typeof btoa !== 'undefined' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function decode(str) {
      const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
      const bin = typeof atob !== 'undefined' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
      const u = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return JSON.parse(typeof TextDecoder !== 'undefined' ? new TextDecoder().decode(u) : Buffer.from(u).toString('utf8'));
    }
    // the code the "ดึงจากเกม" line copies: NCLAB1:<base64 JSON of a few fields of __nc.game.player>
    function fromGame(text) {
      const m = String(text || '').trim().match(/NCLAB([12]):([A-Za-z0-9+/=_-]+)/); if (!m) throw new Error('ไม่พบรหัสที่ขึ้นต้นด้วย NCLAB2: (หรือ NCLAB1:)');
      const p = decode(m[2]);
      if (p.v === 2) { // (รหัสจากปุ่มบุ๊กมาร์ก: ของที่ใส่มีออปชันพร้อมระดับ ตีบวกทุกชิ้น คำสาป)
        p.rows = []; p.rv = {}; p.ref = 0; p.taint = {};
        for (const sl in (p.worn || {})) { const w = p.worn[sl]; if (!w) continue; for (const r of (w.o || [])) p.rows.push({ s: sl, k: r[0], v: r[1], sub: r[2] || undefined, tier: r[3] || 0 }); if (w.rv) p.rv[sl] = w.rv; if (sl === 'weapon') p.ref = w.r || 0; if (w.t) p.taint[sl] = w.t; }
      }
      if (!J[p.job]) throw new Error('ไม่รู้จักอาชีพ ' + p.job);
      const b = defaultBuild(p.job, p.lv);
      b.jlv = p.jobLv || 1; b.base = Object.assign(b.base, p.base || {}); b.sk = Object.assign({}, p.skills || {});
      b.eq = {}; for (const k of SLOTS) if (p.equip && p.equip[k] && D.items[p.equip[k]]) b.eq[k] = p.equip[k];
      b.rows = []; for (const r of (p.rows || [])) b.rows.push({ s: r.s, k: r.k, v: r.v, sub: r.sub, tier: r.tier || 0 });
      if (p.rv) b.rv = p.rv;
      if (p.wdmg) b.wdmg = p.wdmg;
      if (p.ref) b.ref = { weapon: p.ref };
      if (p.hotbar) { const ord = []; for (const k of ['q', 'e', 'r', 'f', '3', '4', '5', '6', '2:q', '2:e', '2:r', '2:f', '2:3', '2:4', '2:5', '2:6']) { const id = p.hotbar[k]; if (id && sk(id) && !ord.includes(id)) ord.push(id); } b.auto = ord; }
      b.live = p.sheet || null;
      // runes, monster cards P1-P3 and the bag (online: NC.OnlineWorld.snap.self.buildLoot — runes { skill: ['kind:tier:qb:qd'] },
      // pas / pas2 / pas3 = the three passive card slots (online/buildloot.js); offline: NC.BL.runesOf). Old codes carry none: left as they were
      const ex = (p.extra && typeof p.extra === 'object') ? p.extra : {};
      if (ex.runes && typeof ex.runes === 'object') {
        b.runes = {};
        for (const id in ex.runes) {
          if (!sk(id)) continue; const arr = [];
          for (const r of [].concat(ex.runes[id] || [])) { if (typeof r !== 'string' || !r) continue; const [k, t] = r.split(':'); const R0 = D.runes.find((x) => x.k === k); if (R0 && arr.length < 2) arr.push([R0.n, Math.max(0, Math.min(2, (+t || 1) - 1))]); }
          if (arr.length) b.runes[id] = arr;
        }
      }
      if (Array.isArray(ex.pas)) b.cards = ex.pas.slice(0, 3).map((x) => (typeof x === 'string' && D.cards.some((c) => c.id === x) ? x : undefined));
      if (Array.isArray(p.bag)) b.bag = p.bag.filter((x) => x && typeof x.i === 'string').map((x) => ({ i: x.i, r: x.r || 0, o: x.o || [], rv: x.rv || undefined, u: x.u }));
      if (b.live && p.v === 2) { b.live.bagN = (p.bag || []).length; if (p.taint && Object.keys(p.taint).length) b.live.taint = p.taint; }
      return norm(b);
    }
    // ปุ่มบุ๊กมาร์ก "ส่งบิลด์เข้าห้องแล็บ": ทำงานเฉพาะตอนผู้เล่นกด อ่านตัวละครจากหน้าเกมในเครื่อง ไม่ส่งอะไรออกเน็ต แล้วคัดลอกรหัส NCLAB2: ให้
    // (อ่าน: สเตตัส ของที่ใส่พร้อมออปชัน/ตีบวก/คำสาป สกิล ลำดับ AUTO แถบสกิล และของในกระเป๋า · รูน การ์ด P1-P3 ช่องท่า กระดาน เรลิก จาก
    // NC.OnlineWorld.snap.self.buildLoot (online/buildloot.js, online/s2builds.js) ออฟไลน์อ่านรูนจาก NC.BL.runesOf: โค้ดเกม 4 ธ.ค.)
    const GAME_LINE = "(()=>{try{const N=window.__nc||window.NC,p=N&&N.game&&N.game.player;if(!p||p.kind!=='player'||!p.job){alert('เปิดหน้าเกม Night Camp และเข้าตัวละครของคุณก่อน แล้วกดอีกครั้ง');return}const J=(x)=>{try{return JSON.parse(JSON.stringify(x))}catch(e){return null}},wu=p.wu||{},bag=p.bag||[],cp=(x)=>x&&{i:x.id,u:x.u,r:x.ref||0,t:x.taint||null,o:(x.rows||[]).map((r)=>[r.k,r.v,r.sub||null,r.tier||0]),rv:x.rv||null},worn={},on=new Set();for(const sl in wu){const it=bag.find((x)=>x.u===wu[sl]);if(it){worn[sl]=cp(it);on.add(it.u)}}const W=N.OnlineWorld,BL=(W&&W.snap&&W.snap.self&&W.snap.self.buildLoot)||null,ex={};if(BL){ex.runes=J(BL.runes||null);ex.pas=[BL.pas||null,BL.pas2||null,BL.pas3||null]}else if(N.BL&&N.BL.runesOf){ex.runes={};for(const id in (p.skills||{})){const r=N.BL.runesOf(id);if(r&&r.length)ex.runes[id]=J(r)}}const o={v:2,job:p.job,lv:p.lv,jobLv:p.jobLv,base:p.base,skills:p.skills,equip:p.equip,worn,hotbar:p.hotbar,extra:ex,bag:bag.filter((x)=>!on.has(x.u)).slice(0,300).map(cp),sheet:p.d?{matk:p.d.matk,maxHp:p.d.maxHp,healK:p.d.healK,int:p.d.int}:null};const t='NCLAB2:'+btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');const done=()=>alert('คัดลอกรหัสบิลด์ของคุณแล้ว กลับไปที่ห้องแล็บแล้ววางในช่อง \"วางรหัส\"');(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(done,()=>prompt('คัดลอกข้อความนี้ไปวางในห้องแล็บ',t))}catch(e){alert('ดึงบิลด์ไม่สำเร็จ: '+e.message)}})()";

    return { setData, data, derive, compute, suggest, targetOf, castModel, defaultBuild, lvOf, skillPts, ptsAt, spent, cost1, cap, eff,
      monHit, guardK, survive, expectOf, elementRank, statusSim, evalB, searchOwned, searchOwnedGen, searchGen, rowNumbers, equipPiece, formulaList, setFormula, overrides: () => Object.assign({}, OVR), ST_TH, RX_TH, AI_GAP,
      encode, decode, fromGame, GAME_LINE, friendHp, norm, swapSlot, CONF, SLOTS, ST, autoList, jobs: () => D.jobs, job: (id) => J[id], sk, mons: () => D.mons,
      // (ชิ้นส่วนสูตรทีละชิ้น ให้สคริปต์เทียบกับเกม scripts/lab/oracle.py เรียกได้ตรง ๆ)
      parts: { castT, delayOf, cdOf, hitOf, elMod, clsOf, runeFx, gearOf, modsOf, c3Of, loadoutOf, weaponOk, weaponBonus, lvU, HEALS: () => HEALS } };
  };
  const LabEngine = makeEngine();
  LabEngine.factorySrc = () => '(' + makeEngine.toString() + ')()';

  root.LabEngine = LabEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = { LabEngine };
  if (typeof document === 'undefined') return;

  // ====================================================================================================
  // LabUI — แท็บ #lab ในคู่มือ
  // ====================================================================================================
  const E = LabEngine;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (x) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('en-US') : (Math.round(x * 10) / 10).toLocaleString('en-US'));
  const pct = (x) => (x >= 0 ? '+' : '−') + (Math.abs(x) * 100 >= 10 ? Math.round(Math.abs(x) * 100) : (Math.round(Math.abs(x) * 1000) / 10)) + '%';
  const SN = { str: 'STR', agi: 'AGI', vit: 'VIT', int: 'INT', dex: 'DEX', luk: 'LUK' };
  const SLN = { weapon: 'อาวุธ', shield: 'โล่', hat: 'หมวก', glasses: 'แว่น', top: 'เสื้อ', pants: 'กางเกง', acc1: 'เครื่องประดับ 1', acc2: 'เครื่องประดับ 2', robe: 'ชุดคลุม', cape: 'ผ้าคลุม' };
  const PARTY_BUFFS = ['blessing', 'bi_clementia', 'pr_gloria', 'pr_agi', 'bi_canto', 'pr_angelus', 'bi_impositio', 'bi_sacrament', 'bi_expiatio', 'pr_suffragium', 'bi_battlehymn'];
  const KEY = 'nc_lab_v1';
  let box = null, slots = { A: null, B: null }, cur = 'A', tab = 'char', loaded = null, sugCache = null;
  const FKEY = 'nc_lab_f'; // (the formulas tab's own values, this browser only)
  let hist = { A: [], B: [] }, fut = { A: [], B: [] }, keysOn = 0, sugT = 0;
  const HMAX = 60; const pushHist = (k, before) => { hist[k].push(before); if (hist[k].length > HMAX) hist[k].shift(); fut[k] = []; };

  let storeErr = '';
  const STORE_ERR = 'บันทึกบิลด์ในเบราว์เซอร์นี้ไม่ได้ (พื้นที่เก็บเต็มหรือเปิดแบบส่วนตัว) สิ่งที่แก้จะหายเมื่อปิดหน้า: ลองลบบิลด์ที่บันทึกไว้ หรือกดคัดลอกลิงก์แชร์เก็บไว้ก่อน';
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } },
    set(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); storeErr = ''; return true; } catch (e) { storeErr = STORE_ERR; showStoreErr(); return false; } } };
  function showStoreErr() { if (!box || !storeErr || box.querySelector('#lb-store')) return; const p = document.createElement('p'); p.id = 'lb-store'; p.className = 'lb-warn'; p.setAttribute('role', 'alert'); p.textContent = storeErr; box.prepend(p); }
  // (ลิงก์แชร์และบิลด์ที่บันทึกไว้: ไม่พกกระเป๋าและค่าจากหน้าสเตตัสไปด้วย ของในกระเป๋าเป็นของคุณคนเดียว และกินที่เก็บ)
  const shareable = (b) => { const c = JSON.parse(JSON.stringify(b)); delete c.bag; delete c.live; return c; };
  const B = () => slots[cur];
  function confBadge(c) {
    const parts = [['v', 'ok'], ['c', 'code'], ['e', 'est']].filter(([k]) => (c[k] || 0) > 0.005).map(([k, cls]) => `<span class="lb-c ${cls}">${E.CONF[k]} ${Math.round(c[k] * 100)}%</span>`);
    return parts.join('') || '<span class="lb-c est">ยังไม่มีตัวเลข</span>';
  }
  const tagOf = (k) => `<span class="lb-t ${k === 'v' ? 'ok' : k === 'c' ? 'code' : 'est'}">${E.CONF[k]}</span>`;

  function load(cb) {
    if (loaded) { cb(); return; }
    // (jobs-data.json ใช้แค่หาสเตตัสแนะนำของคู่มือผ่าน JobPlan ถ้าโหลดไม่ได้ก็ใช้ค่าเริ่มต้น)
    const jd = window.__JD ? Promise.resolve(window.__JD) : fetch('jobs-data.json').then((r) => r.json()).then((x) => (window.__JD = x)).catch(() => null);
    Promise.all([fetch('lab-data.json').then((r) => r.json()), jd]).then(([d]) => { E.setData(d); loaded = d; cb(); })
      .catch(() => { box.innerHTML = '<p class="empty">โหลดข้อมูลห้องแล็บไม่สำเร็จ ลองรีเฟรชหน้า</p>'; });
  }
  function startBuild() {
    const h = location.hash.match(/^#lab=(.+)$/);
    if (h) { try { return E.norm(E.decode(h[1])); } catch (e) { /* (a broken link falls back) */ } }
    const st = store.get(); try { if (st.A) { const a = E.norm(st.A); try { if (st.B) slots.B = E.norm(st.B); } catch (e) { /* */ } return a; } } catch (e) { /* (a broken save falls back) */ }
    // (คู่มือเก็บอาชีพล่าสุดที่เปิดดูเป็น "อาชีพ|สาย": jobview.js)
    let job = null; try { const nl = String(localStorage.getItem('nc_last') || '').split('|')[0]; if (nl && E.job(nl)) job = nl; } catch (e) { /* (ไม่มี localStorage) */ }
    return job ? seed(job) : null;
  }
  // เลเวลเริ่มต้นตามขั้นอาชีพ: ช่วงเลเวลที่คนส่วนใหญ่เล่นอาชีพนั้น
  const bandLv = (job) => [10, 40, 70, 90][(E.job(job) || {}).t | 0] || 60;
  // หน้าเลือกอาชีพ (หน้าตาเดียวกับรายการอาชีพของคู่มือ)
  function drawPick() {
    const JD = window.__JD && window.__JD.jobs ? window.__JD.jobs : [], jd = (id) => JD.find((x) => x.id === id) || {};
    const jobs = E.jobs(), btn = (j, cls) => { const x = jd(j.id); return `<button type="button" class="jb ${cls}" data-pick="${j.id}">${x.head ? `<img src="jimg/${esc(x.head)}.webp" alt="" width="30" height="30">` : '<i class="noimg"></i>'}<span class="jn">${esc(j.n)}</span></button>`; };
    const from = (j) => (j.path && j.path.length > 1 ? j.path[j.path.length - 2] : null);
    const t1 = jobs.filter((j) => j.t === 1), t0 = jobs.filter((j) => j.t === 0);
    box.innerHTML = `<div class="lb-pick">
      <h3>เลือกอาชีพของคุณ</h3>
      <p class="cap">ห้องแล็บจะเริ่มจากสเตตัส ลำดับอัปสกิล และอาวุธที่คู่มือแนะนำสำหรับช่วงเลเวลของอาชีพนั้น แล้วคุณปรับต่อเองได้ทุกอย่าง หรือกด "ดึงจากเกม" เพื่อเอาตัวละครจริงของคุณเข้ามา</p>
      <p class="cap">บิลด์ที่คุณทำเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ไม่มีการส่งไปที่ไหน</p>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="pull">ดึงจากเกม</button><span class="cap">หรือเลือกอาชีพด้านล่าง</span></div>
      <div class="lb-pickg">${t0.length ? `<div class="grp grp0"><h3>เริ่มเกม</h3>${t0.map((j) => btn(j, 't1')).join('')}</div>` : ''}${t1.map((b) => `<div class="grp"><h3>สาย${esc(b.n)}</h3>${btn(b, 't1')}${jobs.filter((k) => k.t === 2 && from(k) === b.id).map((k) => btn(k, 't2') + jobs.filter((c) => c.t === 3 && from(c) === k.id).map((c) => btn(c, 't3')).join('')).join('')}</div>`).join('')}</div>
      ${pullDialog()}
    </div>`;
    box.querySelectorAll('[data-pick]').forEach((x) => x.onclick = () => { slots.A = seed(x.dataset.pick); slots.B = JSON.parse(JSON.stringify(slots.A)); cur = 'A'; save(); draw(); });
    wirePull(box);
  }
  function seed(job, lv) {
    const b = E.defaultBuild(job, lv || bandLv(job)); lv = b.lv;
    const JPj = window.JobPlan && window.__JD && (window.__JD.jobs || []).find((x) => x.id === job);
    if (JPj) { try { const r = window.JobPlan.recommend(JPj, lv, window.__JD); if (r && r.b) b.base = Object.assign({}, r.b); } catch (e) { /* */ } }
    const j = E.job(job), wt = j.wt[j.wt.length - 1] || j.wt[0];
    const ws = Object.entries(E.data().items).filter(([, it]) => it.s === 'weapon' && it.wt === wt && it.lv <= lv && it.dmg).sort((a, c) => c[1].lv - a[1].lv || (c[1].dmg[1] - a[1].dmg[1]));
    if (ws[0]) b.eq.weapon = ws[0][0];
    seedSkills(b);
    return b;
  }
  // เลเวลสกิลเริ่มต้นตามลำดับอัปสกิลของคู่มือ (สายเล่นที่เลือกไว้ในหน้าอาชีพ) อาชีพก่อนหน้าลงเต็มแต้ม อาชีพปัจจุบันตาม Job Lv
  function seedSkills(b) {
    const JD = window.__JD; if (!JD || !JD.jobs) return;
    const j = E.job(b.job), st = window.JobPlan && window.JobPlan.getStyle ? +window.JobPlan.getStyle() || 0 : 0;
    for (const pid of j.path) {
      const x = JD.jobs.find((q) => q.id === pid); if (!x) continue;
      const styles = x.mech && x.mech.styles, sty = styles && styles.length ? styles[Math.min(st, styles.length - 1)] : null;
      const ord = (sty && sty.skillOrder && sty.skillOrder.length ? sty.skillOrder : (x.dev && x.dev.order) || []);
      let left = pid === b.job ? b.jlv - 1 : x.tier === 0 ? 9 : (x.maxJob || 50) - 1;
      for (const o of ord) {
        const s = E.sk(o.id); if (!s || left <= 0) continue;
        const cur = E.lvOf(b, o.id), to = Math.min(s.max, o.to || s.max); if (to <= cur) continue;
        const g = Math.min(to - cur, left); b.sk[o.id] = cur + g; left -= g;
      }
    }
  }
  function save() { const st = store.get(); st.A = slots.A; st.B = slots.B; store.set(st); }

  function mount(el) {
    box = el;
    box.innerHTML = '<p class="cap">กำลังโหลดห้องแล็บ…</p>';
    if (!keysOn) { keysOn = 1; document.addEventListener('keydown', onKey); }
    load(() => {
      try { const f = JSON.parse(localStorage.getItem(FKEY) || '{}'); if (f && typeof f === 'object') E.setFormula(f); } catch (e) { /* (no saved formulas) */ }
      if (!slots.A) slots.A = startBuild(); if (!slots.A) { drawPick(); return; } if (!slots.B) slots.B = JSON.parse(JSON.stringify(slots.A)); draw();
    });
  }
  function draw() {
    const b = B(); let r;
    try { r = E.compute(b); } catch (e) {
      box.innerHTML = '<p class="empty">คำนวณบิลด์นี้ไม่สำเร็จ: ' + esc(e.message) + '</p><div class="lb-f"><button type="button" class="lb-btn" data-act="repick">เปลี่ยนอาชีพ</button><button type="button" class="lb-btn" data-act="wipe">ล้างบิลด์</button></div>';
      box.querySelector('[data-act="repick"]').onclick = () => drawPick();
      box.querySelector('[data-act="wipe"]').onclick = () => { slots = { A: null, B: null }; cur = 'A'; hist = { A: [], B: [] }; fut = { A: [], B: [] }; save(); if (/^#lab=/.test(location.hash)) { try { history.replaceState(null, '', location.pathname + location.search); } catch (er) { /* */ } } drawPick(); };
      showStoreErr(); return;
    }
    const o = slots[cur === 'A' ? 'B' : 'A']; let ro = null; try { ro = o ? E.compute(o) : null; } catch (e) { ro = null; } // (อีกช่องพังก็ยังแสดงช่องนี้ได้)
    const d = r.derived, j = d.job;
    let sv = null; try { sv = E.survive(b, { d }); } catch (e) { sv = null; }
    let svo = null; try { svo = o ? E.survive(o) : null; } catch (e) { svo = null; }
    sugCache = null;
    const scroll = window.scrollY, foc = document.activeElement && document.activeElement.id;
    box.innerHTML = `
    <div class="lb">
      <aside class="lb-sum" aria-label="สรุปบิลด์">
        <div class="lb-ab" role="group" aria-label="ช่องบิลด์">${['A', 'B'].map((k) => `<button type="button" class="lb-slot" data-slot="${k}" aria-pressed="${k === cur}">บิลด์ ${k}</button>`).join('')}</div>
        <div class="lb-ur"><button type="button" class="lb-ic" data-act="undo" ${hist[cur].length ? '' : 'disabled'} aria-label="ย้อนกลับ (Ctrl+Z)" title="ย้อนกลับ (Ctrl+Z)">↶ ย้อน</button><button type="button" class="lb-ic" data-act="redo" ${fut[cur].length ? '' : 'disabled'} aria-label="ทำซ้ำ (Ctrl+Y)" title="ทำซ้ำ (Ctrl+Y)">↷ ทำซ้ำ</button>
          <span class="lb-q"><input type="search" id="lb-q" placeholder="ค้นหาการตั้งค่า ( / )" aria-label="ค้นหาการตั้งค่า กด / เพื่อมาที่ช่องนี้" autocomplete="off"><span class="lb-qr" id="lb-qr" role="listbox" aria-label="ผลค้นหา" hidden></span></span></div>
        <div class="lb-who"><button type="button" class="lb-link" data-act="repick">เปลี่ยนอาชีพ</button><b>${esc(j.n)}</b> <span class="mono">Lv ${esc(b.lv)} · Job ${esc(b.jlv)}</span></div>
        ${r.custom ? '<p class="lb-cust">ใช้สูตรที่แก้เอง <button type="button" class="lb-link" data-act="fmreset">คืนค่าเดิม</button></p>' : ''}
        <div class="lb-big"><div><span>ดาเมจ/วิ</span><b class="mono">${fmt(r.dps)}</b>${ro ? dl(r.dps, ro.dps) : ''}</div>${r.sim.inc > 0 ? `<div><span>ฮีล/วิ</span><b class="mono">${fmt(r.hps)}</b>${ro ? dl(r.hps, ro.hps) : ''}</div>` : `<div><span>ฮีลเต็มกำลัง/วิ</span><b class="mono">${fmt(r.hpsCap)}</b>${ro ? dl(r.hpsCap, ro.hpsCap) : ''}</div>`}</div>
        ${sv ? `<div class="lb-sv"><span>ยืนรับมอน ${sv.n} ตัว Lv ${esc(b.lv)} ได้ ${tagOf('e')}</span><b class="mono">${secTxt(sv.secs)}</b>${svo ? dlS(sv.secs, svo.secs) : ''}</div>` : ''}
        <button type="button" class="lb-more" aria-expanded="false">ดูค่าอื่น ▾</button>
        <dl class="lb-kv">
          <div><dt>HP ${tagOf('v')}</dt><dd class="mono">${fmt(d.maxHp)}</dd></div>
          <div><dt>${d.job.main === 'int' || d.wm ? 'MATK' : 'ATK'} ${tagOf('v')}</dt><dd class="mono">${d.job.main === 'int' || d.wm ? d.matk[0] + '–' + d.matk[1] : (d.batk + '+' + d.watk[0] + '–' + d.watk[1])}</dd></div>
          <div><dt>พลังฮีล</dt><dd class="mono">×${d.healK.toFixed(2)}</dd></div>
          ${r.hpsCap ? `<div><dt>ฮีลเต็มกำลัง/วิ</dt><dd class="mono">${fmt(r.hpsCap)}${ro && ro.hpsCap ? ' ' + dl(r.hpsCap, ro.hpsCap) : ''}</dd></div>` : ''}
          <div><dt>FLEE · หลบเด็ดขาด</dt><dd class="mono">${fmt(d.flee)} · ${fmt(d.pdodge)}%</dd></div>
          <div><dt>DEF · MDEF</dt><dd class="mono">${fmt(d.def)}% · ${fmt(d.mdef)}%</dd></div>
          <div><dt>ฟื้น HP/วิ (ตอนสู้ครึ่งเดียว)</dt><dd class="mono">${fmt(d.hpRegen)}</dd></div>
          <div><dt>เป้า</dt><dd>${esc(r.target.name)} Lv ${esc(r.target.lv)}${r.target.n > 1 ? ' ×' + esc(r.target.n) : ''}</dd></div>
          ${r.faith ? `<div><dt>ดาวพิพากษา</dt><dd class="mono">${r.faith.perMin} ครั้ง/นาที</dd></div>` : ''}
        </dl>
        ${sv ? svDetail(sv) : ''}
        <div class="lb-conf"><small>ความมั่นใจ ดาเมจ</small>${confBadge(r.conf.dps)}<small>ฮีล</small>${confBadge(r.conf.hps)}</div>
        ${b.live ? liveCmp(b.live, d) : ''}
        ${r.warnings.length ? `<ul class="lb-warn">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        <p class="cap">แต้มสเตตัสเหลือ <b class="mono">${r.statLeft}</b> · แต้มสกิลเหลือ <b class="mono">${r.skill.left}</b></p>
      </aside>
      <div class="lb-main">
        <section class="lb-card" id="lb-ai" aria-labelledby="lb-ai-h"><h3 id="lb-ai-h">บิวด์แนะนำ</h3>${aiBox(b)}</section>
        <section class="lb-card" aria-labelledby="lb-next"><h3 id="lb-next">ทำอะไรต่อให้แรงขึ้น</h3><div id="lb-sug" class="lb-sug"><button type="button" class="lb-btn" id="lb-sugbtn">คำนวณคำแนะนำ</button><span class="cap">ลองทุกทาง (อัปสกิล ย้ายแต้ม อาวุธ เซ็ต รูน ออโต้ อาหาร) แล้วเรียงตาม % ที่ได้</span></div></section>
        <section class="lb-card" aria-labelledby="lb-own-h"><h3 id="lb-own-h">จัดชุดจากของที่มี</h3>${ownBox(b)}</section>
        <section class="lb-card"><h3>ที่มาของตัวเลข</h3>${srcTable(r)}</section>
        <section class="lb-card"><h3>ดาเมจและฮีลทีละวินาที (60 วิ)</h3>${graph(r)}</section>
        <section class="lb-card"><h3>ตัวเลขที่ควรเห็นในเกม</h3>${expectBox(b, r)}</section>
        <section class="lb-card"><h3>สถานะและปฏิกิริยาธาตุ</h3>${statusBox(b, r)}</section>
        <section class="lb-card"><h3>ตั้งค่าบิลด์</h3>${settings(b, r)}</section>
        ${ro ? `<section class="lb-card"><h3>เทียบ A/B</h3>${abTable(slots.A === b ? r : ro, slots.B === b ? r : ro)}</section>` : ''}
        <section class="lb-card"><h3>บันทึก · แชร์ · ดึงจากเกม</h3>${saveBox()}</section>
      </div>
    </div>`;
    wire(r);
    if (tab && box.querySelector(`[data-tab="${tab}"]`)) showTab(tab);
    if (foc) { const f = document.getElementById(foc); if (f && box.contains(f)) { try { f.focus({ preventScroll: true }); } catch (e) { /* */ } } }
    if (Math.abs(window.scrollY - scroll) > 2) window.scrollTo(0, scroll);
    clearTimeout(sugT); sugT = setTimeout(runSuggest, 500); // (คำแนะนำคิดหลังหยุดแก้ครึ่งวินาที: กดรัว ๆ ไม่คิดซ้ำทุกครั้ง)
    showStoreErr();
  }
  const dl = (a, c) => { if (!(c > 0) && !(a > 0)) return ''; const x = c > 0 ? a / c - 1 : 1; return Math.abs(x) < 0.0005 ? '<small class="lb-d">= อีกช่อง</small>' : `<small class="lb-d ${x > 0 ? 'up' : 'dn'}">${pct(x)} เทียบอีกช่อง</small>`; };
  function liveCmp(L, d) {
    const row = (n, g, m) => `<tr><td>${n}</td><td class="mono">${g}</td><td class="mono">${m}</td></tr>`;
    return `<details class="gd lb-live"><summary><b>เทียบกับค่าในเกม</b><span>จากรหัสที่วาง</span></summary><table class="gtab"><thead><tr><th></th><th>ในเกม</th><th>แล็บ</th></tr></thead><tbody>
      ${L.matk ? row('MATK', esc([].concat(L.matk).join('–')), d.matk.join('–')) : ''}${L.maxHp ? row('HP', esc(L.maxHp), d.maxHp) : ''}${L.healK ? row('พลังฮีล', esc(L.healK), d.healK.toFixed(2)) : ''}${L.int ? row('INT รวม', esc(L.int), d.S.int) : ''}</tbody></table>
      <p class="cap">ถ้าไม่ตรง ส่วนต่างมาจากบัฟ อาหาร หรือค่าที่แล็บยังไม่รู้ ใส่เพิ่มได้ใน "ตั้งค่าบิลด์ → บัฟ/อาหาร → อื่น ๆ"</p></details>`;
  }

  function srcTable(r) {
    const rows = r.rows.filter((x) => x.dps > 0.05 || x.hps > 0.05);
    if (!rows.length) return '<p class="cap">ยังไม่มีสกิลที่ทำดาเมจหรือฮีล ลองอัปสกิลหรือเปิดสกิลใน AUTO</p>';
    return `<div class="lb-src">${rows.map((x) => `<details class="lb-row"><summary><span class="lb-n">${esc(x.n)}${x.lv ? ' <small>Lv ' + x.lv + '</small>' : ''}</span>
      <span class="lb-v mono">${x.dps > 0.05 ? fmt(x.dps) + ' <small>(' + Math.round(x.pd * 100) + '%)</small>' : '–'}</span>
      <span class="lb-v mono">${x.hps > 0.05 ? fmt(x.hps) + ' <small>(' + Math.round(x.ph * 100) + '%)</small>' : '–'}</span>
      <span class="lb-bar"><i style="width:${Math.round(Math.max(x.pd, x.ph) * 100)}%"></i></span></summary>
      <div class="lb-chain">${x.casts ? `<p class="cap">ใช้ ${x.casts} ครั้งใน 60 วิ ${tagOf(x.conf)}${x.runes && x.runes.length ? ' · รูน: ' + esc(x.runes.join(', ')) : ''}</p>` : `<p class="cap">${tagOf(x.conf)}</p>`}
      ${x.steps && x.steps.length && x.dps > 0 ? `<ol>${x.steps.map(([l, v]) => `<li><span>${esc(l)}</span><b class="mono">${v === '' ? '' : fmt(+v)}</b></li>`).join('')}</ol>` : ''}
      ${x.hsteps ? `<ol class="h">${x.hsteps.map(([l, v]) => `<li><span>${esc(l)}</span><b class="mono">${v === '' ? '' : fmt(+v)}</b></li>`).join('')}</ol>` : ''}
      ${x.notes && x.notes.length ? `<ul>${x.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div></details>`).join('')}
      <div class="lb-head"><span></span><span>ดาเมจ/วิ</span><span>ฮีล/วิ</span><span></span></div></div>
      <p class="cap">ฮีล/วิ = เลือดที่เพื่อนได้คืนจริง (ส่วนที่ล้นหลอดไม่นับ จึงไม่เกินดาเมจที่ทีมโดน) · ฮีลเต็มกำลัง = ถ้าทุกคนเลือดพร่องตลอด ฮีลออกได้เท่าไร (ใช้เทียบบิลด์ฮีล) · AUTO เลือกสกิลตามลำดับในแถบ "สกิลและออโต้" (กติกาเลือกสกิลของ AUTO จริงยังไม่รู้ ใช้แบบง่าย)</p>`;
  }

  function settings(b, r) {
    const tabs = [['char', 'ตัวละคร'], ['gear', 'ของ'], ['skill', 'สกิลและออโต้'], ['rune', 'รูน'], ['card', 'การ์ด'], ['buff', 'บัฟ/อาหาร/ปาร์ตี้'], ['tgt', 'เป้า/ธาตุ'], ['fm', 'สูตร']];
    return `<div class="lb-tabs" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="false">${n}</button>`).join('')}</div>
      <div class="lb-pane" data-pane="char">${paneChar(b, r)}</div><div class="lb-pane" data-pane="gear" hidden>${paneGear(b, r)}</div>
      <div class="lb-pane" data-pane="skill" hidden>${paneSkill(b, r)}</div><div class="lb-pane" data-pane="rune" hidden>${paneRune(b, r)}</div>
      <div class="lb-pane" data-pane="card" hidden>${paneCard(b)}</div><div class="lb-pane" data-pane="buff" hidden>${paneBuff(b, r)}</div>
      <div class="lb-pane" data-pane="tgt" hidden>${paneTgt(b, r)}</div><div class="lb-pane" data-pane="fm" hidden>${paneFm(r)}</div>`;
  }
  function paneChar(b, r) {
    const d = r.derived, j = E.job(b.job);
    return `<div class="lb-f"><span class="lb-lab">อาชีพ</span><button type="button" class="lb-pkb" data-pk="job" aria-label="เลือกอาชีพ: ${esc(j.n)}">${jobImg(j, 32)}<span>${esc(j.n)} <small>ขั้น ${j.t}</small></span><i aria-hidden="true">▾</i></button>
      <label>Base Lv <input type="number" min="1" max="99" value="${esc(b.lv)}" data-k="lv" class="mono"></label>
      <label>Job Lv <input type="number" min="1" max="50" value="${esc(b.jlv)}" data-k="jlv" class="mono"></label>
      <button type="button" class="lb-btn" data-act="recst">ใช้สเตตัสแนะนำของคู่มือ</button></div>
      <div class="sm-stats lb-st">${E.ST.map((s) => `<div class="sm-r"><span class="sm-n"><b>${SN[s]}</b><small>รวม ${Math.round(d.S[s])}</small></span>
        <button type="button" data-st="${s}" data-dd="-10" aria-label="${SN[s]} ลด 10">−10</button><button type="button" data-st="${s}" data-dd="-1" aria-label="${SN[s]} ลด 1">−</button>
        <span class="sm-v mono ${d.S[s] > d.cap ? 'over' : ''}">${b.base[s]}</span>
        <button type="button" data-st="${s}" data-dd="1" aria-label="${SN[s]} เพิ่ม 1">+</button><button type="button" data-st="${s}" data-dd="10" aria-label="${SN[s]} เพิ่ม 10">+10</button>
        <small class="cap">ผลจริง ${Math.round(d.eff[s] * 10) / 10}</small></div>`).join('')}</div>
      <p class="cap">เพดานสเตตัส Lv ${b.lv} = ${Math.round(d.cap * 100) / 100} (รวมของและบัฟ) เกินแล้วได้ผล 40% · ${tagOf('v')} ค่าในหน้าสเตตัส (HP SP ATK MATK คริ ความเร็วตี) ตรงกับเกม 100% เมื่อเทียบบิลด์สุ่มทุกอาชีพกับตัวเกมเวอร์ชัน 4 ธ.ค.</p>`;
  }
  function itemOpts(sl, b) {
    const j = E.job(b.job), want = sl.startsWith('acc') ? 'acc' : sl, its = E.data().items;
    const list = Object.entries(its).filter(([, it]) => it.s === want && it.lv <= b.lv + 0 && (want !== 'weapon' || j.wt.includes(it.wt)))
      .sort((a, c) => c[1].lv - a[1].lv).slice(0, 220);
    const cur0 = b.eq[sl];
    return `<option value="">— ไม่ใส่ —</option>` + list.map(([id, it]) => `<option value="${id}" ${id === cur0 ? 'selected' : ''}>${esc(it.n)} · Lv ${it.lv}${it.dmg ? ' · ' + it.dmg.join('–') : ''}${it.set ? ' · เซ็ต' : ''}</option>`).join('')
      + (cur0 && !list.some(([id]) => id === cur0) && its[cur0] ? `<option value="${cur0}" selected>${esc(its[cur0].n)}</option>` : '');
  }
  function paneGear(b, r) {
    const D0 = E.data(), d = r.derived;
    const sets = Object.keys(d.gear.setN).map((s) => `${esc(D0.sets[s] ? D0.sets[s].tx : s)} (${d.gear.setN[s]} ชิ้น)`);
    const cell = (sl) => {
      const id = b.eq[sl], it = id && D0.items[id], rows = (b.rows || []).map((x, i) => [x, i]).filter(([x]) => x.s === sl), ref = sl === 'weapon' ? (b.ref && b.ref.weapon) || 0 : 0;
      return `<div class="lb-eqc" data-sl="${sl}"><button type="button" class="lb-eqb" data-pk="eq" data-sl="${sl}" aria-label="${SLN[sl]}: ${it ? esc(it.n) : 'ว่าง'} (แตะเพื่อเลือก)">${it ? SPR('items', it.ic, 40, '') : '<i class="spr none lb-empty" style="width:40px;height:40px" aria-hidden="true"></i>'}<span><small>${SLN[sl]}</small><b>${it ? esc(it.n) + (ref ? ' +' + ref : '') : 'ว่าง'}</b>${it ? `<small class="mono">Lv ${it.lv}${it.dmg ? ' · ' + it.dmg.join('–') : ''}</small>` : ''}</span></button>
        ${it ? `<div class="lb-eqr">${rows.map(([x, i]) => `<span class="lb-chip">${esc(rowName(x))} <b class="mono">+${esc(x.v)}</b> <button type="button" data-delrow="${i}" aria-label="ลบออฟ ${esc(rowName(x))}">✕</button></span>`).join('')}<button type="button" class="lb-add" data-pk="row" data-sl="${sl}" aria-label="เพิ่มออฟให้${SLN[sl]}">+ ออฟ</button></div>` : ''}</div>`;
    };
    return `<div class="lb-eqw" role="group" aria-label="หน้าต่างอุปกรณ์">${['hat', 'glasses', 'cape', 'weapon', 'top', 'shield', 'acc1', 'pants', 'acc2', 'robe'].map(cell).join('')}</div>
      <div class="lb-f"><label>ดาเมจอาวุธชิ้นนี้ (ต่ำ–สูง) <input type="number" data-wd="0" value="${esc(d.wdmg[0])}" class="mono"> – <input type="number" data-wd="1" value="${esc(d.wdmg[1])}" class="mono"></label>
      <label>ตีบวกอาวุธ +<input type="number" min="0" max="20" data-ref value="${esc((b.ref && b.ref.weapon) || 0)}" class="mono"></label></div>
      ${d.wpct ? `<p class="cap">คัมภีร์/อาวุธเวท: MATK +${Math.round(d.wpct * 10) / 10}% จากความแรงอาวุธเทียบอาวุธเริ่มต้น ${tagOf('v')}</p>` : ''}
      <p class="cap">เซ็ตที่ใส่: ${sets.length ? sets.join(' · ') : 'ไม่มี'}</p>
      <p class="cap">แตะช่องเพื่อเลือกของ · "+ ออฟ" ใส่ค่าออฟ (ใช้ค่ากลางของขั้นธรรมดา/ดี/เทพ จากตารางของเกม ${tagOf('c')})</p>`;
  }
  function paneSkill(b, r) {
    const j = E.job(b.job), list = E.autoList(b), all = j.sk.filter((id) => E.sk(id) && !['q', 'e'].includes(id));
    const sp = r.skill;
    return `<p class="cap">แต้มสกิล ${sp.used} / ${sp.total} (เหลือ ${sp.left}) · ช่อง AUTO ✓ = อยู่ใน AUTO · ลำดับ AUTO = ลำดับที่ AUTO เลือกกดก่อน</p>
      <div class="lb-auto">${list.map((id, i) => `<span class="lb-chip">${SKI(E.sk(id), 20)}${i + 1}. ${esc(E.sk(id).n)} <button type="button" data-up="${id}" aria-label="เลื่อน ${esc(E.sk(id).n)} ขึ้น" ${i ? '' : 'disabled'}>▲</button></span>`).join('')}</div>
      <div class="lb-sk">${all.map((id) => { const s = E.sk(id), lv = E.lvOf(b, id), act = s.k === 'active' || s.k === 'buff';
        return `<div class="lb-skr"><span class="lb-skn">${SKI(s, 28)}<span>${esc(s.n)} <small>${s.k === 'passive' ? 'ติดตัว' : s.k === 'buff' ? 'บัฟ' : 'กดใช้'}</small></span></span>
        <button type="button" data-sk="${id}" data-dd="-1" aria-label="ลด ${esc(s.n)}">−</button><b class="mono">${lv}/${s.max}</b><button type="button" data-sk="${id}" data-dd="1" aria-label="เพิ่ม ${esc(s.n)}">+</button>
        ${act && lv ? `<label class="lb-on"><input type="checkbox" data-auto="${id}" ${(b.off || []).includes(id) ? '' : 'checked'}> AUTO</label>` : '<span></span>'}</div>`; }).join('')}</div>`;
  }
  function paneRune(b, r) {
    const D0 = E.data(), list = E.autoList(b).filter((id) => E.sk(id).k !== 'buff');
    if (!list.length) return '<p class="cap">ยังไม่มีสกิลกดใช้ใน AUTO</p>';
    return list.map((id) => { const s = E.sk(id), cur0 = (b.runes && b.runes[id]) || [];
      return `<div class="lb-rn">${SKI(s, 28)}<b>${esc(s.n)}</b> ${cur0.map(([n, t], i) => { const R0 = D0.runes.find((x) => x.n === n), T0 = R0 && R0.tiers[Math.min(R0.tiers.length - 1, t)];
        return `<span class="lb-chip">${SPR('runes', T0 ? T0.i : null, 24, '')}${esc(n)} ${['I', 'II', 'III'][t] || ''} <button type="button" data-delrune="${id}|${i}" aria-label="ถอด ${esc(n)}">✕</button></span>`; }).join('')}
      ${cur0.length < 2 ? `<button type="button" class="lb-add" data-pk="rune" data-skid="${id}" aria-label="ใส่รูนให้ ${esc(s.n)}">+ ใส่รูน</button>` : ''}</div>`; }).join('')
      + `<p class="cap">แล็บนับเฉพาะผลรูนที่เป็นตัวเลข: ดาเมจ ±% · คูลดาวน์/ดีเลย์ · ร่ายซ้ำ · ลูกยิงเพิ่ม · รูนเลือดเสีย HP แทน SP (นับในยืนรับได้กี่วิ) ${tagOf('e')}</p>`;
  }
  function paneCard(b) {
    const D0 = E.data();
    if (!IMG && !imgLoading) loadCards();
    return `<p class="cap">ช่องการ์ดติดตัว P1–P3 (ค่าเดียวกันหลายใบนับใบที่แรงสุดใบเดียว)</p><div class="lb-cds">${[0, 1, 2].map((i) => { const c = b.cards[i] && D0.cards.find((x) => x.id === b.cards[i]);
      return `<div class="lb-cdc"><button type="button" class="lb-eqb" data-pk="card" data-ci="${i}" aria-label="การ์ดช่อง P${i + 1}: ${c ? esc(c.n) : 'ว่าง'}">${cardImg(c && c.id, 44)}<span><small>P${i + 1}</small><b>${c ? esc(c.n) : 'ว่าง'}</b>${c ? `<small>${esc(c.p)}</small>` : ''}</span></button>${c ? `<button type="button" class="lb-x" data-card="${i}" aria-label="ถอดการ์ด P${i + 1}">✕</button>` : ''}</div>`; }).join('')}</div>
      <p class="cap">นับเฉพาะพาสซีฟที่เป็นตัวเลข (ร่ายเร็ว คูลดาวน์ ATK/MATK % ฮีล คริ ดาเมจธาตุ) ${tagOf('e')}</p>`;
  }
  function paneBuff(b, r) {
    const ex = b.extra || {}, p = b.party || {}, D0 = E.data();
    const num = (k, n, v, extra) => `<label>${n} <input type="number" step="any" data-x="${k}" value="${esc(v ?? '')}" class="mono" ${extra || ''}></label>`;
    const dish = (dr) => { const id = (b.food || []).find((x) => { const f = (D0.dishes || []).find((y) => y.id === x); return f && !!f.dr === !!dr; }), f = id && D0.dishes.find((y) => y.id === id);
      return `<div class="lb-cdc"><button type="button" class="lb-eqb" data-pk="food" data-dr="${dr ? 1 : 0}" aria-label="${dr ? 'เครื่องดื่ม' : 'อาหาร'}: ${f ? esc(f.n) : 'ไม่กิน'}">${SPR('mats', f ? f.ic : null, 36, '')}<span><small>${dr ? 'เครื่องดื่ม' : 'อาหาร'}</small><b>${f ? esc(f.n) : 'ไม่กิน'}</b>${f ? `<small>${esc(f.tag)}</small>` : ''}</span></button>${f ? `<button type="button" class="lb-x" data-unfood="${esc(f.id)}" aria-label="เลิกกิน ${esc(f.n)}">✕</button>` : ''}</div>`; };
    return `<h4>อาหารและเครื่องดื่ม (กินได้อย่างละ 1)</h4><div class="lb-cds">${dish(0)}${dish(1)}</div>
      <p class="cap">ผลอาหารจากตารางเกม (cooking.js) ${tagOf('c')} · ความเร็วเดินไม่นับในดาเมจ</p>
      <h4>บัฟจากเพื่อนในปาร์ตี้ (ใส่เลเวลสกิลของเพื่อน)</h4><div class="lb-f">${PARTY_BUFFS.filter((id) => E.sk(id)).map((id) => `<label class="lb-pbl">${SKI(E.sk(id), 22)}${esc(E.sk(id).n)} <input type="number" min="0" max="${E.sk(id).max}" data-pb="${id}" value="${(b.pbuf && b.pbuf[id]) || 0}" class="mono"></label>`).join('')}</div>
      <p class="cap">พรศักดิ์สิทธิ์กับพรทั่วทัพไม่บวกกัน (ใช้พรทั่วทัพ) · บัฟให้ MATK % ตามแพตช์ 4 ธ.ค. ${tagOf('c')} <label><input type="checkbox" data-rule="prMatk" ${b.rules && b.rules.prMatk ? 'checked' : ''}> ใช้กติกาแพตช์ 4 ธ.ค.</label></p>
      <div class="lb-f"><label><input type="checkbox" data-flag="mir" ${b.mir ? 'checked' : ''}> อวยพรปาฏิหาริย์ ATK/MATK ×1.15 (ช่วง 20 วิ)</label>
      ${D0.c3[b.job] ? `<label><input type="checkbox" data-flag="awake" ${b.awake ? 'checked' : ''}> อยู่ในร่างตื่น (ขั้น 3)</label>` : ''}</div>
      <h4>ยา / อื่น ๆ (ใส่ค่าจากคำอธิบายในเกมเอง)</h4>
      <div class="lb-f">${num('matk', 'MATK %', ex.matk)}${num('atk', 'ATK %', ex.atk)}${num('heal', 'ฮีล %', ex.heal)}${num('int', 'INT', ex.int)}${num('dex', 'DEX', ex.dex)}${num('vit', 'VIT', ex.vit)}${num('str', 'STR', ex.str)}${num('acd', 'ดีเลย์หลังร่าย −%', ex.acd)}${num('cdr', 'คูลดาวน์ −%', ex.cdr)}</div>
      <h4>ปาร์ตี้ (สำหรับฮีล)</h4>
      <div class="lb-f"><label>คนในปาร์ตี้ (รวมเรา) <input type="number" min="1" max="5" data-pt="n" value="${esc(p.n || 1)}" class="mono"></label>
      <label>คนที่โดนตีอยู่ <input type="number" min="0" max="5" data-pt="hurt" value="${esc(p.hurt == null ? 1 : p.hurt)}" class="mono"></label>
      <label>HP เพื่อน <input type="number" min="0" data-pt="hpF" value="${esc(p.hpF || '')}" placeholder="${E.friendHp(b.lv)}" class="mono"></label>
      <label>เพื่อนเสียเลือด/วิ <input type="number" min="0" data-pt="dmgIn" value="${esc(p.dmgIn ?? '')}" placeholder="${r.sim.inc}" class="mono"></label>
      <label>ฮีลเมื่อเลือดต่ำกว่า % <input type="number" min="10" max="100" data-pt="thr" value="${esc(p.thr || 90)}" class="mono"></label>
      <label>โหมด AUTO <select data-pt="mode"><option value="">อัตโนมัติ</option><option value="heal" ${p.mode === 'heal' ? 'selected' : ''}>ซัพ (ฮีลก่อน ไม่ตี)</option><option value="dmg" ${p.mode === 'dmg' ? 'selected' : ''}>ตีมอน</option></select></label></div>
      <p class="cap">เพื่อนเสียเลือด/วิ ว่างไว้ = ประมาณจากพลังโจมตีของมอนที่เลือก ${tagOf('e')} · หุ่นทดสอบไม่ตีกลับ ถ้าอยากดูฮีลจริงให้ใส่ค่านี้หรือเลือกมอน</p>`;
  }
  function paneTgt(b, r) {
    const t = b.tgt || {}, tg = r.target, D0 = E.data(), mo = t.mode === 'mon' && E.mons().find((m) => m.key === t.key);
    return `<div class="lb-f"><span class="lb-lab">เป้า</span><button type="button" class="lb-pkb" data-pk="mon" aria-label="เลือกเป้า: ${esc(tg.name)}">${mo ? SPR('mons', mo.ic, 36, '') : '<i class="spr none" style="width:36px;height:36px" aria-hidden="true"></i>'}<span>${esc(tg.name)} <small>Lv ${tg.lv}</small></span><i aria-hidden="true">▾</i></button>
      <label>จำนวนมอน <select data-tg="n"><option value="1" ${tg.n === 1 ? 'selected' : ''}>ตัวเดียว</option><option value="5" ${tg.n === 5 ? 'selected' : ''}>ฝูง 5 ตัว</option></select></label></div>
      <p class="cap">มอน Lv ${tg.lv} · ธาตุ ${esc(D0.elTh[tg.el] || tg.el)} · DEF ${tg.def}% · MDEF ${tg.mdef}% · หลบ ${tg.flee} · ตีด้วยธาตุ${esc(D0.elTh[tg.atkEl] || tg.atkEl)} · HIT ${tg.hit} · ATK ${tg.atkR.join('–')}${tg.mg ? ' · ตีเวท' : ''}${tg.ar ? ' · เกราะ ' + tg.ar : ''} · HP ~${fmt(tg.hp)} ${tagOf('c')}</p>
      <h4>เคลือบอาวุธ (ลองทุกธาตุ)</h4>
      <div class="lb-f"><label>ธาตุที่เคลือบ <select data-coat><option value="">ไม่เคลือบ (${esc(D0.elTh[r.derived.atkEl] || r.derived.atkEl)})</option>${D0.el.map((el) => `<option value="${el}" ${b.coat === el ? 'selected' : ''}>${esc(D0.elTh[el] || el)}</option>`).join('')}</select></label>
        <button type="button" class="lb-btn" data-act="elrank">เรียงทุกธาตุกับเป้านี้</button></div>
      <div id="lb-elr"></div>
      <p class="cap">น้ำมันเคลือบธาตุเปลี่ยนธาตุของทุกการโจมตีขณะมีผล (ถ้าสกิลบัฟเคลือบธาตุเปิดอยู่ด้วย ตัวไหนชนะกันเป็นของเซิร์ฟเวอร์ ${tagOf('e')}) · ดรอปและแมพดูได้ที่แท็บ <a href="#maps">ฟาร์มที่ไหน</a> และ <a href="#where">หาของ</a></p>`;
  }
  function abTable(a, c) {
    const da = a.derived, dc = c.derived;
    const row = (n, x, y, f) => { const dx = x > 0 ? y / x - 1 : 0; return `<tr><td>${n}</td><td class="mono">${f(x)}</td><td class="mono">${f(y)}</td><td class="mono ${dx > 0.0005 ? 'up' : dx < -0.0005 ? 'dn' : ''}">${Math.abs(dx) < 0.0005 ? '=' : pct(dx)}</td></tr>`; };
    return `<table class="gtab lb-abt"><thead><tr><th></th><th>A</th><th>B</th><th>B เทียบ A</th></tr></thead><tbody>
      ${row('ดาเมจ/วิ', a.dps, c.dps, fmt)}${row('ฮีล/วิ', a.hps, c.hps, fmt)}${row('ฮีลเต็มกำลัง/วิ', a.hpsCap, c.hpsCap, fmt)}${row('HP', da.maxHp, dc.maxHp, fmt)}${row('MATK เฉลี่ย', da.matkAvg, dc.matkAvg, fmt)}${row('ATK ตัว', da.batk, dc.batk, fmt)}${row('พลังฮีล', da.healK, dc.healK, (x) => x.toFixed(2))}</tbody></table>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="copyab">คัดลอกช่องนี้ไปอีกช่อง</button></div>`;
  }
  function saveBox() {
    const st = store.get(), pre = st.pre || [];
    return `<div class="lb-f">${[0, 1, 2, 3, 4].map((i) => `<span class="lb-pre"><button type="button" class="lb-btn" data-load="${i}" ${pre[i] ? '' : 'disabled'}>${pre[i] ? esc(pre[i].name) : 'ช่อง ' + (i + 1) + ' ว่าง'}</button><button type="button" data-save="${i}" aria-label="บันทึกลงช่อง ${i + 1}">บันทึก</button></span>`).join('')}</div>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="share">คัดลอกลิงก์แชร์</button><span class="cap" id="lb-shmsg">บิลด์ถูกเก็บไว้ในลิงก์เอง ไม่ได้ส่งไปไหน</span></div>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="pull">ดึงจากเกม</button><span class="cap">เอาตัวละครจริงของคุณเข้ามาเทียบ</span></div>
      <p class="cap">บิลด์ที่บันทึกเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ไม่มีการส่งไปที่ไหน</p>${pullDialog()}`;
  }
  function pullDialog() {
    return `<dialog class="lb-dlg" id="lb-pull" aria-labelledby="lb-pull-h">
      <h3 id="lb-pull-h">ดึงบิลด์จากเกม</h3>
      <ol class="lb-steps">
        <li>ลากปุ่ม <a class="lb-bm" draggable="true" href="javascript:${encodeURIComponent(E.GAME_LINE)}">ส่งบิลด์เข้าห้องแล็บ</a> ไปวางบนแถบบุ๊กมาร์กของเบราว์เซอร์ (ถ้าไม่เห็นแถบ กด Ctrl+Shift+B)</li>
        <li>เปิดเกม Night Camp แล้วเข้าตัวละครของคุณ</li>
        <li>กดบุ๊กมาร์ก "ส่งบิลด์เข้าห้องแล็บ" หนึ่งครั้ง เกมจะคัดลอกรหัสที่ขึ้นต้นด้วย NCLAB2: ให้คุณ</li>
        <li>กลับมาหน้านี้ วางรหัสในช่องด้านล่าง แล้วกด "ใช้รหัสนี้"</li>
      </ol>
      <textarea class="mono lb-code" rows="2" id="lb-paste" placeholder="วางรหัสที่นี่ (NCLAB2:...)" aria-label="วางรหัส"></textarea>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="paste">ใช้รหัสนี้</button><span class="cap" id="lb-pmsg" role="status"></span></div>
      <details class="gd"><summary><b>ลากบุ๊กมาร์กไม่ได้?</b><span>เช่นบนมือถือ หรือเบราว์เซอร์ที่ซ่อนแถบบุ๊กมาร์ก</span></summary>
        <p>คัดลอกบรรทัดนี้ เปิดหน้าเกม กด F12 ไปที่แท็บ Console วางแล้วกด Enter ผลเหมือนกดบุ๊กมาร์ก</p>
        <textarea readonly class="mono lb-code" rows="3" aria-label="บรรทัดดึงบิลด์">${esc(E.GAME_LINE)}</textarea>
        <div class="lb-f"><button type="button" class="lb-btn" data-act="copyline">คัดลอกบรรทัด</button><span class="cap" id="lb-cmsg" role="status"></span></div></details>
      <p class="cap">ปุ่มนี้ทำงานเฉพาะตอนคุณกดเอง อ่านข้อมูลตัวละครจากหน้าเกมในเครื่องของคุณ แล้วคัดลอกเป็นรหัส ไม่ส่งข้อมูลไปที่ไหน และไม่ต้องใส่รหัสผ่าน</p>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="pullclose">ปิด</button></div>
    </dialog>`;
  }
  function wirePull(root0) {
    const dlg = root0.querySelector('#lb-pull'); if (!dlg) return;
    root0.querySelectorAll('[data-act="pull"]').forEach((x) => x.onclick = () => { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); });
    root0.querySelectorAll('[data-act="pullclose"]').forEach((x) => x.onclick = () => { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); });
    root0.querySelectorAll('[data-act="paste"]').forEach((x) => x.onclick = () => {
      const t = root0.querySelector('#lb-paste').value, m = root0.querySelector('#lb-pmsg');
      try { const nb = E.fromGame(t); if (dlg.close) dlg.close(); if (!slots.B || !slots.A) { slots.A = nb; slots.B = JSON.parse(JSON.stringify(nb)); cur = 'A'; save(); draw(); } else setSlot(cur, nb); } catch (e) { m.textContent = 'ใช้ไม่ได้: ' + e.message; }
    });
    root0.querySelectorAll('[data-act="copyline"]').forEach((x) => x.onclick = () => { const m = root0.querySelector('#lb-cmsg'); if (navigator.clipboard) navigator.clipboard.writeText(E.GAME_LINE).then(() => { m.textContent = 'คัดลอกแล้ว'; }, () => { m.textContent = 'คัดลอกไม่ได้ ลองเลือกข้อความแล้วกด Ctrl+C'; }); else m.textContent = 'ลองเลือกข้อความแล้วกด Ctrl+C'; });
    const bm = root0.querySelector('.lb-bm'); if (bm) bm.onclick = (e) => { e.preventDefault(); const m = root0.querySelector('#lb-pmsg'); if (m) m.textContent = 'ปุ่มนี้ต้องลากไปไว้บนแถบบุ๊กมาร์ก แล้วกดตอนเปิดหน้าเกม'; };
  }

  // ---------------- round 2 (spec 011): pictures, pickers, survive, graph, numbers to expect, statuses, formulas, search, undo ----------------
  const secTxt = (s) => (s === Infinity || s >= 3600 ? 'ไม่ตาย' : s >= 100 ? Math.round(s) + ' วิ' : (Math.round(s * 10) / 10) + ' วิ');
  const dlS = (a, c) => { if (a === c || (a >= 3600 && c >= 3600)) return '<small class="lb-d">= อีกช่อง</small>'; if (!(c > 0) || c === Infinity || a === Infinity) return `<small class="lb-d ${a > c ? 'up' : 'dn'}">${a > c ? 'นานกว่า' : 'สั้นกว่า'}อีกช่อง</small>`; const x = a / c - 1; return `<small class="lb-d ${x > 0 ? 'up' : 'dn'}">${pct(x)} เทียบอีกช่อง</small>`; };
  function svDetail(sv) {
    const h = sv.hit, row = (n, v) => `<li><span>${n}</span><b class="mono">${v}</b></li>`;
    return `<details class="gd lb-svd"><summary><b>ยืนรับได้กี่วิ คิดยังไง</b><span>${tagOf('e')}</span></summary><ol class="lb-chain0">
      ${row('มอน ' + sv.n + ' ตัว ' + esc(sv.tg.name) + ' Lv ' + sv.tg.lv + (h.magic ? ' (ตีเวท)' : ''), 'HIT ' + sv.tg.hit + ' · ATK ' + sv.tg.atkR.join('–'))}
      ${row('โอกาสโดน (หลบเด็ดขาด ' + Math.round(h.pd * 100) + '% แล้ว 80 + HIT − FLEE)', Math.round(h.pLand * 100) + '%')}
      ${row('ดาเมจต่อทีที่โดน (ธาตุ × DEF % − DEF ย่อย, กันธาตุ/ระยะ/ลดดาเมจ)', fmt(sv.perLanded))}
      ${row('ตีถี่ ตัวละ 1 ครั้งทุก ' + sv.gap + ' วิ · โดนแล้วอมตะ 0.55 วิ พลาด 0.3 วิ', fmt(sv.landed) + ' ครั้ง/วิ')}
      ${row('เลือดที่หายต่อวิ', fmt(sv.inDps))}
      ${sv.blood ? row('รูนเลือด (ใช้ HP แทน SP)', '+' + fmt(sv.blood)) : ''}
      ${row('ฟื้นเองตอนสู้ (ครึ่งเดียว)', '−' + fmt(sv.regen))}
      ${sv.leech ? row('ดูดเลือดจากตีธรรมดา', '−' + fmt(sv.leech)) : ''}
      ${sv.selfHeal ? row('ฮีลตัวเอง', '−' + fmt(sv.selfHeal)) : ''}
      ${row('HP ' + fmt(sv.maxHp) + ' ÷ เลือดที่หายสุทธิ ' + fmt(Math.max(0, sv.net)) + '/วิ', secTxt(sv.secs))}</ol>
      <p class="cap">ไม่ฆ่ามอนเลย ไม่กินยา · สูตรโดนตีจากโค้ดเกม (เทียบค่าเฉลี่ยกับเกมแล้ว) แต่จังหวะตีของมอนแต่ละแบบเป็นของเซิร์ฟเวอร์ จึงเป็นค่าประมาณ</p></details>`;
  }
  const SPR = (k, i, s, t) => { const D0 = E.data(), m = D0 && D0.sheets && D0.sheets[k]; if (i == null || !m) return `<i class="spr none" style="width:${s}px;height:${s}px" aria-hidden="true"></i>`;
    return `<i class="spr" ${t ? `role="img" aria-label="${esc(t)}"` : 'aria-hidden="true"'} style="width:${s}px;height:${s}px;background:url(${m.f}) -${(i % m.c) * s}px -${Math.floor(i / m.c) * s}px/${m.c * s}px ${m.r * s}px no-repeat"></i>`; };
  const SKI = (s, z) => (s && s.ic ? `<img class="lb-ski" src="jimg/${esc(s.ic)}.webp" alt="" width="${z}" height="${z}" loading="lazy" onerror="this.style.visibility='hidden'">` : `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`);
  const jobImg = (j, z) => (j && j.head ? `<img class="lb-ski" src="jimg/${esc(j.head)}.webp" alt="" width="${z}" height="${z}" loading="lazy">` : `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`);
  let IMG = null, imgLoading = 0;
  const cardImg = (id, z) => (id && IMG && IMG[id] ? `<img class="lb-cimg" src="${IMG[id]}" alt="" width="${z}" height="${z}">` : `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`);
  function loadCards(then) {
    if (IMG) { if (then) then(); return; } if (imgLoading) { if (then) cardWait.push(then); return; }
    imgLoading = 1; if (then) cardWait.push(then);
    fetch('card-images.json').then((r) => r.json()).then((m) => { IMG = m; const w = cardWait.splice(0); w.forEach((f) => f()); if (tab === 'card' && box && !PK) draw(); }).catch(() => { imgLoading = 0; });
  }
  const cardWait = [];
  const rowName = (x) => { const O = E.data().opts[x.k] || {}; const sub = x.sub ? (SN[x.sub] || (E.data().elTh[x.sub]) || (E.sk(x.sub) && E.sk(x.sub).n) || x.sub) : ''; return (O.th || x.k) + (sub ? ' ' + sub : ''); };

  // 60 s: damage bars and heal line, a second each
  function graph(r) {
    const D1 = r.sim.secD || [], H1 = r.sim.secH || [], W = 600, Hh = 150, n = 60, bw = W / n;
    const mD = Math.max(1, ...D1), mH = Math.max(1, ...H1), hasH = H1.some((x) => x > 0), hasD = D1.some((x) => x > 0);
    if (!hasD && !hasH) return '<p class="cap">ยังไม่มีดาเมจหรือฮีลใน 60 วิ</p>';
    const bars = hasD ? D1.map((v, i) => `<rect x="${(i * bw + 1).toFixed(1)}" y="${(Hh - v / mD * (Hh - 8)).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${(v / mD * (Hh - 8)).toFixed(1)}" class="gd-d"><title>วินาทีที่ ${i + 1}: ดาเมจ ${fmt(v)}${hasH ? ' · ฮีล ' + fmt(H1[i] || 0) : ''}</title></rect>`).join('') : '';
    const line = hasH ? `<polyline class="gd-h" fill="none" points="${H1.map((v, i) => `${(i * bw + bw / 2).toFixed(1)},${(Hh - v / mH * (Hh - 8)).toFixed(1)}`).join(' ')}"/>` : '';
    const ticks = [0, 10, 20, 30, 40, 50, 60].map((t) => `<text x="${Math.min(W - 10, t * bw)}" y="${Hh + 14}" class="gd-t">${t}</text>`).join('');
    const avgD = D1.reduce((a, c) => a + c, 0) / n, avgH = H1.reduce((a, c) => a + c, 0) / n;
    return `<svg class="lb-gr" viewBox="0 0 ${W} ${Hh + 18}" role="img" aria-label="กราฟ 60 วินาที: ดาเมจสูงสุด ${fmt(mD)} ต่อวิ เฉลี่ย ${fmt(avgD)}${hasH ? ' · ฮีลสูงสุด ' + fmt(mH) + ' ต่อวิ เฉลี่ย ' + fmt(avgH) : ''}">${bars}${line}${ticks}</svg>
      <p class="lb-leg">${hasD ? `<span><i class="lg-d"></i>ดาเมจ/วิ (สูงสุด ${fmt(mD)} · เฉลี่ย ${fmt(avgD)})</span>` : ''}${hasH ? `<span><i class="lg-h"></i>ฮีลที่ได้จริง/วิ (สูงสุด ${fmt(mH)} · เฉลี่ย ${fmt(avgH)})</span>` : ''}<span>แกนนอน = วินาที</span></p>
      <p class="cap">จำลองตาม AUTO 60 วิ: ร่ายจบแล้วดาเมจลงวินาทีนั้น ฮีลแบบหลายจังหวะลงทีละจังหวะ ${tagOf('e')}</p>`;
  }
  // numbers to expect on screen: each skill's normal / critical range and mean on the chosen monster; heal per target
  function expectBox(b, r) {
    let ex; try { ex = E.expectOf(b, r.target); } catch (e) { return '<p class="cap">คำนวณไม่สำเร็จ</p>'; }
    if (!ex.rows.length) return '<p class="cap">ยังไม่มีสกิลที่ทำดาเมจหรือฮีล</p>';
    const rg = (a, c) => (Math.round(a) === Math.round(c) ? fmt(a) : fmt(a) + '–' + fmt(c));
    return `<div class="lb-tw"><table class="gtab lb-ex"><thead><tr><th>สกิล</th><th>ปกติ</th><th>คริ</th><th>เฉลี่ยต่อฮิต</th><th>ฮีลต่อคน</th></tr></thead><tbody>
      ${ex.rows.map((x) => `<tr><td><span class="lb-skn">${x.id === 'basic' ? '' : SKI(E.sk(x.id), 22)}<span>${esc(x.n)}${x.lv ? ' <small>Lv ' + x.lv + '</small>' : ''}${x.dmg && x.dmg.hits > 1 ? ' <small>×' + x.dmg.hits + ' ฮิต</small>' : ''}</span></span></td>
        <td class="mono">${x.dmg ? rg(x.dmg.lo, x.dmg.hi) : '–'}</td><td class="mono">${x.dmg && x.dmg.pc > 0 ? rg(x.dmg.clo, x.dmg.chi) + ' <small>(' + Math.round(x.dmg.pc * 100) + '%)</small>' : '–'}</td>
        <td class="mono">${x.dmg ? fmt(x.dmg.mean) + (x.dmg.ph < 1 ? ' <small>โดน ' + Math.round(x.dmg.ph * 100) + '%</small>' : '') : '–'}</td><td class="mono">${x.heal ? rg(x.heal.lo, x.heal.hi) : '–'}</td></tr>`).join('')}</tbody></table></div>
      <p class="cap">เป้า: ${esc(ex.target.name)} Lv ${ex.target.lv} · ช่วงตัวเลข = ค่าที่เด้งบนหัวมอนต่อ 1 ฮิต ${tagOf('c')} · เฉลี่ยต่อฮิต (รวมโอกาสคริ/หลบ) เทียบค่าเฉลี่ยของเกมแล้วสำหรับสกิลตีเป้าเดียว ${tagOf('v')}</p>`;
  }
  // statuses and reactions over 60 s (statuses.js)
  function statusBox(b, r) {
    let st; try { st = E.statusSim(b, r, { runs: 8 }); } catch (e) { st = null; }
    if (!st) return '<p class="cap">คำนวณไม่สำเร็จ</p>';
    if (!st.rows.length && !st.rx.length) return `<p class="cap">ใน 60 วิ ไม่ติดสถานะอะไร (การโจมตีไม่มีธาตุ หรือเป้าเป็นธาตุที่ไม่ติดสถานะ)</p>`;
    const ex = st.base > 0 ? st.extra / st.base : 0;
    return `<div class="lb-tw"><table class="gtab"><thead><tr><th>สถานะ</th><th>ติดครั้ง/นาที</th><th>ติดอยู่</th><th>ดาเมจ/วิ</th></tr></thead><tbody>
      ${st.rows.map((x) => `<tr><td>${esc(x.th)}</td><td class="mono">${fmt(x.perMin)}</td><td class="mono">${Math.round(x.up * 100)}%</td><td class="mono">${x.dps > 0 ? fmt(x.dps) : '–'}</td></tr>`).join('')}
      ${st.vulnDps > 0 ? `<tr><td>คำสาป/ชำระ (โดนแรงขึ้น)</td><td></td><td></td><td class="mono">${fmt(st.vulnDps)}</td></tr>` : ''}${st.crackDps > 0 ? `<tr><td>ร้าว (DEF เหลือ 60%)</td><td></td><td></td><td class="mono">${fmt(st.crackDps)}</td></tr>` : ''}</tbody></table></div>
      ${st.rx.length ? `<div class="lb-tw"><table class="gtab"><thead><tr><th>ปฏิกิริยาธาตุ</th><th>ครั้ง/นาที</th><th>ดาเมจ/วิ</th></tr></thead><tbody>${st.rx.map((x) => `<tr><td>${esc(x.th)}</td><td class="mono">${fmt(x.perMin)}</td><td class="mono">${x.dps > 0 ? fmt(x.dps) : '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="cap">รวมแล้วเพิ่มดาเมจ/วิ ประมาณ <b class="mono">${fmt(st.extra)}</b> (${pct(ex)} จากตัวเลขด้านบน ซึ่งยังไม่รวมส่วนนี้)${st.heal > 0 ? ' · ชำระล้างฮีลคืน ' + fmt(st.heal) + '/วิ' : ''}</p>
      <p class="cap">จำลองทีละฮิต 60 วิ ${st.runs} รอบ (สุ่มโอกาสติดตามเกม: ตีธรรมดาได้ครึ่งเดียว · เผาทุก 0.5 วิ ส่วน ${E.data().status.burn.all} ของพลังโจมตีต่อชั้น · ปฏิกิริยาห่างกันอย่างน้อย 0.4 วิต่อมอน) กติกา ${tagOf('c')} จังหวะจริง ${tagOf('e')}</p>`;
  }
  // formulas you can change (kept in this browser)
  function paneFm(r) {
    const L = E.formulaList(), ov = E.overrides();
    return `<p class="cap">แก้ค่าคงที่ของสูตรได้เอง ใช้ทดลองว่า "ถ้าเกมเปลี่ยนค่านี้ บิลด์จะเปลี่ยนแค่ไหน" ค่าที่แก้เก็บในเบราว์เซอร์นี้ ตัวเลขทุกส่วนจะขึ้นป้าย "ใช้สูตรที่แก้เอง"</p>
      <div class="lb-fm">${L.map((x) => `<label class="${ov[x.key] != null ? 'chg' : ''}"><span>${esc(x.th)} <small class="mono">เดิม ${x.def}</small></span><input type="number" step="any" data-fm="${esc(x.key)}" value="${esc(x.v)}" class="mono"></label>`).join('')}</div>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="fmreset" ${Object.keys(ov).length ? '' : 'disabled'}>คืนค่าเดิม</button><span class="cap">แก้อยู่ ${Object.keys(ov).length} ค่า</span></div>`;
  }

  // ---------------- บิวด์แนะนำ: the search runs in a Web Worker (made from LabEngine's own text), the page a slice at a time if it cannot ----------------
  const AIGOAL = { dmg: 'แรงสุด', bal: 'สมดุล (ดาเมจ 1% แลกความอึด 2%)', tank: 'อึดสุด', heal: 'ฮีลแรงสุด' };
  let aiOpt = { goal: 'dmg', pool: 'mon', runeTier: 0, cardLv: 99, rowsN: 0, rowTier: 0, lock: 0 }, ai = { run: 0, res: null, job: null, msg: '', frac: 0, err: '' };
  let WK = null, wkData = false, wkId = 0, wkUrl = null; const JOBS = new Map(); // (id → { onP, onDone, onErr, local, slice })
  const isHealer = (b) => E.job(b.job).sk.some((id) => E.parts.HEALS()[id]);
  function aiBox(b) {
    const goals = Object.keys(AIGOAL).filter((k) => k !== 'heal' || isHealer(b));
    if (!goals.includes(aiOpt.goal)) aiOpt.goal = 'dmg';
    const sel = (k, opts) => `<select data-ai="${k}">${opts.map(([v, n]) => `<option value="${v}" ${String(aiOpt[k]) === String(v) ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    const res = ai.res && ai.job === b.job ? ai.res : null;
    return `<div class="lb-f"><label>เป้าหมาย ${sel('goal', goals.map((k) => [k, AIGOAL[k]]))}</label>
      <label>ของจาก ${sel('pool', [['mon', 'ดรอปมอน'], ['boss', 'ดรอปมอน + บอส'], ['all', 'ทุกอย่าง (รวมคราฟต์)']])}</label>
      <label>รูนขั้น ${sel('runeTier', [[0, 'I'], [1, 'II'], [2, 'III']])}</label>
      <label>การ์ดเลเวลไม่เกิน <input type="number" min="1" max="99" data-ai="cardLv" value="${esc(aiOpt.cardLv)}" class="mono"></label>
      <label>ออฟต่อชิ้น ${sel('rowsN', [[0, 'ไม่ใส่'], [1, '1 แถว'], [2, '2 แถว'], [3, '3 แถว']])}</label>
      <label>ขั้นออฟ ${sel('rowTier', [[0, 'ธรรมดา'], [1, 'ดี'], [2, 'เทพ']])}</label>
      <label><input type="checkbox" data-ai="lock" ${aiOpt.lock ? 'checked' : ''}> ล็อกของที่ใส่อยู่</label></div>
      <div class="lb-f">${ai.run ? `<button type="button" class="lb-btn" data-act="aistop">หยุด</button>` : `<button type="button" class="lb-btn" data-act="aigo" ${own.run ? 'disabled title="รอจัดชุดเสร็จก่อน"' : ''}>ค้นบิวด์</button>`}
        <progress id="lb-aip" max="1" value="${ai.frac || 0}" ${ai.run ? '' : 'hidden'} aria-label="ความคืบหน้า"></progress><span class="cap" id="lb-aim" role="status">${esc(ai.run ? 'กำลังค้น: ' + ai.msg : ai.err || 'ลองอาวุธ ชุด เซ็ต สเตตัส สกิล ลำดับ AUTO อาหาร รูน การ์ด และออฟ แล้วเรียงตามเป้าหมาย')}</span></div>
      ${res ? aiTable(res, b) : ''}
      <p class="cap">ฟาร์ม = ดาเมจ/วิ กับมอนที่เลือก 5 ตัว · บอส = ตัวเดียว รวมดาเมจใส่บอส % · ยืนรับ = มอน 5 ตัวเลเวลเท่าเรา ${tagOf('e')} · ค้นในเครื่องนี้เท่านั้น</p>`;
  }
  function aiTable(res, b) {
    const D0 = E.data();
    return `<div class="lb-air-h" aria-hidden="true"><span>#</span><span>ฟาร์ม</span><span>บอส</span><span>ยืนรับ</span><span>ฮีล</span></div>${res.slice(0, 6).map((x, i) => {
      const nb = x.b, j = E.job(nb.job), list = E.autoList(nb);
      return `<details class="lb-air"><summary><span class="mono">${i + 1}</span><span class="mono">${fmt(x.nums.farm)}</span><span class="mono">${fmt(x.nums.boss)}</span><span class="mono">${secTxt(x.nums.secs)}</span><span class="mono">${x.nums.hps > 0 ? fmt(x.nums.hps) : '–'}</span></summary>
        <div class="lb-aid">
          <div class="lb-f"><button type="button" class="lb-btn" data-aiput="${i}|A">ใส่ช่อง A</button><button type="button" class="lb-btn" data-aiput="${i}|B">ใส่ช่อง B</button></div>
          <h4>สเตตัส</h4><p class="mono">${E.ST.map((s) => SN[s] + ' ' + nb.base[s]).join(' · ')}</p>
          <h4>สกิลและลำดับ AUTO</h4><p>${j.sk.filter((id) => E.sk(id) && E.lvOf(nb, id) > 0 && !['q', 'e'].includes(id)).map((id) => `<span class="lb-chip">${SKI(E.sk(id), 20)}${esc(E.sk(id).n)} ${E.lvOf(nb, id)}</span>`).join(' ')}</p>
          <p class="cap">AUTO: ${list.map((id, k) => (k + 1) + '. ' + esc(E.sk(id).n)).join(' → ') || '–'}</p>
          <h4>ของและออฟ</h4><div class="lb-aig">${E.SLOTS.filter((sl) => nb.eq[sl]).map((sl) => { const it = D0.items[nb.eq[sl]], rows = (nb.rows || []).filter((r0) => r0.s === sl);
            return `<div>${SPR('items', it.ic, 32, '')}<span><small>${SLN[sl]}</small><button type="button" class="wtxt" data-where="${esc(it.n)}">${esc(it.n)}</button>${rows.length ? `<small>${rows.map((r0) => esc(rowName(r0)) + ' +' + esc(r0.v)).join(' · ')}</small>` : ''}</span></div>`; }).join('')}</div>
          <h4>รูน</h4><p>${Object.entries(nb.runes || {}).filter(([, a]) => a && a.length).map(([id, a]) => `${esc(E.sk(id).n)}: ${a.map(([n, t]) => { const R0 = D0.runes.find((y) => y.n === n), T0 = R0 && R0.tiers[t]; return `<button type="button" class="hchip" data-where="${esc(n)}" title="${esc(n)} ดรอปจากไหน">${SPR('runes', T0 ? T0.i : null, 20, '')}<span>${esc(n)} ${['I', 'II', 'III'][t]}</span></button>`; }).join(' ')}`).join('<br>') || '–'}</p>
          <h4>การ์ด</h4><p>${(nb.cards || []).filter(Boolean).map((id) => { const c = D0.cards.find((y) => y.id === id); return c ? `<span class="lb-chip">${esc(c.n)} · ${esc(c.p)}</span>` : ''; }).join(' ') || '–'}</p>
          <h4>อาหาร / ยา</h4><p>${(nb.food || []).map((id) => { const f = (D0.dishes || []).find((y) => y.id === id); return f ? `<button type="button" class="hchip" data-where="${esc(f.n)}"><span>${esc(f.n)}</span><small>${esc(f.tag)}</small></button>` : ''; }).join(' ') || 'ไม่ต้องกิน'}</p>
        </div></details>`; }).join('')}`;
  }
  function wkGet() {
    if (WK) return WK; if (WK === false) return null;
    const glue = `let E=${E.factorySrc()},ready=false;onmessage=function(m){const q=m.data;try{if(q.data){E.setData(q.data);ready=true}E.setFormula(q.ov||{});
const g=q.t==='owned'?E.searchOwnedGen(q.b,q.goal,q.opt):E.searchGen(q.seeds,q.goal,q.opt);let x,last=0;while(!(x=g.next()).done){const n=Date.now();if(n-last>120){postMessage({t:'p',id:q.id,p:x.value});last=n}}
let res;if(q.t==='owned'){const o=x.value;res={best:o.best,score:o.score,base:o.base,tried:o.tried,cut:o.cut,changed:o.changed,why:o.why}}
else res=x.value.results.map(function(r){const nu=E.rowNumbers(r.b);return{b:r.b,ev:r.ev,nums:{farm:nu.farm,boss:nu.boss,secs:nu.secs,hps:nu.hps}}});
postMessage({t:'done',id:q.id,res:res})}catch(e){postMessage({t:'err',id:q.id,msg:String((e&&e.message)||e)})}};`;
    try { wkUrl = URL.createObjectURL(new Blob([glue], { type: 'text/javascript' })); WK = new Worker(wkUrl); wkData = false; } catch (e) { if (wkUrl) { URL.revokeObjectURL(wkUrl); wkUrl = null; } WK = false; return null; }
    // (one handler for every job, picked by its id)
    WK.onmessage = (m) => { const a = m.data, h = JOBS.get(a.id); if (!h) return; if (a.t === 'p') { h.onP(a.p); return; } JOBS.delete(a.id); if (a.t === 'done') h.onDone(a.res); else h.onErr(a.msg); };
    WK.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); const left = [...JOBS.values()]; wkKill(); WK = false; left.forEach((h) => h.local()); };
    return WK;
  }
  function wkKill() { if (WK) { try { WK.terminate(); } catch (e) { /* */ } } WK = null; wkData = false; if (wkUrl) { URL.revokeObjectURL(wkUrl); wkUrl = null; } }
  // run a job in the worker; if the worker cannot start or fails, the same job on the page a slice at a time
  function job(q, onP, onDone, onErr) {
    const id = ++wkId, h = { onP, onDone, onErr, slice: null };
    // the same job on the page, 40 ms a slice, when the worker cannot start or fails
    h.local = () => {
      JOBS.set(id, h);
      const g = q.t === 'owned' ? E.searchOwnedGen(q.b, q.goal, q.opt) : E.searchGen(q.seeds, q.goal, q.opt); h.slice = { stop: false };
      const step = () => { if (!JOBS.has(id) || h.slice.stop) return; const t0 = Date.now(); let x;
        try { while (Date.now() - t0 < 40) { x = g.next(); if (x.done) break; } } catch (e) { JOBS.delete(id); onErr(e.message); return; }
        if (x && x.done) { JOBS.delete(id); onDone(q.t === 'owned' ? x.value : x.value.results.map((r0) => ({ b: r0.b, ev: r0.ev, nums: E.rowNumbers(r0.b) }))); return; }
        if (x) onP(x.value); setTimeout(step, 0); };
      setTimeout(step, 0);
    };
    const w = wkGet();
    if (!w) { h.local(); return id; }
    JOBS.set(id, h);
    const msg = Object.assign({ id, ov: E.overrides() }, q); if (!wkData) { msg.data = E.data(); wkData = true; }
    try { w.postMessage(msg); } catch (e) { JOBS.delete(id); wkKill(); WK = false; h.local(); }
    return id;
  }
  // stop every job (the worker's and the page's) and put both panels back
  function jobStop() {
    for (const h of JOBS.values()) if (h.slice) h.slice.stop = true;
    JOBS.clear(); wkKill();
    if (ai.run) { ai.run = 0; ai.err = 'หยุดแล้ว'; }
    if (own.run) { own.run = 0; own.msg = 'หยุดแล้ว'; }
  }
  function aiGo() {
    if (own.run || ai.run) return; // (ทีละงาน: จัดชุดกับค้นบิวด์ไม่ทับกัน)
    const b = B(), seeds = [JSON.parse(JSON.stringify(b))];
    if (!aiOpt.lock) { try { const s2 = seed(b.job, b.lv); s2.jlv = b.jlv; s2.tgt = b.tgt; s2.party = b.party; seeds.push(E.norm(s2)); } catch (e) { /* */ } }
    ai = { run: 1, res: null, job: b.job, msg: 'เริ่ม', frac: 0, err: '' }; draw();
    const t0 = Date.now();
    job({ t: 'suggest', seeds, goal: aiOpt.goal, opt: { pool: aiOpt.pool, runeTier: +aiOpt.runeTier, cardLv: +aiOpt.cardLv || 99, rowsN: +aiOpt.rowsN, rowTier: +aiOpt.rowTier, lock: !!aiOpt.lock, budget: 4000 } },
      (p) => { ai.msg = p.msg; ai.frac = p.frac; const pg = box.querySelector('#lb-aip'), m = box.querySelector('#lb-aim'); if (pg) pg.value = p.frac; if (m) m.textContent = 'กำลังค้น: ' + p.msg + ' (' + Math.round(p.frac * 100) + '%)'; },
      (res) => { ai.run = 0; ai.res = res; ai.err = 'ค้นเสร็จ ' + res.length + ' แบบใน ' + Math.round((Date.now() - t0) / 100) / 10 + ' วิ · เรียงตาม' + AIGOAL[aiOpt.goal]; draw(); },
      (msg) => { ai.run = 0; ai.err = 'ค้นไม่สำเร็จ: ' + msg; draw(); });
  }
  function aiStop() { jobStop(); draw(); }
  function ownStop() { jobStop(); draw(); }

  // ---------------- จัดชุดจากของที่มี ----------------
  let own = { goal: 'dmg', run: 0, res: null, msg: '' };
  function ownBox(b) {
    const bag = b.bag || [];
    if (!bag.length) return `<p class="cap">ต้องมีของในกระเป๋าจากเกมก่อน: กด "ดึงจากเกม" แล้ววางรหัส NCLAB2 แล็บจะจัดชุดที่ดีที่สุดจากของที่คุณมีจริง (พร้อมตีบวกและออฟของแต่ละชิ้น)</p><div class="lb-f"><button type="button" class="lb-btn" data-act="pull">ดึงจากเกม</button></div>`;
    const r0 = own.res, D0 = E.data();
    return `<div class="lb-f"><label>เป้าหมาย <select data-own="goal">${['dmg', 'bal', 'tank'].map((k) => `<option value="${k}" ${own.goal === k ? 'selected' : ''}>${AIGOAL[k]}</option>`).join('')}</select></label>
      ${own.run ? '<button type="button" class="lb-btn" data-act="ownstop">หยุด</button>' : `<button type="button" class="lb-btn" data-act="owngo" ${ai.run ? 'disabled title="รอค้นบิวด์แนะนำเสร็จก่อน"' : ''}>จัดชุด</button>`}<progress id="lb-ownp" max="1" value="0" ${own.run ? '' : 'hidden'} aria-label="ความคืบหน้า"></progress><span class="cap" id="lb-ownm" role="status">${esc(own.run ? 'กำลังจัดชุด: ' + (own.msg || 'ของ ' + bag.length + ' ชิ้น') : own.msg || 'ของในกระเป๋า ' + bag.length + ' ชิ้น + ที่ใส่อยู่')}</span></div>
      ${r0 && r0.best ? `<p>${r0.changed.length ? 'เปลี่ยน ' + r0.changed.length + ' ช่อง' : 'ชุดที่ใส่อยู่ดีที่สุดแล้วสำหรับเป้าหมายนี้'} · ดาเมจ/วิ <b class="mono">${fmt(r0.base.dps)} → ${fmt(r0.score.dps)}</b>${own.goal !== 'dmg' ? ` · ยืนรับ <b class="mono">${secTxt(r0.base.secs)} → ${secTxt(r0.score.secs)}</b>` : ''}</p>
        <div class="lb-aig">${r0.changed.map((sl) => { const it = D0.items[r0.best.eq[sl]]; return it ? `<div>${SPR('items', it.ic, 32, '')}<span><small>${SLN[sl]}</small><b>${esc(it.n)}</b></span></div>` : `<div><span><small>${SLN[sl]}</small><b>ถอดออก</b></span></div>`; }).join('')}</div>
        ${r0.changed.length ? `<div class="lb-f"><button type="button" class="lb-btn" data-ownput="A">ใส่ช่อง A</button><button type="button" class="lb-btn" data-ownput="B">ใส่ช่อง B</button></div>` : ''}` : ''}`;
  }
  function ownGo() {
    if (own.run || ai.run) return;
    const b = B(); own.run = 1; own.res = null; own.msg = ''; draw(); const t0 = Date.now();
    job({ t: 'owned', b: JSON.parse(JSON.stringify(b)), goal: own.goal, opt: { budget: 1500 } }, (p) => { own.msg = p.msg; const m = box.querySelector('#lb-ownm'), pg = box.querySelector('#lb-ownp'); if (m) m.textContent = 'กำลังจัดชุด: ' + p.msg; if (pg) pg.value = p.frac; }, (res) => { own.run = 0; own.res = res; own.msg = res && res.why ? res.why : 'ลอง ' + ((res && res.tried) || 0) + ' แบบใน ' + Math.round((Date.now() - t0) / 100) / 10 + ' วิ' + (res && res.cut ? ' (ครบงบที่ตั้งไว้ อาจยังมีชุดที่ดีกว่า)' : ''); draw(); }, (m) => { own.run = 0; own.msg = 'ไม่สำเร็จ: ' + m; draw(); });
  }
  function setSlot(k, nb) { const before = JSON.stringify(slots[k]); slots[k] = E.norm(JSON.parse(JSON.stringify(nb))); if (JSON.stringify(slots[k]) !== before) pushHist(k, before); cur = k; save(); draw(); }

  // ---------------- the picture picker: search, filters, a grid; a bottom sheet on a phone; arrows / Enter / Esc ----------------
  let PK = null;
  function picker(o) {
    let dlg = document.getElementById('lb-pk');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'lb-pk'; dlg.className = 'lb-pk'; dlg.setAttribute('aria-labelledby', 'lb-pk-h'); document.body.appendChild(dlg); dlg.addEventListener('close', () => { const back = PK && PK.back; PK = null; if (back && document.body.contains(back)) back.focus(); }); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); }
    PK = Object.assign({ q: '', fv: {}, back: document.activeElement }, o);
    (o.filters || []).forEach((f) => { PK.fv[f.k] = f.v != null ? f.v : ''; });
    dlg.innerHTML = `<div class="lb-pkin"><header><h3 id="lb-pk-h">${esc(o.title)}</h3><button type="button" class="lb-x" data-pkx aria-label="ปิด">✕</button></header>
      <div class="lb-pkf"><input type="search" id="lb-pkq" placeholder="พิมพ์ชื่อหรือค่าที่อยากได้" aria-label="ค้นหา" autocomplete="off">${(o.filters || []).map((f) => `<label>${esc(f.th)} <select data-pkf="${f.k}">${f.opts.map(([v, n]) => `<option value="${esc(v)}" ${String(PK.fv[f.k]) === String(v) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="cap" id="lb-pkn" role="status"></p><div class="lb-pkg" role="listbox" aria-labelledby="lb-pk-h" id="lb-pkg"></div></div>`;
    const grid = dlg.querySelector('#lb-pkg');
    const fill = () => {
      const q = PK.q.trim().toLowerCase();
      const list = PK.items.filter((it) => (!q || (it.q || (it.n + ' ' + (it.sub || ''))).toLowerCase().includes(q)) && (PK.filters || []).every((f) => f.param || PK.fv[f.k] === '' || (f.test ? f.test(it, PK.fv[f.k]) : String((it.f || {})[f.k]) === String(PK.fv[f.k]))));
      const show = list.slice(0, 240);
      grid.innerHTML = (PK.none ? `<button type="button" role="option" class="lb-pki none" data-pki="" aria-selected="${!PK.cur}"><i class="spr none" style="width:40px;height:40px" aria-hidden="true"></i><span><b>${esc(PK.none)}</b></span></button>` : '')
        + show.map((it) => `<button type="button" role="option" class="lb-pki${it.id === PK.cur ? ' cur' : ''}" data-pki="${esc(it.id)}" aria-selected="${it.id === PK.cur}">${it.ic || ''}<span><b>${esc(it.n)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`).join('');
      dlg.querySelector('#lb-pkn').textContent = list.length ? (list.length > show.length ? `แสดง ${show.length} จาก ${list.length} รายการ พิมพ์เพื่อกรองเพิ่ม` : `${list.length} รายการ`) : 'ไม่พบรายการที่ตรง ลองเปลี่ยนตัวกรอง';
      grid.querySelectorAll('[data-pki]').forEach((x) => x.onclick = () => choose(x.dataset.pki));
    };
    const choose = (id) => { const fv = Object.assign({}, PK.fv), cb = PK.onPick; dlg.close(); cb(id, fv); };
    dlg.querySelector('[data-pkx]').onclick = () => dlg.close();
    const qi = dlg.querySelector('#lb-pkq'); qi.oninput = () => { PK.q = qi.value; fill(); };
    qi.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'Enter') { const f = grid.querySelector('[data-pki]:not(.none)') || grid.querySelector('[data-pki]'); if (f) { e.preventDefault(); if (e.key === 'Enter' && PK.q) choose(f.dataset.pki); else f.focus(); } } };
    dlg.querySelectorAll('[data-pkf]').forEach((s) => s.onchange = () => { PK.fv[s.dataset.pkf] = s.value; fill(); });
    grid.onkeydown = (e) => {
      const all = [...grid.querySelectorAll('[data-pki]')], i = all.indexOf(document.activeElement); if (i < 0) return;
      const cols = Math.max(1, Math.round(grid.clientWidth / Math.max(1, all[0].getBoundingClientRect().width + 8)));
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: all.length - 1 }[e.key];
      if (to == null) return; e.preventDefault(); if (to < 0 && e.key === 'ArrowUp') { qi.focus(); return; } const t = all[Math.max(0, Math.min(all.length - 1, to))]; if (t) t.focus();
    };
    fill();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    qi.focus();
  }
  const band = (lv) => (lv <= 10 ? '1' : lv <= 30 ? '11' : lv <= 50 ? '31' : lv <= 70 ? '51' : lv <= 85 ? '71' : '86');
  const BANDS = [['', 'ทุกเลเวล'], ['1', '1–10'], ['11', '11–30'], ['31', '31–50'], ['51', '51–70'], ['71', '71–85'], ['86', '86–99']];
  const SRCN = { m: 'ดรอปมอน', b: 'ดรอปบอส', c: 'คราฟต์', o: 'ร้าน/อื่น ๆ' };
  function pkEq(sl) {
    const b = B(), D0 = E.data(), j = E.job(b.job), want = sl.startsWith('acc') ? 'acc' : sl;
    const statTxt = (it) => (it.dmg ? 'ดาเมจ ' + it.dmg.join('–') : Object.entries(it.st || {}).slice(0, 3).map(([k, v]) => (SN[k] || k.toUpperCase()) + ' +' + v).join(' · '));
    const items = Object.entries(D0.items).filter(([, it]) => it.s === want).sort((a, c) => c[1].lv - a[1].lv).map(([id, it]) => ({ id, n: it.n, ic: SPR('items', it.ic, 40, ''), sub: 'Lv ' + it.lv + (statTxt(it) ? ' · ' + statTxt(it) : '') + (it.set ? ' · เซ็ต' : ''), it,
      f: { use: it.lv <= b.lv && (want !== 'weapon' || j.wt.includes(it.wt)) ? 'y' : 'n', band: band(it.lv), src: (it.src || 'o').replace(/[^mbco]/g, '') } }));
    picker({ title: 'เลือก' + SLN[sl], items, cur: b.eq[sl], none: 'ไม่ใส่',
      filters: [{ k: 'use', th: 'ใช้ได้', opts: [['y', 'อาชีพนี้ เลเวลนี้'], ['', 'ทั้งหมด']], v: 'y' }, { k: 'band', th: 'เลเวล', opts: BANDS },
        { k: 'src', th: 'ได้จาก', opts: [['', 'ทุกที่'], ['m', 'ดรอปมอน'], ['b', 'ดรอปบอส'], ['c', 'คราฟต์'], ['o', 'ร้าน/อื่น ๆ']], test: (it, v) => it.f.src.includes(v) }],
      onPick: (id) => upd((x) => { E.swapSlot(x, sl, id || undefined); }) });
  }
  function pkRow(sl) {
    const b = B(), D0 = E.data(), on = sl === 'weapon' ? 'W' : ['hat', 'glasses'].includes(sl) ? 'H' : sl.startsWith('acc') ? 'A' : 'D', items = [];
    for (const [k, O] of Object.entries(D0.opts)) {
      if (!O.on.includes(on)) continue;
      const subs = O.key === 'sk_' ? E.autoList(b).filter((id) => E.sk(id).k !== 'buff') : O.sub || [null];
      for (const sub of subs) { const x = { k, sub }; items.push({ id: k + '|' + (sub || ''), n: rowName(x), sub: 'ธรรมดา ' + O.t[0].join('–') + (O.t[2] ? ' · เทพ ' + O.t[2].join('–') : ''), ic: `<i class="lb-rowi" aria-hidden="true">${esc((O.th || k).slice(0, 2))}</i>` }); }
    }
    picker({ title: 'เพิ่มออฟให้' + SLN[sl], items, filters: [{ k: 't', th: 'ขั้น', opts: [['0', 'ธรรมดา'], ['1', 'ดี'], ['2', 'เทพ']], v: '1', param: true }],
      onPick: (id, fv) => { if (!id) return; const [k, sub] = id.split('|'), O = D0.opts[k], t = +fv.t || 0, tr = O.t[Math.min(O.t.length - 1, t)];
        upd((x) => { x.rows = x.rows || []; x.rows.push(Object.assign({ s: sl, k, v: (tr[0] + tr[1]) / 2, tier: t }, sub ? { sub } : {})); }); } });
  }
  function pkRune(skid) {
    const D0 = E.data(), s = E.sk(skid);
    const items = D0.runes.map((R, i) => ({ id: String(i), n: R.n, ic: SPR('runes', R.tiers[0] ? R.tiers[0].i : R.i, 40, ''), sub: R.tiers.map((T) => T.t + ': ' + T.e).join(' / '), f: { tg: /ลูกยิง/.test(R.tg) ? 'p' : /พื้นที่|วง/.test(R.tg) ? 'r' : 'a' } }));
    picker({ title: 'ใส่รูนให้ ' + s.n, items, filters: [{ k: 't', th: 'ขั้น', opts: [['0', 'I'], ['1', 'II'], ['2', 'III']], v: '0', param: true }, { k: 'tg', th: 'ใส่ใน', opts: [['', 'ทุกแบบ'], ['a', 'ทุกสกิล'], ['p', 'สกิลลูกยิง'], ['r', 'สกิลวง']] }],
      onPick: (id, fv) => { if (id === '') return; upd((x) => { x.runes = x.runes || {}; x.runes[skid] = (x.runes[skid] || []).concat([[D0.runes[+id].n, +fv.t || 0]]).slice(0, 2); }); } });
  }
  function pkCard(i) {
    const D0 = E.data(), b = B();
    const open = () => picker({ title: 'การ์ดช่อง P' + (i + 1), cur: b.cards[i], none: 'ว่าง',
      items: D0.cards.filter((c) => c.m && Object.keys(c.m).length).map((c) => ({ id: c.id, n: c.n, ic: cardImg(c.id, 44), sub: 'Lv ' + c.lv + ' · ' + c.p, f: { band: band(c.lv) } })),
      filters: [{ k: 'band', th: 'เลเวลมอน', opts: BANDS }], onPick: (id) => upd((x) => { x.cards = (x.cards || []).slice(); while (x.cards.length < i) x.cards.push(undefined); x.cards[i] = id || undefined; x.cards = x.cards.slice(0, 3); }) });
    if (IMG) open(); else { open(); loadCards(() => { if (PK && /^การ์ดช่อง/.test(PK.title)) { const q = PK.q; open(); const qi = document.getElementById('lb-pkq'); if (qi && q) { qi.value = q; qi.dispatchEvent(new Event('input')); } } }); }
  }
  function pkFood(dr) {
    const D0 = E.data(), b = B();
    const cur0 = (b.food || []).find((x) => { const f = D0.dishes.find((y) => y.id === x); return f && !!f.dr === !!dr; });
    picker({ title: dr ? 'เลือกเครื่องดื่ม' : 'เลือกอาหาร', cur: cur0, none: 'ไม่กิน', items: (D0.dishes || []).filter((f) => !!f.dr === !!dr).map((f) => ({ id: f.id, n: f.n, ic: SPR('mats', f.ic, 36, ''), sub: f.tag })),
      onPick: (id) => upd((x) => { x.food = (x.food || []).filter((y) => { const f = D0.dishes.find((z) => z.id === y); return f && !!f.dr !== !!dr; }); if (id) x.food.push(id); }) });
  }
  function pkMon() {
    const b = B(), D0 = E.data();
    const items = E.mons().map((m) => ({ id: m.key, n: m.n, ic: SPR('mons', m.ic, 44, ''), sub: 'Lv ' + m.lv[0] + '–' + m.lv[1] + ' · ' + (D0.elTh[m.el] || m.el) + ' · ' + m.map, f: { near: m.lv[1] >= b.lv - 12 && m.lv[0] <= b.lv + 12 ? 'y' : 'n', el: m.el, band: band(Math.round((m.lv[0] + m.lv[1]) / 2)) } }));
    picker({ title: 'เลือกเป้า', items, cur: b.tgt && b.tgt.mode === 'mon' ? b.tgt.key : '', none: 'หุ่นทดสอบ (เลเวลเท่าเรา ไม่มีธาตุ)',
      filters: [{ k: 'near', th: 'เลเวล', opts: [['y', 'ใกล้เลเวลเรา'], ['', 'ทั้งหมด']], v: 'y' }, { k: 'el', th: 'ธาตุ', opts: [['', 'ทุกธาตุ']].concat(D0.el.map((e) => [e, D0.elTh[e] || e])) }],
      onPick: (id) => upd((x) => { x.tgt = x.tgt || {}; x.tgt.key = id; x.tgt.mode = id ? 'mon' : 'dummy'; }) });
  }
  function pkJob() {
    const b = B();
    picker({ title: 'เลือกอาชีพ', cur: b.job, items: E.jobs().map((j) => ({ id: j.id, n: j.n, ic: jobImg(j, 40), sub: 'ขั้น ' + j.t + (j.path.length > 1 ? ' · สาย' + (E.job(j.path[1]) || {}).n : ''), f: { t: String(j.t) } })),
      filters: [{ k: 't', th: 'ขั้น', opts: [['', 'ทุกขั้น'], ['0', '0'], ['1', '1'], ['2', '2'], ['3', '3']] }],
      onPick: (id) => { if (id && id !== b.job) upd(() => { slots[cur] = seed(id, b.lv); }); } });
  }

  // ---------------- search the settings ( / ) ----------------
  function searchIndex() {
    const out = [];
    box.querySelectorAll('[data-pane]').forEach((p) => {
      const tn = (box.querySelector(`[data-tab="${p.dataset.pane}"]`) || {}).textContent || '';
      p.querySelectorAll('label, h4, .lb-eqb, .lb-pkb, .lb-skn, .lb-rn > b').forEach((el) => { const t = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim(); if (t) out.push({ t: t.slice(0, 70), where: tn, pane: p.dataset.pane, el }); });
    });
    box.querySelectorAll('.lb-main > .lb-card > h3').forEach((h) => out.push({ t: h.textContent, where: 'ส่วน', el: h }));
    return out;
  }
  function wireSearch() {
    const qi = box.querySelector('#lb-q'), rl = box.querySelector('#lb-qr'); if (!qi) return;
    let idx = null, hits = [];
    const go = (h) => { if (!h) return; if (h.pane) showTab(h.pane); rl.hidden = true; qi.value = '';
      const el = h.el, f = el.matches('button, input, select') ? el : el.querySelector('button, input, select') || el;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('lb-flash'); setTimeout(() => el.classList.remove('lb-flash'), 1600);
      if (f.focus) { if (!f.matches('button, input, select')) f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); } };
    qi.oninput = () => { idx = idx || searchIndex(); const q = qi.value.trim().toLowerCase(); if (!q) { rl.hidden = true; return; }
      hits = idx.filter((h) => h.t.toLowerCase().includes(q)).slice(0, 8);
      rl.innerHTML = hits.length ? hits.map((h, i) => `<button type="button" role="option" data-qh="${i}">${esc(h.t)} <small>${esc(h.where)}</small></button>`).join('') : '<span class="cap">ไม่พบ</span>'; rl.hidden = false;
      rl.querySelectorAll('[data-qh]').forEach((x) => x.onclick = () => go(hits[+x.dataset.qh])); };
    qi.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(hits[0]); } else if (e.key === 'Escape') { qi.value = ''; rl.hidden = true; } else if (e.key === 'ArrowDown') { const f = rl.querySelector('button'); if (f) { e.preventDefault(); f.focus(); } } };
    rl.onkeydown = (e) => { const all = [...rl.querySelectorAll('button')], i = all.indexOf(document.activeElement); if (e.key === 'ArrowDown' && all[i + 1]) { e.preventDefault(); all[i + 1].focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (all[i - 1] || qi).focus(); } if (e.key === 'Escape') { rl.hidden = true; qi.focus(); } };
  }
  // ---------------- undo / redo (Ctrl+Z / Ctrl+Y) and / to search ----------------
  function undo() { const k = cur; if (!hist[k].length) return; fut[k].push(JSON.stringify(slots[k])); slots[k] = JSON.parse(hist[k].pop()); save(); draw(); }
  function redo() { const k = cur; if (!fut[k].length) return; hist[k].push(JSON.stringify(slots[k])); slots[k] = JSON.parse(fut[k].pop()); save(); draw(); }
  function onKey(e) {
    if (!box || !box.isConnected || !box.offsetParent || PK) return;
    const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { const q = box.querySelector('#lb-q'); if (q) { e.preventDefault(); q.focus(); } return; }
    if (typing || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  }
  function wireNew(r) {
    const q = (s) => box.querySelectorAll(s);
    q('[data-act="undo"]').forEach((x) => x.onclick = undo); q('[data-act="redo"]').forEach((x) => x.onclick = redo);
    wireSearch();
    q('[data-pk]').forEach((x) => x.onclick = () => { const k = x.dataset.pk; if (k === 'eq') pkEq(x.dataset.sl); else if (k === 'row') pkRow(x.dataset.sl); else if (k === 'rune') pkRune(x.dataset.skid); else if (k === 'card') pkCard(+x.dataset.ci); else if (k === 'food') pkFood(x.dataset.dr === '1'); else if (k === 'mon') pkMon(); else if (k === 'job') pkJob(); });
    q('button[data-card]').forEach((x) => x.onclick = () => upd((b) => { b.cards = (b.cards || []).slice(); b.cards[+x.dataset.card] = undefined; }));
    q('[data-unfood]').forEach((x) => x.onclick = () => upd((b) => { b.food = (b.food || []).filter((y) => y !== x.dataset.unfood); }));
    q('[data-coat]').forEach((x) => x.onchange = () => upd((b) => { if (x.value) b.coat = x.value; else delete b.coat; }));
    q('[data-act="elrank"]').forEach((x) => x.onclick = () => {
      const el = box.querySelector('#lb-elr'), D0 = E.data(); let er; try { er = E.elementRank(B(), r.target); } catch (e) { el.innerHTML = '<p class="cap">คำนวณไม่สำเร็จ</p>'; return; }
      el.innerHTML = `<ol class="lb-elr">${er.list.map((y) => `<li><span>${esc(y.th)}</span><b class="mono">${fmt(y.dps)}</b><small class="mono ${y.d > 0.0005 ? 'up' : y.d < -0.0005 ? 'dn' : ''}">${Math.abs(y.d) < 0.0005 ? '=' : pct(y.d)}</small><button type="button" class="lb-ap" data-usecoat="${y.el}">ใช้</button></li>`).join('')}</ol><p class="cap">ดาเมจ/วิ กับ ${esc(er.target.name)} เมื่อเคลือบแต่ละธาตุ เทียบกับตอนนี้ (${esc(D0.elTh[B().coat || r.derived.atkEl] || '')})</p>`;
      el.querySelectorAll('[data-usecoat]').forEach((y) => y.onclick = () => upd((b) => { b.coat = y.dataset.usecoat; }));
    });
    q('[data-fm]').forEach((x) => x.onchange = () => { const ov = E.overrides(); const v = x.value === '' ? null : +x.value; if (v == null || !Number.isFinite(v)) delete ov[x.dataset.fm]; else ov[x.dataset.fm] = v; E.setFormula(ov); try { localStorage.setItem(FKEY, JSON.stringify(E.overrides())); } catch (e) { /* */ } draw(); });
    q('[data-act="fmreset"]').forEach((x) => x.onclick = () => { E.setFormula({}); try { localStorage.removeItem(FKEY); } catch (e) { /* */ } draw(); });
    q('[data-ai]').forEach((x) => x.onchange = () => { const k = x.dataset.ai; aiOpt[k] = x.type === 'checkbox' ? (x.checked ? 1 : 0) : x.value; });
    q('[data-act="aigo"]').forEach((x) => x.onclick = aiGo); q('[data-act="aistop"]').forEach((x) => x.onclick = aiStop);
    q('[data-aiput]').forEach((x) => x.onclick = () => { const [i, k] = x.dataset.aiput.split('|'), it = ai.res && ai.res[+i]; if (it) setSlot(k, it.b); });
    q('[data-own]').forEach((x) => x.onchange = () => { own.goal = x.value; });
    q('[data-act="owngo"]').forEach((x) => x.onclick = ownGo); q('[data-act="ownstop"]').forEach((x) => x.onclick = ownStop);
    q('[data-ownput]').forEach((x) => x.onclick = () => { if (own.res && own.res.best) { const nb = JSON.parse(JSON.stringify(own.res.best)); setSlot(x.dataset.ownput, nb); } });
  }

  function showTab(k) {
    tab = k;
    box.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', x.dataset.tab === k));
    box.querySelectorAll('[data-pane]').forEach((x) => { x.hidden = x.dataset.pane !== k; });
  }
  function upd(fn) {
    const k = cur, before = JSON.stringify(slots[k]);
    fn(B());
    try { slots[k] = E.norm(slots[k]); } catch (e) { slots[k] = JSON.parse(before); } // (ค่าที่พิมพ์เกินช่วง: ตีบวกไม่เกิน 20, ดาเมจอาวุธ/HP/ดาเมจที่โดนไม่ติดลบ)
    if (JSON.stringify(slots[k]) !== before) pushHist(k, before);
    save(); draw();
  }
  function runSuggest() {
    const el = box.querySelector('#lb-sug'); if (!el) return;
    const b = B(); let s;
    try { s = E.suggest(b); } catch (e) { el.innerHTML = '<p class="cap">คำนวณคำแนะนำไม่สำเร็จ</p>'; return; }
    sugCache = s;
    const list = (arr, key, n) => arr.slice(0, n).map((x, i) => `<li><span>${esc(x.label)}</span><b class="mono up">${pct(x[key])}</b><button type="button" class="lb-ap" data-apply="${key}|${i}">ลองใช้</button></li>`).join('') || '<li class="cap">ไม่มีทางที่แรงขึ้นในตัวเลือกที่ลอง</li>';
    el.innerHTML = `<div class="lb-two"><div><h4>ดาเมจ</h4><ol>${list(s.dmg, 'dd', 3)}</ol></div><div><h4>ฮีล</h4><ol>${list(s.heal, 'dh', 3)}</ol></div></div>
      <details class="gd"><summary><b>ดูทั้งหมด</b><span>${s.dmg.length + s.heal.length} ทาง</span></summary><div class="lb-two"><div><h4>ดาเมจ</h4><ol>${list(s.dmg, 'dd', 40)}</ol></div><div><h4>ฮีล</h4><ol>${list(s.heal, 'dh', 40)}</ol></div></div></details>
      <p class="cap">% เทียบกับบิลด์ตอนนี้ · "ย้ายแต้ม" ต้องรีเซ็ตสเตตัส · กด "ลองใช้" เพื่อเอาไปใส่ช่องนี้ (กลับคืนได้ด้วยช่อง A/B)</p>`;
    el.querySelectorAll('[data-apply]').forEach((x) => x.onclick = () => { const [k, i] = x.dataset.apply.split('|'); const arr = k === 'dd' ? sugCache.dmg : sugCache.heal; const nb = arr[+i] && arr[+i].b; if (nb) setSlot(cur, nb); });
  }

  function wire(r) {
    const q = (s) => box.querySelectorAll(s);
    q('[data-slot]').forEach((x) => x.onclick = () => { cur = x.dataset.slot; draw(); });
    q('.lb-more').forEach((x) => x.onclick = () => { const s0 = box.querySelector('.lb-sum'), o = s0.classList.toggle('open'); x.setAttribute('aria-expanded', o); x.textContent = o ? 'ซ่อน ▴' : 'ดูค่าอื่น ▾'; });
    q('[data-tab]').forEach((x) => x.onclick = () => showTab(x.dataset.tab));
    const sb = box.querySelector('#lb-sugbtn'); if (sb) sb.onclick = runSuggest;
    q('[data-k]').forEach((x) => x.onchange = () => upd((b) => {
      const k = x.dataset.k;
      if (k === 'job') { const nb = seed(x.value, b.lv); slots[cur] = nb; return; }
      b[k] = Math.max(1, Math.min(k === 'lv' ? 99 : 50, +x.value || 1));
    }));
    q('[data-st]').forEach((x) => x.onclick = () => upd((b) => { const s = x.dataset.st, dd = +x.dataset.dd; if (dd < 0) b.base[s] = Math.max(5, b.base[s] + dd); else { let k = dd, l = E.ptsAt(b.lv) - E.spent(b.base); while (k-- > 0 && b.base[s] < 99 && E.cost1(b.base[s]) <= l) { l -= E.cost1(b.base[s]); b.base[s]++; } } }));
    q('[data-act="recst"]').forEach((x) => x.onclick = () => upd((b) => { const nb = seed(b.job, b.lv); b.base = nb.base; }));
    q('[data-eq]').forEach((x) => x.onchange = () => upd((b) => { E.swapSlot(b, x.dataset.eq, x.value || undefined); }));
    q('[data-wd]').forEach((x) => x.onchange = () => upd((b) => { const d = r.derived.wdmg.slice(); d[+x.dataset.wd] = +x.value || 1; b.wdmg = d; }));
    q('[data-ref]').forEach((x) => x.onchange = () => upd((b) => { b.ref = { weapon: Math.max(0, +x.value || 0) }; }));
    q('[data-delrow]').forEach((x) => x.onclick = () => upd((b) => { b.rows.splice(+x.dataset.delrow, 1); }));
    q('[data-act="addrow"]').forEach((x) => x.onclick = () => upd((b) => {
      const g = (k) => box.querySelector(`[data-nr="${k}"]`).value, k = g('k'), o = E.data().opts[k], t = +g('t'), tr = o.t[Math.min(o.t.length - 1, t)];
      if (!g('s')) return; b.rows = b.rows || []; b.rows.push({ s: g('s'), k, v: (tr[0] + tr[1]) / 2, sub: o.sub ? (g('sub') || o.sub[0]) : undefined });
    }));
    q('[data-sk]').forEach((x) => x.onclick = () => upd((b) => { const id = x.dataset.sk, s = E.sk(id), lv = E.lvOf(b, id) + (+x.dataset.dd); b.sk[id] = Math.max(s.free ? 1 : 0, Math.min(s.max, lv)); }));
    q('[data-auto]').forEach((x) => x.onchange = () => upd((b) => { const id = x.dataset.auto; b.off = (b.off || []).filter((z) => z !== id); if (!x.checked) b.off.push(id); }));
    q('[data-up]').forEach((x) => x.onclick = () => upd((b) => { const l = E.autoList(Object.assign({}, b, { off: [] })), i = l.indexOf(x.dataset.up); if (i > 0) { [l[i - 1], l[i]] = [l[i], l[i - 1]]; } b.auto = l; }));
    q('[data-rn]').forEach((x) => x.onchange = () => upd((b) => { if (x.value === '') return; const id = x.dataset.rn, t = +box.querySelector(`[data-rnt="${id}"]`).value; b.runes = b.runes || {}; b.runes[id] = (b.runes[id] || []).concat([[E.data().runes[+x.value].n, t]]).slice(0, 2); }));
    q('[data-delrune]').forEach((x) => x.onclick = () => upd((b) => { const [id, i] = x.dataset.delrune.split('|'); b.runes[id].splice(+i, 1); }));
    q('[data-card]').forEach((x) => x.onchange = () => upd((b) => { b.cards = b.cards || []; b.cards[+x.dataset.card] = x.value || undefined; b.cards = b.cards.slice(0, 3); }));
    q('[data-pb]').forEach((x) => x.onchange = () => upd((b) => { b.pbuf = b.pbuf || {}; b.pbuf[x.dataset.pb] = Math.max(0, +x.value || 0); }));
    q('[data-rule]').forEach((x) => x.onchange = () => upd((b) => { b.rules = b.rules || {}; b.rules[x.dataset.rule] = x.checked ? 1 : 0; }));
    q('[data-flag]').forEach((x) => x.onchange = () => upd((b) => { b[x.dataset.flag] = x.checked ? 1 : 0; }));
    q('[data-x]').forEach((x) => x.onchange = () => upd((b) => { b.extra = b.extra || {}; const v = x.value === '' ? 0 : +x.value; if (v) b.extra[x.dataset.x] = v; else delete b.extra[x.dataset.x]; }));
    q('[data-pt]').forEach((x) => x.onchange = () => upd((b) => { b.party = b.party || {}; const k = x.dataset.pt; b.party[k] = k === 'mode' ? (x.value || undefined) : (x.value === '' ? (k === 'dmgIn' ? null : 0) : +x.value); }));
    q('[data-tg]').forEach((x) => x.onchange = () => upd((b) => { b.tgt = b.tgt || {}; if (x.dataset.tg === 'key') { b.tgt.key = x.value; b.tgt.mode = x.value ? 'mon' : 'dummy'; } else b.tgt.n = +x.value; }));
    q('[data-act="copyab"]').forEach((x) => x.onclick = () => { const k0 = cur; setSlot(k0 === 'A' ? 'B' : 'A', B()); cur = k0; draw(); });
    q('[data-save]').forEach((x) => x.onclick = () => { const st = store.get(); st.pre = st.pre || []; const j = E.job(B().job); st.pre[+x.dataset.save] = { name: j.n + ' Lv ' + B().lv + ' (' + new Date().toLocaleDateString('th-TH') + ')', b: shareable(B()) }; store.set(st); draw(); });
    q('[data-load]').forEach((x) => x.onclick = () => { const st = store.get(), p = (st.pre || [])[+x.dataset.load]; if (p) { try { setSlot(cur, p.b); } catch (e) { /* (a broken preset is skipped) */ } } });
    q('[data-act="share"]').forEach((x) => x.onclick = () => {
      const url = location.href.split('#')[0] + '#lab=' + E.encode(shareable(B())), m = box.querySelector('#lb-shmsg');
      const ok = () => { m.textContent = 'คัดลอกลิงก์แล้ว'; };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, () => { m.textContent = url; }); else m.textContent = url;
    });
    wirePull(box);
    wireNew(r);
    q('[data-act="repick"]').forEach((x) => x.onclick = () => drawPick());
  }

  root.LabUI = { mount, refresh: () => box && loaded && draw(), current: () => B() };
})(typeof window !== 'undefined' ? window : globalThis);
