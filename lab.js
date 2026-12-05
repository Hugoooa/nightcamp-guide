/* ห้องแล็บบิลด์ (สเปก .agent/spec/010-build-lab.md): ดาเมจ/วิ และ ฮีล/วิ ของบิลด์ คิดจากสูตรในโค้ดเกม
   ข้อมูล: lab-data.json (scripts/lab/build_lab_data.py) · สูตร: .agent/tmp/lab/formulas.md + ค่าสดจากเกม 2 ธ.ค. 2026
   (ค่าคงที่ซีซัน 2 จาก s2view.sw) + แพตช์ 4 ธ.ค. 2026
   ส่วนบน = LabEngine (คำนวณล้วน ไม่แตะหน้าเว็บ ใช้กับ node ได้) · ส่วนล่าง = LabUI (หน้าแท็บ #lab)
   ไม่มีการส่งข้อมูลออกจากเครื่อง: ลิงก์แชร์เก็บบิลด์ไว้ในลิงก์เอง ปุ่มดึงจากเกมแค่คัดลอกข้อความ
   ผู้ทำ: Claude sub-agent (จากสเปกของ Claude) · 4 ธ.ค. 2026 */
(function (root) {
  'use strict';
  const ST = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
  const CONF = { v: 'ตรวจกับเกมแล้ว', c: 'จากโค้ดเกม', e: 'ประมาณ', s: 'ตรวจกับเซิร์ฟเวอร์แล้ว' };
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
    const CONF = { v: 'ตรวจกับเกมแล้ว', c: 'จากโค้ดเกม', e: 'ประมาณ', s: 'ตรวจกับเซิร์ฟเวอร์แล้ว' };
    const ACD_CLS = { s: [0.6, 'p'], a: [0.8, 'pa'], z: [1, 1], d: [0.4, 0.4], m: [1, 1], h: [0.8, 0.8], u: [0.5, 0.5], B: [1.2, 1.2], buff: [0.5, 0.5] };
    const INNATE = { water: 'fire', earth: 'wind', fire: 'earth', wind: 'water', holy: 'undead' };
    const SLOTS = ['weapon', 'shield', 'hat', 'glasses', 'top', 'pants', 'acc1', 'acc2', 'robe', 'cape'];
    let D = null, J = {}, MON = {};
    let P0 = null, OVR = {};
    // (ช่วงที่ยอมรับของค่า sw แต่ละตัวที่มากับรหัส: ค่านอกช่วงถูกทิ้ง ใช้ค่าตั้งต้นแทน · aspd cap ต่ำกว่า 1 ทำให้ความเร็วเป็น -∞, matkRoll ≥ 1 ทำ MATK ต่ำติดลบ)
    const SWR = { allAspdCap: [1, 10], aspdCap: [1, 10], aspd: [0, 0.1], atk: [0.05, 10], matk: [0.05, 10], matkRoll: [0, 0.9], over: [0, 1],
      cap0: [1, 300], capLv: [0, 5], capMax: [1, 300], crit: [0, 5], hp: [0, 1], lv: [0, 10] };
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
    const cap = (L, K) => { K = K || D.sw; return Math.min(K.capMax, K.cap0 + K.capLv * L); };
    const eff = (v, L, K) => { K = K || D.sw; const c = cap(L, K); return Math.min(v, c) + K.over * Math.max(0, v - c); };
    const add = (m, o, k0) => { if (o) for (const k in o) if (typeof o[k] === 'number' && o[k]) m[k] = (m[k] || 0) + o[k] * (k0 || 1); };
    const sk = (id) => D.sk[id];
    const ptsAt = (lv) => { let n = 48; for (let L = 2; L <= lv; L++) n += Math.floor((L - 1) / 5) + 3; return n; };
    const cost1 = (x) => Math.floor((x - 1) / 10) + 2;
    const spent = (b) => ST.reduce((a, s) => { let t = 0; for (let x = 1; x < b[s]; x++) t += cost1(x); return a + t; }, 0); // (ตรงเกม NC.statSpent: นับจาก 1 — 48 แต้มตั้งต้นจ่ายค่าสเตตัส 5 ทุกตัวแล้ว)
    const ptsOf = (b) => ptsAt(b.lv) + (b.sb | 0); // (+ แต้มโบนัสนอกเลเวล เช่นสมุดสะสม 100 ชิ้น = 1 แต้ม: book.js statusLeftHooks — อ่านจากเกมตอนดึงบิลด์)

    // r6: ช่องรูนของสกิลเปิดตามเลเวลสกิล (เกม js/bl_runes.js slotLv): ช่อง 1 ที่ครึ่งหนึ่งของเลเวลสูงสุด ช่อง 2 ที่เลเวลสูงสุด
    // หรือตามที่สกิลกำหนดเอง (runeLv) · ช่องที่ต้องการเลเวลเกินเลเวลสูงสุด = ไม่มีช่องนั้น
    const slotLv = (id, i) => { const s = sk(id); if (s && s.rl) return s.rl[i]; const m = (s && s.max) || 10; return i === 0 ? Math.max(1, Math.ceil(m / 2)) : m >= 2 ? m : 99; };
    // รูนชนิดนี้ใส่สกิลนี้ได้ไหม (เกม NC.BL.fits: ชนิดสกิล · PROJ.not · รูนทะลุต้องเป็นลูกยิงจริง · noRunes) — ข้อมูลเก่าที่ไม่มี fit: เดาจากชนิดสกิลแบบเดิม
    const runeFits = (id, R) => { const s = sk(id); if (!s || !R) return false; if (s.fit) return s.fit.includes(R.k);
      const t = R.tg || ''; if (!s.rk) return false; if (/ลูกยิง/.test(t)) return s.rk.includes('p'); if (/พื้นที่|วง/.test(t)) return s.rk.includes('r') || s.rk.includes('a'); return true; };
    // รูนที่ทำงานจริงบนสกิล: ช่องต้องปลดแล้ว (เลเวลสกิลที่เรียน ≥ เลเวลช่อง) และรูนต้องใส่สกิลนี้ได้ — ไม่งั้นไม่มีผล
    // [[ช่อง, ชื่อ, ขั้น, R, สถานะ]] สถานะ: '' ทำงาน · 'lock' ช่องยังไม่ปลด · 'fit' รูนชนิดนี้ใส่สกิลนี้ไม่ได้
    // ช่องรูนตีปกติ (bl_basic): 3 ช่อง ปลดตามเลเวลตัวละคร [40, 70, 90] (s2builds = cas_c8041356ac22.js:82-99) ใส่ได้เฉพาะรูนตีปกติกับรูนลุ้น (on 'basic' / s2.proc)
    const BASIC_ID = 'bl_basic';
    const basicLv = (i) => { const B = (D.s2b && D.s2b.basic) || {}; return (B.lv || [40, 70, 90])[i] || 999; };
    // (6 ธ.ค.) รายชื่อจากเกมจริง: NC.BL.fits('bl_basic', k) === true ครบ 20 ชนิด (เช็กในเกม 6 ธ.ค. 2026) — สูตรเดิม (on 'basic' หรือ s2.proc) ให้ 37 ชนิด เกิน 17 · ผู้แก้: Claude · 6 ธ.ค. 2026
    const BASIC_OK = new Set(['tempo', 'rend', 'splash', 'charge', 'skillrhythm', 'leech', 'arc', 'wildfire', 'frostbite', 'venom', 'shade', 'trap', 'spmeteor', 'spthunder', 'spfrost', 'spquake', 'spmagnus', 'spwhirl', 'splord', 'spshadow']);
    const basicFits = (R) => !!R && BASIC_OK.has(R.k);
    const nSlots = (id) => (id === BASIC_ID ? 3 : 2);
    // [[ช่อง, ชื่อ, ขั้น, R, สถานะ, ค่าสุ่มบวก, ค่าสุ่มลบ]] (ค่าสุ่ม: rolled() ของ bl_runes.js:166)
    const runeSlots = (b, id) => { const a = (b.runes && b.runes[id]) || [], lv = lvOf(b, id), out = [];
      for (let i = 0; i < nSlots(id); i++) { const x = a[i]; if (!x) continue; const R = D.runes.find((r) => r.n === x[0]); if (!R) continue;
        const st = id === BASIC_ID ? ((b.lv || 1) < basicLv(i) ? 'lock' : !basicFits(R) ? 'fit' : '') : (lv < slotLv(id, i) ? 'lock' : !runeFits(id, R) ? 'fit' : '');
        out.push([i, x[0], x[1] | 0, R, st, +x[2] || 0, +x[3] || 0]); }
      return out; };
    // r6: เรียนสกิลได้ไหม (เกม NC.skillReqMet): ต้องมีสกิลก่อนหน้าครบ หรืออย่างใดอย่างหนึ่งถ้าสกิลบอก reqAny (ra)
    const reqMet = (b, id) => { if (REQFN[id] && !REQFN[id][0](b)) return false; const s = sk(id), R = (s && s.req) || []; if (!R.length) return true; const ok = ([q, n]) => lvOf(b, q) >= n; return s.ra ? R.some(ok) : R.every(ok); };
    const runeLive = (b, id) => runeSlots(b, id).filter((x) => !x[4]);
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
      b.v = 1; b.lv = n(b.lv, 1, 99, 60) | 0; b.jlv = n(b.jlv, 1, J[b.job].mj || 50, 1) | 0; // (Job Lv สูงสุดตามอาชีพ: นักเดินทาง 10 อื่น ๆ 50 — skilltree.js = cas_c99ae04a836d.js:100-111)
      const bs = o(b.base); b.base = {}; ST.forEach((k) => { b.base[k] = n(bs[k], 1, 99, 5) | 0; }); b.sb = n(b.sb, 0, 300, 0) | 0;
      const sk0 = o(b.sk); b.sk = {}; for (const k of Object.keys(sk0)) if (D.sk[k]) b.sk[k] = n(sk0[k], 0, D.sk[k].max, 0) | 0;
      const ids = (a, ok) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && ok(x)) : []);
      b.auto = Array.isArray(b.auto) ? ids(b.auto, (x) => !!D.sk[x]) : null;
      b.off = ids(b.off, (x) => !!D.sk[x]); b.buffOff = ids(b.buffOff, (x) => !!D.sk[x]);
      const eq0 = o(b.eq); b.eq = {}; SLOTS.forEach((sl) => { if (typeof eq0[sl] === 'string' && D.items[eq0[sl]]) b.eq[sl] = eq0[sl]; });
      b.wdmg = Array.isArray(b.wdmg) && b.wdmg.length === 2 ? b.wdmg.map((x) => n(x, 1, 1e5, 1)) : undefined; if (!b.wdmg) delete b.wdmg;
      // the server's season-2 params that came with a game import (NC.OnlineS2.view.sw): only the numbers the lab knows, in sane ranges
      if (b.sw && typeof b.sw === 'object') { const x = b.sw, y = {};
        for (const k of Object.keys(D.sw)) { const rg = SWR[k] || [0, 1e3]; if (typeof D.sw[k] === 'number' && Number.isFinite(+x[k]) && +x[k] >= rg[0] && +x[k] <= rg[1]) y[k] = +x[k];
          else if (D.sw[k] && typeof D.sw[k] === 'object' && x[k] && typeof x[k] === 'object') { const t = {}; for (const w of Object.keys(x[k])) if (/^[a-z]{2,12}$/.test(w) && Number.isFinite(+x[k][w]) && +x[k][w] > 0 && +x[k][w] < 10) t[w] = +x[k][w]; if (Object.keys(t).length) y[k] = t; } }
        if (y.capMax != null && y.capMax < (y.cap0 != null ? y.cap0 : D.sw.cap0)) delete y.capMax;
        if (Object.keys(y).length) b.sw = y; else delete b.sw; } else delete b.sw;
      b.rows = (Array.isArray(b.rows) ? b.rows : []).filter((r) => r && SLOTS.includes(r.s) && D.opts[r.k])
        .map((r) => { const y = { s: r.s, k: r.k, v: n(r.v, -1e4, 1e4, 0) }; const O = D.opts[r.k];
          if (typeof r.sub === 'string' && (ST.includes(r.sub) || (O.sub && O.sub.includes(r.sub)) || (O.key === 'sk_' && D.sk[r.sub]) || /^[a-z]{2,12}$/.test(r.sub))) y.sub = r.sub;
          if (r.tier != null) y.tier = n(r.tier, 0, 2, 0) | 0; return y; });
      const rv0 = o(b.rv); b.rv = {}; SLOTS.forEach((sl) => { const x = o(rv0[sl]), y = {}; for (const k in x) if (/^[a-zA-Z_]+$/.test(k)) y[k] = n(x[k], -1e4, 1e4, 0); if (Object.keys(y).length) b.rv[sl] = y; });
      // ตีบวกทุกช่อง (รอบ P3: เกราะ/หมวก/ประดับ HP +0.5% ต่อขั้น · refine.js = cas_ee9b4eb43490.js:56-75) อาวุธ 0-20 ช่องอื่น 0-10
      { const r0 = o(b.ref); b.ref = { weapon: n(r0.weapon, 0, 20, 0) | 0 }; for (const sl of SLOTS) if (sl !== 'weapon') { const v = n(r0[sl], 0, 10, 0) | 0; if (v) b.ref[sl] = v; } }
      // ---- รอบ P3 (สเปก 014 ระยะ 3): ระบบซีซัน 2 และที่เหลือ — ค่าเก็บในบิลด์ ใส่เองได้ และดึงจากเกมได้ ----
      const P3D = D.p3 || {}, per = (x, ok, lo, hi) => { const y = {}; for (const k of Object.keys(o(x))) if (ok(k)) { const v = n(x[k], lo, hi, null); if (v != null) y[k] = v; } return y; };
      // ความทนทาน % ต่อชิ้น (เก็บเฉพาะที่ต่ำกว่า 100 · ประดับไม่สึก: online/durability.js = cas_c412a3154a2a.js:100)
      b.dur = per(b.dur, (k) => SLOTS.includes(k) && !k.startsWith('acc'), 0, 100); for (const k in b.dur) { b.dur[k] = Math.round(b.dur[k]); if (b.dur[k] >= 100) delete b.dur[k]; } if (!Object.keys(b.dur).length) delete b.dur;
      // เกรดสี 0-5 (gradetier.js GRADES :45-52 · ชิ้น "ราตรี" = 5)
      b.grade = per(b.grade, (k) => SLOTS.includes(k), 0, 5); for (const k in b.grade) { b.grade[k] |= 0; if (!b.grade[k]) delete b.grade[k]; } if (!Object.keys(b.grade).length) delete b.grade;
      // คราบแปดเปื้อนต่อชิ้น (ชื่อตาม NC.BL.TRAITS · traitsOf ตรวจ 9 ช่อง ไม่มีแว่น: bl_core.js = cas_5ed372f70920.js:166)
      { const t0 = o(b.taint), T = P3D.traits || {}; b.taint = {}; for (const sl of SLOTS) if (sl !== 'glasses' && typeof t0[sl] === 'string' && T[t0[sl]] && (!T[t0[sl]].sl || T[t0[sl]].sl.includes(sl.replace(/^acc\d$/, 'acc')))) b.taint[sl] = t0[sl]; if (!Object.keys(b.taint).length) delete b.taint; } // (traitFits: bl_core.js = cas_5ed372f70920.js:165)
      // กลุ่มดาว (Lv 99+): แต้มต่อดาว (season.js CONS = cas_e08f25b5d63e.js:32-33)
      b.stars = per(b.stars, (k) => !!(P3D.cons || {})[k], 0, 300); for (const k in b.stars) { b.stars[k] |= 0; if (!b.stars[k]) delete b.stars[k]; } if (!Object.keys(b.stars).length) delete b.stars;
      // เรลิกที่ใส่ (ไม่เกิน wear = 2: s2builds.js = cas_c8041356ac22.js:111) · บอร์ด keystone สาขาละ 0..most (3: :115)
      { const RL = (P3D.relics && P3D.relics.list) || {}, W = (P3D.relics && P3D.relics.wear) || 2; b.relics = (Array.isArray(b.relics) ? b.relics : []).filter((k, i, a) => typeof k === 'string' && RL[k] && a.indexOf(k) === i).slice(0, W); if (!b.relics.length) delete b.relics; }
      { const K = P3D.ks || {}; b.ks = per(b.ks, (k) => (K.branches || []).includes(k), 0, K.most || 3); for (const k in b.ks) { b.ks[k] |= 0; if (!b.ks[k]) delete b.ks[k]; } if (!Object.keys(b.ks).length) delete b.ks; }
      // สัตว์เลี้ยงที่พาออก (ระดับ: petroster.js NC.PET_PERKS.tiers) — มีผลแค่ความเร็วเดิน
      if (!(typeof b.pet === 'string' && (P3D.pets || {})[b.pet] != null)) delete b.pet;
      // รูน [ชื่อ, ขั้น, ค่าสุ่มบวก, ค่าสุ่มลบ] (ค่าสุ่มอยู่ในช่วง RUNE_ROLL lo..hi = -0.25..0.1: bl_runes.js:163) · bl_basic = ช่องตีปกติ 3 ช่อง
      const rn0 = o(b.runes); b.runes = {}; for (const k of Object.keys(rn0)) if ((D.sk[k] || k === 'bl_basic') && Array.isArray(rn0[k])) { const a = rn0[k].slice(0, k === 'bl_basic' ? 3 : 2).map((x) => { if (!(Array.isArray(x) && D.runes.some((R0) => R0.n === x[0]))) return null; const y = [x[0], n(x[1], 0, 2, 0) | 0]; const qb = n(x[2], -0.25, 0.1, 0), qd = n(x[3], -0.25, 0.1, 0); if (qb || qd) y.push(Math.round(qb * 1e4) / 1e4, Math.round(qd * 1e4) / 1e4); return y; }); while (a.length && !a[a.length - 1]) a.pop(); if (a.length) b.runes[k] = a; } // (r6: ตำแหน่งช่องสำคัญ — ช่อง 2 ว่างช่อง 1 ได้)
      // การ์ดช่องท่า 7/8 และเลเวลการ์ด (แต้มการ์ด → เลเวล: LV.pts ของ bl_arts.js:101)
      b.arts = (Array.isArray(b.arts) ? b.arts : []).slice(0, 2).map((x) => (D.cards.some((c) => c.id === x && c.a) ? x : null)); while (b.arts.length && !b.arts[b.arts.length - 1]) b.arts.pop(); if (!b.arts.length) delete b.arts;
      const al0 = o(b.artLv); b.artLv = {}; for (const k of Object.keys(al0)) if (D.cards.some((c) => c.id === k)) { const v = n(al0[k], 1, 10, 1) | 0; if (v > 1) b.artLv[k] = v; } if (!Object.keys(b.artLv).length) delete b.artLv;
      b.cards = (Array.isArray(b.cards) ? b.cards : []).slice(0, 3).map((x) => (D.cards.some((c) => c.id === x) ? x : undefined));
      delete b.pbuf; // (รอบ P3 หัวหน้าสั่ง: ตัดบัฟจากเพื่อน — รหัสเก่าที่มี pbuf เปิดได้ ค่าถูกทิ้ง)
      const ex0 = o(b.extra); b.extra = {}; for (const k in ex0) if (/^[a-zA-Z_]+$/.test(k)) { const v = n(ex0[k], -1e4, 1e4, 0); if (v) b.extra[k] = v; }
      // (รอบ P3 หัวหน้าสั่ง: แล็บคิดแค่ตัวเราเอง — ตัดปาร์ตี้ (จำนวนคน/คนโดนตี/HP เพื่อน) · รหัสเก่าที่มี n/hurt/hpF เปิดได้ ค่าพวกนั้นถูกทิ้ง)
      const p = o(b.party); b.party = { thr: n(p.thr, 10, 100, 90),
        dmgIn: p.dmgIn == null || p.dmgIn === '' ? null : n(p.dmgIn, 0, 1e7, null), mode: ['heal', 'dmg'].includes(p.mode) ? p.mode : undefined };
      const t = o(b.tgt); b.tgt = { mode: t.mode === 'mon' && MON[t.key] ? 'mon' : 'dummy', key: MON[t.key] ? t.key : '', n: n(t.n, 1, 5, 1) === 5 ? 5 : 1 }; if (t.r != null && b.tgt.n > 1) { const r = n(t.r, 1, b.tgt.n, b.tgt.n) | 0; if (r < b.tgt.n) b.tgt.r = r; } if (t.boss) b.tgt.boss = 1;
      if (t.front != null) { const f = n(t.front, 0, 100, 100) | 0; if (f < 100) b.tgt.front = f; } // (รอบ P3: มอนโล่ — % ของฮิตที่ตีจากด้านหน้า)
      if (['day', 'night'].includes(b.night)) { /* (รูนจันทร์: กลางวัน/กลางคืน ตั้งเอง) */ } else delete b.night;
      b.food = (Array.isArray(b.food) ? b.food : []).filter((x) => typeof x === 'string' && (D.dishes || []).some((f) => f.id === x)).slice(0, 2);
      if (!b.food.length) delete b.food;
      if (typeof b.coat !== 'string' || !D.el.includes(b.coat)) delete b.coat;
      // the bag from the import code (feature "จัดชุดจากไอเทมที่มี"): item id, refine, option rows [kind, value, sub, tier], its own rolls
      if (Array.isArray(b.bag)) b.bag = b.bag.filter((x) => x && typeof x.i === 'string' && D.items[x.i]).slice(0, 400).map((x) => {
        const y = { i: x.i, r: n(x.r, 0, 20, 0) | 0, o: (Array.isArray(x.o) ? x.o : []).filter((r) => Array.isArray(r) && D.opts[r[0]]).slice(0, 6).map((r) => [r[0], n(r[1], -1e4, 1e4, 0), typeof r[2] === 'string' && /^[a-z_]{2,16}$/.test(r[2]) ? r[2] : null, n(r[3], 0, 2, 0) | 0]) };
        if (x.rv && typeof x.rv === 'object') { const rv = {}; for (const k in x.rv) if (/^[a-zA-Z_]+$/.test(k)) rv[k] = n(x.rv[k], -1e4, 1e4, 0); y.rv = rv; }
        if (x.dm) { const dm = n(x.dm, 50, 200, 0); if (dm && dm !== 100) y.dm = dm; } // (a weapon copy's damage roll in %: NC.ItemRoll dm)
        if (typeof x.u === 'string' || typeof x.u === 'number') y.u = String(x.u).slice(0, 40);
        return y; });
      else delete b.bag;
      b.stacks = b.stacks === 0 ? 0 : 1; b.mir = b.mir && b.sk && (b.sk.bi_miracle | 0) > 0 ? 1 : 0; b.awake = b.awake ? 1 : 0; b.rules = { prMatk: o(b.rules).prMatk === 0 ? 0 : 1 };
      const liveNums = (L, keys) => { const y = {}; for (const k of keys) if (L[k] != null) y[k] = Array.isArray(L[k]) ? L[k].slice(0, 2).map((x) => n(x, -1e9, 1e9, 0)) : n(L[k], -1e9, 1e9, 0); return y; };
      if (b.live) { const L = o(b.live), y = liveNums(L, ['matk', 'maxHp', 'healK', 'int', 'bagN']);
        // the server's own sheet of the hero (NC.OnlineWorld.snap.self.derived), as the import carried it
        if (L.srv && typeof L.srv === 'object') { y.srv = liveNums(o(L.srv), SRV_KEYS); const md = o(o(L.srv).mods); const mm = {}; for (const k in md) if (/^[a-zA-Z_]{1,24}$/.test(k) && Number.isFinite(+md[k])) mm[k] = +md[k]; if (Object.keys(mm).length) y.srv.mods = mm; }
        if (L.taint && typeof L.taint === 'object') { const t = {}; for (const sl of SLOTS) { const v = L.taint[sl]; if (typeof v === 'string') t[sl] = v.slice(0, 60); else if (v && typeof v === 'object') { const nm = v.n || v.th || v.k; if (typeof nm === 'string') t[sl] = { n: nm.slice(0, 60) }; } } if (Object.keys(t).length) y.taint = t; }
        // (which buff list the import set the build from: 's' the server's snap.self.buffs, 'c' the page's p.buffs)
        if (L.bf && typeof L.bf === 'object') y.bf = { src: L.bf.src === 's' ? 's' : 'c', bless: n(L.bf.bless, 0, 9, 0) };
        b.live = y; }
      return b;
    }
    // the server sheet's fields the import keeps (NC.OnlineWorld.snap.self.derived) and the lab can set beside its own
    const SRV_KEYS = ['matk', 'maxHp', 'maxSp', 'str', 'agi', 'vit', 'int', 'dex', 'luk', 'batk', 'watk', 'aspd', 'aspdMul', 'castPct', 'cdr', 'mdef', 'def', 'flee', 'hit', 'crit', 'healK', 'vdef', 'pdodge'];
    function defaultBuild(jobId, lv) {
      const j = J[jobId] || D.jobs[0];
      const L0 = Math.max(j.t >= 3 ? 80 : 1, lv || 60); // (ขั้น 3 เปลี่ยนอาชีพได้ที่ Lv 80)
      const b = { v: 1, job: j.id, lv: L0, jlv: j.t >= 3 ? 20 : j.t === 2 ? 40 : j.t === 1 ? 30 : 10, base: { str: 5, agi: 5, vit: 5, int: 5, dex: 5, luk: 5 },
        sk: {}, auto: null, off: [], eq: {}, rows: [], runes: {}, cards: [], buffOff: [], extra: {},
        party: { dmgIn: null, thr: 90 }, tgt: { mode: 'dummy', n: 1 }, mir: 0, awake: 0, rules: { prMatk: 1 } };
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
    // ความทนทาน (รอบ P3): หลอดหมด = ค่าของชิ้นและตีบวกของชิ้นนั้นเหลือครึ่ง (online/durability.js = cas_c412a3154a2a.js:3, :71 "ความทนหมด: พลังของชิ้นนี้เหลือครึ่ง")
    // ตัวคูณ k = s2view economy.durability.k (0.5) · NC.durK ไม่อยู่ใน client (เส้นโค้งระหว่าง 1–99% ไม่รู้: ถือว่าเต็มกำลังจนหลอดหมด = ประมาณ)
    const durK = (b, sl) => (b && b.dur && b.dur[sl] === 0 && !String(sl).startsWith('acc') ? ((D.p3 && D.p3.dur && D.p3.dur.k) || 0.5) : 1);
    function gearOf(b) {
      const g = {}, worn = [], setN = {}, L = loadoutOf(b);
      let W = null;
      for (const sl of SLOTS) {
        const id = b.eq && b.eq[sl]; const it = id && D.items[id]; if (!it) continue;
        worn.push({ sl, id, it });
        if (sl === 'weapon') W = it;
        if (it.set) setN[it.set] = (setN[it.set] || 0) + 1;
        if (sl === 'shield' && !L.sh) continue; // (อาวุธสองมือ: ค่าของโล่ไม่นับ)
        const dk = durK(b, sl); // (รอบ P3: หลอดทนทานหมด ค่าของชิ้นเหลือ ×k: items.js = cas_ae4c9d68b9b3.js:240-241 st[k] += s[k] × dk)
        add(g, it.st, dk); if (b.rv && b.rv[sl]) add(g, b.rv[sl], dk); // (ค่าสุ่มของชิ้นนี้ เช่น HP −4)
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
        if (id === 'rp_souls' && b._dyn && b._dyn.souls != null) { const o = at(s.passS, lv) || {}, n0 = b._dyn.souls; put({ atk: (o.atk || 0) * n0 / 20, aspd: n0 >= 20 ? (o.aspd || 0) : 0 }, s.n + ' (' + n0 + ' ดวง)'); continue; } // (ATK = วิญญาณ × (1 + 0.2×เลเวล)% · Lv10 ครบ 20 ดวง ความเร็ว +20: j3b:783)
        const full = b.stacks !== 0 && (s.passS || s.passSW); // (สกิลที่ขึ้นกับสแตก เช่น วิญญาณ: คิดตอนสแตกเต็ม)
        const P = full ? s.passS : s.pass, PW = full ? s.passSW : s.passW;
        if (P) put(at(P, lv), s.n + (full ? ' (สแตกเต็ม)' : ''));
        if (PW && wt && PW[wt]) put(at(PW[wt], lv), s.n + (full ? ' (สแตกเต็ม)' : ''));
      }
      // own buffs (on unless switched off), blessing family never adds up (รอบ P3: บัฟจากเพื่อนตัดออก — แล็บคิดแค่ตัวเรา)
      const bufs = {};
      for (const id of j.sk) { const s = sk(id), lv = lvU(b, id); if (s && s.k === 'buff' && lv && !(b.buffOff || []).includes(id) && (s.buff || s.buffW || s.buffS || s.buffSW)) bufs[id] = { lv, who: 'self' }; }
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
        if (id === 'rp_shroud' && b._dyn && b._dyn.souls != null) o.taken = Math.min(25, lv * b._dyn.souls); // (รับดาเมจลด min(25, เลเวล × วิญญาณ)%)
        if (id === 'bi_clementia' || id === 'bi_canto') { const ex = Math.floor((bufs[id].who === 'self' ? b.jlv : 0) / 10); for (const k of ['str', 'int', 'dex', 'agi']) if (o[k]) o[k] += ex; }
        put(o, s.n);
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
      if (W && ref) put({ atk: 4 * ref * durK(b, 'weapon') }, 'ตีบวกอาวุธ +' + ref + (durK(b, 'weapon') < 1 ? ' (หลอดทนทานหมด ×' + durK(b, 'weapon') + ')' : '')); // (refine.js :62 m.atk += 4 × ref × durK)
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
        if (S.h && n >= 3) for (const a of S.h) fx.push(Object.assign({ from: 'เซ็ต ' + sid }, a)); // (รอบ P3: ผลตอนตีของเซ็ต opener/charge/night/vsRace/vsBig: setfx.js + wabil.js ผ่าน NC.gearFx)
      }
      // cards (P slots: the strongest of the same key only)
      // (รอบ P1: ส่วนติดตัวของพาสซีฟการ์ดในช่องที่เปิดแล้ว ค่าเดียวกันนับใบแรงสุด → คีย์ของตัวละคร: apMods bl_arts.js:657-672)
      put(apModsOf(b), 'การ์ด');
      // the awakening's perk (class 3) while awake
      const c3 = D.c3[b.job];
      if (b.awake && c3) { const pk = c3Perk(b); if (pk) put(pk, 'ร่างตื่น Lv ' + (c3.aw ? lvOf(b, c3.aw) : 1)); } // (perk(lv) ของร่างตื่น: class3_skills_a/b/c.js · build_lab_data.py perkL)
      if (b._dyn && b._dyn.m) { const mm = Object.assign({}, b._dyn.m); delete mm._souls; if (Object.keys(mm).length) put(mm, 'ระหว่างสู้'); } // (รอบ P2: ลูกปราณ เกียรติ ระบำ เพลง)
      // a meal and a drink (cooking.js DISHES: one food and one drink at a time; atk / matk %, taken, hpReg / spReg %)
      { const seen = {}; for (const id of (Array.isArray(b.food) ? b.food : [])) { const f = (D.dishes || []).find((x) => x.id === id); if (f && !seen[f.dr]) { seen[f.dr] = 1; put(f.b, 'อาหาร ' + f.n); } } }
      p3Mods(b, gear, put);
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
    const nz = (v) => (Number.isFinite(v) ? v : 0);
    // ---- NC.S2Sheet.apply, ported line by line (online/s2sheet.js = data/ncsrc-20261204-1931/cas_e3e3eb34fd20.js lines 28-67, the same
    // lines as the server's season2_combat.go s2Derive): the season-2 server sheet over a season-1 one. d = the season-1 sheet
    // { str agi vit int dex luk, ranged, batk, watk, matk, mods.matk, aspdMul, maxHp, vdef, crit, pdodge }; W = { magic, dmg, aspd };
    // K = the server's sw; AS = NC.ASPD_STAT; pct = bookPct; sm = mg_staffmastery's level; ls = wl_swing's level
    const STAFF_MATK = 0.02; // (s2sheet.js l.28: 2% a level, Lv10 20%)
    function s2apply(d, lv, W, wt, K, AS, pct, sm, ls) {
      if (!d || !K || !Array.isArray(d.watk) || !Array.isArray(d.matk)) return d;                                   // l.30
      const o = Object.assign({}, d), L = lv || 1, cap0 = Math.min(K.capMax, K.cap0 + K.capLv * L);                // l.31
      const ef = (v) => Math.min(v, cap0) + K.over * Math.max(0, v - cap0);                                         // l.32
      const str = nz(d.str), agi = nz(d.agi), vit = nz(d.vit), int = nz(d.int), dex = nz(d.dex), luk = nz(d.luk);   // l.33
      const magicW = !!(W && W.magic), dmg = W && Array.isArray(W.dmg) && W.dmg.length === 2 ? W.dmg : null;        // l.34
      const main = d.ranged ? dex : str, side = d.ranged ? str : dex;                                                // l.36 ATK
      const liveB = main + Math.floor(main / 10) ** 2 + Math.floor(side / 5) + Math.floor(luk / 5);
      o.batk = R(nz(d.batk) - liveB + K.atk * ef(main) + K.lv * L);
      const f = K.w1 ? K.w1[wt] : undefined;                                                                         // l.40 weapon
      if (f !== undefined && !magicW && f !== 1) o.watk = [R(d.watk[0] * f), R(d.watk[1] * f)];
      const liveM = int + Math.floor(int / 7) ** 2 + int + Math.floor(int / 5) ** 2;                                // l.43 MATK
      const m0 = nz(d.mods && d.mods.matk), pk = pct > 0 ? (1 + (m0 + pct) / 100) / (1 + m0 / 100) : 1;
      const mk = liveM > 0 ? (R(d.matk[0] * pk) + R(d.matk[1] * pk)) / liveM : 1, M = K.matk * ef(int) + K.lv * L;
      const wm = magicW ? 1 : nz(K.wm && K.wm[wt]), w0 = wm > 0 && dmg ? dmg[0] * wm : 0, w1 = wm > 0 && dmg ? dmg[1] * wm : 0;
      o.matk = [R((M * (1 - K.matkRoll) + w0) * mk), R((M * (1 + K.matkRoll) + w1) * mk)];
      if (sm > 0 && (wt === 'staff' || wt === 'orb')) { const a = R(o.batk * STAFF_MATK * sm); o.matk = [o.matk[0] + a, o.matk[1] + a]; } // l.49
      if (ls > 0 && wt === 'lantern') { const a = R(Math.max(0, agi)); o.matk = [o.matk[0] + a, o.matk[1] + a]; }               // l.50
      const S = AS || { agi: 0.008, dex: 0.0015, cap: 2 };                                                           // l.52 speed
      const liveA = Math.min(S.cap, 1 + agi * S.agi + dex * S.dex), newA = Math.min(K.aspdCap, 1 + K.aspd * ef(agi));
      if (liveA > 0 && d.aspdMul) {
        o.aspdMul = Math.min(K.allAspdCap, (d.aspdMul * newA) / liveA);
        o.aspd = Math.min(190, R(200 - 50 / (((W && W.aspd) || 1) * o.aspdMul)));
      }
      if (d.maxHp) o.maxHp = R((d.maxHp * (1 + K.hp * ef(vit))) / (1 + K.hp * vit));                                // l.60 HP, DEF, crit, dodge
      o.vdef = Math.max(0, nz(d.vdef) - Math.floor(vit * 0.5 + (vit * vit) / 200));
      o.crit = R(nz(d.crit) - 0.3 * luk + K.crit * ef(luk));
      o.pdodge = Math.max(0, nz(d.pdodge) - (1 + Math.floor(luk / 10)));
      return o;
    }
    // ---- NC.S2Sheet.bookPct (s2sheet.js lines 72-80): the MATK % a weapon type with wm (the book) gets as a magic weapon does:
    // 20 for each time over the type's starter weapon, 4 a refine level, × wm. a0 = the starter's average damage (D.starter)
    function bookPct(W, wt, K, a0, ref) {
      const wm = W && !W.magic && K.wm ? nz(K.wm[wt]) : 0;
      if (!(wm > 0)) return 0;
      const a = W && Array.isArray(W.dmg) ? (W.dmg[0] + W.dmg[1]) / 2 : 0, b0 = a0 || a;
      const pct = (20 * Math.max(0, a / b0 - 1) + 4 * (ref || 0)) * wm;
      return pct > 0 ? pct : 0;
    }
    // the server params this build is worked with: the lab's defaults (lab-data "sw", read live 5 Dec 2026), the game's own when the
    // build came from the game with them (NC.OnlineS2.view.sw), and on top the formulas tab's edits
    function swOf(b) {
      if (!b || !b.sw) return D.sw;
      const K = Object.assign({}, D.sw, b.sw, { w1: Object.assign({}, D.sw.w1, b.sw.w1 || {}), wm: Object.assign({}, D.sw.wm, b.sw.wm || {}) });
      for (const k in OVR) if (k.startsWith('sw.')) K[k.slice(3)] = OVR[k];
      return K;
    }
    function derive(b) {
      const j = J[b.job], L = b.lv | 0, gear = gearOf(b), { m, src, fx } = modsOf(b, gear), g0 = gear.g, sw = swOf(b);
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
      // the season-1 ATK (stats.js deriveFrame: main + (main/10)² + side/5 + LUK/5, mastery 4 a level, flat ATK of the mods)
      const side = ranged ? 'str' : 'dex';
      const batk1 = S[main] + Math.floor(S[main] / 10) ** 2 + Math.floor(S[side] / 5) + Math.floor(S.luk / 5) + lvM * 4 + R(m.batk || 0);
      const magicW = !!W.mg;
      const blessK = Math.max(b.mir ? 1.15 : 1, (b._dyn && b._dyn.bless) || 1); // (พรปาฏิหาริย์กับเพลงเร่งจังหวะ: ใช้ค่ามากสุด ไม่คูณกัน j3b tempo)
      const atkMul = (1 + (g.atk || 0)) * blessK;
      const skillMul = 1 + (g.skill || 0);
      // MATK: season-1 [INT + ⌊INT/7⌋², INT + ⌊INT/5⌋²] × (1 + MATK%) rounded, its ratio to the raw one carries every % into
      // the season-2 base (1.6 eff(INT) + 0.6 L) ±10% + weapon dmg × wm (s2sheet.js apply)
      const I = S.int, raw = [I + Math.floor(I / 7) ** 2, I + Math.floor(I / 5) ** 2];
      let s1 = m.matk ? raw.map((v) => R(v * (1 + m.matk / 100))) : raw.slice();
      if (blessK !== 1) s1 = s1.map((v) => R(v * blessK));
      const M = sw.matk * eff(S.int, L, sw) + sw.lv * L;
      const wm = magicW ? 1 : ((sw.wm && sw.wm[wt]) || 0);
      // the book's MATK % (s2sheet.js bookPct): the copy's own damage (NC.ItemRoll.held: b.wdmg), the worn copy's refine
      const wref = !W.ni ? (b.ref && b.ref.weapon) || 0 : 0;
      const wpct = W.dmg ? bookPct({ magic: magicW, dmg: wdmg }, wt, sw, D.starter[wt], wref) : 0;
      const smLv = lvU(b, 'mg_staffmastery'), lsLv = lvU(b, 'wl_swing');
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
      const hp1 = hp; // (the season-1 sheet's maxHp: s2apply puts VIT' in place of VIT)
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
      // attack speed: the stats' share (NC.ASPD_STAT) × aspd% (cap 2.5) × the free hand / paladin (weapons.js), then
      // the S2 share in place of the stats' one, all of it allAspdCap at most
      const AS = D.aspdStat || { agi: 0.004, dex: 0.001, cap: 1.5 }, ACAP = D.aspdCap || 2.5;
      const liveA = Math.min(AS.cap, 1 + S.agi * AS.agi + S.dex * AS.dex);
      let a1 = liveA;
      if (m.aspd) a1 = Math.min(ACAP, a1 * (1 + m.aspd / 100));
      let wk = 0; if (gear.L.T.h === 1 && gear.L.T.m && !gear.L.sh) wk += 5; if ((b.job === 'paladin' || j.path.includes('paladin')) && !gear.L.sh) wk += 10;
      if (wk) a1 = Math.min(ACAP, a1 * (1 + wk / 100));
      // ---- the season-1 sheet, then the server's season-2 sheet over it (s2apply = NC.S2Sheet.apply) ----
      const sh1 = { str: S.str, agi: S.agi, vit: S.vit, int: S.int, dex: S.dex, luk: S.luk, ranged, batk: batk1, watk: wdmg.slice(), matk: s1.slice(),
        mods: { matk: m.matk || 0 }, aspdMul: a1, maxHp: hp1, vdef: (m.vdef || 0) + Math.floor(S.vit * 0.5 + (S.vit * S.vit) / 200),
        crit: c1, pdodge: Math.max(0, m.pdodge || 0) + 1 + Math.floor(S.luk / 10) };
      const s2 = s2apply(sh1, L, { magic: magicW, dmg: W.dmg ? wdmg : null, aspd: W.as || 1 }, wt, sw, D.aspdStat, wpct, smLv, lsLv);
      const batk = s2.batk, watk = s2.watk, matk = s2.matk, maxHp = s2.maxHp, crit = s2.crit, aspdMul = s2.aspdMul, aspd = s2.aspd;
      const pk = wpct > 0 ? (1 + ((m.matk || 0) + wpct) / 100) / (1 + (m.matk || 0) / 100) : 1;
      const mm = raw[0] + raw[1] > 0 ? (R(s1[0] * pk) + R(s1[1] * pk)) / (raw[0] + raw[1]) : 1; // (MATK's % multiplier on the season-2 base: the hits read it)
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
      // เคลือบอาวุธ (น้ำมันธาตุ bl_oil_<ธาตุ> online: the server's buff): the weapon's element while it lasts (ประมาณ: which one wins over a skill's enchant is the server's)
      if (b.coat && D.el.includes(b.coat)) atkEl = b.coat;
      // defence (stats.js deriveFrame, then season 2's sheet takes VIT's soft DEF and LUK's perfect dodge out: s2sheet.js apply)
      const robe = b.eq && D.items[b.eq.robe];
      const def = { flee: L + S.agi + (g.flee || 0), mdef: Math.min(90, g.mdef || 0), vdef: s2.vdef, imdef: Math.floor(S.int * 0.5) + (m.imdef || 0),
        pdodge: s2.pdodge, armorEl: (robe && robe.el) || 'neutral', hpRegen, spRegen,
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
      return Object.defineProperty({
        job: j, L, S, cap: cap(L, sw), atkEl, eff: ST.reduce((o, k) => (o[k] = eff(S[k], L, sw), o), {}), s1: sh1, sw, aspd, W, wt, wdmg, ranged, magicW,
        batk, watk, atkMul, skillMul, M, wm, wpct, mm, matk, matkAvg: (matk[0] + matk[1]) / 2, blessK,
        maxHp, maxSp, hit: L + S.dex + (g.hit || 0), crit, critDmg: Math.min(100, m.critDmg || 0),
        aspdMul, cdr, castRed, castRow, castFixed0: !!m.castFixed0, acdCut, acdRow: Math.min(50, m.acd || 0), healK, elDmg,
        pen: Math.min(50, m.pen || 0), mpen: Math.min(50, m.mpen || 0), bossDmg: m.bossDmg || 0,
        pierceDef: m.pierceDef || 0, pierceMdef: m.pierceMdef || 0, powK, newbieK, fx, loadout: gear.L, basicJobK, carry, basicM, res: resOf(b, j),
        taken: Math.min(80, m.taken || 0), def: m.unlimit ? 0 : Math.min(90, g.def || 0), vsDark: m.vsDark || 0, dbl: m.dbl || 0, leech: m.leech || 0,
        mods: m, src, gear, lv: { mastery: lvM, body: lvBody, mind: lvMind },
        // SP ที่สกิลกิน: × max(0.3, 1 − spCost%) (skills.js = cas_c99ae04a836d.js:364) · ดูดเลือดของการ์ด: min(10, apLeech)% ของฮิตตัวเอง (bl_arts.js:716)
        spCostK: Math.max(0.3, 1 - (m.spCost || 0) / 100), apLeech: Math.min(10, m.apLeech || 0),
        flee: def.flee, mdef: def.mdef, vdef: def.vdef, imdef: def.imdef, pdodge: def.pdodge, armorEl: def.armorEl, hpRegen: def.hpRegen, spRegen: def.spRegen, leechPct: def.leechPct,
        // รอบ P3: คูลดาวน์ยาวขึ้นจากเรลิกระฆัง/บอร์ดจังหวะดาบ (คำเซิร์ฟเวอร์)
        cdK: (relicOn(b, 'bell') ? 1 + numIn(relicTx('bell').price) / 100 : 1) * (ksN(b, 'rhythm') >= ksMost() ? 1 + numIn(ksTx('rhythm').price) / 100 : 1),
      }, '_b', { value: b, enumerable: false });
    }

    // ---------------- the target (stats.js monsterStats + its wraps: fleeease, monscale, balance_1018, endgame_audit) ----------------
    function baseHp(lv) { const A = D.hpA; lv = Math.max(1, Math.min(99, lv)); for (let i = 1; i < A.length; i++) { const [l0, h0] = A[i - 1], [l1, h1] = A[i]; if (lv <= l1) return Math.round((h0 + (h1 - h0) * (lv - l0) / (l1 - l0)) / 5) * 5; } return A[A.length - 1][1]; }
    const along = (pts, lv) => { if (!pts || !pts.length) return 1; if (lv <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) { const [l1, k1] = pts[i], [l0, k0] = pts[i - 1]; if (lv <= l1) return k0 + ((k1 - k0) * (lv - l0)) / (l1 - l0); } return pts[pts.length - 1][1]; };
    // o: { lv, n } in place of the monster's own level and the swarm size (ยืนรับได้กี่วิ: 5 monsters of the hero's level)
    function targetOf(b, o) {
      const t = b.tgt || {}; let lv = b.lv, el = 'neutral', K = [1, 1, 1, 1, 1, 1], ar = null, n = t.n || 1, name = 'หุ่นทดสอบ', map = '', id = '', ae = 'neutral', ai = 'melee', mg = 0, ic = null;
      const mo0 = t.mode === 'mon' && MON[t.key] ? MON[t.key] : null;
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
        hp, atkR: atk, atk: (atk[0] + atk[1]) / 2, dummy: t.mode !== 'mon', boss: !!t.boss || !!BOSS_IDS[id], hit: Math.round(lv + lv * dexK), atkEl: ae, ai, mg, ic,
        // มอนในระยะของสกิลวงกว้าง (รอบ P1): สกิลวงโดน min(มอนในระยะ, ฝูง) · การ์ด "สกิลวงกว้างขึ้น" ขยายวง ×(1 + area%) (สูงสุด 30%: bl_arts.js:727-730) → มอนในวง ∝ พื้นที่ (ประมาณ)
        r: Math.max(1, Math.min(n, (o && o.r) || t.r || n)), inR: Math.max(1, Math.min(n, (o && o.r) || t.r || n)), areaK: 1,
        // รอบ P3: เผ่า (NC.raceOf wabil.js:36) ขนาด (NC.monSize :43: บอสหรือรัศมี ≥ 34 ใหญ่ · ≤ 22 เล็ก) มอนโล่ (kind shield) สกิลมอน (หลบ/ขี้ตื่น: ofOn)
        race: mo0 ? mo0.rc : null, size: t.boss || BOSS_IDS[id] ? 'big' : mo0 ? (mo0.r >= 34 ? 'big' : mo0.r <= 22 ? 'small' : 'mid') : 'mid',
        shield: !!(mo0 && mo0.ai === 'shield'), front: (t.front != null ? t.front : 100) / 100, ms: (mo0 && mo0.ms) || [], close: !!(o && o.close) };
    }
    const withArea = (tg, d) => { const A = Math.min(30, (d.mods && d.mods.area) || 0); if (!(A > 0) || tg.n <= 1) return tg; const k = 1 + A / 100; return Object.assign({}, tg, { areaK: k, inR: Math.min(tg.n, tg.r * k * k) }); };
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
        const pk = (1 - d.mpen / 100) * (1 - Math.min(100, d.pierceMdef + (o.pierce || 0)) / 100), md = tg.mdef * pk, im = tg.imdef * (1 - d.mpen / 100);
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
        const pk = (1 - d.pen / 100) * (1 - Math.min(100, d.pierceDef + (o.pierce || 0)) / 100), def = tg.def * pk, vdef = tg.vdef * (1 - d.pen / 100);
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
      let p3e = false; for (const [x, why, e] of p3Hit(d._b, d, tg, o, rg ? rg.pc : 0)) { mulBy(x, why); if (e) p3e = true; } // (รอบ P3: เผ่า/ขนาด/กลางคืน คราบ เรลิก บอร์ด ปาร์ตี้ มอนโล่ มอนหลบ)
      const fo = flat ? flat * (k / kIn) : 0; // (ส่วนบวกตรงโดนเฉพาะตัวคูณชั้นนอก)
      if (k !== 1 || fo) { v = v * k + fo * pLand; steps.push(['× ' + kk.join(' × '), Math.round(v)]); }
      if (rg) { rg.lo = rg.lo * k + fo; rg.hi = rg.hi * k + fo; rg.clo = rg.clo * k + fo; rg.chi = rg.chi * k + fo; }
      return { v, steps, k, rg, p3e };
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
      if (rf) { if (rf.acdK != null) k *= rf.acdK; else { if (rf.acd) k *= 1 - rf.acd / 100; if (rf.acdUp) k *= 1 + rf.acdUp / 100; } } // (รูนเร็ว × รูนหนัก × เฮือกสุดท้าย: bl_runes.js:564-569)
      return +(a * k).toFixed(2);
    }
    function cdOf(d, id, rf, lv) {
      const s = sk(id); let c = ((s.cdL && lv ? at(s.cdL, lv) : s.cd) || 0) * (1 - d.cdr);
      const wb = wskOf(d, id); if (wb && wb.cd) c *= 1 - wb.cd / 100;
      c *= d.cdK || 1; // (รอบ P3: เรลิกระฆัง "คูลดาวน์ทุกสกิลยาวขึ้น 25%" · บอร์ดจังหวะดาบขั้นสุด "คูลดาวน์สกิล +20%" = s2view.builds ฝั่งเซิร์ฟเวอร์)
      if (rf) { if (rf.cdK != null) c *= rf.cdK; else if (rf.cd) c *= 1 - rf.cd / 100; } return c; // (รูนเร็ว: p.cd × c หลังร่าย bl_runes.js:446)
    }
    // ---------------- รูนครบ 77 ชนิด (รอบ P1 สเปก 014): พอร์ตจาก js/bl_runes.js = cas_10070fe45791.js ----------------
    // ค่าของรูนชนิด k ช่อง key ที่ขั้น t (0-2) พร้อมค่าสุ่ม qb (โบนัส) / qd (ข้อเสีย) ของรูนเม็ดนั้น: rolled() bl_runes.js:166-172
    function rolled(R, key, x, qb, qd) {
      const Q = R && R.roll; if (!Q || !(x > 0 || x < 0)) return x;
      const f = key === Q.bonus ? 1 + (qb || 0) : key === Q.bad ? 1 - (qd || 0) : null; if (f == null) return x;
      return (key === Q.bonus ? Q.bonusMode : Q.badMode) === 'mul' ? x * f : 1 + (x - 1) * f;
    }
    const rv = (R, key, t, qb, qd) => { const a = R && R.x && R.x[key]; if (!a) return 0; return rolled(R, key, a[Math.min(a.length - 1, t | 0)], qb, qd); }; // (vr: bl_runes.js:297)
    // สัดส่วนเวลากลางคืน (รูนจันทร์): นาฬิกาเกม cas_05f44ad93596.js (ชั่วโมง 7–17.5 เดิน ×3.5, ก่อน 5 / หลัง 19.5 ×1, ที่เหลือ ×1.5) และกลางคืน =
    // ก่อน 6.25 หรือหลัง 18.25 (cas_aa2f6a7a6ecc.js:49-54) → เวลาจริงที่เป็นกลางคืน 11.1667 / 15.1667 = 0.736 · เวลาของเซิร์ฟเวอร์ไม่ได้อ่าน = ประมาณ
    const NIGHT_SHARE = 0.736;
    const nightOf = (b) => (b && b.night === 'day' ? 0 : b && b.night === 'night' ? 1 : NIGHT_SHARE);
    // ==================== รอบ P3 (สเปก 014 ระยะ 3): ระบบซีซัน 2 และของที่เหลือ ====================
    // ค่าตายตัวมาจาก lab-data.json p3 (build_lab_data.py อ่านจากโค้ดเกม + s2view ของเซิร์ฟเวอร์) · ส่วนที่เป็นฟังก์ชันพอร์ตทีละบรรทัดด้านล่าง
    // สัดส่วนเวลากลางคืนของ "เกรดราตรี": NC.isNightNow (daynight.js = cas_05f44ad93596.js:15,22: nightK ≥ 0.5 = ก่อน 6 หรือหลัง 18.5 ไม่นับดันเจี้ยน)
    // บนนาฬิกาเดียวกับ NIGHT_SHARE → (5 + 1/1.5 + 1/1.5 + 4.5) / 15.1667 = 0.714 · คราบ/เซ็ตใช้ NC.nightK ของ wabil.js (= NIGHT_SHARE 0.736)
    const GRADE_NIGHT = 0.714;
    const gradeNightOf = (b) => (b && b.night === 'day' ? 0 : b && b.night === 'night' ? 1 : GRADE_NIGHT);
    const SLTH = { weapon: 'อาวุธ', shield: 'โล่', hat: 'หมวก', glasses: 'แว่น', top: 'เสื้อ', pants: 'กางเกง', acc1: 'ประดับ 1', acc2: 'ประดับ 2', robe: 'ชุดคลุม', cape: 'ผ้าคลุม' };
    const numIn = (s, i) => +((String(s || '').match(/\d+(?:\.\d+)?/g) || [])[i || 0] || 0); // (ตัวเลขในคำของเซิร์ฟเวอร์ s2view: "ดาเมจ −10%" → 10)
    // คราบที่ติดตัว: ชุดชื่อ ไม่ซ้ำ (traitsOf คืน Set: bl_core.js = cas_5ed372f70920.js:166-178) เฉพาะช่องที่มีของ
    const p3Traits = (b) => { const T = new Set(); for (const sl in (b.taint || {})) if (b.eq && b.eq[sl] && D.items[b.eq[sl]]) T.add(b.taint[sl]); return T; };
    // คลั่งไล่ล่า: ATK +4% ทุก 5 ตัวที่ฆ่า สูงสุด 5 ชั้น หายเมื่อ HP < 50% (bl_core.js:131, :145, :212-216) · หุ่นไม่ตาย = 0 ชั้น · มอนจริง: ถือว่าเต็ม 5 ชั้น (ประมาณ)
    const frenzyN = (b) => (b.tgt && b.tgt.mode === 'mon' ? 5 : 0);
    const ksN = (b, k) => (b.ks && b.ks[k]) | 0, ksMost = () => ((D.p3 && D.p3.ks && D.p3.ks.most) || 3);
    const ksTx = (k) => ((D.p3 && D.p3.ks && D.p3.ks.text && D.p3.ks.text[k]) || {});
    const relicOn = (b, k) => !!(b.relics && b.relics.includes(k));
    const relicTx = (k) => ((D.p3 && D.p3.relics && D.p3.relics.list && D.p3.relics.list[k]) || {});
    // แต้มบอร์ดที่มี: จำนวนเลเวลในตาราง KS_LV ที่ถึงแล้ว (s2builds.js pointsAt :142) — ใช้เตือนเมื่อใส่เกิน
    const ksPoints = (lv) => (((D.p3 && D.p3.ks && D.p3.ks.lv) || []).filter((l) => lv >= l).length);
    function p3Mods(b, gear, put) {
      const P = D.p3; if (!P) return;
      const e = b.eq || {}, nt = nightOf(b), ng = gradeNightOf(b);
      // ตีบวกเกราะ/หมวก/ประดับ: HP +0.5% ต่อขั้นต่อชิ้น · DEF (สาย mg: MDEF) +1 ทุก 2 ขั้น ทั้งคู่ × durK (refine.js = cas_ee9b4eb43490.js:57-73)
      for (const sl of SLOTS) {
        if (sl === 'weapon') continue; const r = (b.ref && b.ref[sl]) | 0, it = e[sl] && D.items[e[sl]]; if (!r || !it || it.ni) continue;
        const k = durK(b, sl), o = { hpPct: 0.5 * r * k }; o[it.ln === 'mg' ? 'mdef' : 'def'] = Math.floor(r / 2) * k;
        put(o, 'ตีบวก' + SLTH[sl] + ' +' + r + (k < 1 ? ' (หลอดทนทานหมด ×' + k + ')' : ''));
      }
      // เกรด "ราตรี" ตอนกลางคืน: อาวุธ ATK/MATK +8 · ชิ้นอื่นรับดาเมจ −3 (gradetier.js = cas_4ad6a6cc2e5d.js:260-270) × สัดส่วนกลางคืน
      for (const sl of SLOTS) if (b.grade && b.grade[sl] === (P.grades || []).length - 1 && e[sl] && D.items[e[sl]]) {
        const why = SLTH[sl] + 'เกรดราตรี (กลางคืน ' + Math.round(ng * 1000) / 10 + '% ของเวลา)';
        if (sl === 'weapon') put({ atk: 8 * ng, matk: 8 * ng }, why); else put({ taken: 3 * ng }, why);
      }
      // คราบ: ค่าคงที่ mods + modsAt(กลางคืน) + modsFn (bl_core.js:186-194) · ค่าตามกลางวัน/กลางคืนเฉลี่ยตามสัดส่วนเวลา
      for (const k of p3Traits(b)) {
        const t = P.traits[k]; let o = Object.assign({}, t.m || {});
        if (k === 'moonblind') o = { crit: 20 * nt, hit: -30 * (1 - nt) };            // (bl_core.js:134 modsAt: n ? { crit: 20 } : { hit: -30 })
        else if (k === 'shadowfoot') o = { flee: 12, taken: -15 * (1 - nt) };     // (:152 modsAt: n ? { flee: 12 } : { flee: 12, taken: -15 })
        else if (k === 'frenzy') o = { atk: 4 * frenzyN(b) };                      // (:145 modsFn: atk 4 × frenzyStacks)
        put(o, 'คราบ ' + t.n);
      }
      // กลุ่มดาว: แต้ม × { atk 1 | taken 0.5 | aspd 1 | matk 1 } (season.js = cas_e08f25b5d63e.js:32-33, :49-54)
      for (const k in (b.stars || {})) { const C = P.cons[k]; if (!C) continue; const o = {}; for (const x in C.m) o[x] = C.m[x] * b.stars[k]; put(o, 'กลุ่มดาว ' + C.n + ' ' + b.stars[k] + ' แต้ม'); }
      // เรลิกกระดองเก่า: รับดาเมจ −20% (คำของเซิร์ฟเวอร์ s2view.builds.relics.list.shell.gain · season2_builds_relics.go ไม่อยู่ใน client = ประมาณ)
      if (relicOn(b, 'shell')) put({ taken: numIn(relicTx('shell').gain) }, 'เรลิก ' + relicTx('shell').n);
      // บอร์ด ทะลวง: เจาะเกราะและเจาะเวท +ksStep% ต่อขั้น · ครบ most ขั้น = ksTop% (online/season2.js = cas_f396e2111704.js:338-357 ksPen; ตัวเลขจาก s2view armour.pierce)
      { const n = ksN(b, 'pierce'); if (n) { const pc = n >= ksMost() ? (P.pierce.ksTop || 0) : n * (P.pierce.ksStep || 0); put({ pierceDef: pc, pierceMdef: pc }, 'บอร์ด ' + (ksTx('pierce').n || 'ทะลวง') + ' ' + n + ' ขั้น'); } }
    }
    // ตัวคูณต่อฮิตของรอบ P3: [ตัวคูณ, คำอธิบาย] ตามลำดับ hook ในเกม (ทุก hook ปัดของตัวเอง: EV ไม่ปัด)
    function p3Hit(b, d, tg, o, pc) {
      const out = [], P = D.p3; if (!P || !b) return out;
      const mul = (k, why, e) => { if (Number.isFinite(k) && k !== 1) out.push([k, why, !!e]); };
      const nt = nightOf(b), direct = !o.dot;
      // ผลอาวุธ/ออฟ/เซ็ตแบบ wabil ที่เดิมไม่นับ (wabil.js = cas_aa2f6a7a6ecc.js:85-93): เผ่า ขนาด กลางคืน
      for (const a of d.fx || []) {
        if (a.t === 'vsRace') { if (!tg.dummy && tg.race === a.race) mul(1 + a.pct / 100, (a.from || 'อาวุธ') + ' แรงกับเผ่า ' + a.race + ' +' + a.pct + '%'); }
        else if (a.t === 'vsBig') { if (tg.size === 'big') mul(1 + a.pct / 100, (a.from || 'อาวุธ') + ' มอนตัวใหญ่/บอส +' + a.pct + '%'); else if (tg.size === 'small' && a.small) mul(1 + a.small / 100, (a.from || 'อาวุธ') + ' มอนตัวเล็ก ' + a.small + '%'); }
        else if (a.t === 'night') mul(1 + (nt * (a.night || 0) + (1 - nt) * (a.day || 0)) / 100, (a.from || 'อาวุธ') + ' กลางคืน +' + a.night + '% (กลางคืน ' + Math.round(nt * 1000) / 10 + '% ของเวลา)', 1);
      }
      // คราบ: hit ของ TRAITS (bl_core.js = cas_5ed372f70920.js:196-206: k *= TRAITS[id].hit(...))
      for (const k of p3Traits(b)) {
        const n = P.traits[k].n;
        if (k === 'nightshade') mul(nt * 1.15 + (1 - nt) * 0.8, 'คราบ ' + n + ' (คืน ×1.15 วัน ×0.8)', 1);             // (:135)
        else if (k === 'glass') mul(1.18, 'คราบ ' + n);                                                          // (:136)
        else if (k === 'lastbreath') { /* (:139 ×1 ตอน HP เต็ม ถึง ×1.5 ที่ HP ≤ 30%: แล็บถือว่า HP เต็ม) */ }
        else if (k === 'biggame') mul(tg.size === 'big' ? 1.15 : tg.size === 'small' ? 0.85 : 1, 'คราบ ' + n + ' (มอน' + (tg.size === 'big' ? 'ตัวใหญ่' : 'ตัวเล็ก') + ')'); // (:140)
        else if (k === 'deeproot') mul(1.2, 'คราบ ' + n + ' (ยืนนิ่ง 2 วิ: แล็บถือว่ายืนตี)', 1);                     // (:142 p._blStill ≥ 2)
        else if (k === 'wisp') mul(1 + 0.15 * 0.4, 'คราบ ' + n + ' (15% ×1.4 = เฉลี่ย ×1.06 · เสีย SP 5 ต่อครั้งที่ติด)'); // (:147)
        else if (k === 'onemind') { if (!o.skill) mul(1.15, 'คราบ ' + n + ' (ตีธรรมดา)'); }                           // (:151)
        else if (k === 'lionheart') mul(0.9, 'คราบ ' + n);                                                       // (:153)
      }
      // เรลิก (คำของเซิร์ฟเวอร์ s2view.builds.relics · ผลจริงอยู่ที่ season2_builds_relics.go ไม่อยู่ใน client = ประมาณ)
      if (relicOn(b, 'pact')) mul(1 + numIn(relicTx('pact').gain) / 100, 'เรลิก ' + relicTx('pact').n + ' +' + numIn(relicTx('pact').gain) + '%', 1);
      if (relicOn(b, 'shell')) mul(1 - numIn(relicTx('shell').price) / 100, 'เรลิก ' + relicTx('shell').n + ' −' + numIn(relicTx('shell').price) + '%', 1);
      for (const k of ['fang', 'storm']) if (relicOn(b, k) && o.skill && direct) mul(1 - numIn(relicTx(k).price) / 100, 'เรลิก ' + relicTx(k).n + ': ตีตรงจากสกิล −' + numIn(relicTx(k).price) + '%', 1);
      if (relicOn(b, 'frost') && (o.el || d.atkEl) === 'fire') mul(1 - numIn(relicTx('frost').price) / 100, 'เรลิก ' + relicTx('frost').n + ': ธาตุไฟ −' + numIn(relicTx('frost').price) + '%', 1);
      // บอร์ด keystone (คำของเซิร์ฟเวอร์ s2view.builds.keystone.text · season2_builds_keystone.go = ประมาณ)
      if (ksN(b, 'dot') >= ksMost() && direct) mul(1 - numIn(ksTx('dot').price) / 100, 'บอร์ด ' + ksTx('dot').n + ': ตีตรง −' + numIn(ksTx('dot').price) + '%', 1);
      if (!o.skill) { const n = Math.min(2, ksN(b, 'rhythm')); if (n) mul(1 + n * numIn(ksTx('rhythm').small) / 100, 'บอร์ด ' + ksTx('rhythm').n + ' ' + n + ' ขั้น: ตีปกติ +' + n * numIn(ksTx('rhythm').small) + '%', 1); // (sq/build.js = cas_cc145d3de5d1.js:103-106: 2 ขั้นย่อยอยู่ต่อใต้ keystone)
        if (ksN(b, 'rhythm') >= ksMost()) { const q = numIn(ksTx('rhythm').gain); if (q > 0) mul(1 + 1 / q, 'บอร์ด ' + ksTx('rhythm').n + ': ตีปกติทุกครั้งที่ ' + q + ' ตีซ้ำ', 1); } }
      if (ksN(b, 'pierce') >= ksMost() && tg.ar === 'flesh') mul(1 - numIn(ksTx('pierce').price) / 100, 'บอร์ด ' + ksTx('pierce').n + ': มอนเกราะเนื้อ −' + numIn(ksTx('pierce').price) + '%', 1);
      // มอนโล่: ตีกายจากด้านหน้า ×0.3 (monkinds.js = cas_206e7f7f944c.js:222-234: ไม่นับเวท/ดาเมจต่อเนื่อง) × สัดส่วนฮิตจากด้านหน้า
      if (tg.shield && !o.magic && direct) mul(1 - 0.7 * tg.front, 'มอนโล่บล็อกด้านหน้า ×0.3 (ตีจากด้านหน้า ' + Math.round(tg.front * 100) + '%)', 1);
      // มอนหลบ: โอกาส clamp(0.4 − (HIT − FLEE)/500, 0.1, 0.4) · ขี้ตื่น (skittish) 0.45 เมื่อเราอยู่ใกล้ < 240 · หลบแล้วเว้น 0.6 วิ (monskills.js = cas_b24580dabc7f.js:332-344; ไม่หลบเวท)
      const close = tg.close || (!d.ranged && !d.magicW); // (ระยะประชิด = อาวุธระยะใกล้ · ยิงไกล/เวทถือว่าอยู่ห่างเกิน 240 = ประมาณ)
      if (!o.magic && !o.sure && tg.ms && (tg.ms.includes('evade') || (tg.ms.includes('skittish') && close))) {
        const ch = tg.ms.includes('skittish') && close ? 0.45 : Math.max(0.1, Math.min(0.4, 0.4 - ((d.hit || 0) - (tg.flee || 0)) / 500));
        const f = ch / (1 + ch * 0.6 * 1); // (เว้น 0.6 วิหลังหลบ: ถือว่าตีมอนตัวนี้ ~1 ครั้ง/วิ = ประมาณ)
        const fe = f * (1 - (pc || 0)); // (ฮิตที่คริไม่หลบ: !(o.crit) :334)
        mul(1 - fe, 'มอนหลบ ' + Math.round(ch * 100) + '% (หลังหลบเว้น 0.6 วิ · คริไม่หลบ → หลบจริง ~' + Math.round(fe * 100) + '%)', 1);
      }
      return out;
    }
    // ตีแรกใส่มอนตัวใหม่ (รอบ P3): เซ็ต opener (เลือดเต็ม) / charge (เดิน 2 วิ) setfx.js = cas_e4afd06015ab.js:221-226 · เรลิกตาเหยี่ยว (คำเซิร์ฟเวอร์)
    // ต่อมอน 1 ตัวที่ตาย 1 ครั้ง (หุ่นไม่ตาย = ไม่นับ) · ดาเมจต่อฮิตเฉลี่ย = ดาเมจตรงทั้งหมด / จำนวนครั้งที่ตี (ประมาณ)
    function p3Open(b, d) {
      const fx = (d.fx || []).filter((a) => a.t === 'opener' || a.t === 'charge'), why = [];
      let k = 1; for (const a of fx) { k *= 1 + a.pct / 100; why.push((a.from || '') + ' ' + (a.t === 'opener' ? 'ตีแรกใส่มอนเลือดเต็ม' : 'เดิน 2 วิแล้วตีแรก (ถือว่าเดินหามอนตัวใหม่ทุกตัว)') + ' +' + a.pct + '%'); }
      let after = 0;
      if (relicOn(b, 'eye')) { const g = numIn(relicTx('eye').gain), q = numIn(relicTx('eye').price); k *= 1 + g / 100; after = q / 100; why.push('เรลิก ' + relicTx('eye').n + ' +' + g + '% · ตีครั้งต่อไป −' + q + '%'); }
      return k === 1 && !after ? null : { k, after, why };
    }
    // ผลของรูนทุกเม็ดบนสกิล id (ช่องที่ปลดแล้วและใส่ได้เท่านั้น): ตัวคูณดาเมจ (ถังโบนัสซีซัน 2) คูลดาวน์ ดีเลย์ ร่ายซ้ำ ลูกยิงเพิ่ม ฮิตเสริม โล่ ฯลฯ
    // rows: [ชื่อ ขั้น, ผล, conf 'c' จากโค้ดเกม / 'e' ประมาณ / 'x' ไม่นับ, เหตุผล]
    function runeFx(b, id, tg) {
      const out = { dmg: 0, cd: 0, acd: 0, acdUp: 0, echo: 0, proj: 0, names: [], rows: [], gain: 1, loss: 1, dmgK: 1, cdK: 1, acdK: 1, echoK: 0, reruns: 0,
        extra: [], curse: 0, shell: 0, share: 0, hpCost: 0, pierce: 0, corrode: 0, tgAdd: 0, conf: 'c', basic: {} };
      const S2 = D.s2b || {}, BK = new Set(S2.bucketRunes || []), n0 = (tg && tg.n) || 1, s = sk(id) || {};
      const row = (R, t, e, c, why) => { out.rows.push([R.n + ' ' + ['I', 'II', 'III'][t], e, c, why || '']); if (c === 'e' && out.conf === 'c') out.conf = 'e'; };
      for (const [, n, t, R, , qb, qd] of runeLive(b, id)) { // (r6: ช่องที่ยังไม่ปลด / รูนที่ใส่ไม่ได้ ไม่มีผล เหมือนเกม)
        const T = R.tiers[Math.min(R.tiers.length - 1, t | 0)], k = R.k, q = (key) => rv(R, key, t, qb, qd);
        out.names.push(n + ' ' + T.t);
        // ตัวคูณดาเมจต่อฮิต (hitRoll ของรูน bl_runes.js:589-620): ส่วนที่เพิ่มของรูนในถังรวมกันได้ไม่เกิน +cap (season2_builds_bucket.go: ฝั่งเซิร์ฟเวอร์)
        const mul = (f, why, c) => { if (!(f > 0) || f === 1) return; if (f > 1 && BK.has(k)) out.gain *= f; else out.loss *= f; row(R, t, (f > 1 ? '+' : '−') + Math.round(Math.abs(f - 1) * 1000) / 10 + '% ดาเมจ', c || 'c', why); };
        switch (k) {
          case 'split': mul(q('k')); out.proj += q('extra'); out.reruns += q('extra'); row(R, t, 'ร่ายซ้ำอีก ' + q('extra') + ' ชุดเบี่ยงมุม (ฮีลด้วย)', 'e', 'ชุดที่เบี่ยงโดนเป้าเดียวกันไหมขึ้นกับระยะ'); break; // (:470 rerun ทั้งสกิล)
          case 'pierce': case 'wide': case 'focus': case 'blood': case 'rush': case 'bloodseal': mul(q('k')); break; // (:602-606, :609, :612)
          case 'heavy': mul(q('k')); out.acdK *= q('c'); out.acdUp += (q('c') - 1) * 100; row(R, t, 'ดีเลย์หลังร่าย ×' + q('c').toFixed(3), 'c'); break; // (:604, ดีเลย์ :567)
          case 'haste': mul(q('dk')); out.cdK *= q('c'); out.acdK *= q('c'); row(R, t, 'คูลดาวน์และดีเลย์ ×' + q('c').toFixed(3), 'c'); break; // (:446 คูลดาวน์, :564-569 ดีเลย์)
          case 'execute': { if (tg && tg.dummy) { row(R, t, 'ไม่มีผลกับหุ่นทดสอบ', 'e', 'หุ่นเลือดไม่ลดถึงเส้น ' + Math.round(q('at') * 100) + '%'); break; }
            const sh = Math.min(1, q('at')); mul(1 + (q('k') - 1) * sh, 'ถือว่าตีจนมอนตาย: ' + Math.round(sh * 100) + '% ของฮิตลงตอนเลือดต่ำกว่าเส้น', 'e'); break; } // (:608)
          case 'moonrite': { const nt = nightOf(b); mul(nt * q('k') + (1 - nt) * q('dk'), 'กลางคืน ' + Math.round(nt * 100) + '% ของเวลา' + (b.night ? '' : ' (นาฬิกาเกม: เวลาเซิร์ฟเวอร์ไม่ได้อ่าน)'), b.night ? 'c' : 'e'); break; } // (:611)
          case 'boil': mul(q('dk'), 'ถือว่า HP เต็ม (เกิน ' + Math.round(q('hi') * 100) + '%)', 'e'); break; // (BL.boilK :528)
          case 'lastgasp': row(R, t, 'ไม่มีผล', 'e', 'ทำงานเมื่อ HP ต่ำกว่า ' + Math.round(q('at') * 100) + '%: ถือว่า HP เต็ม'); break; // (gaspK :524)
          case 'ambush': row(R, t, 'ไม่นับ', 'x', 'แรงขึ้นเฉพาะตีแรกใส่มอนที่ยังไม่สู้: ขึ้นกับจังหวะเจอมอนใหม่'); break;
          case 'echo': out.echoK += q('k'); out.echo += q('k') * 100; row(R, t, 'ร่ายซ้ำหลัง 0.6 วิ ดาเมจ ×' + q('k').toFixed(3) + ' (ฮีลเต็มก้อน)', 'c'); break; // (:477-489 ECHO.k ที่ hitRoll, RUN ซ้ำทั้งสกิล)
          case 'bounce': out.extra.push({ k: q('k'), n: Math.min(Math.max(0, n0 - 1), q('n2')), why: 'เด้ง' }); row(R, t, 'เด้ง ' + q('n2') + ' ครั้ง ×' + q('k').toFixed(2), 'e', 'นับเด้งไปตัวอื่นในฝูงเท่าที่มี'); break;
          case 'cluster': out.extra.push({ k: q('k'), n: Math.min(Math.max(0, n0 - 1), q('n2')), why: 'สะเก็ด' }); row(R, t, 'สะเก็ด ' + q('n2') + ' ลูก ×' + q('k').toFixed(2), 'e', 'นับเฉพาะมอนข้างหลังเป้าเท่าที่มีในฝูง'); break;
          case 'boomerang': out.extra.push({ k: q('k'), n: Math.min(n0, 1), why: 'ทางกลับ' }); row(R, t, 'ทางกลับ ×' + q('k').toFixed(2), 'e', 'ถือว่าทางกลับโดน 1 ตัว'); break;
          case 'skyfall': out.extra.push({ k: q('k'), n: q('n2'), el: 'holy', sure: 1, why: 'ดาวตก' }); row(R, t, 'ดาวตก ' + q('n2') + ' ลูก ×' + q('k').toFixed(2) + ' ศักดิ์สิทธิ์', 'c'); break; // (:465 starfall)
          case 'linger': out.extra.push({ k: q('k'), n: q('d'), why: 'วงค้าง' }); row(R, t, 'วงค้าง ' + q('d') + ' วิ ทุกวิ ×' + q('k').toFixed(2), 'e', 'ถือว่าโดน 1 ตัวต่อวิ (วงรัศมี 110)'); break; // (:463 K.zone 1 วิ)
          case 'curse': out.curse = Math.max(out.curse, q('k')); row(R, t, 'เป้ารับดาเมจทุกแหล่ง ×' + q('k').toFixed(3) + ' 5 วิ', 'c'); break; // (:617, :593)
          case 'corrode': out.corrode = q('k'); row(R, t, 'พิษ 4 วิ ' + Math.round(q('k') * 1000) / 10 + '% ของฮิตต่อวิ', 'e', 'ไม่ซ้อนพิษที่เหลือเกิน 2 วิ'); break; // (:615)
          case 'shell': out.shell = q('k'); row(R, t, 'โล่ ' + Math.round(q('k') * 1000) / 10 + '% HP สูงสุด 8 วิ', 'c'); break; // (:496)
          case 'share': out.share = q('k'); row(R, t, 'เพื่อน ATK ×' + (1 + 0.2 * q('k')).toFixed(3) + ' รับดาเมจ ×' + (1 - 0.2 * q('k')).toFixed(3), 'x', 'ผลกับเพื่อน: แล็บไม่ได้คิดดาเมจเพื่อน'); break; // (:494)
          case 'blood': break;
          case 'apierce': case 'wpierce': out.pierce += q('v'); row(R, t, 'เจาะเกราะ ' + q('v') + '%', 'e', 'กติกาเพดาน +50% ของเซิร์ฟเวอร์'); break;
          // รูนตีปกติ (bl_runes.js:120-132 AA, เซิร์ฟเวอร์ build_runes_aa.go)
          case 'skillrhythm': out.basic.rhythm = q('c'); row(R, t, 'ตีปกติครั้งละ ลดคูลดาวน์สกิล ' + q('c').toFixed(3) + ' วิ (ไม่เกิน 1 วิ/วิ)', 'c'); break;
          case 'leech': out.basic.leech = q('k'); row(R, t, 'ตีปกติดูดเลือด ' + Math.round(q('k') * 10000) / 100 + '% (ไม่เกิน 2.6% HP/วิ)', 'c'); break;
          case 'tempo': out.basic.tempo = 1 + q('k') * (rv(R, 'n2', t) || 5); row(R, t, 'ตีเป้าเดิมเร็วขึ้น ×' + out.basic.tempo.toFixed(3) + ' (ขั้นเต็ม)', 'e', 'ถือว่าตีเป้าเดิมจนขั้นเต็ม'); break;
          case 'rend': out.basic.rend = Math.min(1.5, 1 + q('k') * (rv(R, 'n2', t) || 5)); row(R, t, 'ตีปกติแรงขึ้น ×' + out.basic.rend.toFixed(3) + ' (แผลเต็ม 5 ชั้น)', 'e', 'ถือว่าแผลเต็ม · เพดาน +50%'); break;
          case 'splash': out.basic.splash = { k: q('k'), dk: q('dk') || 1, n: Math.min(Math.max(0, n0 - 1), 4) }; row(R, t, 'กระเซ็น ×' + q('k').toFixed(2) + ' เป้าหลัก ×' + (q('dk') || 1).toFixed(2), 'e', 'นับตัวรอบเป้าเท่าที่มีในฝูง (สูงสุด 4)'); break;
          case 'charge': out.basic.charge = { k: q('k'), n: rv(R, 'n2', t) || 4, max: rv(R, 'extra', t) || 3 }; row(R, t, 'ตีปกติ ' + (rv(R, 'n2', t) || 4) + ' ครั้ง = พลัง 1 ชั้น สกิลถัดไป +' + Math.round(q('k') * 100) + '%/ชั้น', 'c'); break;
          default:
            if (R.s2 && R.x && R.x.s) { // รูนซีซัน 2 (เซิร์ฟเวอร์เล่น): "ตีฝูง/ตีเป้าเดียวแรงขึ้นราว s% เมื่อใส่ทุกสกิล" — ใช้ s กับสกิลนี้
              const txt = T.e || '', crowd = /ตีฝูง/.test(txt), one = /ตีเป้าเดียว/.test(txt), ok = crowd ? n0 > 1 : one ? n0 === 1 : true;
              if (ok) mul(1 + q('s'), 'ตัวเลขราว ๆ ของเกม: ' + (crowd ? 'ตีฝูง' : one ? 'ตีเป้าเดียว' : 'ทุกเป้า'), 'e');
              else row(R, t, 'ไม่มีผลกับเป้าแบบนี้', 'e', crowd ? 'ผลกับฝูง: เป้าตอนนี้ตัวเดียว' : 'ผลกับเป้าเดียว: เป้าตอนนี้เป็นฝูง');
            } else row(R, t, 'ไม่นับ', 'x', { pull: 'ดูดมอนเข้ากลาง ไม่มีดาเมจ', corpse: 'ระเบิดเมื่อมอนตาย: ขึ้นกับจังหวะฆ่า', burn: 'ติดไฟ: ดูแท็บสถานะ', stagger: 'มึน ไม่มีดาเมจ',
              pal: 'สัตว์เรียกอยู่นานขึ้น', bloodsip: 'ทำงานเมื่อ HP ต่ำกว่า 50%', bloodward: 'ทำงานเมื่อ HP ต่ำกว่า 40%', farshot: 'ขึ้นกับระยะยิง', focusfire: 'ขึ้นกับจำนวนลูกที่โดนตัวเดิม',
              rapidbounce: 'ขึ้นกับจำนวนชิ่ง', thornstab: 'แผลหนามดันเจี้ยนรายวัน', deepcut: 'แผลหนามดันเจี้ยนรายวัน', woundburst: 'แผลหนามดันเจี้ยนรายวัน', bloodspread: 'แผลหนามดันเจี้ยนรายวัน',
              woundsip: 'แผลหนามดันเจี้ยนรายวัน', thornmantle: 'แผลหนามดันเจี้ยนรายวัน', recoil: 'ลดดาเมจที่รับ 2 วิ' }[k] || 'ผลที่แล็บยังไม่ได้คิด');
        }
        if (k === 'blood') out.hpCost = q('hp'); // (ใช้ HP แทน SP: ceil(SP × hp) bl_runes.js:200-210 hpCostOf)
      }
      // ถังโบนัส: ส่วนที่รูนเพิ่มรวมกันไม่เกิน +cap ต่อฮิต (s2view.builds.bucket 0.5 · runepouch.js:153 รายชื่อรูนในถัง) — รวมแบบคูณหรือบวกเป็นของเซิร์ฟเวอร์ = ประมาณ
      // รอบ P3 บอร์ดล้นรูน (s2view.builds.keystone.runes: ขั้นย่อย "ผลรูน +5%" · ขั้นสุด "ผลรูนรวม x1.3" ราคา "เพดานต่อดาเมจเหลือ +30%" = bucket.ksCap)
      // การคิดจริงอยู่ฝั่งเซิร์ฟเวอร์ (season2_builds_bucket.go ไม่มีในเครื่อง) → ประมาณ: ขยายเฉพาะส่วนที่รูนเพิ่ม · "เพดานดาเมจเสริม +70%" ยังไม่รู้ว่าใช้กับอะไร = ไม่นับ
      const kRn = ksN(b, 'runes'), kTop = kRn >= ksMost(), BKT = Object.assign({}, (D.p3 && D.p3.bucket) || {}, S2.bucket || {});
      if (kRn && out.gain > 1) { const f = kTop ? (numIn(ksTx('runes').gain) || 1) : 1 + kRn * numIn(ksTx('runes').small) / 100; out.gain = 1 + (out.gain - 1) * f;
        out.rows.push(['บอร์ด ' + (ksTx('runes').n || 'ล้นรูน') + ' ' + kRn + ' ขั้น', 'ส่วนที่รูนเพิ่ม ×' + f.toFixed(2), 'e', 'ประมาณ: สูตรรวมอยู่ฝั่งเซิร์ฟเวอร์']); out.conf = 'e'; }
      const cap = kTop && BKT.ksCap > 0 ? 1 + BKT.ksCap : BKT.cap > 0 ? 1 + BKT.cap : Infinity;
      if (out.gain > cap) { out.rows.push(['ถังโบนัส', 'ส่วนที่รูนเพิ่ม ×' + out.gain.toFixed(3) + ' ติดเพดาน ×' + cap.toFixed(2), 'e', 'season2_builds_bucket.go ฝั่งเซิร์ฟเวอร์']); out.gain = cap; out.conf = 'e'; }
      out.dmgK = out.gain * out.loss; out.dmg = (out.dmgK - 1) * 100;
      out.cd = (1 - out.cdK) * 100; out.acd = Math.max(0, (1 - out.acdK) * 100);
      void s;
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

    // ======================= รอบ P2 (สเปก 014 ระยะ 2): ทุกสกิลของทุกอาชีพ =======================
    // ที่มา: โค้ดเกม snapshot data/ncsrc-20261204-1931 — ชื่อไฟล์ย่อ: v21 = skills_v21.js (cas_1f1985bf3b3e) · sk = skills.js (cas_b6dcb773b688)
    // c2a/c2b/c2c = class2_skills_a/b/c.js (cas_4a4c471ac496 / cas_2d9acf493997 / cas_fdaea938a542) · j3a/j3b/j3c = jobs3_skills_a/b/c.js
    // (cas_8118d6c3caa5 / cas_8f91ea2de6ba / cas_6aa94627d6a5) · arch = jobs3_archmage.js (cas_4bd3f5592d30) · bk = jobs3_berserker.js (cas_cb588c0090b5)
    // c3core = class3_core.js (cas_2eec2b740a70) · c3a/c3b/c3c = class3_skills_a/b/c.js (cas_dc2d962fbbd8 / cas_ccfdb091d94f / cas_9a49c7717e38)
    // kit = skillkit.js (cas_7f7eb50e6d58) · rot = rotiming.js (cas_aca38efb205a) · plan = skillplan.js (cas_963ffd48b9cd)
    const r1 = (v) => Math.round(v * 10) / 10;
    const lvA = (b, id) => lvU(b, id); // (เลเวลที่ใช้ได้กับอาวุธในมือ: NC.skillLv)
    // ---- ตีหลายครั้งต่อการร่าย (แทนค่าประมาณเดิม): [ครั้ง, ×mul, เป้า] เป้า: 'one' ตัวเดียว · 'area' มอนในระยะ · 'up5' สูงสุด 5 ตัว ----
    const MH = {
      mg_firewall: () => ({ p: [[16, 1, 'area']], src: 'emberfx.js = cas_737439b3e54e.js:485-496', e: 'กำแพงยาว 340 กว้าง 92: ถือว่ามอนในระยะยืนบนแนวกำแพง' }),
      venomdust: () => ({ p: [[10, 1, 'area']], src: 'sk:873-881 (5 วิ ทุก 0.5 วิ รัศมี 165)' }),
      sonic: () => ({ p: [[8, 1, 'one'], [1, 2.5, 'area']], src: 'sk:909-933 (8 ครั้งเป้าเดียว + ปิดท้าย ×2.5 รัศมี 160)' }),
      magnus: () => ({ p: [[8, 1, 'area']], src: 'priest_skills.js = cas_5aaa20f69632.js:140-150 (8 ระลอก รัศมี 260)' }),
      dk_roar: () => ({ p: [[5, 1, 'area'], [1, 2.5, 'area']], src: 'c2a:393-401 (5 ระลอก + ระเบิด ×2.5)' }),
      am_trinity: () => ({ p: [[10, 1, 'one']], src: 'arch:267-273 (6 วิ ยิงทุก 0.6 วิ ลูกละตัว)' }),
      wl_soulburn: () => ({ p: [[14, 1, 'up5']], src: 'c2a:673-688 (สูงสุด 5 ตัว ตัวละ 7 วิ ทุก 0.5 วิ)' }),
      sh_shuriken: (lv, tg) => ({ p: [[15, 1, 'area'], [Math.min(3, 10 / Math.max(1, tg.inR)) * (lv >= 5 ? 1.7 : 1), 2.5, 'area']], src: 'ninjastars.js = cas_a48f782d7182.js:459-527',
        e: 'วงดาวกว้าง/หด 2.4 วิ: มอนระยะกลางโดนราว 15 จาก 20 จังหวะ (คิดจากสูตรรัศมี R = 60 + 170 sin) · ดาวกระจาย 10 (Lv5: 17) ลูก ตัวละไม่เกิน 3' }),
      mo_palms: () => ({ p: [[10, 1, 'area']], src: 'c2c:225-230 (10 จังหวะ กรวย 200)' }),
      mo_combo: () => ({ p: [[4, 1, 'area']], src: 'c2c:237-247 (4 จังหวะ กรวย 190)' }),
      sm_bladerain: () => ({ p: [[6, 1, 'area']], src: 'j3a:223-240 (6 ครั้ง รัศมี 90)', e: 'Lv10 ระเบิดรอยดาบ 0.6 ต่อรอย: จำนวนรอยขึ้นกับรอยที่ค้าง ไม่นับ' }),
      sm_float: (lv, tg, d) => { const n = 2 + Math.floor(lv / 4), sw = Math.max(0.2, (d.W.sw || 0.64) / ((d.W.as || 1) * d.aspdMul)); return { p: [[20 * Math.min(n, 1 / sw), 1, 'one']], src: 'j3a:292-311, :387 (20 วิ ดาบ n เล่ม ยิงตามการตีปกติ ไม่เกิน n ครั้ง/วิ)', e: 'ถือว่าตีปกติต่อเนื่องตลอด 20 วิ' }; },
      bk_leap: () => ({ p: [[1, 1, 'area']], src: 'bk:181-189 (ลงพื้น ×BAR_K[แถบเดือด])', e: 'แถบความเดือดไม่จำลอง: ถือว่าใช้ 1 แถบ (×1, ไม่มีวงต่อ)' }),
      im_iceage: () => ({ p: [[8, 1, 'area']], src: 'j3a:985-991 (8 วิ ทุก 1 วิ)', e: 'ทุบน้ำแข็งทุก 2 ครั้งเฉพาะตัวที่แข็ง: ไม่นับ' }),
      bd_twirl: () => ({ p: [[8, 1, 'area']], src: 'j3b:609-619 (2 วิ ทุก 0.25 วิ รัศมี 150)' }),
      rp_storm: (lv, tg, d, b) => { const n = (b && b._dyn && b._dyn.souls != null) ? b._dyn.souls : (b && b.stacks !== 0 ? 20 : 0); return { p: [[12, Math.max(0, n) / 2, 'area']], src: 'j3b:1081-1097 (6 วิ ทุก 0.5 วิ × ดวงวิญญาณ/2)', souls: n }; },
      pp_theatre: (lv, tg) => ({ p: [[8, 1, 'area'], [tg.n > 1 ? 8 : 0, 6, 'area'], [1, 58, 'area']], src: 'ultbuff.js = cas_b631c5890218.js:88-119 (8 วิ ทุกวิ + เพื่อนมอนฟาด ×6 + ปิดม่าน ×58)', e: 'มอนฟาดกันเอง: ถือว่าแต่ละตัวโดน 1 ครั้งต่อวิเมื่อมีมอนมากกว่า 1' }),
      rp_sweep: () => ({ p: [[2, 1, 'area']], src: 'j3b:996-1013 (หมุน 2 รอบ)' }),
      rp_return: (lv) => ({ p: [[lv >= 10 ? 8 : 4, 1, 'area']], src: 'j3b:1036-1066 (เคียว 2 เล่ม (Lv10: 4) โดนขาไป+ขากลับ)', e: 'แนวเคียว: ถือว่ามอนในระยะโดนทุกเล่ม' }),
      wl_wisps: (lv, tg, d, b) => { const n = Math.min(4, 3 + ((b && derive0m(b).wispPlus) || 0)), dur = at(sk('wl_wisps').dur, lv) || 13; return { p: [[n * dur, 1, 'one']], src: 'c2a:612-624 (' + n + ' ดวง ยิงทุก 1 วิ ' + dur + ' วิ)', summon: dur }; },
    };
    let D0M = null; const derive0m = (b) => (D0M && D0M.b === b ? D0M.m : (D0M = { b, m: modsOf(b, gearOf(b)).m }).m);
    // ---- ผลของปลุกพลังขั้น 3 แต่ละแบบ (c3core:39-213): จำนวนฮิต × ส่วนของ mul ต่อครั้งที่ปลุก ----
    // [ฮิตบนเป้า, ฮิตบนตัวอื่น] โดย n = มอนในระยะ (big = ปลุก Lv5+ หรือร่างตื่น)
    const C3FX = {
      pillar: (big, n) => [1, n - 1, 'เสาแสง รัศมี ' + (big ? 120 : 90) + ' (c3core:39-48)'],
      nova: (big, n) => [1, n - 1, 'วงระเบิด รัศมี ' + (big ? 175 : 130) + ' (c3core:49-55)'],
      echo: (big, n) => [1, big ? Math.min(3, n - 1) * 0.5 : 0, 'ฟันซ้ำ + ' + (big ? '3 ตัวรอบ ×0.5' : '-') + ' (c3core:56-73)'],
      rain: (big) => [(big ? 6 : 4) * 0.6, 0, 'ฝน ' + (big ? 6 : 4) + ' ลูก ×0.6 (ถือว่าลูกละตัว) (c3core:87-89)'],
      blades: (big) => [(big ? 6 : 4) * 0.6, 0, 'ดาบตก ' + (big ? 6 : 4) + ' เล่ม ×0.6 (ถือว่าเล่มละตัว) (c3core:199-201)'],
      chain: (big, n) => { if (n <= 1) return [0.6, 0, 'โซ่: ไม่มีตัวอื่น ฟันเป้าเดิม ×0.6 (c3core:107-111)']; let s = 0; for (let i = 0; i < Math.min(big ? 4 : 3, n); i++) s += Math.pow(0.9, i); return [0, s, 'โซ่ ' + Math.min(big ? 4 : 3, n) + ' ตัว ×0.9 ต่อทอด (c3core:107-111, kit:423-441)']; },
      shards: (big) => [(big ? 6 : 4) * 0.4, 0, 'เศษ ' + (big ? 6 : 4) + ' ชิ้น ×0.4 (ถือว่าโดนเป้าเดิม) (c3core:113-128)'],
      spikes: (big, n) => [0.45, Math.min(n - 1, big ? 6 : 4) * 0.45 * 0.5, 'หนาม ' + (big ? 7 : 5) + ' แท่ง ×0.45 (ตัวอื่นในแนว: ถือว่าครึ่ง) (c3core:130-140)'],
    };
    const roFill = (s) => Math.max(0.15, Math.min(1, Math.max(1, +s.cd || 0) / Math.max(1, s.cd0 != null ? s.cd0 : (+s.cd || 1)))); // (rot:165 NC.RO_FILL)
    // perk ของร่างตื่นตามเลเวลร่างตื่น (อ่านจาก perk: (lv) => ... ในเกม: build_lab_data.py perkL)
    const c3Perk = (b) => { const c = D.c3[b.job]; if (!c) return null; const L = c.aw ? lvOf(b, c.aw) : 0; return c.perkL ? c.perkL[Math.max(0, Math.min(9, (L || 1) - 1))] : c.perk || null; };
    // ---- เงื่อนไขเรียนพิเศษ reqFn (arch:186, :195-197 · plan:16, :46, :334-335) ----
    const REQFN = {
      am_chainreact: [(b) => ['am_orbwater', 'am_orbwind', 'am_orbfire'].filter((x) => lvOf(b, x) >= 5).length >= 2, 'ลูกแก้ว 2 ใน 3 ลูก Lv 5'],
      am_convergence: [(b) => ['mg_fireheart', 'mg_iceheart', 'mg_stormheart'].filter((x) => lvOf(b, x) >= 5).length >= 2, 'หัวใจธาตุ 2 ใน 3 ดวง Lv 5'],
    };
    const BOSS_IDS = { mushking: 1 }; // (NC.BOSSES: world_boss = cas_88db187b11e1.js:19 · บอสดันเจี้ยน e.boss: เลือกเองที่ปุ่ม "บอส")
    const wtOf = (d) => (d.W && d.W.wt) || '';
    const elOfSk = (d, id) => { const s = sk(id) || {}; return s.el || d.atkEl || 'neutral'; };
    const magicOf = (d, id) => { const s = sk(id) || {}; return s.ty === 'magic' || s.ty === 'heal' || (s.ty === 'best' && d.job.main === 'int') || (!s.ty && d.job.main === 'int'); };
    // ---- พาสซีฟลุ้นบนตีปกติ: [โอกาส/ครั้ง, ฮิต, ตัวคูณ, เป้า, คูลดาวน์ภายใน, ...] ----
    // p: โอกาส · n: ฮิตต่อครั้งที่ติด · mul: ตัวคูณ · tgt: 'one' | 'area' · icd: เว้น (วิ) · basic: true = ฮิตที่ติดตามตีปกติ (BASIC_PROCS ×basicCarry: rot:185-243)
    const PROCS = {
      kn_cleave: (b, d, tg, lv) => ({ name: 'ฟันกวาด', p: lv >= 10 ? 0.2 : 0, n: 1, mul: at(sk('kn_cleave').mul, lv), tgt: 'area', basic: true, ro: sk('kn_cleave').ro,
        splash: tg.inR > 1 && !d.ranged ? 0.02 * lv : 0, conf: 'c', src: 'v21 kn_cleave: กระเด็นใส่ตัวรอบเป้า เลเวล×2% ของดาเมจตีปกติ · Lv10 ทุกครั้งที่ 5 คลื่นฟัน (BASIC_PROCS rot:185)' }),
      dk_tail: (b, d, tg, lv) => (d.ranged ? null : { name: 'หอกไฟหาง', p: 0.006 * lv, n: 1, mul: at(sk('dk_tail').mul, lv), tgt: 'one', basic: true, ro: sk('dk_tail').ro, el: 'fire', conf: 'e', src: 'c2a dk_tail (โอกาส 0.6%×เลเวล)', why: 'หอกพุ่งทะลุแนว: นับเป้าเดียว' }),
      wh_wolfrush: (b, d, tg, lv) => ({ name: 'หมาป่าพุ่ง', p: 0.006 * lv, n: 1, mul: 1, tgt: 'one', basic: true, conf: 'e', src: 'c2b wh_wolfrush (โอกาส 0.6%×เลเวล)', why: 'แรงกัดของหมาป่าเป็นค่าของเซิร์ฟเวอร์: ใช้ 100% ATK' }),
      sh_throwing: (b, d, tg, lv) => ({ name: 'เงาดาว', p: lv >= 10 ? 1 : 0.05 * lv, n: 2, mul: at(sk('sh_throwing').mul, lv), tgt: 'one', basic: true, ro: sk('sh_throwing').ro, conf: 'c', src: 'ninjastars.js sh_throwing (5%×เลเวล, Lv10 ทุกครั้ง, 2 ฮิต)' }),
      mo_triple: (b, d, tg, lv) => ({ name: 'สามหมัด', p: 0.03 * lv, n: 1, mul: 1.4 + 0.1 * lv, tgt: 'one', basic: true, conf: 'c', src: 'c2c mo_triple (3%×เลเวล แรง 140% + 10%×เลเวล)' }),
      gs_rapid: (b, d, tg, lv) => (wtOf(d) !== 'pistol' ? null : { name: 'ยิงซ้ำ', p: 0.04 * lv, n: 1, mul: at(sk('gs_rapid').mul, lv) || 0.9, tgt: 'one', basic: true, ro: sk('gs_rapid').ro, conf: 'c', src: 'j3b gs_rapid (4%×เลเวล)' }),
      rg_fearbreeze: (b, d, tg, lv) => (wtOf(d) !== 'bow' ? null : { name: 'ลมหวาดหวั่น', p: (3 + lv) / 100, n: 3, mul: at(sk('rg_fearbreeze').mul, lv) || 0.6, tgt: 'one', basic: true, ro: sk('rg_fearbreeze').ro, conf: 'e', src: 'c2b rg_fearbreeze ((3+เลเวล)%)', why: 'ลูกธนู 2–4 ลูก: นับเฉลี่ย 3' }),
      ws_call: (b, d, tg, lv) => (wtOf(d) !== 'bell' ? null : { name: 'คลื่นเสียงกระดิ่ง', p: 1, n: 1, mul: at(sk('ws_call').mul, lv), tgt: 'area', icd: 0.8, basic: true, ro: sk('ws_call').ro, magic: true, conf: 'c', src: 'j3c ws_call (ทุก 0.8 วิ วงรอบเป้า)' }),
      bd_groove: (b, d, tg, lv) => ({ name: 'โน้ตเด้ง', p: 0.04, n: 1, mul: 1, tgt: 'one', basic: true, conf: 'e', src: 'j3b bd_groove (4% ระหว่างเล่น/รำ)', why: 'ต้องเล่นหรือรำอยู่: ถือว่าเล่นตลอด · ตัวคูณโน้ตไม่มีในข้อมูลสกิล ใช้ 100%', perf: true }),
      wl_swing: (b, d, tg, lv) => (wtOf(d) !== 'orb' && wtOf(d) !== 'lantern' ? null : { name: 'ไฟวิญญาณกระโดด', p: 0.1, n: 1, mul: 0.4 + 0.04 * lv, tgt: 'other', magic: true, el: 'fire', conf: 'e', src: 'c2a wl_swing', why: 'โอกาสติดเผาของลูกแก้วเป็นค่าสถานะ: ใช้ 10%' }),
      fm_seek: (b, d, tg, lv, on) => (wtOf(d) !== 'orb' || !on('fm_seek') ? null : { name: 'ลูกไฟแตก', p: 1, n: 3, mul: 0.12 + 0.03 * lv, tgt: 'one', magic: true, el: 'fire', ro: sk('fm_seek').ro, conf: 'c', src: 'j3a fm_seek (3 ลูก (0.12+0.03×เลเวล)×MATK ระหว่างบัฟ)' }),
      sm_enchant: (b, d, tg, lv, on) => (!on('sm_enchant') ? null : { name: 'ดาบธาตุ', p: 1, n: lv >= 10 ? 1.5 : 1, mul: 0.4 + 0.06 * lv, tgt: 'one', magic: true, el: 'fire', conf: 'c', src: 'j3a sm_enchant (MATK (0.4+0.06×เลเวล) ต่อตีปกติ · Lv10 ฮิตสอง ×0.5)' }),
      pp_strings: (b, d, tg, lv) => (wtOf(d) !== 'rod' || !lvU(b, 'pp_puppet') ? null : { name: 'สั่งหุ่นฟาด', p: 1, n: 1, mul: (0.55 + 0.08 * lvU(b, 'pp_puppet')) * (1 + 0.03 * lv), tgt: 'one', pet: true, conf: 'c', src: 'j3c pp_strings: หุ่นฟาดตามตีปกติ ×(1+0.03×เลเวล)' }),
      ro_venomheart: (b, d, tg, lv) => ({ name: 'พิษตีปกติ', p: 0.02, dot: 0.1, conf: 'e', src: 'c2b ro_venomheart (โอกาสติดพิษ 2%)', why: 'พิษติด 2% ต่อการตี: ดาเมจพิษคิดในแถวสถานะ' }),
      as_venom: (b, d, tg, lv) => ({ name: 'พิษนักฆ่า', p: 0.03, dot: 0.1, conf: 'e', src: 'c2b as_venom (3%)', why: 'ดาเมจพิษคิดในแถวสถานะ' }),
      as_edp: (b, d, tg, lv, on) => (!on('as_edp') ? null : { name: 'อาบพิษมรณะ', p: 1, dot: 1, conf: 'c', src: 'c2b as_edp: ทุกการตีติดพิษ' }),
    };
    // ---- ผลของสกิลที่ไม่ทำดาเมจเอง (ใช้กับ AUTO) ----
    const UTIL = {
      kn_provoke: (lv) => ({ vuln: 1.1 + 0.03 * lv, dur: 10, src: 'c2a kn_provoke (รับดาเมจ +10%+3%×เลเวล 10 วิ)' }),
      wh_mark: (lv) => ({ vuln: 1.1 + 0.02 * lv, dur: 15, src: 'c2b wh_mark (+10%+2%×เลเวล 15 วิ)' }),
      sm_duel: (lv) => ({ vuln: 1 + 0.04 * lv, dur: 12, honor: 1, src: 'j3a sm_duel (+4%×เลเวล 12 วิ · ชนะได้เกียรติ ATK +5% ซ้อน 3)' }),
      guard: (lv) => ({ guard: Math.min(60, 30 + 3 * lv), dur: 5 + 0.3 * lv, src: 'sk guard (รับดาเมจลด 30%+3%×เลเวล สูงสุด 60%)' }),
      bk_roar: (lv) => ({ weak: 0.8, dur: 4, src: 'bk bk_roar (มอนตีเบาลง 20% 4 วิ)' }),
      sh_smoke: (lv) => ({ weak: 0.85, dur: 5, src: 'c2c sh_smoke', why: 'ควัน: มอนตีพลาดขึ้น ใช้ตีเบาลง 15%' }),
      mo_spheres: (lv) => ({ sphere: 1, dur: 0.5, src: 'c2c:186 mo_spheres (ลูกละ ATK +3% สูงสุด = เลเวล)' }),
      gs_special: (lv) => ({ rounds: 6, k: 1.1 + 0.04 * lv, dur: 0.5, src: 'j3b gs_special (6 นัด ×(1.1+0.04×เลเวล))' }),
      gs_spin: (lv) => ({ spin: lv, dur: 0.5, src: 'j3b gs_spin (×3 · วง ×1.5 · ไฟ ×2 · ฮีล 5% · ทะลุ · ด้าน (10−เลเวล)/9 ใน 6)' }),
      as_cloak: (lv) => ({ sureNext: 1, dur: 5.5, src: 'c2b as_cloak (ตีแรกคริแน่นอน)' }),
      lk_lamp: (lv) => ({ lamp: lv, dur: 25, src: 'j3c lk_lamp (โคมละ MATK (0.25+0.04×เลเวล)×0.5 ทุก 0.5 วิ)' }),
      ws_embrace: (lv) => ({ embrace: lv, dur: 20, src: 'j3c ws_embrace (โล่ MATK ×(1+0.15×เลเวล) ต่อดวงที่เกาะ)' }),
      rg_detonate: (lv) => ({ dur: 0.5, src: 'c2b rg_detonate', why: 'กับดักไม่จำลองเป็นของที่วางค้าง: ไม่มีผลเพิ่ม' }),
    };
    // ---- การแสดงของกวี (j3b:466-731): ท่อน ×[1,1.5,2] ขึ้นทุก 5 วิ · SP 2/วิ ----
    const PERF = {
      bd_tempo: (lv, k) => ({ m: { aspd: lv * k }, bless: 1 + lv * k / 100 }),
      bd_stars: (lv, k) => ({ m: { castRed: 2 * lv * k, cdr: lv * k } }),
      bd_warm: (lv, k) => ({ warm: 0.006 * lv * k }),
      bd_firefly: (lv, k) => ({ weak: 1 - 0.02 * lv * k / 10 }),
      bd_lure: (lv, k) => ({ vuln: 1 + 0.01 * lv * k }),
    };
    // ---- signature ขั้น 3: ตัวละ 1 ตัว ----
    const SIGN = {
      dw_dawn: 'c3a:36-54 เกจ +2 ต่อสกิลที่โดน +ดาเมจที่รับ/HP×150 · ครบ 100 แล้วร่ายสกิล → วงรัศมี 230 + ฮีลตัวเอง 10% · วงจันทร์ +20',
      db_ember: 'c3a:86-107 สกิลโดนมอนตัวเดิม 5 ครั้งใน 6 วิ → ระเบิดรัศมี 130 (เว้น 1.2 วิ) · ร่างตื่น: ตีปกติพ่นไฟ 0.35× (เว้น 0.45 วิ)',
      sb_stars: 'c3a:174-188 รอยดาบครบ 5 → ดาว 5 จุดรัศมี 95 (เว้น 2 วิ) · ร่างตื่น: ตีปกติ 0.45× (เว้น 0.25 วิ)',
      sc_core: 'c3a:239-249 ความร้อนเกิน 80 ฟื้น 0.5% ทุก 0.5 วิ · ระบายความร้อน (≥95) → ซูเปอร์โนวารัศมี 360 · วงจันทร์ +20',
      wn_statue: 'c3a:294-321 มอนที่ตายตอนแข็งเป็นรูปปั้น (สูงสุด 3) อยู่ 6+0.4×เลเวล วิ ยิงวิละครั้ง',
      ax_planets: 'c3a:362-377 ร่ายเวทไฟ/น้ำ/ลม/ดิน ได้ดาว 12 วิ · ครบ 3 ดวงต่างธาตุ → วงรัศมี 190 · วงจันทร์ +15',
      hx_contagion: 'c3a:425-447 มอนที่โดนสกิลใน 5 วิแล้วตาย → ผี 2/3/4 ตัวไปหามอนอื่นในระยะ 360 + รับดาเมจ ×1.1 5 วิ',
      bm_moon: 'c3a:478-503 ทุกฮิตแรง ×(1 + HP ที่หาย×(0.3+0.03×เลเวล)) · HP หายเกินครึ่งดูดเลือด',
      mf_combo: 'c3c:86-123 ทุกฮิตที่ 20 (ขาดเกิน 2 วิ เริ่มใหม่) อุกกาบาตรัศมี 130 · ร่างตื่น: ทุกฮิตอุกกาบาตเล็ก 0.5×',
      bc_beam: 'c3c:147-177 ลำแสงหมุนรอบตัว 4 วิต่อรอบ โดนมอนราว 0.89 ครั้งต่อรอบ · ฮีลเพื่อน 1% · ร่างตื่น 3 ลำ',
      st_merge: 'c3c:213-234 ดวงไฟ ≥3 ดวง ทุก 6−0.2×เลเวล วิ หลอมเป็นวงรัศมี 100 · ร่างตื่น ×2.5 ถี่ขึ้น',
      ms_still: 'c3b:49-82 ยืนนิ่งได้สมาธิ 2/วิ ถึง 5 → สกิลถัดไป ×(1.3+0.04×เลเวล) + แนวยิงโดนตัวอื่น',
      pa_howl: 'c3b:113-150 ระหว่างสู้ ทุก 6−0.25×เลเวล วิ หมาป่าวิ่งชนในแนว (ร่างตื่น ถี่ ×2)',
      mt_band: 'c3b:178-198 ระหว่างเล่น/รำ ทุก 2 วิ (ร่างตื่น 1 วิ) ยิงมอนใกล้สุด 2 ตัว (Lv5: 3)',
      ol_deadeye: 'c3b:219-261 ยิงปกติครบ 12 นัด → ยิงคริแน่นอน 3 นัด (+1 Lv5, +1 Lv10, +1 ร่างตื่น) · วงจันทร์ +8',
      ec_dark: 'c3b:288-321 คริได้ความมืด 1 ชั้น (สูงสุด 10) · ครบ 10 แล้วร่ายสกิล → คริแน่นอน 3 ตัวใกล้สุด · วงจันทร์ +10',
      sl_legion: 'c3b:338-374 ทุกฮิตของสกิล ร่างเงาตีซ้ำ mul×(0.15+0.015×เลเวล) (ร่างตื่น ×1.3) เว้นตัวละ 0.18 วิ',
      hv_phase: 'c3b:399-436 เกี่ยววิญญาณได้ดวงละจันทร์ 1 ข้าง ครบ 8 แล้วร่ายสกิล → เสี้ยวจันทร์รัศมี 420 ทำให้ทุกตัวที่โดนวิญญาณสุก · วงจันทร์ +15',
      so_acts: 'c3b:455-494 ใช้สกิล 3 ครั้งใน 6 วิ → ม่านปิดฉากรัศมี 240 · วงจันทร์ +12',
    };
    // ======== ตัวจำลองระหว่างสู้ของรอบ P2: เรียกจาก simulate ทุกจังหวะ ========
    // C: { t(), V(), deal(v, el, row, o), heal(who, amt, kh, row), mem, xrow(key, name, conf), fillAw(x), awake(), vuln(k, dur), guard(pct, dur), weak(k, dur), inc, sw }
    const lvU_ = (b, id) => lvU(b, id);
    function p2Of(b, d, tg, C, list) {
      const lvU = (bb, id) => (J[bb.job].sk.includes(id) ? lvU_(bb, id) : 0); // (เฉพาะสกิลของอาชีพนี้)
      const job = d.job.id, path = d.job.path || [job], c3 = D.c3[job], sigId = c3 && c3.sig, sigLv = sigId ? lvOf(b, sigId) : 0;
      const on = (id) => list.includes(id) && lvU(b, id) > 0; // (บัฟที่ AUTO กดได้: ถือว่าติดตามรอบ)
      const X = { procs: [], hooks: { basic: [], cast: [], land: [], tick: [], kill: [] }, dyn: null, cover: {}, state: {} };
      const sigHit = (V, mul, o) => hitOf(V.d, tg, Object.assign({ mul, el: elOfSk(V.d, sigId), magic: magicOf(V.d, sigId), skill: true, sid: sigId, ro: 1 }, o || {}));
      const sigMul = sigLv ? at(sk(sigId).mul, sigLv) : 0;
      const row = (key, n, conf, note) => { const r = C.xrow(key, n, conf); if (note && !r.notes.includes(note)) r.notes.push(note); return r; };
      // ---- พาสซีฟลุ้นบนตีปกติ ----
      for (const id in PROCS) {
        const lv = lvU(b, id); if (!lv || !J[job].sk.includes(id)) continue;
        const P = PROCS[id](b, d, tg, lv, on); if (!P) continue;
        const st = { P, id, mass: 0, ready: 0, cnt: 0 };
        X.hooks.basic.push((V, bh, got) => {
          if (P.perf && !X.state.perf) return;
          if (P.splash) { const r = row(id, P.name, P.conf, P.src); r.dmg += C.deal(got * P.splash * (tg.inR - 1), V.d.atkEl, null); }
          if (!(P.p > 0) || C.t() < st.ready) return;
          if (P.dot) { st.mass += P.p; if (st.mass >= 1) { st.mass -= 1; C.ev.push({ t: C.t(), el: 'poison', v: 0, n: 1, tg: 1, sk: 1, force: 1, dur: (D.status && D.status.poison && D.status.poison.dur) || 6 }); } return; } // (ติดพิษแน่นอน → แถวสถานะคิดดาเมจพิษ)
          st.mass += P.p; if (st.mass < 1 && P.icd) return;
          const k = P.icd ? 1 : P.p; if (P.icd) { st.mass -= 1; st.ready = C.t() + P.icd; }
          const nT = P.tgt === 'area' ? tg.inR : P.tgt === 'other' ? Math.min(1, tg.n - 1) : 1; if (!(nT > 0)) return;
          const h = hitOf(V.d, tg, { mul: P.mul, el: P.el || V.d.atkEl, magic: P.magic != null ? P.magic : V.d.job.main === 'int', skill: !P.basic, basic: !!P.basic, sid: id, ro: P.ro || 1 });
          const r = row(id, P.name, P.conf, P.src + (P.why ? ' · ' + P.why : '')); r.casts += k;
          r.dmg += C.deal(h.v * P.n * nT * k * (P.pet ? V.d.petK || 1 : 1), P.el || V.d.atkEl, null);
        });
      }
      // เหยี่ยวโฉบอัตโนมัติ: ((ATK ตัว + อาวุธเฉลี่ย) × ATK% × 0.25 + DEX + INT × 0.5) × พลังสัตว์ × เหยี่ยวเหล็ก 1.2 (v21:559-565) · โอกาส LUK/6 + เลเวล/2 % เว้น 0.8 วิ
      if (lvU(b, 'wh_autoblitz') && ['bow', 'xbow'].includes(wtOf(d))) {
        const lv = lvU(b, 'wh_autoblitz'); let mass = 0, ready = 0;
        X.hooks.basic.push((V) => {
          if (C.t() < ready) return; mass += (V.d.S.luk / 6 + lv / 2) / 100; if (mass < 1) return; mass -= 1; ready = C.t() + 0.8;
          const dd = V.d, v = ((dd.batk + (dd.watk[0] + dd.watk[1]) / 2) * dd.atkMul * 0.25 + dd.S.dex + dd.S.int * 0.5) * (dd.petK || 1) * (lvU(b, 'wh_steelcrow') ? 1.2 : 1);
          const r = row('wh_autoblitz', 'เหยี่ยวโฉบอัตโนมัติ', 'c', 'โอกาส LUK÷6 + เลเวล÷2 % เว้น 0.8 วิ · 2 ครั้ง ((ATK+อาวุธ)×ATK%×0.25 + DEX + INT×0.5) × เหยี่ยวเหล็ก 1.2 (skills_v21.js = cas_1f1985bf3b3e.js:559-565) · ไม่หัก DEF มอน (ประมาณ)');
          r.casts += 1; r.dmg += C.deal(v * 2, 'neutral', null);
        });
      }
      // ร่ายอัตโนมัติ (v21:417 HEARTS): หัวใจธาตุที่เลเวลสูงสุด → ลูกไฟ/หอกน้ำแข็ง/สายฟ้า เลเวล min(เวท, ceil(0.7×เลเวล)) · โอกาส 1.5%×เลเวล (+0.5% ลูกแก้วลม) เว้น 0.8 วิ · ร่ายซ้ำ (am_doublecast) 1%×เลเวล
      if (lvU(b, 'mg_autospell')) {
        const lv = lvU(b, 'mg_autospell'), H = [['mg_fireheart', 'fireball'], ['mg_iceheart', 'frostdiver'], ['mg_stormheart', 'thunder']].sort((x, y) => lvOf(b, y[0]) - lvOf(b, x[0]))[0];
        const ORB = [['am_orbwater', 'frostdiver'], ['am_orbfire', 'fireball'], ['am_orbwind', 'thunder']].filter(([o]) => on(o)), spl0 = sk(H[1]) ? H[1] : null, dbl = lvU(b, 'am_doublecast') * 0.01; let mass = 0, ready = 0, oi = 0; const spl = ORB.length ? ORB[0][1] : spl0; // (ลูกแก้วเปิดอยู่: ร่ายอัตโนมัติวนเวทตามลูกที่เปิด arch)
        if (spl) X.hooks.basic.push((V) => {
          if (C.t() < ready) return; mass += (1.5 * lv + (on('am_orbwind') ? 0.5 : 0)) / 100; if (mass < 1) return; mass -= 1; ready = C.t() + 0.8;
          const sp1 = ORB.length ? ORB[oi++ % ORB.length][1] : spl, sl = Math.max(1, Math.min(lvOf(b, sp1) || 1, Math.ceil(0.7 * lv))), s = sk(sp1);
          const h = hitOf(V.d, tg, { mul: at(s.mul, sl) * (on('am_orbfire') ? 1.03 : 1), el: s.el, magic: true, skill: true, basic: true, sid: sp1, ro: s.ro || 1 });
          const nT = s.rk && s.rk.includes('r') ? tg.inR : 1, rep = 1 + dbl;
          const r = row('mg_autospell', 'ร่ายอัตโนมัติ (' + s.n + ' Lv ' + sl + ')', 'c', 'โอกาส 1.5%×เลเวล เว้น 0.8 วิ · เวทตามหัวใจธาตุสูงสุด (skills_v21.js = cas_1f1985bf3b3e.js:417) · ร่ายซ้ำ 1%×เลเวลร่ายคู่ · SP ครึ่งหนึ่งไม่หัก (ประมาณ)');
          r.casts += rep; r.dmg += C.deal(h.v * (s.hits || 1) * nT * rep, s.el, null);
        });
      }
      // ดาบศรัทธา (pal_faithblade): ตีปกติฮีลคนเลือดน้อยสุด 1% HP สูงสุด เว้น 3.5 วิ · Lv3 ทุกครั้งที่ 10 แสงศักดิ์สิทธิ์ 1.5×ATK รัศมี 170 RO 0.62
      if (lvU(b, 'pal_faithblade')) {
        const lv = lvU(b, 'pal_faithblade'); let ready = 0, n = 0;
        X.hooks.basic.push((V) => {
          const r = row('pal_faithblade', 'ดาบศรัทธา', 'c', 'ฮีล 1% HP สูงสุดคนเลือดน้อยสุด เว้น 3.5 วิ · Lv3 ทุกครั้งที่ 10 แสงรัศมี 170 (v21 pal_faithblade)');
          if (C.t() >= ready) { ready = C.t() + 3.5; const w = C.mem.reduce((a, c) => (c.hp / c.mx < a.hp / a.mx ? c : a), C.mem[0]); r.heal += C.heal(w, w.mx * 0.01, false, null); }
          if (lv >= 3 && ++n % 10 === 0) { const h = hitOf(V.d, tg, { mul: 1.5, el: 'holy', magic: false, skill: true, basic: true, sid: 'pal_faithblade', ro: sk('pal_faithblade').ro || 0.62 }); r.casts += 1; r.dmg += C.deal(h.v * tg.inR, 'holy', null); }
        });
      }
      // เคียวคู่ (rp_twin): ถือเคียวคู่ โอกาส 3%×เลเวล ติดเลือดไหล 4 วิ (ตั้งใหม่ ไม่ซ้อน) ทุก 0.5 วิ (ATK ตัว + อาวุธเฉลี่ย) × 0.12 · ไม่คูณอะไรเพิ่ม (j3b rp_twin)
      if (lvU(b, 'rp_twin') && wtOf(d) === 'sickle') {
        const lv = lvU(b, 'rp_twin'); let until = -1, acc = 0;
        X.hooks.basic.push(() => { acc += 0.03 * lv; if (acc >= 1) { acc -= 1; until = C.t() + 4; } });
        X.hooks.tick.push((dt, V) => { if (C.t() < until) { const r = row('rp_twin', 'เลือดไหล (เคียวคู่)', 'c', 'โอกาส 3%×เลเวลต่อตีปกติ · เลือดไหล 4 วิ ทุก 0.5 วิ (ATK ตัว + อาวุธเฉลี่ย)×0.12 ไม่คูณตัวคูณอื่น (j3b rp_twin)'); r.dmg += C.deal((V.d.batk + (V.d.watk[0] + V.d.watk[1]) / 2) * 0.12 * 2 * dt, 'neutral', null, { raw: 1 }); } });
      }
      // ---- สิ่งที่ยิงเองตามเวลา ----
      const every = (id, name, conf, note, per, fn) => { let next = per(); X.hooks.tick.push((dt, V) => { if (C.t() < next) return; next = C.t() + per(V); const r = row(id, name, conf, note); r.casts += 1; fn(V, r); }); };
      if (lvU(b, 'ws_swarm')) { const lv = lvU(b, 'ws_swarm'), nW = Math.min(5, 1 + Math.floor(lvU(b, 'ws_flock') / 2));
        every('ws_swarm', 'ดวงไฟยิงเอง', 'c', nW + ' ดวง ยิงทุก max(0.8, 1.6/ความเร็วโจมตี) วิ (j3c ws_swarm · ws_flock: min(5, 1+เลเวล/2) ดวง)', (V) => Math.max(0.8, 1.6 / ((V || C.V()).d.aspdMul || 1)),
          (V, r) => { const h = hitOf(V.d, tg, { mul: at(sk('ws_swarm').mul, lv), el: 'holy', magic: true, skill: true, sid: 'ws_swarm', ro: sk('ws_swarm').ro || 1 }); r.dmg += C.deal(h.v * nW, 'holy', null); }); }
      if (lvU(b, 'pp_guide') && (lvU(b, 'pp_puppet') || on('pp_puppet'))) { const lv = lvU(b, 'pp_guide');
        every('pp_guide', 'ด้ายเชิด', 'e', 'มอนที่ข้ามเส้นด้าย ทุก 0.5 วิ (0.3+0.05×เลเวล)/2 × ATK (j3c pp_guide) · ถือว่ามีมอน 1 ตัวคร่อมเส้นตลอด', () => 0.5,
          (V, r) => { const h = hitOf(V.d, tg, { mul: (0.3 + 0.05 * lv) / 2, magic: false, skill: true, sid: 'pp_guide', ro: sk('pp_guide').ro || 1 }); r.dmg += C.deal(h.v, V.d.atkEl, null); }); }
      if (lvU(b, 'lk_radiance')) { const lv = lvU(b, 'lk_radiance'), lh = lvU(b, 'lk_lighthouse') ? 1.2 : 1, bad = ['undead', 'ghost', 'shadow'].includes(tg.el);
        every('lk_radiance', 'เขตแสง', 'c', 'ทุก 0.5 วิ (0.2+0.03×เลเวล)/2 × MATK ใส่ผี/อมตะ/มืด · ฮีลพวกเรา 0.5%×เลเวล ทุก 5 วิ · ประภาคาร ×1.2 (j3c lk_radiance)', () => 0.5,
          (V, r) => { if (bad) { const h = hitOf(V.d, tg, { mul: (0.2 + 0.03 * lv) / 2 * lh, el: 'holy', magic: true, skill: true, sid: 'lk_radiance', ro: 1 }); r.dmg += C.deal(h.v * tg.inR, 'holy', null); }
            if (Math.round(C.t() * 2) % 10 === 0) for (const w of C.mem) r.heal += C.heal(w, w.mx * 0.005 * lv * lh, false, null); }); }
      // สัตว์เลี้ยง: หมาป่า / ตะเกียงวิญญาณ / หุ่นไม้ (เรียกครั้งเดียวอยู่ถาวร) ตีตามความเร็วโจมตี × พลังสัตว์
      const PET = { wh_wolf: [(lv, V) => Math.max(0.55, 0.9 - 0.02 * lv) / V.d.aspdMul, (lv) => at(sk('wh_wolf').mul, lv) || 1, 'หมาป่าวิญญาณ', 'c2b wh_wolf: กัดทุก max(0.55, 0.9−0.02×เลเวล)/ความเร็วโจมตี วิ × พลังสัตว์'],
        wl_lantern: [(lv, V) => 1.1 / V.d.aspdMul, (lv) => at(sk('wl_lantern').mul, lv) || 1, 'ตะเกียงวิญญาณ', 'c2a wl_lantern: ยิงทุก 1.1/ความเร็วโจมตี วิ (อยู่ถาวร) × พลังสัตว์'],
        pp_puppet: [(lv, V) => 1.1 / V.d.aspdMul, (lv) => 0.55 + 0.08 * lv, 'หุ่นไม้', 'j3c pp_puppet: (0.55+0.08×เลเวล)×ATK ทุก 1.1 วิ/ความเร็วโจมตี (แบบขวาน) × พลังสัตว์'] };
      for (const id in PET) { const lv = lvU(b, id); if (!lv || !list.includes(id)) continue; const [per, mul, nm, src] = PET[id]; let up = false;
        X.hooks.cast.push((pick) => { if (pick === id) up = true; });
        every('pet:' + id, nm, 'c', src, (V) => per(lv, V || C.V()), (V, r) => { if (!up) { r.casts -= 1; return; } const s = sk(id); const h = hitOf(V.d, tg, { mul: mul(lv), el: s.el || V.d.atkEl, magic: magicOf(V.d, id), skill: true, sid: id, ro: s.ro || 1 }); r.dmg += C.deal(h.v * (V.d.petK || 1), s.el || V.d.atkEl, null); }); }
      X.petCast = (id) => !!PET[id];
      // ---- สกิลช่วย (ไม่ทำดาเมจเอง): AUTO กดเมื่อผลหมด ----
      let sph = 0, honor = 0, honorUntil = -1, gsK = 1, gsN = 0, sureNext = false;
      X.util = (id) => !!UTIL[id] || !!PERF[id];
      X.hooks.cast.push((pick, m, V) => {
        const lv = lvU(b, pick), U = UTIL[pick] && UTIL[pick](lv); if (!U) return;
        const r = row('u:' + pick, sk(pick).n, U.why ? 'e' : 'c', U.src + (U.why ? ' · ' + U.why : '')); r.casts += 1;
        if (U.vuln) C.vuln(U.vuln, U.dur);
        if (U.guard) C.guard(U.guard, U.dur);
        if (U.weak) C.weak(U.weak, U.dur);
        if (U.sphere) sph = Math.min(lv, sph + 1);
        if (U.honor) { honor = Math.min(3, honor + (tg.dummy ? 0 : 1)); honorUntil = C.t() + 20; }
        if (U.rounds) { gsK = U.k; gsN = U.rounds; }
        if (U.spin) { gsN = Math.max(gsN, 1); const dud = (10 - lv) / 9 / 6; gsK = (1 - dud) * ((3 + 1.5 * Math.min(tg.inR, 3) / Math.max(1, tg.inR) + 2 + 1 + 1) / 5); }
        if (U.sureNext) sureNext = true;
        if (U.lamp) { const n = 3, hk = V.d.healK; for (let p = 0; p < U.dur * 2; p++) C.later(p * 0.5, () => { for (const w of C.mem) r.heal += C.heal(w, V.d.matkAvg * (0.25 + 0.04 * lv) * 0.5 * hk * n / 3, false, null); }); }
        if (U.embrace) { const v = V.d.matkAvg * (1 + 0.15 * lv); C.shield(v, U.dur, 'ws_embrace'); }
      });
      // หมัดปราณ (mo_chi) ใช้ลูกปราณทั้งหมด: แรงขึ้น ×1.5 (c2c:186 mo_spheres) — ประมาณ: ไม่ได้แยกตามจำนวนลูก
      X.hooks.land.push((p, m, v) => { if (p === 'mo_chi' && sph > 0) { const r = row('u:mo_spheres', sk('mo_spheres').n, 'e', 'หมัดปราณใช้ลูกปราณ: ×1.5 (ประมาณ: ไม่แยกตามจำนวนลูก)'); r.dmg += C.deal(v * 0.5, m.el, null, { raw: 1 }); sph = 0; } });
      X.hooks.basic.push((V, bh, got) => {
        if (gsN > 0 && wtOf(d) === 'pistol') { gsN--; const r = row('gs_special', 'กระสุนพิเศษ/หมุนโม่ (นัดที่บรรจุ)', 'e', 'นัดถัดไปหลังกด ×ตัวคูณของกระสุน (j3b gs_special/gs_spin) · หมุนโม่: ค่าเฉลี่ย 6 แบบ'); r.dmg += C.deal(got * (gsK - 1), V.d.atkEl, null); }
        if (sureNext && bh.rg) { sureNext = false; const r = row('as_cloak', 'หายตัว: ตีแรกคริ', 'c', 'ตีแรกหลังหายตัวคริแน่นอน (c2b as_cloak): เพิ่มจากค่าเฉลี่ยเป็นค่าคริ'); r.dmg += C.deal(Math.max(0, (bh.rg.clo + bh.rg.chi) / 2 - bh.v), V.d.atkEl, null); }
      });
      // ---- การแสดงของกวี: เล่นต่อเนื่อง ท่อนขึ้นทุก 5 วิ (×1 ×1.5 ×2) · SP 2/วิ ต่อเพลง · เล่นพร้อมกันได้ 1 (bd_band Lv5: 2 · ×0.7) ----
      const perfMax = lvU(b, 'bd_band') >= 5 ? 2 : 1, perfs = [], VMUL = [1, 1, 1.5, 2];
      X.hooks.cast.push((pick) => { if (!PERF[pick]) return; if (!perfs.some((x) => x.id === pick)) { if (perfs.length >= perfMax) perfs.shift(); perfs.push({ id: pick, t0: C.t() }); } X.state.perf = perfs.length > 0; row('perf:' + pick, sk(pick).n, 'c', 'เล่นต่อเนื่อง ท่อนขึ้นทุก 5 วิ ×1 / ×1.5 / ×2 · SP 2/วิ (jobs3_skills_b.js = cas_8f91ea2de6ba.js:466-731)').casts += 1; });
      X.perfOn = (id) => perfs.some((x) => x.id === id);
      X.hooks.tick.push((dt, V) => { if (!perfs.length) return; const need = 2 * perfs.length * dt; if (!C.spUse(need)) { perfs.length = 0; X.state.perf = false; return; }
        for (const P of perfs) { const k = VMUL[Math.min(3, 1 + Math.floor((C.t() - P.t0) / 5))] * (perfs.length > 1 ? 0.7 : 1), f = PERF[P.id](lvU(b, P.id), k);
          if (f.warm && Math.floor(C.t() / 5) !== Math.floor((C.t() - dt) / 5)) { const r = row('perf:' + P.id, sk(P.id).n, 'c'); for (const w of C.mem) r.heal += C.heal(w, w.mx * f.warm, false, null); }
          if (f.vuln) C.vuln(f.vuln, 0.2); if (f.weak) C.weak(f.weak, 0.2); } });
      // ---- ยมทูต / ผู้เก็บเกี่ยว: นับวิญญาณจริง (j3b:778-1097 REAP) ----
      const RS = path.includes('reaper') && lvU(b, 'rp_souls') > 0;
      const S = X.state; S.souls = 0; S.soulSum = 0; S.soulT = 0; S.gain = 0; S.reaps = 0; S.phase = 0; S.cres = 0;
      if (RS) {
        let marks = 0, ripeUntil = -1, restUntil = -1, looseUntil = -1, gains = [], armed = false;
        const soulsLv = lvU(b, 'rp_souls'), ripeT = soulsLv >= 5 ? 4 : 3, restT = tg.boss ? 3 : 6, phLv = lvU(b, 'hv_phase');
        const gain = (k) => { const now = C.t(); gains = gains.filter((x) => x > now - 1); const g = Math.max(0, Math.min(k, 2 - gains.length, 20 - S.souls)); for (let i = 0; i < g; i++) gains.push(now); S.souls += g; S.gain += g; if (phLv && g > 0) { S.phase = Math.min(8, S.phase + g); if (S.phase >= 8) armed = true; } };
        const reap = (nT, hook) => { ripeUntil = -1; restUntil = C.t() + restT; if (!hook) looseUntil = C.t() + 2; S.reaps++; gain(Math.max(1, Math.round(nT)) * (C.awake() && c3 && c3.aw === 'hv_awaken' ? 2 : 1)); };
        const mark = (m, nT) => { const now = C.t(); if (now < restUntil) return; if (now < ripeUntil) { reap(nT); return; } marks += m; if (marks >= 5) { marks = 0; ripeUntil = now + ripeT; } };
        S.ripenAll = () => { restUntil = -1; marks = 0; ripeUntil = C.t() + ripeT; };
        X.hooks.basic.push(() => mark(1, lvU(b, 'rp_scythemastery') && wtOf(d) === 'scythe' ? tg.inR : 1));
        X.hooks.land.push((pick, m) => { if (!m || !(m.dmg > 0)) return; const hits = Math.min(8, Math.max(1, Math.round(m.hits || 1))); for (let i = 0; i < hits; i++) mark(2, m.tgN || 1);
          if (pick === 'rp_hook') gain(1); if (pick === 'rp_sweep' && lvU(b, 'rp_sweep') >= 10 && (m.tgN || 1) >= 3) gain(2); });
        X.hooks.cast.push((pick) => { if (pick === 'rp_storm') S.souls = 0; if (pick === 'rp_ghost') S.souls = Math.max(0, S.souls - (lvU(b, 'rp_ghost') >= 10 ? 2 : 3));
          if (armed && phLv && sk(pick).k === 'active') { armed = false; S.phase = 0; C.later(0.15 + (C.castEnd() - C.t()), () => { const V = C.V(), h = hitOf(V.d, tg, { mul: at(sk('hv_phase').mul, phLv), el: V.d.atkEl, magic: false, skill: true, sid: 'hv_phase', ro: 1 });
            const r = row('hv_phase', 'เสี้ยวจันทร์ (จันทร์เก็บเกี่ยว)', 'c', SIGN.hv_phase + ' · โดนทุกตัวในฝูง (รัศมี 420)'); r.casts += 1; r.dmg += C.deal(h.v * tg.n, V.d.atkEl, null, { c3: 1 }); S.cres++; S.ripenAll(); C.fillAw(15); }); } });
        X.hooks.tick.push((dt) => { S.soulSum += S.souls * dt; S.soulT += dt; S.loose = C.t() < looseUntil; });
        X.canRS = (id) => (id === 'rp_ghost' ? S.souls >= (lvU(b, 'rp_ghost') >= 10 ? 2 : 3) : id === 'rp_storm' ? S.souls >= 1 : true);
        // ประหารใต้จันทร์ (RS:1023-1032): เป้าเลือดต่ำกว่า 30%: บอส ×2 · มอนธรรมดาตายทันที (ไม่ทอยตีโดน) · หุ่นไม่เกิด
        if (lvU(b, 'rp_execute')) X.hooks.land.push((pick, m) => { if (pick !== 'rp_execute' || tg.dummy && !tg.boss) return; const r = row('rp_execute_low', 'ประหาร: เป้าเลือดต่ำกว่า 30%', 'e', 'บอส ×2 · มอนธรรมดาตายทันที (jobs3_skills_b.js = cas_8f91ea2de6ba.js:1023-1032) · ส่วนของเวลาที่เป้าเลือดต่ำกว่า 30% ถือ 30% (ประมาณ: ตีจนตาย ดาเมจเท่า ๆ กัน)');
          r.casts += 0.3; r.dmg += C.deal(tg.boss ? m.dmg / Math.max(1, m.tgN || 1) * 0.3 : 0.3 * (m.tgN || 1) * Math.max(0, 0.15 * tg.hp - (m.hitV || 0)), m.el, null, { raw: !tg.boss }); });
      }
      // ---- signature ขั้น 3 อื่น ๆ ----
      if (sigLv && sigId !== 'ss_faith' && sigId !== 'hv_phase') {
        const L = sigLv, nm = sk(sigId).n, src = SIGN[sigId] || '', aw = () => C.awake();
        const R0 = (conf, extra) => row(sigId, nm, conf, src + (extra ? ' · ' + extra : ''));
        const fire = (mulK, nT, conf, extra, o) => { const V = C.V(), h = sigHit(V, sigMul * mulK, o), r = R0(conf, extra); r.casts += 1; r.dmg += C.deal(h.v * nT, elOfSk(V.d, sigId), null, { c3: 1 }); return r; };
        const near = (r0) => Math.min(tg.n, Math.max(1, r0 >= 175 ? tg.n : 1 + (tg.inR - 1) * Math.min(1, r0 / 175))); // (วงเล็กกว่าระยะสกิลวง: นับมอนตามสัดส่วนรัศมี ประมาณ)
        if (sigId === 'dw_dawn') { let g = 0; X.hooks.land.push((p, m) => { g = Math.min(100, g + 2 * Math.max(1, m.tgN || 1)); });
          X.hooks.tick.push((dt) => { if (C.inc > 0 && C.mem[0].hurt) g = Math.min(100, g + C.inc * dt / C.mem[0].mx * 150); });
          X.hooks.cast.push((p) => { if (g >= 100 && sk(p).k === 'active') { g = 0; const r = fire(1, tg.n, 'c', 'รัศมี 230 นับทั้งฝูง'); r.heal += C.heal(C.mem[0], C.mem[0].mx * 0.1, false, null); C.fillAw(20); } }); }
        if (sigId === 'db_ember') { let st = 0, ready = 0, last = -9, aR = 0;
          X.hooks.land.push((p, m) => { if (C.t() - last > 6) st = 0; last = C.t(); st += Math.max(1, Math.round(m.hits || 1)); if (st >= 5 && C.t() >= ready) { st = 0; ready = C.t() + 1.2; fire(1, near(130), 'c'); } });
          X.hooks.basic.push(() => { if (aw() && C.t() >= aR) { aR = C.t() + 0.45; fire(0.35, near(130), 'e', 'ร่างตื่น: กรวยหน้า นับตามสัดส่วนรัศมี'); } }); }
        if (sigId === 'sb_stars') { let mk = 0, ready = 0, aR = 0, nb = 0;
          X.hooks.land.push(() => { mk += 1; });
          X.hooks.basic.push(() => { if (on('sm_enchant') && ++nb % 3 === 0) mk += 1; if (on('sm_moondance')) mk += 1; if (aw() && C.t() >= aR) { aR = C.t() + 0.25; fire(0.45, 1, 'e', 'ร่างตื่น'); } if (mk >= 5 && C.t() >= ready) { mk -= 5; ready = C.t() + 2; fire(1, 5, 'e', 'รอยดาบมาจากสกิลที่โดน 1 รอย + ดาบธาตุทุกตีที่ 3 + ระบำครบชั้น (ประมาณ) · ดาว 5 จุด รัศมี 95: นับจุดละตัว'); } }); }
        if (sigId === 'sc_core') X.hooks.tick.push(() => { if (X.state.heat > 80 && Math.round(C.t() * 20) % 10 === 0) { const r = R0('c'); r.heal += C.heal(C.mem[0], C.mem[0].mx * 0.005, false, null); } });
        if (sigId === 'sc_core') X.hooks.cast.push((p) => { if (p === 'fm_vent' && (X.state.heat || 0) >= 95) { fire(1, tg.n, 'c', 'ซูเปอร์โนวา รัศมี 360 นับทั้งฝูง'); C.fillAw(20); } });
        if (sigId === 'wn_statue') { let statues = []; X.hooks.kill.push(() => { if (statues.length < 3) statues.push(C.t() + 6 + 0.4 * L); });
          X.hooks.tick.push((dt) => { statues = statues.filter((x) => x > C.t()); if (statues.length && Math.floor(C.t()) !== Math.floor(C.t() - dt)) fire(aw() ? 1.3 : 1, statues.length * 0.5, 'e', 'มอนตาย = ถือว่าแข็ง/เย็นจัดครึ่งหนึ่ง (สถานะของมอนตอนตายไม่จำลอง) · หุ่นทดสอบไม่ตาย = ไม่เกิด'); }); }
        if (sigId === 'ax_planets') { const P = {}; X.hooks.cast.push((p) => { const e = sk(p).el; if (!['fire', 'water', 'wind', 'earth'].includes(e)) return; P[e] = C.t() + 12; const n = Object.keys(P).filter((k) => P[k] > C.t()).length; if (n >= 3) { for (const k in P) delete P[k]; C.later(C.castEnd() - C.t(), () => { fire(1, near(190), 'c'); C.fillAw(15); }); } }); }
        if (sigId === 'hx_contagion') X.hooks.kill.push(() => { if (tg.n < 2) return; const g = L >= 10 ? 4 : L >= 5 ? 3 : 2; fire(aw() ? 1.2 : 1, Math.min(g, tg.n - 1), 'e', 'มอนที่ตายโดนสกิลภายใน 5 วิเสมอ (ประมาณ)'); C.vuln(1.1, 5); C.fillAw(3); });
        if (sigId === 'bm_moon') X.state.moon = 0.3 + 0.03 * L;
        if (sigId === 'mf_combo') { let hits = 0, last = -9; const add = (n) => { if (C.t() - last > 2) hits = 0; last = C.t(); for (let i = 0; i < n; i++) { if (aw()) fire(0.5, 1, 'c', 'ร่างตื่น: ทุกฮิตอุกกาบาตเล็ก'); if (++hits % 20 === 0) { fire(1, near(130), 'c'); C.fillAw(6); } } };
          X.hooks.basic.push(() => add(1)); X.hooks.land.push((p, m) => add(Math.max(1, Math.round((m.hits || 1) * (m.tgN || 1))))); }
        if (sigId === 'bc_beam') every(sigId, nm, 'e', src + ' · ฮิตต่อมอนเฉลี่ยจากระยะลำแสงกับมอนในระยะ', () => 0.4, (V, r) => { const h = sigHit(V, sigMul), k = 0.89 / 10 * tg.n * (aw() ? 3 : 1); r.dmg += C.deal(h.v * k, elOfSk(V.d, sigId), null, { c3: 1 }); for (const w of C.mem.slice(1)) r.heal += C.heal(w, w.mx * 0.01 * k / tg.n, false, null); });
        if (sigId === 'st_merge') { const nW = Math.min(5, 1 + Math.floor(lvU(b, 'ws_flock') / 2)); every(sigId, nm, 'c', src + ' · ดวงไฟ ' + nW + ' ดวง', () => (6 - 0.2 * L) / (aw() ? 2.5 : 1), () => { if (nW >= 3 || aw()) { fire(1, near(100), 'c'); C.fillAw(4); } }); }
        if (sigId === 'ms_still') { let f = 0, aR = 0; X.hooks.tick.push((dt) => { f = Math.min(5, f + 2 * dt); });
          X.hooks.land.push((p, m) => { if (f >= 5) { f = 0; const r = R0('e', 'ถือว่ายืนนิ่งตลอด (ยิงไกล)'); r.casts += 1; r.dmg += C.deal((m.hitV || 0) * (0.3 + 0.04 * L), m.el, null, { c3: 1 }); fire(1, Math.max(0, tg.inR - 1) * 0.5, 'e', 'แนวยิงโดนตัวอื่นครึ่งหนึ่งของมอนในระยะ'); C.fillAw(6); } });
          X.hooks.basic.push(() => { if (aw() && C.t() >= aR) { aR = C.t() + 0.2; fire(0.4, Math.min(2, tg.n - 1), 'c', 'ร่างตื่น: ตีปกติยิงอีก 2 ตัว 0.4×'); } }); }
        if (sigId === 'pa_howl') every(sigId, nm, 'e', src + ' · แนววิ่งกว้าง 70: นับเป้า + 30% ของตัวอื่นในระยะ', () => (6 - 0.25 * L) / (aw() ? 2 : 1), () => fire(1, 1 + (tg.inR - 1) * 0.3, 'e'));
        if (sigId === 'mt_band') every(sigId, nm, 'c', src, () => (aw() ? 1 : 2), () => { if (X.state.perf) fire(1, Math.min(tg.n, L >= 5 ? 3 : 2), 'c'); });
        if (sigId === 'ol_deadeye') { let n = 0; X.hooks.basic.push(() => { if (++n >= 12) { n = 0; const k = 3 + (L >= 5 ? 1 : 0) + (L >= 10 ? 1 : 0) + (aw() ? 1 : 0), V = C.V(), h = sigHit(V, sigMul), cr = h.rg ? (h.rg.clo + h.rg.chi) / 2 : h.v, r = R0('c', 'คริแน่นอน'); r.casts += 1; r.dmg += C.deal(cr * k, elOfSk(V.d, sigId), null, { c3: 1 }); C.fillAw(8); } }); }
        if (sigId === 'ec_dark') { let dk = 0; X.hooks.basic.push((V, bh) => { dk = Math.min(10, dk + ((bh.rg && bh.rg.pc) || 0)); }); X.hooks.land.push((p, m) => { dk = Math.min(10, dk + Math.max(1, m.hits || 1) * ((C.V().d.crit || 0) / 100)); });
          X.hooks.cast.push((p) => { if (dk >= 10 && sk(p).k === 'active') { dk = 0; const V = C.V(), h = sigHit(V, sigMul), cr = h.rg ? (h.rg.clo + h.rg.chi) / 2 : h.v, r = R0('c', 'คริแน่นอน 3 ตัวใกล้สุด'); r.casts += 1; r.dmg += C.deal(cr * Math.min(3, tg.n), elOfSk(V.d, sigId), null, { c3: 1 }); C.fillAw(10); } }); }
        if (sigId === 'sl_legion') X.hooks.land.push((p, m, v) => { if (!(v > 0)) return; const r = R0('c', 'ร่างเงาตีซ้ำทุกฮิตของสกิล (ฮิตห่างกันน้อยกว่า 0.18 วิไม่ซ้ำ: ไม่หัก)'); r.casts += 1; r.dmg += C.deal(v * (0.15 + 0.015 * L) * (aw() ? 1.3 : 1), m.el, null, { c3: 1 }); });
        if (sigId === 'so_acts') { let q = []; X.hooks.cast.push((p) => { if (sk(p).k !== 'active') return; q = q.filter((x) => x > C.t() - 6); q.push(C.t()); if (q.length >= 3) { q = []; fire(1, tg.n, 'c', 'รัศมี 240 นับทั้งฝูง'); C.fillAw(12); } }); }
      }
      // ---- ความร้อนนักเวทเพลิง (fm_gauge: j3a): ร่ายไฟได้ heat ของสกิล (ไม่ระบุ = 8) · ตีปกติลูกแก้ว +2 · ไม่ร่ายไฟ 3 วิ ลดวิละ 10 (Lv5: 5) · ดาเมจไฟ +⌊heat/10⌋×(0.5+0.1×เลเวล)% ----
      if (lvU(b, 'fm_gauge')) { const lv = lvU(b, 'fm_gauge'); let lastFire = -9; X.state.heat = 0;
        X.hooks.cast.push((p) => { if (sk(p).el === 'fire') { X.state.heat = Math.min(100, X.state.heat + (sk(p).heat || 8)); lastFire = C.t(); } if (p === 'fm_vent') X.state.heatV = X.state.heat; });
        X.hooks.basic.push(() => { if (wtOf(d) === 'orb') X.state.heat = Math.min(100, X.state.heat + 2); });
        X.hooks.tick.push((dt) => { if (C.t() - lastFire > 3) X.state.heat = Math.max(0, X.state.heat - (lv >= 5 ? 5 : 10) * dt); X.state.heatSum = (X.state.heatSum || 0) + X.state.heat * dt; });
        X.fireK = () => 1 + Math.floor(X.state.heat / 10) * (0.5 + 0.1 * lv) / 100; }
      // ---- พาสซีฟที่เหลือ ----
      let harv = [], conv = 0, convUntil = -1, convEl = '';
      if (lvU(b, 'wl_harvest')) X.hooks.kill.push(() => { const cap = 3 + Math.floor(lvU(b, 'wl_harvest') / 2); harv = harv.filter((x) => x > C.t()); if (harv.length < cap) harv.push(C.t() + 20); }); // (มอนตายใกล้ตัว: วิญญาณละ MATK +4% อยู่ 20 วิ c2a wl_harvest)
      if (lvU(b, 'am_convergence')) { X.hooks.cast.push((p) => { const e = sk(p).el; if (!e || !magicOf(d, p)) return; if (convEl && e !== convEl) { conv = Math.min(3, (C.t() < convUntil ? conv : 0) + 1); convUntil = C.t() + 6; } convEl = e; });
        X.hooks.land.push((p, m, v) => { if (conv && C.t() < convUntil && magicOf(d, p)) { const r = row('am_convergence', 'หลอมรวมธาตุ', 'c', 'ร่ายธาตุต่างจากครั้งก่อน ดาเมจเวท +8% ซ้อน 3 ชั้น 6 วิ (plan:16, :46)'); r.dmg += C.deal(v * 0.08 * conv, m.el, null, { raw: 1 }); } }); }
      if (lvU(b, 'gs_sixth')) { const lv = lvU(b, 'gs_sixth'); let n6 = 0; X.hooks.basic.push((V, bh, got) => { if (++n6 % 6 || !bh.rg) return; const r = row('gs_sixth', 'นัดที่หก', 'c', 'ทุกนัดที่ 6 คริแน่นอน ×(1+0.05×เลเวล) (j3b gs_sixth)'); r.casts += 1; r.dmg += C.deal(Math.max(0, (bh.rg.clo + bh.rg.chi) / 2 * (1 + 0.05 * lv) - bh.v), V.d.atkEl, null); }); }
      if (lvU(b, 'im_shatter')) X.hooks.land.push((p, m) => { const lv = lvU(b, 'im_shatter'), V = C.V(), h = hitOf(V.d, tg, { mul: (at(sk('im_shatter').mul, lv) || 0.7) / 2, el: 'water', magic: true, skill: true, sid: 'im_shatter', ro: 1 }), r = row('im_shatter', 'ทุบน้ำแข็ง', 'e', 'สกิลโดนตัวที่แข็ง: ดาเมจเพิ่ม (j3a im_shatter) · ประมาณ: มอนแข็งอยู่ 15% ของการโดนสกิล');
        r.casts += 0.15; r.dmg += C.deal(h.v * 0.15 * Math.max(1, m.tgN || 1), 'water', null); });
      if (lvU(b, 'im_aura')) { const lv = lvU(b, 'im_aura'); every('im_aura', 'ลมหนาวรอบตัว', 'c', 'ทุก 6−เลเวล วิ ติดเย็นเฉียบมอนรอบตัว (j3a im_aura) → แถวสถานะ', () => Math.max(1, 6 - lv), () => { C.ev.push({ t: C.t(), el: 'water', v: 0, n: 1, tg: Math.min(tg.n, tg.inR), sk: 1, force: 1, dur: 4 }); }); }
      if (lvU(b, 'wl_drain')) { const lv = lvU(b, 'wl_drain'); X.hooks.basic.push((V, bh, got) => { const r = row('wl_drain', 'ดูดวิญญาณ', 'e', 'ตีปกติดูด HP 0.06%×เลเวลของดาเมจ (c2a wl_drain · ตัวเลขต่อเลเวลยังไม่ได้เทียบเกม)'); r.heal += C.heal(C.mem[0], got * 0.0006 * lv, false, null); }); }
      // AUTO ไม่กดซ้ำเมื่อกดไปก็ไม่ได้อะไร: ลูกปราณเต็ม · กระสุนพิเศษยังเหลือ · วิญญาณไม่พอ
      X.canCast = (id) => (id === 'mo_spheres' ? sph < lvU(b, 'mo_spheres') : (id === 'gs_special' || id === 'gs_spin') ? gsN === 0 : X.canRS ? X.canRS(id) : true);
      // ---- ตัวคูณดาเมจตามสถานะระหว่างสู้: ความตายเยือน · ใต้แสงจันทร์ (bm_moon) · ความร้อน ----
      const deathLv = lvU(b, 'rp_death');
      X.dmgK = (el, o) => { if (o && o.raw) return 1; let k = 1;
        if (deathLv && !tg.dummy) k *= 1 + 0.15 * 0.2; // (เป้าเลือดต่ำกว่า 20%: ×1.15 ใน 20% ท้ายของการตีจนตาย — ประมาณ)
        if (deathLv && S.loose) k *= 1.1; // (มอนที่เพิ่งโดนเกี่ยว 2 วิ ×1.1 — j3b rp_death)
        if (X.state.moon && !(o && o.c3)) { const miss = 1 - C.mem[0].hp / C.mem[0].mx; k *= 1 + miss * X.state.moon; }
        if (X.fireK && el === 'fire') k *= X.fireK();
        return k; };
      // ---- ค่าสเตตัสที่เปลี่ยนระหว่างสู้ (ใช้แยกร่างคำนวณ: วิญญาณ, ลูกปราณ, เกียรติ, ระบำ, เพลง) ----
      let md = 0, mdLast = -9;
      if (on('sm_moondance')) X.hooks.basic.push(() => { if (C.t() - mdLast > 30) md = 0; mdLast = C.t(); md = Math.min(10, md + 1); });
      X.dyn = () => { const m = {}; let key = '', bless = 1;
        if (RS) { const s2 = Math.round(S.souls / 2) * 2; key += 's' + s2; m._souls = s2; }
        if (sph) { m.atk = (m.atk || 0) + 3 * sph; key += 'p' + sph; }
        if (honor && C.t() < honorUntil) { m.atk = (m.atk || 0) + 5 * honor; key += 'h' + honor; }
        if (md) { const mm = Math.round(md); m.aspd = (m.aspd || 0) + 1.5 * mm; if (mm >= 10 && lvU(b, 'sm_moondance') >= 10) m.crit = (m.crit || 0) + 10; key += 'm' + mm; }
        if (perfs.length) for (const P of perfs) { const vr = Math.min(3, 1 + Math.floor((C.t() - P.t0) / 5)), k = VMUL[vr] * (perfs.length > 1 ? 0.7 : 1), f = PERF[P.id](lvU(b, P.id), k); key += P.id + vr;
          if (f.m) for (const q in f.m) m[q] = (m[q] || 0) + f.m[q]; if (f.bless) bless = Math.max(bless, f.bless); }
        harv = harv.filter((x) => x > C.t()); if (harv.length) { m.matk = (m.matk || 0) + 4 * harv.length; key += 'w' + harv.length; }
        if (lvU(b, 'bk_pact')) { const miss = Math.floor((1 - C.mem[0].hp / C.mem[0].mx) * 100 / 3); if (miss > 0) { m.atk = (m.atk || 0) + Math.min(25, miss); m.aspd = (m.aspd || 0) + Math.min(50, 2 * miss); key += 'k' + miss; } } // (bk bk_pact: ทุก 3% HP ที่หาย ATK +1% ความเร็ว +2%)
        if (!key) return null; return { key, m, bless, souls: RS ? m._souls : undefined }; };
      return X;
    }
    // ======== ทะเบียนว่าแล็บจำลองสกิลแต่ละตัวอย่างไร (สเปก 014: ต้องไม่มี 'x' = ไม่นับ) ========
    // v = ตรงกับเกมใน oracle · c = พอร์ตจากโค้ดเกม ยังไม่ได้เทียบ · e = ประมาณ (มีเหตุผลกำกับ) · n = ไม่มีผลต่อดาเมจ/ฮีล/ยืนรับ (มีเหตุผลกำกับ)
    const COVER = {
      pr_resurrect: ['n', 'ชุบชีวิตเพื่อน: ไม่มีผลต่อดาเมจ/ฮีลใน 60 วิ'], mo_snap: ['n', 'ก้าวพริบตา: เคลื่อนที่อย่างเดียว'], pp_swap: ['n', 'สลับที่กับหุ่น: เคลื่อนที่อย่างเดียว'],
      im_wall: ['n', 'กำแพงน้ำแข็งขวางทาง: ไม่ทำดาเมจ'], sh_substitute: ['e', 'หลบ 2 ครั้ง: ยืนรับนับไม่ได้ (ไม่รู้จังหวะมอนตี) · ไม่มีผลต่อดาเมจ'], ro_hide: ['n', 'หายตัว: ไม่มีผลต่อดาเมจ'],
      ro_steal: ['n', 'ขโมยของ: ไม่มีผลต่อดาเมจ'], shadowstep: ['n', 'เคลื่อนที่อย่างเดียว'],
      fm_master: ['c', 'เผาซ้อนได้ 8 ชั้นในแถวสถานะ'], fm_spread: ['e', 'ไฟกระโดดเมื่อตัวติดเผาตาย: แถวสถานะนับเผาต่อตัวอยู่แล้ว ส่วนที่กระโดดหลังมอนตายประมาณเป็น 0 (หุ่นไม่ตาย)'],
      im_aura: ['c', 'ติดเย็นเฉียบทุก 6−เลเวล วิ → แถวสถานะ'], im_shatter: ['e', 'ดาเมจเพิ่มเมื่อสกิลโดนตัวแข็ง: ถือว่ามอนแข็ง 15% ของการโดน'],
      bd_band: ['c', 'เล่นได้ 2 เพลงที่ Lv5 (×0.7) · เพลงค้าง 3 วิ'], ws_heart: ['n', 'เกาะเพื่อนได้ 2 ดวง: แล็บนับดวงไฟเกาะเป็นฮีลรวม'], ws_swift: ['e', 'ดวงไฟเกิดเร็วขึ้น: นับในจำนวนดวงคงที่'],
      ws_flock: ['c', 'จำนวนดวงไฟ min(5, 1+เลเวล/2) ใช้กับดวงไฟยิงเองและหลอมดวงไฟ'], wh_steelcrow: ['c', 'เหยี่ยว ×1.2 ในเหยี่ยวโฉบอัตโนมัติ'], pp_soulstring: ['n', 'มอนที่เชิดคริได้: แล็บไม่จำลองการเชิดมอน'],
      lk_lighthouse: ['c', 'เขตแสง ×1.2'], gs_sixth: ['c', 'ทุกนัดที่ 6 คริแน่นอน ×(1+0.05×เลเวล)'], sm_focus: ['e', 'ท่าชักดาบคริแน่นอนหลังพัก 2 วิ: AUTO ตีต่อเนื่อง จึงแทบไม่เกิด'],
      bk_pact: ['c', 'ATK/ความเร็วตาม HP ที่หายระหว่างสู้ (ฉากที่เราไม่โดนตี = 0)'], wl_harvest: ['c', 'มอนตาย (ระหว่างสู้) ได้วิญญาณ MATK +4% อยู่ 20 วิ · หุ่นไม่ตาย = 0'], wl_drain: ['e', 'ดูด HP 0.06%×เลเวลของดาเมจตีปกติ · ดูด SP ไม่นับ (เล็กมาก)'],
      am_doublecast: ['c', 'ร่ายซ้ำ 1%×เลเวลบนร่ายอัตโนมัติ'], am_chainreact: ['e', 'ปฏิกิริยาธาตุ +6% · ต่อร่ายอัตโนมัติ 10%: ปฏิกิริยาคิดในแถวสถานะ'], am_convergence: ['c', 'สลับธาตุตามลำดับที่ AUTO ร่าย ดาเมจเวท +8% ซ้อน 3 ชั้น 6 วิ'],
      sm_heart: ['c', 'ท่า ATK+MATK: ×0.75 × (1 + MATK/ATK) × 1.2 (jobs3_skills_a.js = cas_8118d6c3caa5.js:50-56)'], rp_death: ['e', '×1.15 เป้าต่ำกว่า 20% (มอนจริง: 20% ท้าย) · ×1.1 มอนที่เพิ่งโดนเกี่ยว 2 วิ'],
      rp_souls: ['c', 'นับวิญญาณจริงระหว่างสู้: ATK ตามจำนวนดวง (j3b:778-1097)'], rp_shroud: ['c', 'รับดาเมจลด min(25, เลเวล×วิญญาณ)%'], rp_scythemastery: ['c', 'ตีปกติกวาดทุกตัวข้างหน้า: ติดรอยวิญญาณทุกตัวในระยะ'],
      ro_venomheart: ['e', 'ตีปกติติดพิษ 2% → แถวสถานะ · พิษแรงขึ้น 5% ไม่คูณ (ตัวคูณพิษอยู่ฝั่งเซิร์ฟเวอร์)'], as_venom: ['e', 'ตีปกติติดพิษ 3% → แถวสถานะ · พิษแรงขึ้น 10% ไม่คูณ (ตัวคูณพิษอยู่ฝั่งเซิร์ฟเวอร์)'], as_edp: ['c', 'ATK +12% · ทุกการตีติดพิษ → แถวสถานะ'],
      bk_frenzy: ['e', 'ชั้นเลือดเดือด: ค่าสเตตัสเต็มชั้น (ตีเป้าเดิมต่อเนื่อง)'], mg_fireheart: ['c', 'ดาเมจไฟ % · เลือกเวทของร่ายอัตโนมัติ'], mg_stormheart: ['c', 'ดาเมจลม % · เลือกเวทของร่ายอัตโนมัติ'], mg_iceheart: ['c', 'เลือกเวทของร่ายอัตโนมัติ'],
      fm_gauge: ['c', 'ความร้อน 0–100 จากสกิลไฟ: ดาเมจไฟ +⌊ความร้อน/10⌋×(0.5+0.1×เลเวล)%'], sc_core: ['c', SIGN.sc_core],
      am_orbwater: ['c', 'ลูกแก้วเปิดอยู่: ร่ายอัตโนมัติวนเวทตามลูก'], am_orbfire: ['c', 'ร่ายอัตโนมัติวนลูกไฟ · เวทร่ายอัตโนมัติ +3%'], am_orbwind: ['c', 'ความเร็ว +1% · โอกาสร่ายอัตโนมัติ +0.5%'],
      ar_doubleshot: ['c', 'ยิงเบิ้ล ×1.1 ในตีปกติ'], ro_double: ['c', 'ตีเบิ้ลในตีปกติ'], sm_twin: ['c', 'ความเร็วโจมตีจากข้อมูลพาสซีฟ'], fm_orbfire: ['c', 'ข้อมูลพาสซีฟ'], im_winter: ['c', 'ข้อมูลพาสซีฟ'],
      kn_aurablade: ['c', 'ดาบออร่า: บวกตรงทุกตีปกติ'], pal_holyblade: ['c', 'ตีปกติ +4%×เลเวล แสง'], lk_torchmastery: ['c', 'ตีปกติ +3%×เลเวล'], pp_edge: ['c', 'ตีปกติด้าย +4%'], mastery: ['v', 'ATK +4 ต่อเลเวล'], body: ['v', 'HP%'], mind: ['v', 'SP%'],
      bi_barrier: ['c', 'โล่ = 14%×HP + MATK นับเป็นฮีลเมื่อโดนตี'], bi_mercy: ['c', 'วงเมตตาบนตีปกติ'], pr_duple: ['c', 'ลงทัณฑ์บนตีปกติ 3%×เลเวล'], blessing: ['c', 'บัฟพร'], bi_clementia: ['c', 'บัฟทีม'], bi_canto: ['c', 'บัฟทีม'],
      sm_moondance: ['c', 'ระบำ: ความเร็ว +1.5%/ชั้นตามจำนวนตี สูงสุด 10'], sm_enchant: ['c', 'ดาบธาตุ MATK บนตีปกติ'], fm_seek: ['c', 'ลูกไฟแตก 3 ลูกต่อตีปกติลูกแก้ว'], im_armor: ['e', 'เกราะดูดซับ MATK×(1.5+0.25×เลเวล): นับเป็นโล่เมื่อโดนตี'],
      pp_puppet: ['c', 'หุ่นไม้ตีตามความเร็วโจมตี'], wh_wolf: ['c', 'หมาป่าตีตามความเร็วโจมตี'], wl_lantern: ['c', 'ตะเกียงยิงตามความเร็วโจมตี'], ss_faith: ['c', 'ศรัทธา → ดาวพิพากษา'],
      pal_layhands: ['v', 'ฮีลตาม HP สูงสุด'], ws_latch: ['e', 'ฮีลดวงไฟเกาะ'], ws_burst: ['c', 'ฮีลแตกดวงไฟ'], lk_flare: ['e', 'ฮีลโคม: ต้องมีโคมวางอยู่'],
      q: ['v', 'ตีปกติ'], e: ['v', 'ตีปกติ'],
      mg_autospell: ['c', 'ร่ายอัตโนมัติ 1.5%×เลเวล เว้น 0.8 วิ เวทตามหัวใจธาตุ (skills_v21.js = cas_1f1985bf3b3e.js:417) · SP ครึ่งหนึ่งไม่หัก'], pal_faithblade: ['c', 'ฮีล 1% เว้น 3.5 วิ · Lv3 ทุกตีที่ 10 แสงรัศมี 170'],
      wh_autoblitz: ['c', 'โอกาส LUK÷6+เลเวล÷2 % · 2 ครั้ง (skills_v21.js = cas_1f1985bf3b3e.js:559-565) · ไม่หัก DEF มอน'], pp_guide: ['e', 'มอนข้ามเส้นด้าย: ถือว่า 1 ตัวคร่อมเส้นตลอด'],
      lk_radiance: ['c', 'เผาผี/อมตะ/มืดในเขตแสงทุก 0.5 วิ · ฮีล 0.5%×เลเวล ทุก 5 วิ'], ws_swarm: ['c', 'ดวงไฟยิงเองทุก max(0.8, 1.6/ความเร็วโจมตี) วิ'],
    };
    function skillCover(id) {
      const s = sk(id); if (!s) return { k: 'x', why: 'ไม่มีข้อมูลสกิล' };
      if (COVER[id]) return { k: COVER[id][0], why: COVER[id][1] };
      if (PROCS[id]) return { k: 'c', why: 'พาสซีฟลุ้นบนตีปกติ' };
      if (UTIL[id]) { const u = UTIL[id](1); return { k: u.why ? 'e' : 'c', why: u.src + (u.why ? ' · ' + u.why : '') }; }
      if (PERF[id]) return { k: 'c', why: 'การแสดงของกวี: ท่อน ×1/×1.5/×2 · SP 2/วิ' };
      if (SIGN[id]) return { k: ['bc_beam', 'pa_howl', 'wn_statue', 'hx_contagion', 'sb_stars', 'ms_still'].includes(id) ? 'e' : 'c', why: SIGN[id] };
      for (const j in D.c3) { const c = D.c3[j]; if (c.aw === id) return { k: 'c', why: 'ร่างตื่น: วงจันทร์เต็มจากสกิลที่ปลุกพลัง ตื่น 8+2×เลเวล วิ + ค่าร่างตื่นตามเลเวล' }; const E = c.enh.find((e) => e.id === id); if (E) return { k: 'c', why: 'ปลุกพลัง ' + ((sk(E.of) || {}).n || E.of) + ': ×(1+0.025×เลเวล) + เอฟเฟกต์ ' + E.fx + ' (class3_core.js = cas_2eec2b740a70.js:39-213, :377, :396)' }; }
      if (MH[id]) { const m = MH[id](1, { inR: 1, n: 1 }, { W: {}, aspdMul: 1 }, null); return { k: m.e ? 'e' : 'c', why: 'หลายฮิต: ' + m.src + (m.e ? ' · ' + m.e : '') }; }
      if (HEALS[id]) return { k: 'c', why: 'ฮีล' };
      const ne = (o) => o && (Array.isArray(o) ? o.some((x) => x && Object.keys(x).length) : Object.keys(o).some((k) => ne(o[k]) || typeof o[k] === 'number'));
      if ((s.k === 'active' || s.k === 'buff') && s.mul && s.mul.some((x) => x > 0) && s.ty !== 'buff') return { k: s.mulEst ? 'e' : 'v', why: 'ดาเมจต่อฮิตเทียบ oracle' };
      if (ne(s.pass) || ne(s.passS) || ne(s.passW) || ne(s.buff) || ne(s.buffS) || ne(s.buffW)) return { k: 'v', why: 'ค่าสเตตัสจากข้อมูลสกิล' };
      return { k: 'x', why: 'ยังไม่จำลอง' };
    }

    function castModel(b, d, tg, id) {
      const s = sk(id), lv = lvU(b, id), rf = runeFx(b, id, tg), c3 = c3Of(b, id);
      const out = { id, n: s.n, lv, heal: null, dmg: 0, hitsEach: [], steps: [], conf: s.mulEst ? 'e' : 'v', notes: [], rf }; // ('v': ดาเมจต่อฮิตกับเวลาร่าย/ดีเลย์/คูลดาวน์ตรงกับเกมใน oracle.py · หลายฮิต/วงกว้าง/รูนลดเป็นประมาณด้านล่าง)
      // SP ต่อการร่าย: max(0, round(sp(lv) × spCostK)) (skills.js NC.spCost = cas_c99ae04a836d.js:273) · รูนเลือด: ใช้ HP ceil(SP × hp) แทน (bl_runes.js:420-424)
      const sp0 = Math.max(0, Math.round((at(s.sp, lv) || 0) * (d.spCostK || 1)));
      out.sp = rf.hpCost ? 0 : sp0; out.hpCost = rf.hpCost ? Math.ceil(sp0 * rf.hpCost) : 0;
      // รอบ P3 เรลิก (s2builds.js = cas_c8041356ac22.js:127-133 · relics.sp จาก s2view): pact → SP 0 · twin → SP ceil(SP × twin)
      // HP ที่ pact กิน = SP × pactHp ("ใช้ HP แพงกว่า SP 2 เท่า") คิดฝั่งเซิร์ฟเวอร์ = ประมาณ
      { const RS = (D.p3 && D.p3.relics && D.p3.relics.sp) || {}, bb = d._b || {};
        if (relicOn(bb, 'pact')) { out.hpCost = Math.max(out.hpCost, Math.ceil(sp0 * (RS.pactHp || 0))); out.sp = 0; }
        else if (relicOn(bb, 'twin') && out.sp > 0 && RS.twin > 0) out.sp = Math.ceil(out.sp * RS.twin); }
      const dmgK = rf.dmgK * (1 + rf.echoK);
      // damage on monsters
      const mul = at(s.mul, lv);
      // แสงเยียวยาทำดาเมจเฉพาะมอนอมตะ/ธาตุมืด (class2_skills_c.js)
      const healHitsOnly = id === 'pr_heal' && !['undead', 'shadow'].includes(tg.el);
      if (mul && mul > 0 && !healHitsOnly && s.k !== 'buff' && ['magic', 'phys', 'best', 'hybrid', 'debuff', 'heal'].includes(s.ty || 'magic')) {
        const magic = s.ty !== 'phys' && s.ty !== 'hybrid' && !(s.ty === 'best' && d.job.main !== 'int');
        // ท่า ATK+MATK (hybrid): ฮิตกายภาพ mul × 0.75 × (1 + MATK เฉลี่ย / ATK) × ใจดาบเวท 1.2 (jobs3_skills_a.js = cas_8118d6c3caa5.js:50-56)
        const hyK = s.ty === 'hybrid' ? 0.75 * (1 + d.matkAvg / Math.max(1, (d.batk + (d.watk[0] + d.watk[1]) / 2) * d.atkMul)) * (lvOf(b, 'sm_heart') ? 1.2 : 1) : 1;
        // ไล่ผีอมตะ: มอนอมตะ/ธาตุมืด ×2 (class2_skills_c.js RUN.bi_turnundead = cas_fdaea938a542.js:163-164)
        const tuK = id === 'bi_turnundead' && (tg.el === 'undead' || tg.el === 'shadow') ? 2 : 1;
        // ตัวคูณแฝง: k = DMG[สกิล] ถ้ามี ไม่งั้น c3k (rotiming.js:237) — c3k เป็น 1 สำหรับสกิลฐาน จึงไม่คูณพลังขั้น 3 ซ้ำที่ตัวสกิล
        const h = hitOf(d, tg, { mul: mul * tuK * hyK, el: s.el || undefined, magic, skill: true, sid: id, ro: s.ro || 1, pierce: rf.pierce, c3: c3 ? c3.powK : undefined });
        if (h.p3e) { out.conf = 'e'; out.notes.push('รอบ P3: มีตัวคูณประมาณ (เรลิก/บอร์ด/คราบกลางคืน/มอนโล่/มอนหลบ) — ดูขั้นการคิด'); } // (สกิลที่ปลุกพลัง: ฮิตของตัวเอง ×(1 + 0.025×เลเวล + ร่างตื่น) class3_core.js = cas_2eec2b740a70.js:396-397)
        if (tuK !== 1) h.steps.push(['ไล่ผีอมตะ: เป้าอมตะ/มืด ×2', Math.round(h.v)]);
        if (hyK !== 1) h.steps.push(['ท่า ATK+MATK: ×' + hyK.toFixed(3) + ' (0.75 × (1 + MATK/ATK)' + (lvOf(b, 'sm_heart') ? ' × ใจดาบเวท 1.2' : '') + ')', Math.round(h.v)]);
        const hits = s.hits || 1;
        let targets = 1;
        const area = (s.rk && s.rk.includes('r')) || id === 'bi_heal' || id === 'bi_sanctuary' || id === 'magnus';
        if (area) targets = tg.inR; else if (rf.proj) targets = Math.min(tg.n, 1 + rf.proj);
        out.dmg = h.v * hits * targets * dmgK;
        out.hitV = h.v * dmgK; out.hits = hits; out.tgN = targets;
        // รอบ P2: สกิลตีหลายครั้ง/หลายช่วง ตามโค้ดเกม (ตาราง MH)
        const mh = MH[id] ? MH[id](lv, tg, d, b) : null;
        if (mh) { let sum = 0, hn = 0; for (const [n0, k0, w] of mh.p) { const tt = w === 'one' ? 1 : w === 'up5' ? Math.min(5, tg.inR) : tg.inR; sum += n0 * k0 * tt; hn += n0; }
          out.dmg = h.v * sum * dmgK; out.hits = hn; out.tgN = hn > 0 ? sum / hn : 0; out.mh = mh;
          out.notes.push('ตีหลายครั้ง: ' + mh.src + (mh.e ? ' · ประมาณ: ' + mh.e : '')); if (out.conf === 'v') out.conf = 'c'; if (mh.e) out.conf = 'e'; } out.el = s.el || d.atkEl || 'neutral'; out.rg = h.rg; out.magic = magic; out.dmgK = dmgK;
        out.steps = h.steps.concat([[(out.hits > 1 ? Math.round(out.hits * 10) / 10 + ' ครั้ง × ' : '') + (Math.round(out.tgN * 100) / 100) + ' ตัว' + (dmgK !== 1 ? ' × รูน ' + dmgK.toFixed(3) : ''), Math.round(out.dmg)]]);
        if (out.conf === 'v' && (hits > 1 || dmgK !== 1 || rf.proj)) out.conf = 'c'; // (จำนวนฮิตกับผลรูนมาจากโค้ดเกม ยังไม่ได้เทียบกับเกม)
        if (rf.conf === 'e' && dmgK !== 1) out.conf = 'e';
        if (!mh && !s.hits && /ทุก [\d.]+ วิ/.test(s.d || '')) { out.conf = 'e'; out.notes.push('สกิลนี้ตีหลายครั้งแต่ยังนับเป็นครั้งเดียว'); }
        if (area && tg.n > 1) { out.notes.push('วงกว้าง: โดน ' + (Math.round(tg.inR * 100) / 100) + ' ตัว = มอนในระยะ ' + tg.r + ' ตัวจากฝูง ' + tg.n + (tg.areaK > 1 ? ' (สกิลวงกว้างขึ้น ×' + tg.areaK.toFixed(2) + ')' : '') + ' (ประมาณ)'); out.conf = 'e'; }
        // ฮิตเสริมของรูน: ดาวตก/วงค้าง (ฮิตของรูนเอง ไม่คูณรูนของสกิล) · เด้ง/สะเก็ด/ทางกลับ (ลูกเดิม คูณรูนของสกิล)
        for (const x of rf.extra) {
          if (!(x.n > 0)) continue;
          const own = x.why === 'ดาวตก' || x.why === 'วงค้าง', hx = x.el && x.el !== (s.el || undefined) ? hitOf(d, tg, { mul, el: x.el, magic, skill: true, sid: own ? null : id, ro: 1, sure: x.sure }) : h;
          const v = hx.v * x.k * x.n * (own ? 1 : rf.dmgK); out.dmg += v; out.steps.push(['+ ' + x.why + ' ' + x.n + ' × ' + x.k.toFixed(2), Math.round(v)]);
        }
        if (rf.corrode > 0) { const v = out.dmg * rf.corrode * 4; out.dmg += v; out.steps.push(['+ พิษรูนกัดกร่อน 4 วิ × ' + rf.corrode, Math.round(v)]); out.conf = 'e'; }
        if (c3 && c3.E.fx && c3.E.fx !== 'heal') {
          // เอฟเฟกต์ปลุกพลัง (class3_core.js = cas_2eec2b740a70.js:377): mul = max(mul สกิล × (0.15 + 0.015×เลเวล), 0.4 + 0.04×เลเวล) ธาตุ/ชนิดของสกิลเดิม
          // ตัวคูณแฝง = RO_FILL ของสกิลเดิม (rotiming.js = cas_aca38efb205a.js:165-177) · ไม่คูณพลังขั้น 3 ซ้ำ · รูปวงตามแบบ (c3core:39-213)
          const em = Math.max(mul * (0.15 + c3.lv * 0.015), 0.4 + c3.lv * 0.04), F = C3FX[c3.E.fx];
          const he = hitOf(d, tg, { mul: em, el: s.el || undefined, magic, skill: true, ro: roFill(s) });
          const [a0, o0, why] = F ? F(c3.big, tg.inR) : [1, 0, c3.E.fx];
          // (รอบ P3 แก้แท็กเกิน: เป้าเดียว + ฮิตเดียว + รูปเสา/วง/ฟันซ้ำ/โซ่/หนาม = สูตรเกมตรงทั้งหมด → 'c' · ฝน/ดาบตก/เศษ (ถือว่าลูกละตัว) หรือหลายตัว/หลายฮิต = 'e')
          const c3e = tg.inR > 1 || (out.hits || 1) > 1 || ['rain', 'blades', 'shards'].includes(c3.E.fx) || !F;
          const nFx = Math.min(c3.n, Math.max(1, Math.round(out.hits || 1))); // (ติดได้ไม่เกินประจุ และฮิตต้องห่างกันเกิน 0.12 วิ ภายใน 4 วิหลังร่าย: C3.setOff c3core:373-378)
          const v = he.v * (a0 + o0) * nFx; out.dmg += v; out.c3v = v;
          out.steps.push(['+ ปลุกพลัง ' + sk(c3.E.id).n + ': ' + why + ' × ' + nFx + ' ครั้ง (mul ' + em.toFixed(2) + ')', Math.round(v)]);
          out.notes.push('ปลุกพลัง ' + sk(c3.E.id).n + ' Lv ' + c3.lv + ': สกิลแรงขึ้น ×' + c3.powK.toFixed(3) + ' + ' + why + ' · ติด ' + nFx + ' ครั้งต่อการร่าย (ไม่เกิน ' + c3.n + ' ประจุ และไม่เกินจำนวนจังหวะฮิต)' + (c3e ? ' · ประมาณ: รูปวง/จำนวนตัวที่โดน' : ''));
          if (c3e) out.conf = 'e'; else if (out.conf === 'v') out.conf = 'c';
        }
      }
      // heal
      const H = HEALS[id];
      // สกิลช่วย/การแสดง/ตัวเรียก: AUTO กดเมื่อผลหมด (ผลอยู่ใน p2Of)
      if (UTIL[id] || PERF[id] || ['wh_wolf', 'wl_lantern', 'pp_puppet'].includes(id)) { out.util = UTIL[id] ? UTIL[id](lv).dur : Infinity; if (['wh_wolf', 'wl_lantern', 'pp_puppet'].includes(id)) { out.dmg = 0; out.notes.push('ตัวเรียก: ดาเมจอยู่ในแถวของสัตว์/หุ่น'); } }
      if (H && lv) {
        const f = H(d, lv), healK = f.hk ? d.healK : 1, pk = c3 ? c3.powK : 1;
        // รูนก้อง/รูนแยกเล่นทั้งสกิลซ้ำ (RUN[id] อีกรอบ): ฮีลซ้ำเต็มก้อน เพราะ ECHO.k คูณแค่ฮิตดาเมจ (bl_runes.js:477-489, :470)
        const rep = 1 + (rf.echoK > 0 ? 1 : 0) + (rf.reruns || 0);
        out.heal = { hp: f.hp, mk: f.mk, mkv: d.matkAvg * f.mk, k: healK * pk * (id === 'pr_heal' && b.awake && c3Perk(b) ? 1 + (c3Perk(b).heal || 0) / 100 : 1),
          kh: f.kh, pulses: f.pulses || 1, every: f.every || 0, one: !!f.one, conf: f.conf, healK, pk, rep };
        if (rep > 1) out.notes.push('รูนร่ายซ้ำ: ฮีลซ้ำ ' + rep + ' รอบต่อการร่าย');
        if (c3 && c3.E.fx === 'heal') out.heal.extra = { n: c3.n, amt: d.matkAvg * (0.6 + c3.lv * 0.06) * d.healK * (c3.big ? 1.3 : 1), name: sk(c3.E.id).n, lv: c3.lv };
      }
      // ม่านแสงคุ้มภัย: โล่ round(maxHp × soak% + (MATK ต่ำ + สูง)) (RUN.bi_barrier = cas_fdaea938a542.js:101-104, soak 12 + 2 lv :32)
      if (id === 'bi_barrier' && lv) out.shield = { v: Math.round(d.maxHp * (12 + 2 * lv) / 100 + d.matk[0] + d.matk[1]), dur: (at(s.dur, lv) || 20), why: 'ม่านแสงคุ้มภัย' };
      // รูนเปลือก: บัฟแล้วได้โล่ k × HP สูงสุด 8 วิ (bl_runes.js:496)
      if (rf.shell > 0 && s.k === 'buff') out.shield2 = { v: Math.round(d.maxHp * rf.shell), dur: 8, why: 'รูนเปลือก' };
      return out;
    }

    // ---------------- 60-second rotation, the hero's own HP and the Star Saint's faith ----------------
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
      // HP the hero loses a second: the target monster's average hit (×0.8 hit chance) every 1.5 s, × the monsters on us (ประมาณ)
      if (b.party && b.party.dmgIn != null && b.party.dmgIn !== '') return +b.party.dmgIn;
      if (tg.dummy) return 0; // (หุ่นทดสอบไม่ตีกลับ: ฮีลจริงเป็น 0 ใช้ "ฮีลเต็มกำลัง" แทน)
      const per = Math.max(1, tg.atk * 0.8 / 1.5);
      return Math.round(per * Math.max(1, tg.n));
    }

    // ---------------- การ์ดวิชามอน (รอบ P1): พอร์ตจาก js/bl_arts.js = cas_43537bf22ac3.js ----------------
    const ART = () => (D.arts || {});
    const levelOfPts = (n) => { const P = (ART().LV || {}).pts || [0]; let l = 1; for (let i = 1; i < P.length; i++) if (n >= P[i]) l = i + 1; return l; }; // (bl_arts.js:210)
    const jobTier = (b) => { const j = J[b.job]; return j ? j.t || 0 : 0; };
    // ช่องที่เปิดตามขั้นอาชีพ: ท่า [0, 1] (ช่อง 8 ที่อาชีพขั้น 1) · พาสซีฟ [0, 2, 3] (LV.ap.open :172 · slotOpen :217)
    const slotOpenB = (b, kind, i) => { const O = ((ART().LV || {}).ap || {}).open; return !O || !O[kind] || jobTier(b) >= (O[kind][i] || 0); };
    const cardById = (id) => (id ? D.cards.find((c) => c.id === id) : null);
    const artLvOf = (b, t) => Math.max(1, Math.min(10, ((b.artLv && b.artLv[t]) | 0) || 1));
    // ส่วนพาสซีฟที่นับ: การ์ดในช่องที่เปิด · ส่วนเดียวกันสองช่องนับครั้งเดียว ตัวที่แรงสุด (apKey / apParts :646-655)
    function apParts(b) {
      const best = {};
      (b.cards || []).slice(0, 3).forEach((t, i) => {
        const c = cardById(t); if (!c || !c.ap || !slotOpenB(b, 'pas', i)) return;
        const el = c.el || 'neutral';
        for (const part of c.ap) { const k = part[0] === 'A' ? 'A:' + part[1] + (['amp', 'est', 'res'].includes(part[1]) ? ':' + el : '') : 'P:' + part[1] + ':' + part[2] + (part[2] === 'status' ? ':' + el : ''); const n = part[part.length - 1]; if (!best[k] || n > best[k].n) best[k] = { part, n, t, el, k, c }; }
      });
      return Object.values(best);
    }
    // ส่วนติดตัว (A) ของพาสซีฟการ์ด → ค่าของตัวละคร (apMods: bl_arts.js:657-672 · AP_MOD จากโค้ดเกม)
    const ST_OF_AP = { fire: 'burn', water: 'chill', wind: 'shock', earth: 'crack', shadow: 'curse', holy: 'purify' };
    function apModsOf(b) {
      const out = {}, M = ART().AP_MOD || {}, add2 = (k, v) => { out[k] = (out[k] || 0) + v; };
      for (const x of apParts(b)) { if (x.part[0] !== 'A') continue; const ty = x.part[1];
        if (ty === 'amp') add2('el_' + x.el, x.n); else if (ty === 'est') { if (ST_OF_AP[x.el]) add2('st_' + ST_OF_AP[x.el], x.n); } else if (ty === 'res') add2('rel_' + x.el, x.n); else if (M[ty]) add2(M[ty], x.n); }
      return out;
    }
    const famPair = (b) => { const A = (b.arts || []).slice(0, 2).map((t) => cardById(t)).filter((c) => c && c.a); return A.length === 2 && A[0].id !== A[1].id && !A[0].a.boss && !A[1].a.boss && A[0].a.fam === A[1].a.fam; }; // (pairFam :403)
    const elPair = (b) => { const A = (b.arts || []).slice(0, 2).map((t) => cardById(t)).filter((c) => c && c.a); if (A.length < 2 || A[0].id === A[1].id) return ''; const [x, y] = [A[0].a.el, A[1].a.el]; if (x === y) return 'same'; return (((ART().LV || {}).elPairs) || []).some(([p, q]) => (x === p && y === q) || (x === q && y === p)) ? 'react' : ''; }; // (pairEl :408)
    // ท่าของการ์ด 1 ครั้ง: พลัง k = mul × LV.k[เลเวล] × pk (cast :634) แล้วนับฮิตตามท่า (MOVES :490-598)
    function artModel(b, d, tg, t) {
      const c = cardById(t); if (!c || !c.a) return null;
      const A = c.a, LV = ART().LV || {}, lv = artLvOf(b, t), key = A.boss ? 'boss' : A.fam;
      const P = Object.assign({ cd: 0, cdK: 1, pk: 1 }, (LV.moves || {})[key] || {});
      ((LV.perks || {})[key] || []).forEach((m, i) => { if (lv >= (LV.perkAt || [3, 6, 10])[i]) for (const k in m) P[k] = (P[k] || 0) + m[k]; }); // (paramsOf :193-197)
      const k = (A.mul || 1) * ((LV.k || [])[lv - 1] || 1) * P.pk;
      const cd = (A.cd + P.cd) * P.cdK * (famPair(b) ? (LV.famCd || 0.9) : 1); // (cdOf :406)
      const magic = d.job.main === 'int'; // (วิชามอนชนิด best: ATK หรือ MATK ตามสายหลัก เหมือนสกิล best อื่นของแล็บ)
      const H = (mul, o) => hitOf(d, tg, Object.assign({ mul, el: (o && o.el) || A.el, magic, skill: true, sid: null, ro: 1, sure: true }, o || {})).v;
      const N = tg.inR, one = 1, out = { t, n: A.n + (A.boss ? ' (บอส)' : ''), lv, k, cd, dmg: 0, heal: 0, party: 0, guard: null, vuln: null, conf: 'c', notes: [] };
      const add = (v, why) => { out.dmg += v; out.notes.push(why); };
      switch (A.boss ? A.mv : A.fam) {
        case 'split': add(H(k * P.boom) * P.n * N, 'ร่างแยก ' + P.n + ' ตัวระเบิด ×' + P.boom); if (P.act) add(H(k * P.act) * P.n * P.life, 'ร่างแยกช่วยตี (ถือว่า 1 ครั้ง/วิ)'), out.conf = 'e'; break;
        case 'bomb': add(H(k * P.hk) * N + (P.chain ? H(k * 0.5) * P.chain : 0), 'ระเบิด ×' + P.hk + (P.chain ? ' + ลูกเล็ก ' + P.chain : '')); break;
        case 'heal': out.heal = P.heal + Math.floor(c.lv / 10) / 100; out.party = P.party; if (P.guard) out.guard = { k: P.guardK, dur: P.guard }; break;
        case 'shield': out.guard = { k: P.guard, dur: P.dur }; add(H(k * P.hk) * N, 'กระแทกกลับ ×' + P.hk); break;
        case 'summon': add(H(k * P.act) * P.n * P.life, 'ลูกฝูง ' + P.n + ' ตัว ' + P.life + ' วิ (ถือว่า 1 ครั้ง/วิ)'); out.conf = 'e'; break;
        case 'shoot': add(H(k) * Math.min(P.n, tg.n > 1 ? P.n : P.n), 'กระสุน ' + P.n + ' ลูก (ถือว่าโดนทุกลูก)'); out.conf = 'e'; break;
        case 'burrow': add(H(k * P.hk) * N * P.pops, 'โผล่ทะลวง ×' + P.hk + ' ' + P.pops + ' ครั้ง'); break;
        case 'sonic': add(H(k) * N * (1 + (P.echo || 0)), 'คลื่นเสียง' + (P.echo ? ' + สะท้อน ×' + P.echo : '')); break;
        case 'spore': add(H(k) * N, 'โปรยผง'); break;
        case 'swoop': add(H(k) * N * (P.back ? 2 : 1), 'โฉบ' + (P.back ? ' ไป-กลับ' : '')); out.conf = 'e'; break;
        case 'leap': add(H(k * 1.2) * N, 'ทุบ ×1.2'); break;
        case 'charge': add(H(k) * N + (P.end ? H(k * P.end) * N : 0), 'พุ่งชน' + (P.end ? ' + ระเบิดท้าย ×' + P.end : '')); out.conf = 'e'; break;
        case 'poison': add(H(k * 0.25 + 0.12, { el: 'poison' }) * N * P.dur, 'บ่อพิษ ' + P.dur + ' วิ ทุกวิ ×(k×0.25+0.12)'); break;
        case 'flame': add(H(k * 0.2 + 0.1, { el: 'fire' }) * N * Math.round(P.dur / 0.5), 'ทางไฟ ' + P.dur + ' วิ ทุก 0.5 วิ'); out.conf = 'e'; break;
        case 'thread': add(H(k) * Math.min(tg.n, P.n), 'ดึง ' + P.n + ' ตัว'); if (P.vuln) out.vuln = { k: 1 + P.vuln, dur: 4 }; break;
        case 'star': add(H(k, { el: 'holy' }) * P.n * Math.min(N, 1) + (P.big ? H(k * P.big, { el: 'holy' }) * N : 0), 'ดาวตก ' + P.n + ' ลูก (ถือว่าลูกละ 1 ตัว)'); out.conf = 'e'; break;
        case 'hex': add(H(k * P.hk) * N, 'คำสาป ×' + P.hk); out.vuln = { k: P.vuln, dur: P.dur }; break;
        case 'phase': add(H(k * 1.2) * N, 'ฟันรอบตัว ×1.2'); break;
        case 'quake': add(H(k) * N, 'สะเทือนดิน'); break;
        case 'wave': add(H(k) * N, 'คลื่นน้ำ'); out.conf = 'e'; break;
        case 'gust': add(H(k * 0.25 + 0.1, { el: 'wind' }) * N * Math.round(P.dur / 0.5), 'ลมหมุน ' + P.dur + ' วิ ทุก 0.5 วิ'); break;
        case 'strike': { const hc = hitOf(d, tg, { mul: k * P.hk, el: A.el, magic, skill: true, ro: 1, sure: true }); add(hc.v * Math.min(tg.n, P.n), 'ฟาด ×' + P.hk + ' (คริแน่นอน: ไม่ได้คูณคริเพิ่ม)'); out.conf = 'e'; break; }
        // ท่าของบอส (BOSS :55-79): จำนวนฮิตตามตาราง
        case 'homing': add(H(k) * (A.x.n || 1), (A.x.n || 1) + ' ตัวพุ่งไล่'); out.conf = 'e'; break;
        case 'zone': add(H(k) * N * (A.x.dur || 1), 'วง ' + A.x.dur + ' วิ ทุกวิ'); break;
        case 'line': case 'meteor': case 'nova': case 'charge2': add(H(k) * N, A.n); break;
        case 'breath': add(H(k) * N * (A.x.n || 1), 'พ่นไฟ ' + A.x.n + ' ครั้ง'); out.conf = 'e'; break;
        case 'flasks': add(H(k, { el: 'poison' }) * 3 * Math.min(N, 1), 'ขวดยา 3 ขวด'); out.heal = A.x.heal || 0; out.conf = 'e'; break;
        case 'shade': add(H(k) * (A.x.dur || 1), 'เงาฟันทุกวิ'); break;
        case 'orbit': add(H(k, { el: 'wind' }) * N * Math.round((A.x.dur || 1) / 0.5), 'ใบมีดลม ทุก 0.5 วิ'); break;
        case 'rain': add(H(k) * (A.x.n || 1) * Math.min(N, 1), 'ห่าธนู ' + A.x.n + ' ดอก'); out.conf = 'e'; break;
        case 'mines': add(H(k, { el: 'fire' }) * (A.x.n || 1) * Math.min(N, 1), 'เทียน ' + A.x.n + ' เล่ม (ถือว่าระเบิดครบ)'); out.conf = 'e'; break;
        case 'bounce6': add(H(k) * (A.x.n || 1) * Math.min(N, 1), 'กระแทก ' + A.x.n + ' ครั้ง'); break;
        case 'judge': add(H(k, { el: 'holy' }) * N, 'เฉพาะตัวที่ติดสถานะ (ถือว่าติดทุกตัว)'); out.conf = 'e'; break;
        case 'bind': case 'mark': out.vuln = { k: A.x.k, dur: A.x.dur }; break;
        case 'wall': out.guard = { k: A.x.k, dur: A.x.dur }; break;
        case 'oath': out.notes.push('ATK +40% รับดาเมจ +40% ' + A.x.dur + ' วิ (ไม่นับ)'); out.conf = 'e'; break;
        default: out.notes.push('ท่านี้ไม่มีดาเมจที่แล็บนับ'); out.conf = 'e';
      }
      return out;
    }
    // จังหวะลุ้นของพาสซีฟการ์ด (LV.ap.when :168 [โอกาส %, เว้น วิ]) · ลุ้นครั้งเดียวต่อจังหวะต่อเฟรม แล้วรอช่วงเว้น (apFire :676-688)
    // ในแล็บ: สะสม "โอกาส" ทีละจังหวะ ครบ 1 = ติด 1 ครั้ง แล้วเว้นตามเกม → ค่าเฉลี่ยต่อวินาทีเท่ากับลุ้นจริง (ประมาณ: ไม่สุ่ม)
    const AP_NOT = { dash: 'กดแดช (Shift) เอง: แล็บไม่นับ', status: 'ดาเมจของสถานะนับรวมในแถว "สถานะ/ปฏิกิริยาธาตุ"' };

    function simulate(b, d, tg, opt) {
      opt = opt || {};
      const T = 60, dt = 0.05, list = autoList(b);
      const pty = b.party || {}, n = 1, hurtN = 1; // (รอบ P3: ตัวเราคนเดียว ไม่มีเพื่อนในปาร์ตี้ · โดนตีเมื่อมอนตีกลับ)
      const thr = (pty.thr || 90) / 100, inc = incomingOf(b, d, tg);
      const mode = pty.mode || (HEALS_IN(list) && inc > 0 ? 'heal' : 'dmg'); // (ไม่มีใครโดนตี = ตีมอนเต็มที่)
      const mem = [{ mx: d.maxHp, hp: d.maxHp, hurt: false, got: 0, sh: 0, shT: 0 }];
      mem[0].hurt = true;
      // ---- พรปาฏิหาริย์กับร่างตื่น: ตามเวลาที่ติดจริง (รอบ P1) ----
      // พร: ปาฏิหาริย์ของเราเอง → พร ×1.15 นาน 20 วิ หลังร่าย (RUN.bi_miracle = cas_fdaea938a542.js:148) · ไม่ได้ร่ายเอง: ตามสวิตช์ (จากเพื่อน ติดตลอด)
      const ownMir = list.includes('bi_miracle') && lvU(b, 'bi_miracle') > 0 && !(b.off || []).includes('bi_miracle');
      const c3 = D.c3[b.job], awLv = c3 && c3.aw ? lvOf(b, c3.aw) : 0, awReal = !!b.awake && awLv > 0;
      let blessUntil = -1, // (รอบ P3: พรนับเฉพาะตอนที่เราร่ายอวยพรปาฏิหาริย์เองในรอบ 60 วิ — พรจากเพื่อนตัดออก)
        awUntil = -1, awCool = -1, awk = 0, blessT = 0, awT = 0, awN = 0;
      const VAR = {};
      let X2 = null; // (รอบ P2: ผลพิเศษระหว่างสู้ p2Of)
      const varOf = (bl, aw, dy) => { const key = bl + ':' + aw + ':' + (dy ? dy.key : ''); if (VAR[key]) return VAR[key];
        const same = !dy && bl === (b.mir ? 1 : 0) && aw === (b.awake ? 1 : 0), bb = same ? b : Object.assign({}, b, { mir: bl, awake: aw, _dyn: dy || undefined }), dd = same ? d : derive(bb);
        return (VAR[key] = { b: bb, d: dd, M: {}, bh: null }); };
      const cur = () => varOf(t < blessUntil ? 1 : 0, awReal && t < awUntil ? 1 : 0, X2 ? X2.dyn() : null);
      const R = {}; list.forEach((id) => { R[id] = { m0: castModel(b, d, tg, id), casts: 0, dmgT: 0, healOut: 0, healGot: 0, faith: 0, spT: 0, hpT: 0, blk: 0 }; });
      const mOf = (id) => { const V = cur(); return V.M[id] || (V.M[id] = castModel(V.b, V.d, tg, id)); };
      const secD = new Array(T).fill(0), secH = new Array(T).fill(0), ev = [], sec = (x) => Math.max(0, Math.min(T - 1, Math.floor(x)));
      const ready = {}, buffEnd = {}, pend = [];
      let t = 0, free = 0, basicT = 0, basicN = 0, basicDmg = 0;
      const faithOn = d.job.id === 'starsaint' && lvOf(b, 'ss_faith') > 0;
      let faith = 0, busy = false, judg = 0, judgDmg = 0, extraHealOut = 0, extraHealGot = 0;
      const judgHitOf = (V) => V.jh || (V.jh = hitOf(V.d, tg, { mul: at(sk('ss_faith').mul, lvOf(b, 'ss_faith')), el: 'holy', magic: true, skill: true, sid: 'ss_faith', ro: 1 }));
      const judgHit = faithOn ? judgHitOf(varOf(b.mir ? 1 : 0, b.awake ? 1 : 0)) : null;
      // ---- คำสาปของรูน / เป้ารับดาเมจเพิ่มจากการ์ด: ทุกแหล่งดาเมจคูณตามเวลาที่ติด (bl_runes.js:593, :617 · K.vuln) ----
      let curseK = 1, curseUntil = -1, vulnK = 1, vulnUntil = -1;
      const tgK = () => (t < curseUntil ? curseK : 1) * (t < vulnUntil ? vulnK : 1);
      // ---- SP (รอบ P1): เริ่มเต็ม (หรือ opt.sp0) ฟื้นเอง × 0.5 ตอนสู้ (entities.js = cas_69b7f76f32eb.js:271-275) · SP ไม่พอ = ร่ายไม่ได้ ----
      let sp = opt.sp0 != null ? Math.min(d.maxSp, opt.sp0) : d.maxSp, spUsed = 0, spRegen = 0, spGain = 0, spEmpty = null, spMin = sp;
      // ---- โล่ (ม่านแสงคุ้มภัย / รูนเปลือก) กับดาเมจที่กันได้ ----
      let shieldGot = 0, guardSelf = 0, guardUntil = -1, guardFr = 0, guardFrUntil = -1;
      const shieldRows = {};
      // ---- ดาเมจจากแหล่งอื่นที่นับในแถวของตัวเอง ----
      const xr = {}; const xrow = (key, n0, conf) => xr[key] || (xr[key] = { id: key, n: n0, dmg: 0, heal: 0, casts: 0, conf: conf || 'c', notes: [] });
      // ---- รูนบนตีปกติ (bl_basic) ----
      const rb = runeFx(b, 'bl_basic', tg), RB = rb.basic || {};
      let rhythmBudget = 0, rhythmSec = -1, chargeN = 0, chargeSt = 0, leechSec = -1, leechBudget = 0;
      // ---- ลงทัณฑ์ (pr_duple) / วงเมตตา (bi_mercy) บนตีปกติ (skills_v21.js = cas_1f1985bf3b3e.js:377-388) ----
      const dupLv = lvU(b, 'pr_duple'), merLv = lvU(b, 'bi_mercy');
      // ---- การ์ด: พาสซีฟลุ้น + ท่าช่อง 7/8 ----
      const AP = apParts(b).filter((x) => x.part[0] === 'P'), apW = ((ART().LV || {}).ap || {}).when || {}, apD = ((ART().LV || {}).ap || {}).dur || {};
      const apSt = AP.map((x) => ({ x, mass: 0, ready: 0, n: 0, dmg: 0, heal: 0, up: 0 }));
      let hasteK = 1, hasteUntil = -1, kills = 0, chip = 0;
      const arts = (b.arts || []).slice(0, 2).map((tt, i) => (tt && slotOpenB(b, 'act', i) ? artModel(b, d, tg, tt) : null)).filter(Boolean);
      const artR = arts.map((a) => ({ a, ready: 0, casts: 0, dmg: 0, heal: 0 }));
      const ranged = !!d.ranged;
      const deal = (v, at0, el, row, evx, o2) => { const k = (o2 && o2.raw ? 1 : tgK()) * (X2 ? X2.dmgK(el, o2) : 1); const x = v * k; secD[sec(at0)] += x; if (row) row.dmgT != null ? (row.dmgT += x) : (row.dmg += x);
        if (!tg.dummy && tg.hp > 0) { chip += x; while (chip >= tg.hp) { chip -= tg.hp; kills++; moment('kill'); moment('first'); if (X2) for (const f of X2.hooks.kill) f(); } } return x; };
      const heal = (who, amt, kh, row) => {
        const got = Math.max(0, Math.min(amt, who.mx - who.hp)); who.hp += got; secH[sec(t)] += got;
        if (row) { row.healOut != null ? (row.healOut += amt, row.healGot += got) : (row.heal += got); }
        if (kh && faithOn) {
          const f = 3 + Math.max(0, amt - got) / who.mx * 100; faith = Math.min(100, faith + f); if (row && row.faith != null) row.faith += f;
          // (one judgment at a time: p._ssBusy in class3_skills_c.js, faith goes back to 0 when it lands)
          if (faith >= 100 && !busy) { busy = true; pend.push({ at: t + 0.2, fn: () => { busy = false; faith = 0; judg++; const jh = judgHitOf(cur()), k3 = Math.min(Math.max(1, tg.n), 3); judgDmg += deal(jh.v * k3, t, 'holy'); ev.push({ t, el: 'holy', v: jh.v, n: 1, tg: k3, sk: 1, sid: 'ss_faith' }); fillAw(12); } }); } // (judgment C3.fill 12: cas_9a49c7717e38.js:34)
        }
        return got;
      };
      // วงจันทร์ร่างตื่น (class3.js = cas_2eec2b740a70.js:422-430, :482-486): เต็ม 100 → ตื่น 8 + 2·lv วิ แล้วพัก 5 วิ
      const fillAw = (x) => { if (!awReal || t < awUntil || t < awCool) return; awk = Math.min(100, awk + x); if (awk >= 100) { awk = 0; awUntil = t + 8 + 2 * awLv; awCool = awUntil + 5; awN++; } };
      // จังหวะลุ้นของการ์ด
      function moment(when, o) {
        for (const S of apSt) {
          const x = S.x; if (x.part[1] !== when || t < S.ready) continue;
          const W = apW[when] || [0, 0]; S.mass += (W[0] / 100) * ((o && o.share) || 1); if (S.mass < 1) continue;
          S.mass -= 1; S.ready = t + W[1]; S.n++;
          const nn = x.n, ka = nn / 100, what = x.part[2], magic = d.job.main === 'int';
          if (what === 'status') ev.push({ t, el: x.el, v: 0, n: 1, tg: 1, sk: 1, force: 1, dur: apD.status || 3 });
          else if (what === 'dmg') S.dmg += deal(hitOf(cur().d, tg, { mul: ka, el: x.el, magic, skill: true, sure: true, ro: 1 }).v, t, x.el);
          else if (what === 'burst') S.dmg += deal(hitOf(cur().d, tg, { mul: ka, el: x.el, magic, skill: true, sure: true, ro: 1 }).v * tg.inR, t, x.el);
          else if (what === 'spirit') S.dmg += deal(hitOf(cur().d, tg, { mul: ka, el: x.el, magic, skill: true, sure: true, ro: 1 }).v * (apD.spirit || 6), t, x.el);
          else if (what === 'heal') S.heal += heal(mem[0], mem[0].mx * nn / 100, false, null);
          else if (what === 'guard') { guardSelf = nn; guardUntil = t + (apD.guard || 4); S.up += Math.min(apD.guard || 4, T - t); }
          else if (what === 'haste') { hasteK = 1 + nn / 100; hasteUntil = t + (apD.haste || 5); S.up += Math.min(apD.haste || 5, T - t); }
          else if (what === 'vuln') { vulnK = Math.max(t < vulnUntil ? vulnK : 1, 1 + nn / 100); vulnUntil = t + (apD.vuln || 5); S.up += Math.min(apD.vuln || 5, T - t); }
          else if (what === 'cool') { for (const id in ready) ready[id] = Math.max(t, ready[id] - nn); }
          else if (what === 'sp') { const g = Math.min(d.maxSp - sp, nn); sp += g; spGain += g; }
        }
      }
      const hitMoment = (sk0) => { moment(ranged || sk0 ? 'far' : 'hit'); };
      const hurtRate = inc > 0 && mem[0].hurt ? Math.max(1, Math.ceil(tg.n / Math.max(1, hurtN || 1))) / 1.5 : 0; let hurtAcc = 0; // (มอนตีเรา: ทุก 1.5 วิ × จำนวนที่รุม เหมือน incomingOf)
      const someoneLow = () => mem.some((x) => x.hp < x.mx * thr);
      const sw0 = (d.W.sw || 0.64) / ((d.W.as || 1) * d.aspdMul);
      // (BASIC_JOB: ขั้น 3 ใช้ค่าของอาชีพขั้น 2 ก่อนหน้า ขั้น 2 ไม่เอาค่าของขั้น 1 — rotiming.js)
      const bj = D.basicJob || {}, k2 = d.job.t >= 3 ? bj[d.job.path[d.job.path.length - 2]] : undefined;
      const basicK = 1.05 * (bj[d.job.id] ?? k2 ?? 1);
      const basicOf = (V) => V.bh || (V.bh = hitOf(V.d, tg, { mul: basicK, magic: false, skill: false }));
      const basicHit = basicOf(varOf(b.mir ? 1 : 0, b.awake ? 1 : 0));
      const dupOf = (V) => V.dup || (V.dup = hitOf(V.d, tg, { mul: at(sk('pr_duple').mul, dupLv), el: 'holy', magic: V.d.job.main === 'int', skill: true, basic: true, sid: 'pr_duple', ro: sk('pr_duple').ro || 1 }));
      const merOf = (V) => V.mer || (V.mer = hitOf(V.d, tg, { mul: (at(sk('bi_heal').mul, Math.max(1, lvOf(b, 'bi_heal'))) || 0) * 0.5, el: 'holy', magic: true, skill: true, sid: 'bi_mercy', ro: 1, hitBonus: 10 }));
      const rowsBy = (id) => R[id];
      // ลำดับที่ AUTO ลอง: บัฟและฮีลก่อน (เรียงคูลดาวน์ยาวก่อน) แล้วตามด้วยสกิลที่เหลือตามลำดับเดิม (autofarm.js = cas_f63e58c46cd7.js:1372-1390 keyOrderOf · PRIO :1221)
      // (ประมาณ: เกมจัดสกิลโจมตีด้วยคลาส roClass และ "ค่าความคุ้ม" worthOf ที่แล็บไม่มี — ลำดับสกิลโจมตีจึงใช้ลำดับเดิมของแล็บ)
      const cdNum = (id) => { const s = sk(id), c = Array.isArray(s.cd) ? at(s.cd, lvU(b, id)) : s.cd; return +c || 0; };
      const order = list.filter((id) => sk(id).k === 'buff' || HEALS[id]).sort((x, y) => cdNum(y) - cdNum(x)).concat(list.filter((id) => !(sk(id).k === 'buff' || HEALS[id])));
      // ---- รอบ P2: ต่อผลพิเศษของทุกสกิล (p2Of) เข้ากับรอบจำลอง ----
      let castEndT = 0, weakK = 1, weakUntil = -1;
      const later = (d0, fn) => pend.push({ at: t + Math.max(0, d0), fn });
      const C2 = { ev, t: () => t, V: () => cur(), deal: (v, el, row, o) => deal(v, t, el, row, null, o), heal, mem, xrow: (k, n0, c) => xrow(k, n0, c), fillAw: (x) => fillAw(x), awake: () => awReal && t < awUntil, inc, later, castEnd: () => castEndT,
        vuln: (k, du) => { vulnK = Math.max(t < vulnUntil ? vulnK : 1, k); vulnUntil = Math.max(vulnUntil, t + du); },
        guard: (pct, du) => { guardSelf = Math.max(t < guardUntil ? guardSelf : 0, pct); guardUntil = Math.max(guardUntil, t + du); },
        weak: (k, du) => { weakK = Math.min(t < weakUntil ? weakK : 1, k); weakUntil = Math.max(weakUntil, t + du); },
        spUse: (x) => { if (sp < x) return false; sp -= x; spUsed += x; return true; },
        shield: (v, du, why) => { mem[0].sh = Math.max(mem[0].sh, v); mem[0].shT = t + du; shieldRows[why] = (shieldRows[why] || 0) + 1; } };
      X2 = p2Of(b, d, tg, C2, list);
      for (; t < T; t += dt) {
        if (X2.hooks.tick.length) { const V = cur(); for (const f of X2.hooks.tick) f(dt, V); }
        // ฟื้น SP ตามธรรมชาติ ครึ่งเดียวตอนสู้
        { const g = Math.min(d.maxSp - sp, d.spRegen * 0.5 * dt); sp += g; spRegen += g; }
        for (const x of mem) if (x.hurt) {
          let loss = inc * dt * (1 - (x === mem[0] ? (d.taken + (t < guardUntil ? guardSelf : 0)) / 100 : 0)) * (x !== mem[0] && t < guardFrUntil ? guardFr : 1);
          if (x.sh > 0 && t < x.shT) { const s0 = Math.min(x.sh, loss); x.sh -= s0; loss -= s0; shieldGot += s0; secH[sec(t)] += s0; }
          loss *= t < weakUntil ? weakK : 1; x.hp = Math.max(1, x.hp - loss);
        }
        if (hurtRate > 0) { hurtAcc += hurtRate * dt; while (hurtAcc >= 1) { hurtAcc -= 1; moment('hurt'); if (mem[0].hp < mem[0].mx * (((ART().LV || {}).ap || {}).low || 0.4)) moment('low'); if (tg.n >= 3) moment('crowd'); } } // (heroGuards: bl_arts.js:722-730)
        if (pend.length) { const due = pend.filter((e) => e.at <= t); if (due.length) { pend.splice(0, pend.length, ...pend.filter((e) => e.at > t)); due.sort((x, y) => x.at - y.at).forEach((e) => e.fn()); } }
        if (t < blessUntil) blessT += dt; if (awReal && t < awUntil) awT += dt;
        if (t < free) continue;
        // ท่าการ์ดช่อง 7/8: กดเมื่อพร้อม (AUTO กดให้: online/buildloot ART_RETRY) ใช้เวลาตัวละคร 1.2 วิ (s2view artAcd)
        const ar = artR.find((x) => x.ready <= t && (x.a.dmg > 0 || x.a.heal > 0 || x.a.guard || x.a.vuln));
        if (ar) {
          ar.casts++; ar.ready = t + Math.max(0.1, ar.a.cd); free = t + ((ART().artAcd) || 1.2);
          if (ar.a.dmg > 0) ar.dmg += deal(ar.a.dmg, t, 'art');
          if (ar.a.heal > 0) { ar.heal += heal(mem[0], mem[0].mx * ar.a.heal, false, null); if (ar.a.party) for (const w of mem.slice(1)) ar.heal += heal(w, mem[0].mx * ar.a.heal * ar.a.party, false, null); }
          if (ar.a.guard) { guardSelf = Math.max(t < guardUntil ? guardSelf : 0, (1 - ar.a.guard.k) * 100); guardUntil = t + ar.a.guard.dur; }
          if (ar.a.vuln) { vulnK = Math.max(t < vulnUntil ? vulnK : 1, ar.a.vuln.k); vulnUntil = t + ar.a.vuln.dur; }
          continue;
        }
        let pick = null;
        for (const id of order) {
          if ((ready[id] || 0) > t) continue;
          const s = sk(id), m = mOf(id);
          if (X2.canCast && !X2.canCast(id)) continue;
          if (m.util != null && !(m.sp > sp)) { if ((buffEnd[id] || 0) > t + 0.5) continue; pick = id; break; }
          if (m.sp > sp) { R[id].blk++; if (spEmpty == null) spEmpty = t; continue; } // (SP ไม่พอ: กดไม่ออก)
          if (s.k === 'buff') { if ((buffEnd[id] || 0) > t + 1) continue; pick = id; break; }
          if (m.heal && !m.dmg) { if (someoneLow()) { pick = id; break; } continue; }
          if (m.heal && someoneLow()) { pick = id; break; }
          if (m.heal && mode === 'heal') continue;
          if (m.dmg > 0) { pick = id; break; }
        }
        if (!pick) {
          const swg = sw0 / (t < hasteUntil ? hasteK : 1) / (RB.tempo || 1);
          if (mode !== 'heal' && t >= basicT) {
            basicN++; basicT = t + swg; free = t + Math.min(swg, 0.25);
            const V = cur(), bh = basicOf(V);
            let v = bh.v * (RB.rend || 1) * rb.dmgK; if (RB.splash) v = v * RB.splash.dk + bh.v * RB.splash.k * RB.splash.n;
            const got = deal(v, t, d.atkEl || 'neutral'); basicDmg += got; for (const f of X2.hooks.basic) f(V, bh, got);
            ev.push({ t, el: d.atkEl || 'neutral', v: bh.v, n: 1, tg: 1, sk: 0 });
            hitMoment(false); if (bh.rg && bh.rg.pc > 0) moment('crit', { share: bh.rg.pc });
            // รูนจังหวะสกิล: ลดคูลดาวน์ทุกสกิล c วิ ไม่เกิน 1 วิ/วิ (AA.rhythm)
            if (RB.rhythm) { if (sec(t) !== rhythmSec) { rhythmSec = sec(t); rhythmBudget = 1; } const cut = Math.min(RB.rhythm, rhythmBudget); rhythmBudget -= cut; for (const id in ready) ready[id] = Math.max(t, ready[id] - cut); }
            // รูนดูดชีพ: ดูด k ของดาเมจ ไม่เกิน 2.6% HP สูงสุด/วิ (AA.leech) · การ์ดดูดเลือด min(10, apLeech)%
            if (RB.leech) { if (sec(t) !== leechSec) { leechSec = sec(t); leechBudget = mem[0].mx * 0.026; } const a = Math.min(got * RB.leech, leechBudget); leechBudget -= a; xrow('rleech', 'รูนดูดชีพ (ตีปกติ)').heal += heal(mem[0], a, false, null); }
            if (d.apLeech > 0) xrow('apleech', 'ดูดเลือดของการ์ด', 'c').heal += heal(mem[0], got * d.apLeech / 100, false, null);
            if (RB.charge) { chargeN++; if (chargeN >= RB.charge.n) { chargeN = 0; chargeSt = Math.min(RB.charge.max, chargeSt + 1); } }
            if (dupLv > 0) { const p = dupLv * 3 / 100, nn = 1 + (dupLv >= 10 && tg.n > 1 ? 1 : 0), dh = dupOf(V); const r0 = xrow('duple', 'ลงทัณฑ์ (ตีปกติ ' + dupLv * 3 + '%)'); r0.casts += p; r0.dmg += 0; deal(dh.v * p * nn, t, 'holy', r0); ev.push({ t, el: 'holy', v: dh.v, n: p, tg: nn, sk: 1, sid: 'pr_duple' }); }
            if (merLv > 0) { const p = merLv * 2 / 100, mh = merOf(V); const r0 = xrow('mercy', 'วงเมตตา (ตีปกติ ' + merLv * 2 + '%)'); r0.casts += p; deal(mh.v * p * tg.inR, t, 'holy', r0); ev.push({ t, el: 'holy', v: mh.v, n: p, tg: tg.inR, sk: 1, sid: 'bi_mercy' }); }
          }
          continue;
        }
        const m = mOf(pick), s = sk(pick), rf = m.rf, V = cur(), ct = castT(V.d, pick, null, m.lv), de = delayOf(V.d, pick, rf), cd = cdOf(V.d, pick, rf, m.lv), RR = rowsBy(pick);
        RR.casts++; const tl = t + ct;
        sp -= m.sp; spUsed += m.sp; RR.spT += m.sp; spMin = Math.min(spMin, sp); if (m.hpCost) { RR.hpT += m.hpCost; mem[0].hp = Math.max(1, mem[0].hp - m.hpCost); }
        free = tl + de; ready[pick] = t + Math.max(cd, 0) + ct;
        moment('skill');
        castEndT = tl; for (const f of X2.hooks.cast) f(pick, m, V);
        // วงจันทร์: สกิลที่ปลุกพลัง เติม 10 (ท่าไม้ตาย 25) × RO_FILL (class3.js:360 · rotiming.js:165)
        if (awReal && c3 && c3.enh.some((e) => e.of === pick && lvOf(b, e.id) > 0)) { const ro = Math.max(0.15, Math.min(1, Math.max(1, s.cd || 0) / Math.max(1, s.cd0 != null ? s.cd0 : (s.cd || 1)))); fillAw((s.ult ? 25 : 10) * ro); }
        if (pick === 'bi_miracle') blessUntil = Math.max(blessUntil, tl + 20);
        if (m.util != null) buffEnd[pick] = tl + m.util;
        if (s.k === 'buff') { if (m.util == null) buffEnd[pick] = tl + (at(s.dur, m.lv) || 60);
          for (const S0 of [m.shield, m.shield2]) if (S0) { const who = pick === 'bi_barrier' ? [mem[0]] : [mem[0]]; for (const w of who) { w.sh = S0.v; w.shT = tl + S0.dur; } shieldRows[S0.why] = (shieldRows[S0.why] || 0) + 1; }
          if (pick === 'bi_barrier') { guardFr = 0.85; guardFrUntil = tl + (at(s.dur, m.lv) || 20); } // (เพื่อนรอบตัวรับดาเมจ ×0.85: K.buffFriends guard :107)
          continue; }
        if (m.dmg) { let v = m.dmg; if (chargeSt > 0 && RB.charge) { v *= 1 + RB.charge.k * chargeSt; chargeSt = 0; } // (รูนสะสมพลัง: สกิลโจมตีถัดไป BL.chargeK)
          pend.push({ at: tl, fn: () => { const vx = deal(v, tl, m.el); RR.dmgT += vx; for (const f of X2.hooks.land) f(pick, m, vx); if (m.hitV) ev.push({ t: tl, el: m.el, v: m.hitV, n: m.hits, tg: m.tgN, sk: 1, sid: pick }); hitMoment(true); if (rf.curse > 0) { curseK = rf.curse; curseUntil = tl + 5; } } }); }
        if (m.heal) {
          const H = m.heal, targets = H.one ? [mem.reduce((a, c) => (c.hp / c.mx < a.hp / a.mx ? c : a), mem[0])] : mem;
          for (let r0 = 0; r0 < (H.rep || 1); r0++) for (let p = 0; p < H.pulses; p++) {
            pend.push({ at: tl + r0 * 0.6 + p * H.every, fn: () => { for (const w of targets) heal(w, (w.mx * H.hp + H.mkv) * H.k, H.kh, RR); } });
          }
          if (H.extra) for (let e = 0; e < H.extra.n; e++) pend.push({ at: tl + e * 0.35, fn: () => { for (const w of mem) { const a = H.extra.amt, g = heal(w, a, true, null); extraHealOut += a; extraHealGot += g; } } });
        }
      }
      pend.sort((x, y) => x.at - y.at).forEach((p) => { if (p.at < T) { t = p.at; p.fn(); } }); // (ฮีลที่ตกหลังวินาทีที่ 60 ไม่นับ)
      // ประหารมอนธรรมดา: เอา HP ที่เหลือได้ไม่เกินที่ดาเมจอื่นตีจนเหลือต่ำกว่า 30% (ตายทันทีที่เหลือเฉลี่ย 15% → ไม่เกิน 15/85 ของดาเมจอื่น)
      if (xr.rp_execute_low && !tg.boss) { const all = secD.reduce((a, x) => a + x, 0), x = xr.rp_execute_low, cap = Math.max(0, all - x.dmg) * 15 / 85; if (x.dmg > cap) { x.dmg = cap; x.notes.push('จำกัดไม่เกิน 15/85 ของดาเมจอื่น (มอนต้องโดนตีจนเหลือต่ำกว่า 30% ก่อน)'); } }
      const rows = list.map((id) => Object.assign({}, R[id].m0, { casts: R[id].casts, dmgT: R[id].dmgT, healOut: R[id].healOut, healGot: R[id].healGot, faith: R[id].faith, spT: R[id].spT, hpT: R[id].hpT, blk: R[id].blk })).filter((m) => m.casts > 0);
      const spInfo = { max: d.maxSp, regen: d.spRegen * 0.5, used: spUsed, regenGot: spRegen, gain: spGain, end: sp, min: spMin, empty: spEmpty, start: opt.sp0 != null ? opt.sp0 : d.maxSp };
      return { rows, basicN, basicHit, basicDmg, sw: sw0, judg, judgDmg, judgHit, extraHealOut, extraHealGot, inc, mode, mem, faithOn, list, secD, secH, ev, sp: spInfo,
        shieldGot, shieldRows, xr, rb, ap: apSt, arts: artR, kills, souls: X2.state.soulT ? { avg: X2.state.soulSum / X2.state.soulT, gain: X2.state.gain, reaps: X2.state.reaps, cres: X2.state.cres, end: X2.state.souls } : null, heat: X2.state.heatSum != null ? X2.state.heatSum / T : null, bless: { own: ownMir, up: blessT / T, always: !ownMir && !!b.mir }, awake: awReal ? { up: awT / T, n: awN, lv: awLv } : null };
    }
    const HEALS_IN = (list) => list.some((id) => HEALS[id]);

    // ---------------- the whole picture ----------------
    // ข้อความพาสซีฟการ์ด (พอร์ตจาก apPartWords ของ bl_arts.js = cas_43537bf22ac3.js:181-199)
    const WHEN_TH = { hit: 'ตีโดน', far: 'ตีโดนจากระยะไกล', crit: 'ตีคริ', first: 'ตีมอนตัวใหม่ครั้งแรก', kill: 'ล้มมอนได้', skill: 'ใช้สกิล', dash: 'กดแดช (Shift)', hurt: 'โดนตี', crowd: 'มีมอนรอบตัว 3 ตัว', low: 'เลือดต่ำกว่า 40%' };
    const ELTH_AP = { fire: 'ไฟ', water: 'น้ำ', earth: 'ดิน', wind: 'ลม', poison: 'พิษ', holy: 'ศักดิ์สิทธิ์', shadow: 'มืด', ghost: 'วิญญาณ', undead: 'อันเดด', neutral: 'ไม่มีธาตุ' };
    const ST_AP = { fire: 'เผา', water: 'เย็นเฉียบ', wind: 'ช็อต', earth: 'ร้าว', shadow: 'คำสาป', holy: 'ชำระ', poison: 'พิษ' };
    function apWords(part, el) {
      const n = part[part.length - 1], E = ELTH_AP[el] || el, AP = ((ART().LV || {}).ap) || { when: {}, dur: {} };
      if (part[0] === 'A') return ({ dbl: 'ตีเบิ้ล ' + n + '%', amp: 'ดาเมจธาตุ' + E + ' +' + n + '%', est: 'ติด' + (ST_AP[el] || 'สถานะ') + 'ง่ายขึ้น +' + n + '%', react: 'ปฏิกิริยาธาตุแรงขึ้น ' + n + '%', critd: 'คริแรงขึ้น ' + n + '%',
        sp: 'สกิลกิน SP ลดลง ' + n + '%', cast: 'ร่ายเร็วขึ้น ' + n + '%', cdr: 'คูลดาวน์สกิลลดลง ' + n + '%', area: 'สกิลวงกว้างขึ้น ' + n + '%', res: 'รับดาเมจธาตุ' + E + 'ลดลง ' + n + '%',
        boss: 'แรงกับบอส +' + n + '%', hp: 'HP สูงสุด +' + n + '%', leech: 'ดูดเลือด ' + n + '% ของดาเมจ' })[part[1]] || part[1];
      const W = AP.when[part[1]] || [0, 0], D = AP.dur || {};
      const what = { dmg: 'วิญญาณฟาดเป้า ' + n + '% ATK/MATK', burst: 'วิญญาณระเบิดรอบตัว ' + n + '% ATK/MATK', status: 'ศัตรูติด' + (ST_AP[el] || 'สถานะ') + ' ' + D.status + ' วิ', heal: 'ฟื้น HP ' + n + '%',
        guard: 'รับดาเมจลด ' + n + '% ' + D.guard + ' วิ', haste: 'ตีและเดินเร็วขึ้น ' + n + '% ' + D.haste + ' วิ', spirit: 'เรียกวิญญาณช่วยตี ' + D.spirit + ' วิ (' + n + '% ATK/MATK)',
        vuln: 'เป้ารับดาเมจเพิ่ม ' + n + '% ' + D.vuln + ' วิ', cool: 'คูลดาวน์สกิลลด ' + n + ' วิ', sp: 'ฟื้น SP ' + n }[part[2]] || part[2];
      return (WHEN_TH[part[1]] || part[1]) + ' ' + (W[0] >= 100 ? 'แน่นอน' : W[0] + '%') + ' → ' + what + ' · เว้น ' + W[1] + ' วิ';
    }
    // แถวผลลัพธ์จากการจำลอง 1 รอบ (ใช้ทั้งรอบปกติและรอบ "SP หมดแล้ว")
    function rowsOf(b, d, tg, sim) {
      const T = 60, rows = [];
      for (const m of sim.rows) {
        const r = { id: m.id, n: m.n, lv: m.lv, casts: m.casts, dps: m.dmgT / T, hps: m.healGot / T, healOut: m.healOut / T, faith: m.faith / T, steps: (m.steps || []).slice(),
          conf: m.heal ? m.heal.conf : m.conf, notes: (m.notes || []).slice(), runes: m.rf ? m.rf.names : [], heal: m.heal, sp: m.spT / T, spEach: m.sp, blk: m.blk };
        if (m.heal) {
          r.hsteps = [['HP สูงสุดของคนที่ฮีล × ' + Math.round(m.heal.hp * 1000) / 10 + '%', ''], ['+ MATK เฉลี่ย ' + Math.round(d.matkAvg) + ' × ' + m.heal.mk.toFixed(2), Math.round(m.heal.mkv)],
            ['× พลังฮีล ' + m.heal.healK.toFixed(2) + (m.heal.pk !== 1 ? ' × ปลุกพลัง ' + m.heal.pk.toFixed(3) : ''), ''], [m.heal.pulses > 1 ? m.heal.pulses + ' ครั้งต่อการร่าย' : '1 ครั้งต่อการร่าย', ''],
            ['ฮีลออก ' + Math.round(r.healOut) + '/วิ · ได้เลือดจริง ' + Math.round(r.hps) + '/วิ (ส่วนที่ล้นหลอดไม่นับ)', Math.round(r.hps)]];
          if (m.id === 'pr_heal') r.notes.push('แสงเยียวยาไม่คูณพลังฮีลและไม่ให้ศรัทธา (โค้ดเกม)');
        }
        if (m.rf && m.rf.rows) for (const [nm, ef, cf, why] of m.rf.rows) r.notes.push('รูน' + nm.replace(/^รูน/, '') + ': ' + ef + (cf === 'x' ? ' — ไม่นับ' + (why ? ': ' + why : '') : cf === 'e' ? ' (ประมาณ' + (why ? ': ' + why : '') + ')' : why ? ' (' + why + ')' : ''));
        if (m.sp > 0) r.notes.push('กิน SP ' + m.sp + ' ต่อครั้ง' + (m.blk > 0 ? ' · SP ไม่พอ กดไม่ออก ' + Math.round(m.blk * 0.05 * 10) / 10 + ' วิ' : ''));
        if (m.hpCost > 0) r.notes.push('รูนเลือด: เสีย HP ' + m.hpCost + ' ต่อครั้ง');
        rows.push(r);
      }
      if (sim.basicN > 0) rows.push({ id: 'basic', n: 'ตีธรรมดา', casts: sim.basicN, dps: sim.basicDmg / T, hps: 0, conf: 'e', steps: sim.basicHit.steps.slice(), runes: sim.rb.names,
        notes: ['ความถี่ตีธรรมดาประมาณจากความเร็วอาวุธ ' + sim.sw.toFixed(2) + ' วิ/ที'].concat((sim.rb.rows || []).map(([nm, ef, cf, why]) => 'รูน' + nm.replace(/^รูน/, '') + ' (ช่องตีปกติ): ' + ef + (cf === 'x' ? ' — ไม่นับ' + (why ? ': ' + why : '') : cf === 'e' ? ' (ประมาณ' + (why ? ': ' + why : '') + ')' : ''))) });
      if (d.leechPct > 0 && sim.basicDmg > 0) rows.push({ id: 'leech', n: 'ดูดเลือด (ตีธรรมดา)', casts: 0, dps: 0, hps: sim.basicDmg / T * d.leechPct / 100, conf: 'e', steps: [], notes: ['ดาเมจตีธรรมดา × ' + (Math.round(d.leechPct * 100) / 100) + '% (ออฟ/อาวุธดูดเลือด: ตีธรรมดาเท่านั้น สกิลไม่ดูด · gearopts.js / wabil.js)'] });
      if (sim.judg > 0 || sim.faithOn) rows.push({ id: 'judgment', n: 'ดาวพิพากษา (ศรัทธาแสงดาว)', casts: sim.judg, dps: sim.judgDmg / T, hps: 0, conf: 'e',
        steps: sim.judgHit ? sim.judgHit.steps.concat([['เสา 3 ต้น ตัวละต้น (ใกล้สุด 3 ตัว) × ' + sim.judg + ' ครั้ง/นาที', Math.round(sim.judgDmg)]]) : [], notes: ['ศรัทธา = 3 + ฮีลที่ล้น/HP สูงสุด × 100 ต่อการฮีล 1 คน (แพตช์ 4 ธ.ค.)'] });
      if (sim.extraHealOut > 0) rows.push({ id: 'c3heal', n: 'ก้อนฮีลปลุกพลัง (ขั้น 3)', casts: 0, dps: 0, hps: sim.extraHealGot / T, healOut: sim.extraHealOut / T, conf: 'e', steps: [], notes: ['MATK เฉลี่ย × (0.6 + 0.06 × เลเวลปลุกพลัง) × พลังฮีล × 1.3 (Lv 5+ หรือร่างตื่น)'] });
      // ม่านแสงคุ้มภัย / รูนเปลือก: ดาเมจที่โล่กันไว้ได้จริง นับเป็นฮีลแถว "โล่" (K.buffFriends kyrie: cas_fdaea938a542.js:101-110 · bl_runes.js shell)
      if (sim.shieldGot > 0 || Object.keys(sim.shieldRows).length) rows.push({ id: 'shield', n: 'โล่', casts: Object.values(sim.shieldRows).reduce((a, x) => a + x, 0), dps: 0, hps: sim.shieldGot / T, conf: 'c', steps: [],
        notes: ['ดาเมจที่โล่กันได้จริงใน 60 วิ (โล่ที่ไม่โดนตีไม่นับ)'].concat(Object.keys(sim.shieldRows).map((k) => k + ' ' + sim.shieldRows[k] + ' ครั้ง')) });
      const XN = { duple: 'โอกาส 3%×เลเวล ต่อการตีปกติ · ×(1 + 0.12×เลเวล) ศักดิ์สิทธิ์ (skills_v21.js = cas_1f1985bf3b3e.js:41, :377-388)', mercy: 'โอกาส 2%×เลเวล ต่อการตีปกติ · ครึ่งหนึ่งของพลังฮีลศักดิ์สิทธิ์ ตีรอบตัว (cas_1f1985bf3b3e.js:400-413)',
        rleech: 'ดูด k ของดาเมจตีปกติ ไม่เกิน 2.6% HP สูงสุด/วิ (bl_runes.js AA.leech)', apleech: 'ดูดเลือดของการ์ด min(10, รวม)% ของดาเมจตีที่ตีเอง (bl_arts.js:657)' };
      for (const k in sim.xr) { const x = sim.xr[k]; if (!(x.dmg > 0 || x.heal > 0)) continue; rows.push({ id: k, n: x.n, casts: Math.round(x.casts * 10) / 10, dps: x.dmg / T, hps: x.heal / T, conf: x.conf, steps: [], notes: [XN[k] || ''].concat(x.notes || []).filter(Boolean) }); }
      // พาสซีฟลุ้นของการ์ด: ค่าเฉลี่ย (โอกาส × จำนวนจังหวะ แล้วเว้นตามเกม: apFire :676-688) · ออนไลน์เซิร์ฟเวอร์ลุ้นแทน (monster_arts_passive.go ว่าเหมือนกัน)
      for (const S of sim.ap) {
        if (!S.n && !(S.x.part[1] in AP_NOT)) continue;
        const c = S.x.c || cardById(S.x.t) || {}, why = AP_NOT[S.x.part[1]] || (S.x.part[2] === 'status' ? AP_NOT.status : ''), notCounted = !!AP_NOT[S.x.part[1]];
        rows.push({ id: 'ap:' + S.x.k, n: 'การ์ด ' + (c.n || S.x.t) + ': ' + apWords(S.x.part, S.x.el), casts: S.n, dps: S.dmg / T, hps: S.heal / T, conf: notCounted ? 'e' : 'c', steps: [],
          notes: [S.n ? 'ติด ' + S.n + ' ครั้ง/นาที' + (S.up > 0 ? ' · ติดอยู่ ' + Math.round(S.up / T * 100) + '% ของเวลา' : '') : '', why].filter(Boolean) });
      }
      for (const A of sim.arts) rows.push({ id: 'art:' + A.a.t, n: 'ท่าการ์ด ' + A.a.n + ' Lv ' + A.a.lv, casts: A.casts, dps: A.dmg / T, hps: A.heal / T, conf: A.a.conf, steps: [],
        notes: ['คูลดาวน์ ' + (Math.round(A.a.cd * 10) / 10) + ' วิ · พลัง ×' + A.a.k.toFixed(2) + ' · ใช้เวลาตัวละคร ' + ((ART().artAcd) || 1.2) + ' วิ'].concat(A.a.notes) });
      return rows;
    }
    function compute(b, tgIn, o) {
      o = o || {};
      const d = derive(b), tg = withArea(tgIn || targetOf(b), d), sim = simulate(b, d, tg), T = 60, warnings = [];
      const rows = rowsOf(b, d, tg, sim);
      const dps0 = rows.reduce((a, r) => a + r.dps, 0);
      // สถานะและปฏิกิริยาธาตุ: นับรวมในดาเมจ/วิ แต่แยกแถวไว้ (statuses.js · statusSim สุ่มตามโอกาสจริง)
      let status = null;
      if (!o.noStatus) { try { status = statusSim(b, { derived: d, target: tg, sim: { ev: sim.ev }, dps: dps0 }, { runs: o.stRuns || 4 }); } catch (e) { status = null; } }
      if (status && (status.extra > 0 || status.heal > 0)) rows.push({ id: 'status', n: 'สถานะ/ปฏิกิริยาธาตุ', casts: 0, dps: status.extra, hps: status.heal, conf: 'e', steps: [],
        notes: ['สุ่มติดตามโอกาสในเกม ' + status.runs + ' รอบ (รายละเอียดในแท็บสถานะ)'] });
      // ---- รอบ P3: บอร์ดพิษกัดลึก (ดาเมจต่อเนื่อง +5%/ขั้น · ขั้นสุด +80%: s2view.builds.keystone.dot ฝั่งเซิร์ฟเวอร์) คูณแถวสถานะ = ประมาณ (สถานะรวมปฏิกิริยาธาตุด้วย) ----
      { const kd = ksN(b, 'dot'), sr = rows.find((r) => r.id === 'status');
        if (kd && sr && sr.dps > 0) { const f = kd >= ksMost() ? 1 + numIn(ksTx('dot').gain) / 100 : 1 + kd * numIn(ksTx('dot').small) / 100; sr.dps *= f; status.extra = sr.dps;
          sr.notes.push('บอร์ด ' + ksTx('dot').n + ' ' + kd + ' ขั้น: ×' + f.toFixed(2) + ' (ประมาณ: คูณทั้งแถว รวมปฏิกิริยาธาตุ)'); } }
      // ---- รอบ P3: ตีแรกใส่มอนตัวใหม่ (เซ็ต opener/charge setfx.js = cas_e4afd06015ab.js:221-234 · เรลิกตาเหยี่ยว eye) = ฮิตเฉลี่ย × (k − 1) × มอนที่ฆ่าได้/วิ ----
      { const op = p3Open(b, d), nC = rows.reduce((a, r) => a + (r.casts || 0), 0);
        if (op && nC > 0 && sim.kills > 0) { const avg = dps0 * T / nC, per = (sim.kills || 0) / T, v = per * avg * ((op.k - 1) - op.after);
          rows.push({ id: 'p3open', n: 'ตีแรกใส่มอนตัวใหม่', casts: sim.kills || 0, dps: v, hps: 0, conf: 'e', steps: [],
            notes: op.why.concat(['ประมาณ: ฮิตเฉลี่ย ' + Math.round(avg) + ' × มอนที่ฆ่าได้ ' + (sim.kills || 0) + ' ตัว/นาที' + (tg.dummy ? ' · หุ่นไม่ตาย = 0' : '')]) }); } }
      const dps = rows.reduce((a, r) => a + r.dps, 0), hps = rows.reduce((a, r) => a + r.hps, 0);
      // ฮีลเต็มกำลัง: เล่นซ้ำ 60 วิ แบบตัวเราเลือดพร่องตลอด นับก้อนฮีลเต็มก้อน — ใช้เทียบบิลด์ฮีลกันเมื่อฮีลจริงเท่ากับดาเมจที่ทีมโดน
      let hpsCap = 0;
      if (HEALS_IN(sim.list)) {
        const pc = Object.assign({}, b.party || {}); pc.dmgIn = 1e7; pc.thr = 100; pc.mode = 'heal'; // (ตัวเราเลือดพร่องตลอด)
        const sc = simulate(Object.assign({}, b, { party: pc }), d, tg);
        hpsCap = (sc.rows.reduce((a, m) => a + m.healOut, 0) + sc.extraHealOut) / T; // (ก้อนฮีลเต็ม ๆ ไม่ตัดส่วนล้น)
      }
      // SP: หมดเมื่อไร / ถ้าหมดแล้ว ตัวเลขยืนระยะเท่าไร (เริ่มที่ SP 0 แล้วเล่น 60 วิ)
      const S0 = sim.sp, drain = (S0.used - S0.regenGot - S0.gain) / T;
      const spOut = { max: S0.max, regen: S0.regen, use: S0.used / T, drain, empty: S0.empty, tEmpty: S0.empty != null ? S0.empty : (drain > 0 ? S0.max / drain : null), est: S0.empty == null && drain > 0, sus: null };
      if (S0.empty != null) {
        const ss = simulate(b, d, tg, { sp0: 0 }), rs = rowsOf(b, d, tg, ss);
        spOut.sus = { dps: rs.reduce((a, r) => a + r.dps, 0) + (status ? status.extra * (dps0 > 0 ? rs.reduce((a, r) => a + r.dps, 0) / dps0 : 0) : 0), hps: rs.reduce((a, r) => a + r.hps, 0) };
      }
      const share = (key) => { const tot = key === 'dps' ? dps : hps, o2 = { v: 0, c: 0, e: 0 }; if (tot > 0) rows.forEach((r) => { o2[r.conf] = (o2[r.conf] || 0) + r[key] / tot; }); return o2; };
      rows.forEach((r) => { r.pd = dps > 0 ? r.dps / dps : 0; r.ph = hps > 0 ? r.hps / hps : 0; });
      rows.sort((a, c) => (c.dps + c.hps) - (a.dps + a.hps));
      const sp = skillPts(b), pts = ptsOf(b) - spent(b.base);
      if (pts < 0) warnings.push('แต้มสเตตัสเกิน ' + (-pts) + ' แต้ม');
      if (sp.left < 0) warnings.push('แต้มสกิลเกิน ' + (-sp.left) + ' แต้ม');
      ST.forEach((s) => { if (d.S[s] > d.cap + 0.5 && b.base[s] > 5) warnings.push(s.toUpperCase() + ' รวม ' + d.S[s] + ' เกินเพดาน ' + Math.round(d.cap) + ' แต้มที่เกินได้ผล 40%'); });
      if (!d.gear.W) warnings.push('ยังไม่ได้เลือกอาวุธ: คิดอาวุธดาเมจ 1');
      if ((J[b.job].t || 0) >= 3 && b.lv < 80) warnings.push('อาชีพขั้น 3 เปลี่ยนได้ที่ Base Lv 80 + Job Lv 50 ของขั้น 2 (skilltree.js = cas_c99ae04a836d.js:100-111)');
      if (OVR && Object.keys(OVR).length) warnings.push('ใช้สูตรที่แก้เอง (' + Object.keys(OVR).length + ' ค่า)');
      if (b.sw) warnings.push('ใช้ค่าเซิร์ฟเวอร์จากรหัส (' + Object.keys(b.sw).length + ' ค่า) แทนค่าตั้งต้นของแล็บ');
      return { dps, hps, hpsCap, rows, derived: d, target: tg, status, sp: spOut,
        sim: { judg: sim.judg, inc: sim.inc, mode: sim.mode, list: sim.list, secD: sim.secD, secH: sim.secH, ev: sim.ev, basicDps: sim.basicDmg / T, bless: sim.bless, awake: sim.awake, kills: sim.kills, souls: sim.souls, heat: sim.heat, dpsNoStatus: dps0 },
        custom: !!(OVR && Object.keys(OVR).length),
        faith: sim.faithOn ? { perMin: sim.judg } : null, conf: { dps: share('dps'), hps: share('hps') }, warnings, statLeft: pts, skill: sp };
    }

    // ---------------- "ทำอะไรต่อให้แรงขึ้น" ----------------
    const clone = (o) => JSON.parse(JSON.stringify(o));
    // ถอดของชิ้นเก่าออกจากช่อง: ออฟ ค่าสุ่ม และตีบวกของชิ้นเก่าหายไปด้วย
    // (6 ธ.ค.) อาวุธสองมือ (เกม WTYPES h === 2 เช่น คทา ธนู ไม้พลอง) ใส่โล่ไม่ได้: ใส่โล่ตอนถืออาวุธสองมือ = ไม่ใส่ · เปลี่ยนเป็นอาวุธสองมือ = ถอดโล่ (เกม weaponChanged: "อาวุธสองมือ: เก็บโล่ไว้ก่อน") · ผู้แก้: Claude · 6 ธ.ค. 2026
    const twoH = (b) => ((D.wtypes || {})[((b.eq && D.items[b.eq.weapon]) || {}).wt] || {}).h === 2;
    function swapSlot(b, sl, id) {
      if (sl === 'shield' && id && twoH(b)) return b;
      if (id) b.eq[sl] = id; else delete b.eq[sl];
      if (sl === 'weapon' && b.eq.shield && twoH(b)) swapSlot(b, 'shield', undefined);
      b.rows = (b.rows || []).filter((r) => r.s !== sl);
      if (b.rv) delete b.rv[sl];
      if (sl === 'weapon') delete b.wdmg;
      // (รอบ P3: ตีบวก หลอดทนทาน เกรด คราบ เป็นของชิ้นเก่า หายไปด้วย · ช่องอาวุธคงคีย์ weapon: 0)
      for (const f of ['ref', 'dur', 'grade', 'taint']) if (b[f] && typeof b[f] === 'object') delete b[f][sl];
      b.ref = Object.assign({ weapon: 0 }, b.ref || {});
      return b;
    }
    function suggest(b, opt) {
      const base = compute(b), out = [], tg = base.target, lim = (opt && opt.max) || 40;
      const cnt = {};
      const tryB = (label, nb, kind, vis) => {
        if ((cnt[kind] = (cnt[kind] || 0) + 1) > lim) return; // (งบต่อหมวด: ทุกหมวดได้ลองเสมอ)
        let r; try { r = compute(nb, tg); } catch (e) { return; }
        const dd = base.dps > 0 ? r.dps / base.dps - 1 : (r.dps > 0 ? 1 : 0), dh = base.hpsCap > 0 ? r.hpsCap / base.hpsCap - 1 : (r.hpsCap > 0 ? 1 : 0);
        out.push({ label, kind, vis: vis || null, dd, dh, dps: r.dps, hps: r.hps, hpsCap: r.hpsCap, b: nb });
      };
      const j = J[b.job], sp = base.skill;
      // +1 skill level for each learnable skill
      if (sp.left > 0) for (const id of j.sk) {
        const s = sk(id), lv = lvOf(b, id); if (!s || lv >= s.max || ['q', 'e'].includes(id)) continue;
        if (!reqMet(b, id)) continue;
        const nb = clone(b); nb.sk[id] = lv + 1; tryB('อัปสกิล ' + s.n + ' ' + lv + ' → ' + (lv + 1), nb, 'skill', { t: 'skill', id, a: lv, c: lv + 1 });
      }
      // move stat points (1 / 5 / 10) from one stat to another
      for (const k of [10, 5]) for (const a of ST) for (const c of ST) {
        if (a === c || b.base[a] - k < 5 || b.base[c] + k > 99) continue;
        const nb = clone(b); nb.base[a] -= k; nb.base[c] += k; if (spent(nb.base) > Math.max(ptsOf(b), spent(b.base))) continue;
        tryB('ย้าย ' + k + ' แต้ม ' + a.toUpperCase() + ' → ' + c.toUpperCase() + ' (ต้องรีเซ็ตสเตตัส)', nb, 'stat', { t: 'stat', a, c, k, reset: 1 });
      }
      if (base.statLeft > 0) for (const c of ST) { const nb = clone(b); let l = base.statLeft; while (l >= cost1(nb.base[c]) && nb.base[c] < 99) { l -= cost1(nb.base[c]); nb.base[c]++; } if (nb.base[c] > b.base[c]) tryB('ลงแต้มที่เหลือใน ' + c.toUpperCase() + ' (' + b.base[c] + ' → ' + nb.base[c] + ')', nb, 'stat', { t: 'stat', c, from: b.base[c], to: nb.base[c] }); }
      // a better weapon of the same type in the level band
      const W = base.derived.gear.W;
      if (W) {
        const cands = Object.entries(D.items).filter(([id, it]) => it.s === 'weapon' && it.wt === W.wt && it.lv <= b.lv && it.lv >= b.lv - 15 && it.dmg && id !== b.eq.weapon)
          .sort((x, y) => (y[1].dmg[0] + y[1].dmg[1]) - (x[1].dmg[0] + x[1].dmg[1])).slice(0, 3);
        for (const [id, it] of cands) { const nb = clone(b); swapSlot(nb, 'weapon', id); tryB('เปลี่ยนอาวุธเป็น ' + it.n + ' (Lv ' + it.lv + ')', nb, 'gear', { t: 'item', id, sl: 'weapon' }); }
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
        tryB('ใส่เซ็ต ' + (ps[0][1].n || sid).split(' ')[0] + '… ครบ 3 ชิ้น (' + (S.tx || '') + ')', nb, 'gear', { t: 'set', sid, ids: ps.map(([id]) => id), n: (ps[0][1].n || sid).split(' ')[0], tx: S.tx || '' });
      }
      // a rune on each AUTO skill (first slot)
      for (const id of base.sim.list.slice(0, 6)) {
        const s = sk(id); if (s.k === 'buff') continue;
        for (const R of D.runes) {
          const T = R.tiers[0]; if (!R.x || !Object.keys(R.x).length || !runeFits(id, R)) continue; // (รอบ P1: ตัวเลขรูนอยู่ที่ R.x ตามตารางเกม)
          // (r6: เฉพาะช่องที่ปลดแล้วและยังว่าง — ไม่เสนอรูนลงช่องที่ล็อก)
          const nb = clone(b); nb.runes = nb.runes || {}; const cur = (nb.runes[id] || []).slice(0, 2); if (cur.some((x) => x && x[0] === R.n)) continue;
          const slot = [0, 1].find((i) => !cur[i] && lvOf(b, id) >= slotLv(id, i)); if (slot == null) continue;
          cur[slot] = [R.n, 0]; nb.runes[id] = cur; tryB('ใส่ ' + R.n + ' I ที่ ' + s.n, nb, 'rune', { t: 'rune', r: R.n, ri: T.i, id, e: T.e });
        }
      }
      // toggle each skill in AUTO
      for (const id of base.sim.list) { const nb = clone(b); nb.off = (nb.off || []).concat([id]); tryB('ปิด ' + sk(id).n + ' ใน AUTO', nb, 'auto', { t: 'auto', id, on: 0 }); }
      for (const id of (b.off || [])) { const nb = clone(b); nb.off = nb.off.filter((x) => x !== id); tryB('เปิด ' + sk(id).n + ' ใน AUTO', nb, 'auto', { t: 'auto', id, on: 1 }); }
      // food and drink: each dish of the game (lab-data dishes) not eaten yet, in place of the one of the same kind; without that data
      // a yardstick of ATK and MATK +5%
      if ((D.dishes || []).length) {
        for (const f of D.dishes) { if ((b.food || []).includes(f.id) || f.lv > b.lv) continue; const nb = clone(b);
          nb.food = (nb.food || []).filter((x) => { const g = D.dishes.find((y) => y.id === x); return g && !!g.dr !== !!f.dr; }).concat([f.id]);
          tryB((f.dr ? 'ดื่ม ' : 'กิน ') + f.n + ' (' + (f.tag || '') + ')', nb, 'food', { t: 'food', id: f.id }); }
      } else { const nb = clone(b); nb.extra = Object.assign({}, nb.extra); nb.extra.matk = (nb.extra.matk || 0) + 5; nb.extra.atk = (nb.extra.atk || 0) + 5; tryB('อาหาร/ยา ATK และ MATK +5% (ตัวอย่าง ใส่ค่าจริงเองได้)', nb, 'food', { t: 'food' }); }
      const dmg = out.filter((x) => x.dd > 0.0005).sort((x, y) => y.dd - x.dd);
      const heal = out.filter((x) => x.dh > 0.0005).sort((x, y) => y.dh - x.dh);
      // one list for the panel: every way that raises damage or heal (the panel sorts it by damage, heal or both)
      const all = out.filter((x) => x.dd > 0.0005 || x.dh > 0.0005);
      return { base, dmg, heal, all, tried: out };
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
        const pc = { dmgIn: inDps / Math.max(0.2, 1 - Math.min(80, d.taken || 0) / 100), thr: 90, mode: 'heal' };
        try { selfHeal = Math.min(inDps, compute(Object.assign({}, b, { party: pc }), tg).hps); } catch (e) { selfHeal = 0; }
      }
      // blood rune (bl_runes.js): the skill's SP is paid as HP, ceil(SP × 2 / 2 / 1.5) a cast
      let blood = 0;
      for (const row of r.rows) {
        if (!row.casts || !b.runes || !b.runes[row.id]) continue;
        for (const [, , ti, R0] of runeLive(b, row.id)) {
          if (R0.k !== 'blood') continue;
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
          s0.t = Math.max(cur ? s0.t : 0, dur || SS.dur); s0.n = Math.min(k === 'burn' && lvU(b, 'fm_master') ? 8 : SS.max, (cur ? s0.n : 0) + (k === 'burn' && m.burn2 ? 2 : 1)); A[k].app++;
          if (k === 'burn') s0.dmg = Math.max(cur ? s0.dmg : 0, Math.max(1, Math.round(pow * share * (kk || 1))));
          if (k === 'chill' && s0.n >= 3 && (m.iceStack || m.sureFreeze)) { e.frozen = S.rx.freezeT + (m.freezeT || 0); A.frozen.app++; s0.n = 0; s0.t = 0; }
          if (k === 'curse') e.vuln = { k: Math.max(vk(), S.rx.curseVuln), until: tnow + s0.t };
          if (k === 'purify' && undeadish) e.vuln = { k: Math.max(vk(), S.rx.purifyVuln), until: tnow + s0.t };
        };
        const hitOne = (ev) => {
          // พาสซีฟการ์ด "ศัตรูติดสถานะ": ติดแน่นอน LV.ap.dur.status วิ ไม่มีดาเมจของฮิต (apDo 'status': bl_arts.js:698 · statusOn :454) · พิษ: ดาเมจ max(1, ATK พื้นฐาน × 0.15)
          if (ev.force) { if (ev.el === 'poison') { A.poison.app++; const pd = Math.max(1, Math.round((d.batk || 1) * 0.15)); e.poison = { t: Math.max(ev.dur, (e.poison && e.poison.t) || 0), dmg: Math.max(pd, (e.poison && e.poison.dmg) || 0), acc: (e.poison && e.poison.acc) || 0 }; } else if (ST_OF_EL[ev.el]) addSt(ST_OF_EL[ev.el], ev.dur); return; }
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
      if (pc.r) b.ref[sl] = pc.r;
      if (pc.g) { b.grade = b.grade || {}; b.grade[sl] = pc.g; }
      if (pc.t && sl !== 'glasses' && D.p3 && D.p3.traits && D.p3.traits[pc.t]) { b.taint = b.taint || {}; b.taint[sl] = pc.t; }
      if (sl === 'weapon') { const it = D.items[pc.i]; if (pc.dm && it && it.dmg) b.wdmg = it.dmg.map((x) => R(x * pc.dm / 100)); }
      return b;
    }
    const slotFits = (sl, it) => (sl.startsWith('acc') ? it.s === 'acc' : it.s === sl);
    const cl = (x) => JSON.parse(JSON.stringify(x));
    // ---------------- จัดชุดจากไอเทมที่มี (feature 5): the best set from the bag only, each piece with its real refine, rows and rolls ----------------
    // a generator (feature 5): each yield is { frac, msg }; budget = the most builds it scores (default 1500), so the page can show
    // progress and stop it, as searchGen
    function* searchOwnedGen(b0, goal, opt) {
      const budget = Math.max(10, ((opt && opt.budget) || 1500) | 0);
      const bag = b0.bag || [], j = J[b0.job];
      if (!bag.length) return { best: null, tried: 0, why: 'ยังไม่มีไอเทมในกระเป๋า: ดึงบิลด์จากเกมก่อน' };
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
          yield { frac: Math.min(0.99, tried / est), msg: 'ลองไอเทม ' + tried + ' แบบ (รอบ ' + (pass + 1) + ')' };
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
            while (moved && guard++ < 6 && !over()) { moved = false; for (const a of ST) for (const c of ST) { if (a === c || best.base[a] - k < 5 || best.base[c] + k > 99) continue; const nb = cl(best); nb.base[a] -= k; nb.base[c] += k; if (spent(nb.base) > Math.max(ptsOf(best), spent(best.base))) continue; if (tryB(nb)) moved = true; } }
            yield stage('สเตตัส', si);
          }
          { const left = ptsOf(best) - spent(best.base); if (left > 0) for (const c of ST) { const nb = cl(best); while (nb.base[c] < 99 && spent(nb.base) + cost1(nb.base[c]) <= ptsOf(best)) nb.base[c]++; tryB(nb); } }
          // skills: the points left go where they help most, then one point moved from one skill to another
          const learn = j.sk.filter((id) => sk(id) && !['q', 'e'].includes(id));
          for (let g = 0; g < 60 && skillPts(best).left > 0 && !over(); g++) {
            let pick = null, ps = bs;
            for (const id of learn) { const s = sk(id), lv = lvOf(best, id); if (lv >= s.max || !reqMet(best, id)) continue; const nb = cl(best); nb.sk[id] = lv + 1; const sc = ev(nb); if (!pick || sc.score > ps.score) { ps = sc; pick = nb; } }
            if (!pick) break; best = pick; bs = ps;
          }
          yield stage('สกิล', si);
          const own = learn.filter((id) => lvOf(best, id) > (sk(id).free ? 1 : 0));
          for (const a of own) for (const c of learn) {
            if (a === c || over()) continue; const s = sk(c), lv = lvOf(best, c); if (lv >= s.max) continue;
            const nb = cl(best); nb.sk[a] = lvOf(best, a) - 1; nb.sk[c] = lv + 1;
            if (!reqMet(nb, c) || learn.some((x) => (sk(x).req || []).some(([r0, n0]) => r0 === a && lvOf(nb, x) > 0 && lvOf(nb, a) < n0))) continue;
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
          for (const id of autoList(best).filter((x) => sk(x).k !== 'buff').slice(0, 4)) for (let slot = 0; slot < 2; slot++) {
            for (const R0 of D.runes) {
              if (over()) break; const T0 = R0.tiers[Math.min(R0.tiers.length - 1, rt)]; if (!T0 || !R0.x || !Object.keys(R0.x).length || !runeFits(id, R0)) continue;
              if (lvOf(best, id) < slotLv(id, slot)) continue; // (r6: ช่องที่ยังไม่ปลด ไม่ลองใส่)
              const nb = cl(best); nb.runes = nb.runes || {}; const cur = (nb.runes[id] || []).slice(0, 2); if (cur.some((x, i) => x && x[0] === R0.n && i !== slot)) continue;
              cur[slot] = [R0.n, rt]; for (let i = 0; i < 2; i++) if (!cur[i]) cur[i] = null; while (cur.length && !cur[cur.length - 1]) cur.pop(); nb.runes[id] = cur; tryB(nb);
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
    // (สำเนาวัตถุจากรหัสแบบไม่เอาคีย์ "__proto__": JSON.parse ทำคีย์นี้เป็นของจริง แล้ว Object.assign / x[k] = จะเปลี่ยน prototype ของสำเนา)
    const own = (x) => { const y = {}; if (x && typeof x === 'object' && !Array.isArray(x)) for (const k of Object.keys(x)) if (k !== '__proto__') y[k] = x[k]; return y; };
    function fromGame(text) {
      const raw = String(text || '').trim();
      // หัวหน้าวางตัวปุ่มบุ๊กมาร์กเอง (javascript:...) แทนรหัสที่ปุ่มคัดลอกให้ (6 ธ.ค.) → บอกตรง ๆ ว่าเป็นตัวปุ่ม
      if (/^javascript:/i.test(raw) || /__nc|btoa\(|%3D%3E/.test(raw)) throw new Error('ที่วางมาคือตัวปุ่ม ไม่ใช่รหัส: ปุ่มนี้ต้องกดในแท็บเกม ให้ลากปุ่ม "ส่งบิลด์เข้าห้องแล็บ" ไปไว้บนแถบบุ๊กมาร์ก แล้วไปที่แท็บเกม กดบุ๊กมาร์กนั้น รอเกมขึ้นว่าคัดลอกแล้ว จึงกลับมาวางที่นี่ (รหัสจะขึ้นต้นด้วย NCLAB2:)');
      const m = raw.match(/NCLAB([12]):([A-Za-z0-9+/=_-]+)/); if (!m) throw new Error('ยังไม่มีรหัสบิลด์ในสิ่งที่วาง: ไปที่แท็บเกม กดบุ๊กมาร์ก "ส่งบิลด์เข้าห้องแล็บ" รอจนเกมขึ้นว่าคัดลอกแล้ว แล้วกลับมากด Ctrl+V ในช่องนี้ใหม่ (รหัสจะขึ้นต้นด้วย NCLAB2:)');
      const p = decode(m[2]);
      if (p.v === 2) { // (รหัสจากปุ่มบุ๊กมาร์ก: ของที่ใส่มีออปชันพร้อมระดับ ตีบวกทุกชิ้น คำสาป)
        p.rows = []; p.rv = {}; p.ref = 0; p.taint = {};
        for (const sl of Object.keys(p.worn || {})) { const w = p.worn[sl]; if (!w || !SLOTS.includes(sl)) continue; for (const r of (w.o || [])) p.rows.push({ s: sl, k: r[0], v: r[1], sub: r[2] || undefined, tier: r[3] || 0 }); if (w.rv) p.rv[sl] = w.rv; if (sl === 'weapon') p.ref = w.r || 0; if (w.t) p.taint[sl] = w.t;
          // (the worn weapon's own damage roll, NC.ItemRoll.dmg: [round(dmg × dm / 100)] — codes made before 5 Dec carry none: the item's middle)
          if (+w.r > 0) (p.refAll = p.refAll || {})[sl] = +w.r; if (+w.g > 0) (p.gradeAll = p.gradeAll || {})[sl] = +w.g;
          if (sl === 'weapon' && +w.dm > 0 && +w.dm !== 100 && D.items[w.i] && D.items[w.i].dmg) { const dm = Math.max(50, Math.min(200, +w.dm)); p.wdmg = D.items[w.i].dmg.map((x) => R(x * dm / 100)); } }
      }
      if (!J[p.job]) throw new Error('ไม่รู้จักอาชีพ ' + p.job);
      const b = defaultBuild(p.job, p.lv);
      b.jlv = p.jobLv || 1; b.base = Object.assign(b.base, own(p.base)); b.sb = Math.max(0, Math.min(300, p.sb | 0)); b.sk = own(p.skills);
      b.eq = {}; for (const k of SLOTS) if (p.equip && p.equip[k] && D.items[p.equip[k]]) b.eq[k] = p.equip[k];
      b.rows = []; for (const r of (p.rows || [])) b.rows.push({ s: r.s, k: r.k, v: r.v, sub: r.sub, tier: r.tier || 0 });
      if (p.rv) b.rv = p.rv;
      if (p.wdmg) b.wdmg = p.wdmg;
      if (p.ref) b.ref = { weapon: p.ref };
      // รอบ P3: ตีบวกทุกช่อง (worn.r) · เกรด (worn.g: gradetier.js c.g) · คราบ (worn.t: bl_core.js TRAITS) — ช่องไหนไม่มีก็ไม่ใส่
      if (p.refAll) b.ref = Object.assign({ weapon: 0 }, p.refAll);
      if (p.gradeAll && Object.keys(p.gradeAll).length) b.grade = p.gradeAll;
      if (p.taint && D.p3 && D.p3.traits) { const t = {}; for (const sl in p.taint) if (D.p3.traits[p.taint[sl]]) t[sl] = p.taint[sl]; if (Object.keys(t).length) b.taint = t; }
      // รอบ P3: ของซีซัน 2 จากหน้าเกม (p.p3: GAME_LINE อ่านอย่างเดียว) — หลอดทนทาน % · แต้มกลุ่มดาว · บอร์ด · เรลิกที่ใส่ · พรกองไฟที่ติด · เส้นด้าย · สัตว์เลี้ยง
      if (p.p3 && typeof p.p3 === 'object') { const q = p.p3;
        if (q.dur && typeof q.dur === 'object') { b.dur = {}; for (const sl in q.dur) if (+q.dur[sl] < 100) b.dur[sl] = +q.dur[sl]; }
        if (q.stars && typeof q.stars === 'object') b.stars = own(q.stars);
        if (q.ks && typeof q.ks === 'object') b.ks = own(q.ks);
        if (Array.isArray(q.relics)) b.relics = q.relics.slice();
        if (typeof q.pet === 'string') b.pet = q.pet === 'ink' ? 'rare' : q.pet; } // (ลูกแมวหมึก ink = แถวระดับ rare: petroster.js = cas_0b4fa8925fb6.js:97)
      if (p.hotbar) { const ord = []; for (const k of ['q', 'e', 'r', 'f', '3', '4', '5', '6', '2:q', '2:e', '2:r', '2:f', '2:3', '2:4', '2:5', '2:6']) { const id = p.hotbar[k]; if (id && sk(id) && !ord.includes(id)) ord.push(id); } b.auto = ord; }
      b.live = p.sheet || null;
      if (p.srv && typeof p.srv === 'object') { b.live = b.live || {}; b.live.srv = p.srv; } // (the server's own sheet: NC.OnlineWorld.snap.self.derived)
      if (p.sw && typeof p.sw === 'object') b.sw = p.sw; // (the server's own season-2 params: NC.OnlineS2.view.sw)
      // runes, monster cards P1-P3 and the bag (online: NC.OnlineWorld.snap.self.buildLoot — runes { skill: ['kind:tier:qb:qd'] },
      // pas / pas2 / pas3 = the three passive card slots (online/buildloot.js); offline: NC.BL.runesOf). Old codes carry none: left as they were
      const ex = (p.extra && typeof p.extra === 'object') ? p.extra : {};
      if (ex.runes && typeof ex.runes === 'object') {
        b.runes = {};
        for (const id in ex.runes) {
          if (!sk(id) && id !== 'bl_basic') continue; const arr = [];
          // (r6: ตามตำแหน่งช่องในเกม ['kind:tier', ''] — ช่อง 1 ว่าง ช่อง 2 มีรูน ก็ยังอยู่ช่อง 2)
          // (รอบ P1: 'kind:tier:qb:qd' เก็บค่าสุ่มบวก/ลบของรูนด้วย · bl_basic = ช่องตีปกติ 3 ช่อง)
          [].concat(ex.runes[id] || []).slice(0, id === 'bl_basic' ? 3 : 2).forEach((r, i) => { const [k, t, qb, qd] = typeof r === 'string' && r ? r.split(':') : []; const R0 = k && D.runes.find((x) => x.k === k); arr[i] = R0 ? [R0.n, Math.max(0, Math.min(2, (+t || 1) - 1))].concat(+qb || +qd ? [+qb || 0, +qd || 0] : []) : null; });
          while (arr.length && !arr[arr.length - 1]) arr.pop(); if (arr.length) b.runes[id] = arr;
        }
      }
      if (Array.isArray(ex.pas)) b.cards = ex.pas.slice(0, 3).map((x) => (typeof x === 'string' && D.cards.some((c) => c.id === x) ? x : undefined));
      // ท่าการ์ดช่อง 7/8 (buildLoot.slots) และแต้มการ์ด → เลเวล (buildLoot.artPts เมื่อมี artV: online/buildloot.js = cas_1b0df51f2bf9.js:215-224 · levelOfPts bl_arts.js:210)
      if (Array.isArray(ex.act)) b.arts = ex.act.slice(0, 2).map((x) => (typeof x === 'string' && D.cards.some((c) => c.id === x && c.a) ? x : null));
      if (ex.artPts && typeof ex.artPts === 'object') { b.artLv = {}; for (const t in ex.artPts) if (D.cards.some((c) => c.id === t)) { const l = levelOfPts(ex.artPts[t] | 0); if (l > 1) b.artLv[t] = l; } }
      if (Array.isArray(p.bag)) b.bag = p.bag.filter((x) => x && typeof x.i === 'string').map((x) => ({ i: x.i, r: x.r || 0, o: x.o || [], rv: x.rv || undefined, dm: x.dm || undefined, u: x.u, g: x.g || undefined, t: x.t || undefined }));
      if (b.live && p.v === 2) { b.live.bagN = (p.bag || []).length; if (p.taint && Object.keys(p.taint).length) b.live.taint = p.taint; }
      // the buffs on the hero at the moment of the read (codes from 5 Dec on: p.bf), so the build starts as the game had it:
      //  - c: the page. p.buffs[id] > 0 = running (skillkit.js K.buffOn), p.buffLv[id] its level (K.startBuff), p.buffGift[id] a
      //    friend gave it whole (weapons.js NC.buffGiven); bless = p.blessK while p.buffs.bless > 0 (priest_skills.js / bi_miracle
      //    ×1.15), awake = NC.C3.awake(p) (class3_core.js: p.c3.until > game time)
      //  - s: the server's record (NC.OnlineWorld.snap.self): buffs { id: seconds left }, meters 'buffLv.<id>' / 'buffGift.<id>' /
      //    c3Awake (online/support.js, online/c3.js). The page can show a buff the server already ended (a missed record): when
      //    the server's list is there, it decides which buffs count, since the sheet compared is the server's
      if (p.bf && typeof p.bf === 'object') {
        const c = (p.bf.c && typeof p.bf.c === 'object') ? p.bf.c : {}, s = (p.bf.s && typeof p.bf.s === 'object' && Array.isArray(p.bf.s.on)) ? p.bf.s : null;
        const src = s || (Array.isArray(c.on) ? c : null);
        if (src) {
          const on = new Set(src.on.filter((x) => typeof x === 'string'));
          const mine = (id) => (b.sk[id] | 0) > 0;
          // own buff skills the hero has that were not running: switched off (รอบ P3: บัฟที่เพื่อนให้/ที่เราไม่มีสกิล ไม่นับแล้ว — แล็บคิดแค่ตัวเรา)
          b.buffOff = (J[p.job].sk || []).filter((id) => { const q = sk(id); return q && q.k === 'buff' && mine(id) && !on.has(id); });
        }
        const bk = +c.bless || 0; b.mir = bk >= 1.149 ? 1 : 0; // (พรติดตัวตอนดึง ×1.15: norm เก็บไว้เฉพาะเมื่อเรามีสกิลอวยพรปาฏิหาริย์เอง (รอบ P3: บัฟจากเพื่อนไม่นับ) · blessK อื่นเก็บใน live.bf.bless ไว้บอกใต้ตาราง)
        const aw = s && s.awake != null ? s.awake : c.awake; if (aw != null) b.awake = +aw > 0 ? 1 : 0;
        b.live = b.live || {}; b.live.bf = { src: s ? 's' : 'c', bless: bk };
      }
      return norm(b);
    }
    // ปุ่มบุ๊กมาร์ก "ส่งบิลด์เข้าห้องแล็บ": ทำงานเฉพาะตอนผู้เล่นกด อ่านตัวละครจากหน้าเกมในเครื่อง ไม่ส่งอะไรออกเน็ต แล้วคัดลอกรหัส NCLAB2: ให้
    // (อ่านบัฟที่ติดตัวตอนกดด้วย: ของหน้าเกม p.buffs/buffLv/buffGift/blessK/ร่างตื่น และของเซิร์ฟเวอร์ snap.self.buffs + meters ตั้งแต่ 5 ธ.ค.)
    // (อ่าน: สเตตัส ของที่ใส่พร้อมออปชัน/ตีบวก/คำสาป สกิล ลำดับ AUTO แถบสกิล และของในกระเป๋า · รูน การ์ด P1-P3 ช่องท่า กระดาน เรลิก จาก
    // NC.OnlineWorld.snap.self.buildLoot (online/buildloot.js, online/s2builds.js) ออฟไลน์อ่านรูนจาก NC.BL.runesOf: โค้ดเกม 4 ธ.ค.)
    const GAME_LINE = "(()=>{try{const N=window.__nc||window.NC,p=N&&N.game&&N.game.player;if(!p||p.kind!=='player'||!p.job){alert('เปิดหน้าเกม Night Camp และเข้าตัวละครของคุณก่อน แล้วกดอีกครั้ง');return}const J=(x)=>{try{return JSON.parse(JSON.stringify(x))}catch(e){return null}},wu=p.wu||{},bag=p.bag||[],cp=(x)=>x&&{i:x.id,u:x.u,r:x.ref||0,t:x.taint||null,o:(x.rows||[]).map((r)=>[r.k,r.v,r.sub||null,r.tier||0]),rv:x.rv||null,dm:x.dm||0,g:x.g||0},worn={},on=new Set();for(const sl in wu){const it=bag.find((x)=>x.u===wu[sl]);if(it){worn[sl]=cp(it);on.add(it.u)}}const NN=window.NC||N,W=NN.OnlineWorld,BL=(W&&W.snap&&W.snap.self&&W.snap.self.buildLoot)||null,ex={};if(BL){ex.runes=J(BL.runes||null);ex.pas=[BL.pas||null,BL.pas2||null,BL.pas3||null];ex.act=J(BL.slots||null);ex.artPts=BL.artV?J(BL.artPts||null):null}else if(NN.BL&&NN.BL.runesOf){ex.runes={};for(const id in (p.skills||{})){const r=NN.BL.runesOf(id);if(r&&r.length)ex.runes[id]=J(r)}}const SD=W&&W.snap&&W.snap.self&&W.snap.self.derived,srv=SD?{}:null;if(SD){for(const k of ['matk','maxHp','maxSp','str','agi','vit','int','dex','luk','batk','watk','aspd','aspdMul','castPct','cdr','mdef','def','flee','hit','crit','healK','vdef','pdodge'])if(SD[k]!=null)srv[k]=J(SD[k]);if(SD.detail&&SD.detail.mods)srv.mods=J(SD.detail.mods)}const S2=NN.OnlineS2,sw=S2&&S2.view&&S2.view.sw?J(S2.view.sw):null;const G0=N.game,SS=W&&W.snap&&W.snap.self,ids=(B)=>{const r=[];for(const k in (B||{}))if(+B[k]>0)r.push(k);return r},MM=(SS&&SS.meters)||{},ml=(x)=>{const r={};for(const k in MM)if(k.indexOf(x)===0&&+MM[k]>0)r[k.slice(x.length)]=+MM[k];return r},C3=NN.C3,bf={c:{on:ids(p.buffs),lv:J(p.buffLv||{}),gift:Object.keys(p.buffGift||{}).filter((k)=>p.buffGift[k]),bless:p.buffs&&p.buffs.bless>0?(p.blessK||1):0,awake:C3&&C3.awake?(C3.awake(p)?1:0):(p.c3&&G0&&p.c3.until>G0.time?1:0)},s:SS&&SS.buffs&&typeof SS.buffs==='object'?{on:ids(SS.buffs),lv:ml('buffLv.'),gift:Object.keys(ml('buffGift.')),awake:MM.c3Awake!=null?(+MM.c3Awake>0?1:0):null}:null};let p3=null;try{const PI=NN.PetInk,SE=NN.Season;p3={dur:SS&&SS.dur?J(SS.dur):null,stars:SS&&SS.season&&SS.season.stars?J(SS.season.stars):(SE&&SE.stars?J(SE.stars()):null),ks:BL&&BL.keystone?J(BL.keystone):null,relics:BL&&Array.isArray(BL.relicsOn)?J(BL.relicsOn):null,pet:null};if(PI&&PI.on&&PI.look){const L=PI.look();p3.pet=L==='ink'?'ink':(NN.PETS&&NN.PETS[L]&&NN.PETS[L].tier)||null}}catch(e){}const o={v:2,job:p.job,lv:p.lv,jobLv:p.jobLv,base:p.base,sb:(()=>{try{const C=window.NC;return C.statusLeft(p)-C.statusPointsAt(p.lv)+C.STAT_KEYS.reduce((s,k)=>s+C.statSpent(p.base[k]),0)}catch(e){return 0}})(),skills:p.skills,equip:p.equip,worn,hotbar:p.hotbar,extra:ex,bag:bag.filter((x)=>!on.has(x.u)).slice(0,300).map(cp),sheet:p.d?{matk:p.d.matk,maxHp:p.d.maxHp,healK:p.d.healK,int:p.d.int}:null,srv,sw,bf,p3};const t='NCLAB2:'+btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');const done=()=>alert('คัดลอกรหัสบิลด์แล้ว กลับไปที่หน้าห้องแล็บได้เลย (ถ้าแล็บไม่ดึงเอง กด Ctrl+V ที่หน้าแล็บ)');(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(done,()=>prompt('คัดลอกข้อความนี้ไปวางในห้องแล็บ',t))}catch(e){alert('ดึงบิลด์ไม่สำเร็จ: '+e.message)}})()";

    return { setData, data, derive, compute, suggest, targetOf, castModel, defaultBuild, lvOf, skillPts, ptsAt, ptsOf, spent, cost1, cap, eff,
      monHit, guardK, survive, expectOf, elementRank, statusSim, evalB, searchOwned, searchOwnedGen, searchGen, rowNumbers, equipPiece, formulaList, setFormula, overrides: () => Object.assign({}, OVR), ST_TH, RX_TH, AI_GAP,
      slotLv, runeFits, runeSlots, runeLive, reqMet, twoH, BASIC_ID, basicLv, basicFits,
      skillCover, reqMet, reqFnWhy: (b, id) => (REQFN[id] && !REQFN[id][0](b) ? REQFN[id][1] : ''), encode, decode, fromGame, GAME_LINE, norm, swapSlot, CONF, SLOTS, ST, autoList, jobs: () => D.jobs, job: (id) => J[id], sk, mons: () => D.mons,
      // (ชิ้นส่วนสูตรทีละชิ้น ให้สคริปต์เทียบกับเกม scripts/lab/oracle.py เรียกได้ตรง ๆ)
      parts: { apModsOf, rolled, rv, runeSlots, apParts, artModel, castModel, simulate, withArea, targetOf, statusSim, apWords, levelOfPts, s2apply, bookPct, swOf, castT, delayOf, cdOf, hitOf, elMod, clsOf, runeFx, gearOf, modsOf, c3Of, loadoutOf, weaponOk, weaponBonus, lvU, p3Hit, p3Mods, p3Open, durK, gradeNightOf, HEALS: () => HEALS } };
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
  const KEY = 'nc_lab_v1';
  let box = null, slots = { A: null, B: null }, cur = 'A', loaded = null, sugCache = null;
  const FKEY = 'nc_lab_f'; // (the formulas tab's own values, this browser only)
  let hist = { A: [], B: [] }, fut = { A: [], B: [] }, keysOn = 0, sugT = 0;
  const HMAX = 60; const pushHist = (k, before) => { hist[k].push(before); if (hist[k].length > HMAX) hist[k].shift(); fut[k] = []; };

  let storeErr = '';
  const STORE_ERR = 'บันทึกบิลด์ในเบราว์เซอร์นี้ไม่ได้ (พื้นที่เก็บเต็มหรือเปิดแบบส่วนตัว) สิ่งที่แก้จะหายเมื่อปิดหน้า: ลองลบบิลด์ที่บันทึกไว้ หรือกดคัดลอกลิงก์แชร์เก็บไว้ก่อน';
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } },
    set(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); storeErr = ''; return true; } catch (e) { storeErr = STORE_ERR; showStoreErr(); return false; } } };
  function showStoreErr() { if (!box || !storeErr || box.querySelector('#lb-store')) return; const p = document.createElement('p'); p.id = 'lb-store'; p.className = 'lb-warn'; p.setAttribute('role', 'alert'); p.textContent = storeErr; box.prepend(p); }
  // (ลิงก์แชร์และบิลด์ตัวอย่าง: ไม่พกกระเป๋าและค่าจากเกมไปด้วย ของในกระเป๋าเป็นของคุณคนเดียว · ช่อง A/B ที่บันทึกในเบราว์เซอร์นี้เก็บกระเป๋า
  // (ไว้ใช้ "จัดชุดจากไอเทมที่มี" หลังรีเฟรช ไม่เกิน 400 ชิ้น ช่อง B ที่กระเป๋าเหมือนช่อง A เก็บครั้งเดียว) และค่าจากเกมที่กรองแล้ว: save())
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
  // (ลบ #lab=... ออกจากแถบที่อยู่หลังอ่านแล้ว: รีเฟรชไม่โหลดลิงก์ทับสิ่งที่แก้ · คงไว้แค่ #lab ให้หน้ายังอยู่ที่ห้องแล็บ)
  function stripHash() { if (/^#lab=/.test(location.hash)) { try { history.replaceState(null, '', location.pathname + location.search + '#lab'); } catch (e) { /* */ } } }
  function storedAB() {
    const st = store.get(); let a = null, bb = null;
    try { if (st.A) { a = E.norm(st.A); try { if (st.B) { const sb = Object.assign({}, st.B); if (st.Bbag === 'A' && Array.isArray(st.A.bag)) sb.bag = st.A.bag; bb = E.norm(sb); } } catch (e) { bb = null; } } } catch (e) { a = null; }
    return { a, bb };
  }
  function startBuild() {
    const h = location.hash.match(/^#lab=(.+)$/); let lb = null;
    if (h) { try { lb = E.norm(E.decode(h[1])); } catch (e) { /* (a broken link falls back) */ } stripHash(); }
    const { a, bb } = storedAB();
    // เปิดลิงก์แชร์ตอนมีบิลด์ของตัวเองเก็บไว้: ลิงก์อยู่ช่อง A ชั่วคราว ช่อง B เป็นช่อง A ของคุณไว้เทียบ ไม่บันทึกอะไรจนกว่าจะเลือกที่แถบ
    if (lb && a) { linkPend = { A: a, B: bb }; slots.B = JSON.parse(JSON.stringify(a)); return lb; }
    if (lb) return lb;
    if (a) { if (bb) slots.B = bb; return a; }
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
    box.querySelectorAll('[data-pick]').forEach((x) => x.onclick = () => { slots.A = seed(x.dataset.pick); slots.B = JSON.parse(JSON.stringify(slots.A)); cur = 'A'; view = 'chr'; save(); draw(); });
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
  // (บันทึกช่อง A/B ลงเบราว์เซอร์ · ระหว่างเปิดลิงก์แชร์ที่ยังไม่ได้เลือกเก็บ ไม่บันทึก · กระเป๋าของช่อง B ที่เหมือนช่อง A เก็บครั้งเดียว)
  function save() {
    if (linkPend) return;
    const st = store.get(); st.A = slots.A; st.B = slots.B; delete st.Bbag;
    if (st.A && st.B && Array.isArray(st.A.bag) && Array.isArray(st.B.bag) && JSON.stringify(st.A.bag) === JSON.stringify(st.B.bag)) { st.B = Object.assign({}, st.B); delete st.B.bag; st.Bbag = 'A'; }
    store.set(st);
  }
  let linkPend = null; // ({ A, B }: บิลด์ที่เก็บไว้ ระหว่างเปิดลิงก์แชร์ที่ยังไม่ได้ตอบแถบ)
  function linkBar() {
    return `<div class="lb-lnk" role="region" aria-label="บิลด์จากลิงก์"><p><b>เปิดบิลด์จากลิงก์อยู่</b> <small>ยังไม่ได้บันทึก บิลด์ที่คุณเก็บไว้ยังอยู่ครบ · ช่อง B ตอนนี้คือช่อง A ของคุณ ไว้เทียบ</small></p>
      <div class="lb-f"><button type="button" class="lb-btn" data-lnk="A">เก็บไว้ช่อง A</button><button type="button" class="lb-btn" data-lnk="B">เก็บไว้ช่อง B</button><button type="button" class="lb-btn" data-lnk="no">ไม่เก็บ</button></div></div>`;
  }
  function linkPick(m) {
    const P = linkPend, L = slots.A; if (!P) return; linkPend = null;
    if (m === 'A') { slots = { A: L, B: P.B || P.A }; cur = 'A'; } // (ช่อง A เดิมไม่หาย: ถ้าไม่เคยมีช่อง B มันย้ายไปอยู่ช่อง B)
    else if (m === 'B') { slots = { A: P.A, B: L }; cur = 'B'; }
    else { slots = { A: P.A, B: P.B || JSON.parse(JSON.stringify(P.A)) }; cur = 'A'; }
    hist = { A: [], B: [] }; fut = { A: [], B: [] }; save(); draw();
    toast(m === 'no' ? 'กลับไปบิลด์ที่คุณเก็บไว้แล้ว' : 'เก็บบิลด์จากลิงก์ไว้ช่อง ' + m + ' แล้ว', 2400);
  }

  function mount(el) {
    box = el;
    box.innerHTML = '<p class="cap">กำลังโหลดห้องแล็บ…</p>';
    if (!keysOn) { keysOn = 1; document.addEventListener('keydown', onKey);
      const stop = () => holdEnd(true);
      window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); window.addEventListener('blur', stop);
      document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
      let fr = 0; const refit = () => { cancelAnimationFrame(fr); fr = requestAnimationFrame(fit); };
      window.addEventListener('resize', refit); if (window.ResizeObserver) new ResizeObserver(refit).observe(el);
      document.addEventListener('click', (e) => { if (tmOpen && !(e.target.closest && e.target.closest('.lb-tm'))) closeTm(false); });
      document.addEventListener('paste', onPaste); window.addEventListener('focus', pullFocus); document.addEventListener('visibilitychange', () => { if (!document.hidden) pullFocus(); }); }
    load(() => {
      try { const f = JSON.parse(localStorage.getItem(FKEY) || '{}'); if (f && typeof f === 'object') E.setFormula(f); } catch (e) { /* (no saved formulas) */ }
      if (!slots.A) slots.A = startBuild(); if (!slots.A) { drawPick(); return; } if (!slots.B) slots.B = JSON.parse(JSON.stringify(slots.A)); draw();
    });
  }
  // ---------------- รอบ 3 (สเปก 012): หน้าแก้บิลด์เป็นพื้นที่หลัก · ผลลัพธ์ขวา (มือถือ: สลับ บิลด์ | ผลลัพธ์ | เครื่องมือ) · เครื่องมือด้านล่าง ----------------
  let view = null, rtab = 'sum', selSl = null, SKS = null, menuOpen = false, lastR = null, lastN = null, pendD = 0, dlMsg = '', dlUntil = 0, dlT = 0;
  const keepOpen = new Set();
  // r4 (หัวหน้าอนุมัติ 5 ธ.ค.): ทั้งห้องแล็บอยู่ในจอเดียว · คอมพิวเตอร์ 3 คอลัมน์ (ตัวละคร | แก้บิลด์ | แนะนำ + ผล) เลื่อนในคอลัมน์เอง
  // แท็บกลางจำแท็บล่าสุด · เครื่องมืออยู่ในเมนู "เครื่องมือ ▾" เปิดเป็นแผ่นด้านข้าง · มือถือมีแถบแท็บล่าง [ตัวละคร | ของ | สกิล | แนะนำ | ผล]
  const MKEY = 'nc_lab_mtab', MTABS = [['eq', 'ไอเทม'], ['sk', 'สกิล'], ['rn', 'รูน'], ['s2', 'เรลิก·<wbr>ดาว'], ['cf', 'การ์ด·<wbr>อาหาร']];
  let mtab = (() => { try { const v = localStorage.getItem(MKEY); return MTABS.some((x) => x[0] === v) ? v : 'eq'; } catch (e) { return 'eq'; } })(), tool = null, tmOpen = false;
  const setMtab = (k) => { mtab = k; try { localStorage.setItem(MKEY, k); } catch (e) { /* (จำแท็บไม่ได้ก็ใช้ต่อได้) */ } };
  const TOOLS = [['ai', 'บิวด์แนะนำ', 'ค้นอาวุธ ชุด สเตตัส สกิล รูน การ์ด ให้ตามเป้าหมาย'], ['own', 'จัดชุดจากไอเทมที่มี', 'จากกระเป๋าที่ดึงมาจากเกม'],
    ['el', 'ลองทุกธาตุ', 'เคลือบอาวุธธาตุไหนแรงสุดกับเป้านี้'], ['fm', 'สูตร', 'แก้ค่าคงที่ของสูตรเอง'], ['save', 'บันทึกบิลด์', 'เก็บไว้ 5 ช่องในเบราว์เซอร์นี้']];
  const BI = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const BNAV = [['chr', 'ตัวละคร', BI('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1.2-4 4-6 7.5-6s6.3 2 7.5 6')], ['eq', 'ไอเทม', BI('M14.5 4.5l5 5M4 20l9.5-9.5M13 6l5 5-2.5 2.5-5-5zM4 20l2-5 3 3z')],
    ['sk', 'สกิล', BI('M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z')], ['sug', 'แนะนำ', BI('M4 17l5-5 4 4 7-8M15 8h5v5')], ['res', 'ผล', BI('M5 20V10M12 20V4M19 20v-7')]];
  const FITMIN = 460;
  const EQL = ['hat', 'glasses', 'cape', 'top', 'pants'], EQR = ['weapon', 'shield', 'acc1', 'acc2', 'robe'];
  const SLS = { weapon: 'อาวุธ', shield: 'โล่', hat: 'หมวก', glasses: 'แว่น', top: 'เสื้อ', pants: 'กางเกง', acc1: 'ประดับ 1', acc2: 'ประดับ 2', robe: 'ชุดคลุม', cape: 'ผ้าคลุม' };
  const TIER = ['ธรรมดา', 'ดี', 'เทพ'];
  const isPhone = () => window.matchMedia && window.matchMedia('(max-width: 767px)').matches;
  const elImg = (el, z) => (el ? `<img class="lb-eli" src="gimg/el/${esc(el)}.webp" alt="" width="${z}" height="${z}" loading="lazy" onerror="this.style.display='none'">` : '');
  // (เทียบค่าของแล็บกับแผ่นค่าที่เซิร์ฟเวอร์ใช้ตีจริง NC.OnlineWorld.snap.self.derived ที่ติดมากับรหัส NCLAB2 ตั้งแต่ 5 ธ.ค.)
  // (เทียบเฉพาะช่องที่เป็นฐานเดียวกับแผ่นซีซัน 2 ของแล็บ: oracle ตรวจกับ NC.S2Sheet.of ตรง 100% · สเตตัสรวม STR..LUK ของเซิร์ฟเวอร์ไม่ใช่ฐานเดียวกัน
  // (เล็กจง: เซิร์ฟเวอร์ INT 94 · หน้าเกม 92) ส่วน SP HIT FLEE DEF MDEF พลังฮีล ยังไม่มีหลักฐานจากค่าสด จึงไม่ขึ้นในตาราง)
  const SRVF = [['matk', 'MATK'], ['maxHp', 'HP สูงสุด'], ['batk', 'ATK ตัว'], ['watk', 'ATK อาวุธ'], ['crit', 'คริ %'], ['aspd', 'ความเร็วโจมตี'], ['vdef', 'DEF ย่อย (VIT)'], ['pdodge', 'หลบเด็ดขาด %']];
  const labOf = (d, k) => (E.ST.includes(k) ? d.S[k] : d[k]);
  const numEq = (a, c) => { if (Array.isArray(a) || Array.isArray(c)) { const x = [].concat(a), y = [].concat(c); return x.length === y.length && x.every((v, i) => Math.abs(+v - +y[i]) <= 0.01); } return Math.abs(+a - +c) <= 0.01; };
  const nTxt = (v) => (Array.isArray(v) ? v.map((x) => fmt(+x)).join('–') : typeof v === 'number' ? (Math.abs(v) < 10 && v % 1 ? (Math.round(v * 100) / 100).toString() : fmt(v)) : esc(v));
  function srvRows(b, d) {
    const S = b.live && b.live.srv; if (!S) return [];
    return SRVF.filter(([k]) => S[k] != null && labOf(d, k) != null && (typeof S[k] === 'number' || Array.isArray(S[k]))).map(([k, n]) => {
      const s = S[k], l = labOf(d, k), ok = numEq(s, l);
      let diff = ''; if (!ok) { const x = [].concat(s), y = [].concat(l); diff = y.map((v, i) => { const q = Math.round((+v - +x[i]) * 100) / 100; return (q > 0 ? '+' : '') + q; }).join(' / '); }
      return { k, n, s, l, ok, diff };
    });
  }
  const srvOk = (b, d, k) => { const x = srvRows(b, d).find((y) => y.k === k); return x ? x.ok : null; };
  const tagS = () => `<span class="lb-t srv">${E.CONF.s || 'ตรวจกับเซิร์ฟเวอร์แล้ว'}</span>`;

  // (ช่องตัวเลขที่พิมพ์ค้างไว้ ตอนถูกลบออกจากหน้าจะยิง change อีกครั้ง: ถ้ามาระหว่างวาด ให้วาดซ้ำหลังวาดเสร็จ ไม่ซ้อนกัน)
  let drawing = 0, again = 0;
  function draw() {
    if (drawing) { again = 1; return; }
    drawing = 1; let n = 0;
    try { do { again = 0; draw0(); } while (again && ++n < 3); }
    catch (e) { failBox('แสดงหน้านี้ไม่สำเร็จ: ' + ((e && e.message) || e) + whereOf(e)); }
    finally { drawing = 0; again = 0; }
  }
  // (บอกจุดที่พังสั้น ๆ: ชื่อฟังก์ชันกับบรรทัดในสแตก 2 ชั้นแรก ให้แคปมาแล้วแก้ตรงจุดได้)
  const whereOf = (e) => { try { const L = String((e && e.stack) || '').split('\n').map((x) => x.trim()).filter((x) => /^at /.test(x) && !/<anonymous>/.test(x)).slice(0, 2).map((x) => x.replace(/^at /, '').replace(/\(?[a-z-]+:[^ ]*\/([^/ ]+:\d+):\d+\)?$/, '$1')); return L.length ? ' · จุดที่พัง: ' + L.join(' ← ') : ''; } catch (x) { return ''; } };
  // (คำนวณหรือวาดพัง: ล้างหน้าเก่าที่ปุ่มยังผูกกับผลเดิมทิ้ง แล้วให้ทางออก)
  function failBox(msg) {
    box.innerHTML = '<p class="empty">' + esc(msg) + '</p><div class="lb-f"><button type="button" class="lb-btn" data-act="redraw">ลองใหม่</button><button type="button" class="lb-btn" data-act="repick">เปลี่ยนอาชีพ</button><button type="button" class="lb-btn" data-act="wipe">ล้างบิลด์</button></div>';
    box.querySelector('[data-act="redraw"]').onclick = () => draw();
    box.querySelector('[data-act="repick"]').onclick = () => drawPick();
    box.querySelector('[data-act="wipe"]').onclick = () => { linkPend = null; slots = { A: null, B: null }; cur = 'A'; hist = { A: [], B: [] }; fut = { A: [], B: [] }; save(); stripHash(); drawPick(); };
    showStoreErr();
  }
  function draw0() {
    const b = B(); let r;
    try { r = E.compute(b); } catch (e) { failBox('คำนวณบิลด์นี้ไม่สำเร็จ: ' + e.message); return; }
    const o = slots[cur === 'A' ? 'B' : 'A']; let ro = null; try { ro = o ? E.compute(o) : null; } catch (e) { ro = null; } // (อีกช่องพังก็ยังแสดงช่องนี้ได้)
    let sv = null; try { sv = E.survive(b, { d: r.derived }); } catch (e) { sv = null; }
    let svo = null; try { svo = o ? E.survive(o) : null; } catch (e) { svo = null; }
    sugCache = null; lastR = r;
    if (selSl && !b.eq[selSl]) selSl = null;
    const scroll = window.scrollY, fsel = focusSel(document.activeElement);
    // (วาดใหม่แล้วคอลัมน์ไม่เด้งกลับขึ้นบน · คำแนะนำชุดเดิมค้างไว้จาง ๆ ระหว่างคิดใหม่ ไม่ให้คอลัมน์ขวายุบแล้วกระโดด)
    const csc = {}; box.querySelectorAll('[data-cs]').forEach((el) => { csc[el.dataset.cs] = el.scrollTop; });
    const sg0 = box.querySelector('#lb-sug'), sgOld = sg0 && sg0.querySelector('.lb-sgl, .lb-sgok') ? sg0.innerHTML : '';
    if (!view) view = 'sug';
    box.innerHTML = `<div class="lb2" data-v="${view}">
      <div class="lb-stk">${topBar(b, r, sv)}</div>
      <p class="cap lb-shm" id="lb-shmsg" role="status"></p>
      ${linkPend ? linkBar() : ''}
      ${r.custom ? '<p class="lb-cust">ใช้สูตรที่แก้เอง <button type="button" class="lb-link" data-act="fmreset">คืนค่าเดิม</button></p>' : ''}
      <div class="lb-cols">
        <div class="lb-lft" data-cs="l">
          <section class="lb-col lb-chr" data-cs="c" data-part="chr" aria-label="ตัวละคร">${eqWindow(b, r)}${statBox(b, r)}</section>
          <section class="lb-col lb-ed" data-cs="e" data-part="edit" aria-label="แก้บิลด์">${midCol(b, r)}</section>
        </div>
        <section class="lb-col lb-res" data-cs="r" aria-label="คำแนะนำและผลลัพธ์">
          <div class="lb-sugw" data-part="sug"><h3 class="lb-h">ทำอะไรต่อให้แรงขึ้น</h3><div id="lb-sug" class="lb-sug${sgOld ? ' stale' : ''}">${sgOld || '<p class="cap">กำลังคิดคำแนะนำ…</p>'}</div></div>
          <div class="lb-resw" data-part="res"><h3 class="lb-h lb-rwh">ผลลัพธ์</h3>${resPane(b, r, ro, sv, svo)}</div>
        </section>
      </div>
      ${toolSheet(b, r)}
      <nav class="lb-bnav" aria-label="ส่วนของห้องแล็บ">${BNAV.map(([k, n, ic]) => `<button type="button" data-view="${k}" aria-pressed="${view === k}">${ic}<span>${n}</span></button>`).join('')}</nav>
      ${pullDialog()}
      <div class="lb-dl" id="lb-dl" role="status" aria-live="polite"></div>
    </div>`;
    wire(r);
    fit();
    box.querySelectorAll('[data-cs]').forEach((el) => { if (csc[el.dataset.cs]) el.scrollTop = csc[el.dataset.cs]; });
    if (fsel) { const f = box.querySelector(fsel); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* */ } } }
    if (Math.abs(window.scrollY - scroll) > 2) window.scrollTo(0, scroll);
    clearTimeout(sugT); sugT = setTimeout(runSuggest, 450); // (คำแนะนำคิดหลังหยุดแก้ครึ่งวินาที: กดรัว ๆ ไม่คิดซ้ำทุกครั้ง)
    const nn = { dps: r.dps, hv: r.sim.inc > 0 ? r.hps : r.hpsCap };
    if (pendD && lastN) { dlMsg = deltaMsg(lastN, nn); dlUntil = Date.now() + 2400; }
    pendD = 0; lastN = nn;
    if (Date.now() < dlUntil) toast(dlMsg, dlUntil - Date.now());
    if (SKS) renderSks();
    showStoreErr();
  }
  // (หลังวาดใหม่ คืนโฟกัสให้ปุ่มเดิม: หาจากแอตทริบิวต์ data-* ของมัน)
  const FATTR = ['data-brn', 'data-brndel', 'data-pk', 'data-sl', 'data-ci', 'data-dr', 'data-st', 'data-dd', 'data-skt', 'data-rt', 'data-view', 'data-slot', 'data-act', 'data-tgn', 'data-tgboss', 'data-tgr', 'data-night', 'data-alv', 'data-art', 'data-ai2', 'data-flagb', 'data-rf', 'data-lvb', 'data-rowed', 'data-unequip', 'data-save', 'data-load', 'data-x', 'data-pt', 'data-fm', 'data-wd', 'data-k', 'data-ai', 'data-own', 'data-coat', 'data-rule', 'data-sks', 'data-sksr', 'data-mt', 'data-tool', 'data-p3', 'data-p3r'];
  function focusSel(el) {
    if (!el || !el.getAttribute || el === document.body) return null;
    if (el.id && /^lb-/.test(el.id)) return '#' + el.id;
    const a = FATTR.filter((k) => el.hasAttribute(k)); if (!a.length) return null;
    return el.tagName.toLowerCase() + a.map((k) => `[${k}="${String(el.getAttribute(k)).replace(/["\\]/g, '\\$&')}"]`).join('');
  }
  function deltaMsg(a, c) {
    const part = (n, x, y) => { if (!(x > 0) && !(y > 0)) return ''; const q = x > 0 ? y / x - 1 : 1; if (Math.abs(q) < 0.0005) return ''; return `<b class="${q > 0 ? 'up' : 'dn'}">${n} ${pct(q)}</b>`; };
    const t = [part('ดาเมจ', a.dps, c.dps), part('ฮีล', a.hv, c.hv)].filter(Boolean);
    return (t.length ? t.join('') : '<span>ตัวเลขไม่เปลี่ยน</span>') + (hist[cur].length ? '<button type="button" class="lb-link" data-act="undo">ย้อน</button>' : '');
  }
  function toast(html, ms) {
    const el = box && box.querySelector('#lb-dl'); if (!el) return;
    el.innerHTML = html; el.classList.add('on');
    const u = el.querySelector('[data-act="undo"]'); if (u) u.onclick = () => { dlUntil = 0; undo(); };
    clearTimeout(dlT); dlT = setTimeout(() => { const e2 = box && box.querySelector('#lb-dl'); if (e2) { e2.classList.remove('on'); e2.innerHTML = ''; } }, ms || 2400);
  }

  // ---- แถบบน: อาชีพ · ดาเมจ/วิ · ฮีล/วิ · ยืนได้ · A|B · ย้อน/ทำซ้ำ · ค้นหา · ดึงจากเกม · แชร์ (มือถือ: ส่วนท้ายอยู่ในปุ่ม ⋯) ----
  // r6: ชิปเป้าบนแถบบน (หาง่าย): รูปมอนจริง + "ตีใส่: ชื่อ Lv N ▾" แตะแล้วเปิดตัวเลือกเป้า (มอนทุกตัว ค้นหาได้)
  function tgChip(b, r) {
    const tg = r.target, t = b.tgt || {}, mo = t.mode === 'mon' && E.mons().find((m) => m.key === t.key);
    const pic = mo ? SPR('mons', mo.ic, 30, '') : `<i class="lb-tgd" aria-hidden="true">${ICO_DUMMY}</i>`;
    return `<button type="button" class="lb-tgc" data-pk="mon" aria-label="ตีใส่: ${esc(tg.name)}${mo ? ' Lv ' + esc(tg.lv) : ''}${(t.n || 1) === 5 ? ' ฝูง 5 ตัว' : ''} (แตะเพื่อเปลี่ยนเป้า)">${pic}<span><small>ตีใส่${(t.n || 1) === 5 ? ' · ฝูง 5' : ''}</small><b>${esc(tg.name)}${mo ? ` <small class="mono">Lv ${esc(tg.lv)}</small>` : ''} ▾</b></span></button>`;
  }
  const ICO_DUMMY = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="6" r="3"/><path d="M12 9v12M6 12h12M8 21h8"/></svg>';
  function topBar(b, r, sv) {
    const j = E.job(b.job), heal = r.sim.inc > 0;
    return `<div class="lb-top${menuOpen ? ' mopen' : ''}">
      <button type="button" class="lb-tjob" data-pk="job" aria-label="อาชีพ ${esc(j.n)} Lv ${esc(b.lv)} (แตะเพื่อเปลี่ยนอาชีพ)">${jobImg(j, 36)}<span class="lb-tjn"><b>${esc(j.n)}</b><small class="mono">Lv ${esc(b.lv)} · Job ${esc(b.jlv)}</small></span></button>
      <div class="lb-tn"><span>ดาเมจ/วิ <i class="lb-tnt">ใส่${esc(r.target.name)}</i></span><b class="mono">${fmt(r.dps)}</b></div>
      ${tgChip(b, r)}
      ${(heal ? r.hps : r.hpsCap) > 0.05 ? `<div class="lb-tn h"><span>${heal ? 'ฮีล/วิ' : 'ฮีลเต็มกำลัง/วิ'}</span><b class="mono">${fmt(heal ? r.hps : r.hpsCap)}</b></div>` : ''}
      ${sv ? `<div class="lb-tn s"><span>ยืนได้</span><b class="mono">${secTxt(sv.secs)}</b></div>` : ''}
      ${r.sp && r.sp.empty != null ? `<div class="lb-tn sp" title="SP หมดที่วินาทีที่ ${Math.round(r.sp.empty)} · หลังจากนั้นเหลือดาเมจ/วิ ${r.sp.sus ? fmt(r.sp.sus.dps) : '–'}${r.sp.sus && r.sp.sus.hps > 0 ? ' ฮีล/วิ ' + fmt(r.sp.sus.hps) : ''}"><span>SP พอ</span><b class="mono">${Math.max(1, Math.round(r.sp.empty))} วิ</b></div>` : ''}
      <button type="button" class="lb-ic lb-menu" data-act="menu" aria-expanded="${menuOpen}" aria-label="เมนู: ช่อง A/B ย้อน ค้นหา ดึงจากเกม แชร์ เครื่องมือ">⋯</button>
      <div class="lb-tact">
        <div class="lb-ab" role="group" aria-label="ช่องบิลด์">${['A', 'B'].map((k) => `<button type="button" class="lb-slot" data-slot="${k}" aria-pressed="${k === cur}" aria-label="บิลด์ช่อง ${k}">${k}</button>`).join('')}</div>
        <button type="button" class="lb-ic" data-act="undo" ${hist[cur].length ? '' : 'disabled'} aria-label="ย้อนกลับ (Ctrl+Z)" title="ย้อนกลับ (Ctrl+Z)">↶</button><button type="button" class="lb-ic" data-act="redo" ${fut[cur].length ? '' : 'disabled'} aria-label="ทำซ้ำ (Ctrl+Y)" title="ทำซ้ำ (Ctrl+Y)">↷</button>
        <span class="lb-q"><input type="search" id="lb-q" placeholder="ค้นหา ( / )" aria-label="ค้นหาการตั้งค่า กด / เพื่อมาที่ช่องนี้" autocomplete="off"><span class="lb-qr" id="lb-qr" role="listbox" aria-label="ผลค้นหา" hidden></span></span>
        <button type="button" class="lb-btn" data-act="pull">ดึงจากเกม</button><button type="button" class="lb-btn" data-act="share">แชร์</button>
        <span class="lb-tm${tmOpen ? ' open' : ''}"><button type="button" class="lb-btn lb-tmb" data-act="tmenu" aria-haspopup="true" aria-expanded="${tmOpen}">เครื่องมือ ▾</button>
          <span class="lb-tmm" role="menu" aria-label="เครื่องมือ">${TOOLS.map(([k, n, sub]) => `<button type="button" role="menuitem" data-tool="${k}"><b>${n}</b><small>${sub}</small></button>`).join('')}</span></span>
      </div>
    </div>`;
  }

  // ---- หน้าต่างอุปกรณ์: ช่องของรอบตัวละคร ----
  function eqTile(b, sl) {
    const D0 = E.data(), id = b.eq[sl], it = id && D0.items[id], ref = sl === 'weapon' ? (b.ref && b.ref.weapon) || 0 : 0, nr = (b.rows || []).filter((x) => x.s === sl).length;
    if (sl === 'shield' && E.twoH(b)) return `<span class="lb-slt empty lb-no2h" data-sl="shield" role="note" aria-label="${SLN[sl]}: ใส่ไม่ได้ ถืออาวุธสองมือ${it ? ' (' + esc(it.n) + ' ไม่นับ)' : ''}"><i class="lb-plus" aria-hidden="true">✕</i><span class="lb-slx"><small>${SLS[sl]}</small><b>อาวุธสองมือ</b></span></span>`;
    return `<button type="button" class="lb-slt${it ? '' : ' empty'}${selSl === sl ? ' sel' : ''}" data-pk="slot" data-sl="${sl}" aria-label="${SLN[sl]}: ${it ? esc(it.n) + (ref ? ' +' + ref : '') + (nr ? ' ออฟ ' + nr + ' แถว' : '') + ' (แตะเพื่อแก้ตีบวกและออฟ)' : 'ว่าง แตะเพื่อใส่ไอเทม'}">
      ${it ? IIC(it, 40) : '<i class="lb-plus" aria-hidden="true">+</i>'}<span class="lb-slx"><small>${SLS[sl]}</small><b>${it ? esc(it.n) : 'ใส่ไอเทม'}</b></span>${ref ? `<i class="lb-bdg">+${ref}</i>` : ''}${nr ? `<i class="lb-bdg o" aria-hidden="true">${nr}</i>` : ''}</button>`;
  }
  function eqWindow(b, r) {
    const d = r.derived, j = E.job(b.job), D0 = E.data();
    const sets = Object.keys(d.gear.setN).map((s) => `${esc(D0.sets[s] ? D0.sets[s].tx : s)} (${d.gear.setN[s]} ชิ้น)`);
    const mag = j.main === 'int' || d.wm;
    const stp = (k, v, mx) => `<span class="lb-stp"><button type="button" data-lvb="${k}" data-dd="-1" aria-label="${k === 'lv' ? 'Base Lv' : 'Job Lv'} ลด 1">−</button><input type="number" min="1" max="${mx}" value="${esc(v)}" data-k="${k}" class="mono" aria-label="${k === 'lv' ? 'Base Lv' : 'Job Lv'}"><button type="button" data-lvb="${k}" data-dd="1" aria-label="${k === 'lv' ? 'Base Lv' : 'Job Lv'} เพิ่ม 1">+</button></span>`;
    return `<div class="lb-blk lb-eqwin" role="group" aria-label="หน้าต่างอุปกรณ์">
      <div class="lb-eqcol">${EQL.map((sl) => eqTile(b, sl)).join('')}</div>
      <div class="lb-eqmid">
        <button type="button" class="lb-jbig" data-pk="job" aria-label="เปลี่ยนอาชีพ: ${esc(j.n)}">${jobImg(j, 72)}</button>
        <b class="lb-jn">${esc(j.n)}</b>
        <div class="lb-lvs"><label>Lv ${stp('lv', b.lv, 99)}</label><label>Job ${stp('jlv', b.jlv, 50)}</label></div>
        <p class="lb-pow mono">${mag ? 'MATK ' + d.matk[0] + '–' + d.matk[1] : 'ATK ' + d.batk + ' + ' + d.watk[0] + '–' + d.watk[1]} · HP ${fmt(d.maxHp)}</p>
        ${sets.length ? `<p class="cap">เซ็ต: ${sets.join(' · ')}</p>` : ''}
      </div>
      <div class="lb-eqcol">${EQR.map((sl) => eqTile(b, sl)).join('')}</div>
    </div>`;
  }
  // แผงของชิ้นที่เลือก: ตีบวก ± · ออฟเป็นชิป (แตะเพื่อเปลี่ยน) · คำสาป · ถอดออก
  function slotPanel(b, r) {
    const sl = selSl; if (!sl || !b.eq[sl]) return '';
    const D0 = E.data(), it = D0.items[b.eq[sl]]; if (!it) return '';
    const d = r.derived, ref = (b.ref && b.ref[sl]) || 0, refMax = sl === 'weapon' ? 20 : 10, P3 = D0.p3 || {}, rows = (b.rows || []).map((x, i) => [x, i]).filter(([x]) => x.s === sl);
    const tn = b.live && b.live.taint && b.live.taint[sl], tt = tn ? (typeof tn === 'string' ? tn : (tn.n || tn.th || tn.k || JSON.stringify(tn))) : '';
    return `<div class="lb-blk lb-slp" role="region" aria-label="แก้${SLN[sl]}">
      <div class="lb-slph">${IIC(it, 40)}<span><small>${SLN[sl]}</small><b>${esc(it.n)}${ref ? ' +' + ref : ''}</b><small class="mono">Lv ${it.lv}${it.dmg ? ' · ดาเมจ ' + d.wdmg.join('–') : ''}</small></span>
        <button type="button" class="lb-btn" data-pk="eq" data-sl="${sl}" aria-label="เปลี่ยน${SLN[sl]}">เปลี่ยน</button><button type="button" class="lb-btn" data-unequip="${sl}">ถอดออก</button><button type="button" class="lb-x" data-act="slx" aria-label="ปิดแผงนี้">✕</button></div>
      <div class="lb-f"><span class="lb-lab">ตีบวก</span><span class="lb-stp"><button type="button" data-rf="-1" aria-label="ตีบวก${SLN[sl]}ลด 1" ${ref > 0 ? '' : 'disabled'}>−</button><b class="mono">+${ref}</b><button type="button" data-rf="1" aria-label="ตีบวก${SLN[sl]}เพิ่ม 1" ${ref < refMax ? '' : 'disabled'}>+</button></span>
        ${p3Slot(b, sl, P3)}</div>
      ${sl === 'weapon' ? `<div class="lb-f">
        ${it.dmg ? `<label>ดาเมจชิ้นนี้ <input type="number" data-wd="0" value="${esc(d.wdmg[0])}" class="mono" aria-label="ดาเมจอาวุธต่ำสุด"> – <input type="number" data-wd="1" value="${esc(d.wdmg[1])}" class="mono" aria-label="ดาเมจอาวุธสูงสุด"></label>` : ''}</div>
        ${d.wpct ? `<p class="cap">คัมภีร์/อาวุธเวท: MATK +${Math.round(d.wpct * 100) / 100}% จากความแรงอาวุธเทียบอาวุธเริ่มต้น ${tagOf('v')}</p>` : ''}` : ''}
      <div class="lb-f lb-och"><span class="lb-lab">ออฟ</span>${rows.map(([x, i]) => `<span class="lb-chip"><button type="button" class="lb-ochb" data-rowed="${i}" aria-label="เปลี่ยนออฟ ${esc(rowName(x))} +${esc(x.v)}">${esc(rowName(x))} <b class="mono">+${esc(x.v)}</b> <small>${TIER[x.tier | 0] || ''}</small></button><button type="button" data-delrow="${i}" aria-label="ลบออฟ ${esc(rowName(x))}">✕</button></span>`).join('')}<button type="button" class="lb-add" data-pk="row" data-sl="${sl}" aria-label="เพิ่มออฟให้${SLN[sl]}">+ ออฟ</button></div>
      ${tt ? `<p class="cap">ชิ้นนี้ติดคำสาปในเกม: ${esc(String(tt).slice(0, 80))}</p>` : ''}
      <p class="cap">ค่าออฟใช้ค่ากลางของขั้นที่เลือกจากตารางของเกม ${tagOf('c')} · ตีบวก${sl === 'weapon' ? ' ATK +4 ต่อขั้น' : ' HP +0.5% ต่อขั้น · ' + (it.ln === 'mg' ? 'MDEF' : 'DEF') + ' +1 ทุก 2 ขั้น'} ${tagOf('c')}${sl.startsWith('acc') ? '' : ' · หลอดทนทาน 0% = ค่าของชิ้นนี้ครึ่งเดียว ' + tagOf('c')}</p>
    </div>`;
  }
  // รอบ P3: ช่องของชิ้นนี้ — หลอดทนทาน % (ประดับไม่สึก) · เกรด (ราตรี = กลางคืนแรงขึ้น) · คราบ (แว่นไม่มีคราบ)
  function p3Slot(b, sl, P3) {
    const dur = b.dur && b.dur[sl] != null ? b.dur[sl] : 100, g = (b.grade && b.grade[sl]) | 0, t = (b.taint && b.taint[sl]) || '', G = P3.grades || [], T = P3.traits || {};
    return `${sl.startsWith('acc') ? '' : `<label>ทนทาน % <input type="number" min="0" max="100" data-p3="dur.${sl}" value="${esc(dur)}" class="mono" aria-label="หลอดทนทาน${SLN[sl]} (%)"></label>`}
      ${G.length ? `<label>เกรด <select data-p3="grade.${sl}" aria-label="เกรด${SLN[sl]}">${G.map((n, i) => `<option value="${i}" ${g === i ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
      ${sl !== 'glasses' && Object.keys(T).length ? `<label>คราบ <select data-p3="taint.${sl}" aria-label="คราบของ${SLN[sl]}"><option value="">ไม่มี</option>${Object.keys(T).filter((k) => !T[k].sl || T[k].sl.includes(sl.replace(/^acc\d$/, 'acc'))).map((k) => `<option value="${k}" ${t === k ? 'selected' : ''}>${esc(T[k].n)}</option>`).join('')}</select></label>` : ''}
      ${t && T[t] ? `<small class="lb-p3t">${esc(T[t].up)} · ${esc(T[t].dn)}</small>` : ''}`;
  }
  // ---- รอบ P3: แท็บ "เรลิก·ดาว" = ของซีซัน 2 + สัตว์เลี้ยง + เป้ามอนโล่/มอนหลบ (กิลด์/ปาร์ตี้ตัดออกตามหัวหน้า) ----
  function s2Box(b, r) {
    const P3 = E.data().p3; if (!P3) return '<p class="cap">ข้อมูลรอบ P3 ยังไม่มีในไฟล์ข้อมูล</p>';
    const RL = P3.relics || {}, on = b.relics || [], W = RL.wear || 2, K = P3.ks || {}, KT = K.text || {}, ks = b.ks || {}, st = b.stars || {};
    const kpt = (K.lv || []).filter((l) => b.lv >= l).length, kused = Object.values(ks).reduce((a, x) => a + (x | 0), 0);
    const spent = Object.values(st).reduce((a, x) => a + (x | 0), 0), tg = r.target;
    const relic = (k) => { const x = RL.list[k] || {}, pr = on.includes(k), full = !pr && on.length >= W;
      return `<button type="button" class="lb-p3c" data-p3r="${k}" aria-pressed="${pr}" ${full ? 'disabled' : ''}><b>${esc(x.n || k)}</b><small>${esc(x.gain || '')}</small><small class="neg">${esc(x.price || '')}</small></button>`; };
    const ksRow = (k) => { const x = KT[k] || {}, n = ks[k] | 0;
      return `<div class="lb-p3k"><span><b>${esc(x.n || k)}</b><small>ขั้นย่อย: ${esc(x.small || '')}</small><small>ขั้นสุด: ${esc(x.gain || '')} · <span class="neg">${esc(x.price || '')}</span></small></span>
        <label class="lb-p3n">ขั้น <select data-p3="ks.${k}" aria-label="บอร์ด ${esc(x.n || k)} กี่ขั้น">${[0, 1, 2, 3].slice(0, (K.most || 3) + 1).map((i) => `<option value="${i}" ${n === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label></div>`; };
    const ms = (tg.ms || []).filter((x) => x === 'evade' || x === 'skittish');
    return `<div class="lb-blk" role="group" aria-label="เรลิก บอร์ด กลุ่มดาว">
      <div class="lb-bh"><h3>เรลิก (ใส่ได้ ${W} ชิ้น)</h3><span class="cap">คำจากเซิร์ฟเวอร์ ผลคิดฝั่งเซิร์ฟเวอร์ ${tagOf('e')}</span></div>
      <div class="lb-p3g">${(RL.order || Object.keys(RL.list || {})).filter((k) => RL.list && RL.list[k]).map(relic).join('')}</div>
      <p class="cap">นับ: สัญญาเลือด (SP 0 ใช้ HP ×${esc((RL.sp && RL.sp.pactHp) || '')} · ดาเมจ) · แฝด (SP ×${esc((RL.sp && RL.sp.twin) || '')}) · ระฆัง (คูลดาวน์) · กระดอง · ตาเหยี่ยว (ตีแรก) · ราคาของเขี้ยว/พายุ/น้ำแข็ง — ยังไม่นับ: ผลดีของเขี้ยว พายุ น้ำแข็ง ถ่าน เหยื่อ ระฆัง (ฆ่าแล้วลดคูลดาวน์) และเงาซ้ำของแฝด</p>
      <div class="lb-bh"><h3>บอร์ด keystone</h3><span class="lb-left mono">ใช้ ${kused} / ${kpt} แต้ม (Lv ${esc(b.lv)})</span></div>
      ${kused > kpt ? `<p class="cap warn">ใส่ขั้นเกินแต้มที่ Lv นี้มี (แต้มได้ที่ Lv ${esc((K.lv || []).join(' · '))})</p>` : ''}
      ${(K.branches || []).map(ksRow).join('')}
      <p class="cap">ทะลวง ${tagOf('c')} · อื่น ๆ ใช้คำของเซิร์ฟเวอร์ ${tagOf('e')}</p>
      <div class="lb-bh"><h3>กลุ่มดาว</h3><span class="lb-left mono">ใส่ ${spent} แต้ม</span></div>
      <div class="lb-f">${Object.keys(P3.cons || {}).map((k) => `<label>${esc(P3.cons[k].n)} <small>${esc(P3.cons[k].tx)}/แต้ม</small> <input type="number" min="0" max="300" data-p3="stars.${k}" value="${esc(st[k] || 0)}" class="mono"></label>`).join('')}</div>
      <p class="cap">ผลต่อแต้มจากตารางของเกม ${tagOf('c')} · แต้มสะสมได้เท่าไรเป็นของเซิร์ฟเวอร์ ใส่ตามที่เห็นในเกม</p>
    </div>
    <div class="lb-blk" role="group" aria-label="สัตว์เลี้ยง">
      <div class="lb-bh"><h3>สัตว์เลี้ยง</h3></div>
      <div class="lb-f"><label>สัตว์เลี้ยงที่พาออก <select data-p3="pet"><option value="">ไม่พา</option>${Object.keys(P3.pets || {}).map((k) => `<option value="${k}" ${b.pet === k ? 'selected' : ''}>${esc(k)} (เดินเร็ว +${Math.round(P3.pets[k] * 1000) / 10}%)</option>`).join('')}</select></label></div>
      <p class="cap">สัตว์เลี้ยงไม่ช่วยสู้ เพิ่มแค่ความเร็วเดิน ${tagOf('c')} · ออปชันฟื้น HP/SP ของสัตว์คิดฝั่งเซิร์ฟเวอร์ ยังไม่นับ</p>
    </div>
    <div class="lb-blk" role="group" aria-label="เป้า: มอนโล่ มอนหลบ">
      <div class="lb-bh"><h3>เป้า: ${esc(tg.name)}</h3></div>
      ${tg.shield ? `<div class="lb-f"><label>ตีจากด้านหน้า % <input type="number" min="0" max="100" data-p3="tgt.front" value="${esc(Math.round(tg.front * 100))}" class="mono"></label></div><p class="cap">มอนโล่: ตีกายจากด้านหน้าเหลือ 30% (เวทและดาเมจต่อเนื่องไม่โดนบล็อก) ${tagOf('c')} · สัดส่วนด้านหน้าใส่เอง ${tagOf('e')}</p>` : '<p class="cap">มอนตัวนี้ไม่มีโล่</p>'}
      ${ms.length ? `<p class="cap">มอนตัวนี้${ms.includes('evade') ? 'หลบได้ (โอกาส 10–40% ตาม HIT)' : ''}${ms.includes('skittish') ? ' ขี้ตื่น (หลบ 45% เมื่อเราอยู่ใกล้)' : ''} · คริและเวทไม่โดนหลบ ${tagOf('c')} · หลบแล้วเว้น 0.6 วิ ${tagOf('e')}</p>` : '<p class="cap">มอนตัวนี้ไม่หลบ</p>'}
      ${tg.race ? `<p class="cap">เผ่า ${esc(tg.race)} · ขนาด ${esc({ big: 'ใหญ่', small: 'เล็ก', mid: 'กลาง' }[tg.size] || tg.size)} (ใช้กับอาวุธ/เซ็ตที่แรงกับเผ่าหรือขนาด) ${tagOf('c')}</p>` : ''}
    </div>`;
  }

  // ---- สเตตัส 2×3: กด − + (กดค้างเพื่อเปลี่ยนต่อเนื่อง) ----
  function statBox(b, r) {
    const d = r.derived;
    return `<div class="lb-blk" role="group" aria-label="สเตตัส"><div class="lb-bh"><h3>สเตตัส</h3><span class="lb-left mono" id="lb-stleft">เหลือ ${r.statLeft} แต้ม</span><button type="button" class="lb-link" data-act="recst">ใช้สเตตัสแนะนำ</button></div>
      <div class="lb-stg">${E.ST.map((s) => `<div class="lb-stc" style="--sc:var(--s-${s})" data-stc="${s}" aria-label="${SN[s]}"><span class="lb-stn"><b>${SN[s]}</b><small>รวม ${Math.round(d.S[s])}</small></span>
        <span class="lb-stp"><button type="button" data-st="${s}" data-dd="-1" aria-label="${SN[s]} ลด 1 (กดค้างเพื่อลดต่อเนื่อง)">−</button><b class="mono ${d.S[s] > d.cap ? 'over' : ''}" data-stv="${s}">${b.base[s]}</b><button type="button" data-st="${s}" data-dd="1" aria-label="${SN[s]} เพิ่ม 1 (กดค้างเพื่อเพิ่มต่อเนื่อง)">+</button></span></div>`).join('')}</div>
      <p class="cap">เพดานสเตตัส Lv ${esc(b.lv)} = ${Math.round(d.cap * 100) / 100} (รวมไอเทมและบัฟ) เกินแล้วได้ผล 40% · HP SP ATK MATK คริ ความเร็วตี ${tagOf('v')}</p></div>`;
  }

  // ---- แถบสกิลแบบในเกม: ลำดับ AUTO · เรียนแล้ว · ยังไม่ได้เรียน ----
  function skTile(b, id, ord) {
    const s = E.sk(id), lv = E.lvOf(b, id), rn = ((b.runes && b.runes[id]) || []).filter(Boolean);
    // r6: สกิลที่ยังไม่เรียนบอกว่า "เรียนได้" หรือ "🔒 ต้อง <สกิล> Lv N"
    const rq = lv ? '' : reqLine(b, id), q = lv ? '' : rq ? '🔒 ' + rq : 'เรียนได้';
    return `<button type="button" class="lb-skt${lv ? '' : ' off'}${rq ? ' lk' : ''}" data-skt="${id}" aria-label="${esc(s.n)} Lv ${lv}/${s.max}${ord ? ' · AUTO ลำดับ ' + ord : ''}${rn.length ? ' · รูน ' + rn.length : ''}${q ? ' · ' + esc(q) : ''} (แตะเพื่อแก้)" title="${esc(s.n)}${q ? ' · ' + esc(q) : ''}">
      <span class="lb-skic">${skIco(s, 44)}<i class="lb-lv mono">${lv}</i>${ord ? `<i class="lb-ord mono">${ord}</i>` : ''}${s.k === 'active' && lv ? `<i class="lb-rd">${[0, 1].map((k) => `<b class="${rn[k] ? 'on' : ''}"></b>`).join('')}</i>` : ''}</span><span class="lb-skl">${esc(s.n)}</span>${q ? `<small class="lb-skq${rq ? '' : ' ok'}">${esc(q)}</small>` : ''}</button>`;
  }
  function skillBar(b, r) {
    const j = E.job(b.job), list = E.autoList(b), all = j.sk.filter((id) => E.sk(id) && !['q', 'e'].includes(id) && !/^wp_/.test(id));
    const learned = all.filter((id) => E.lvOf(b, id) > 0 && !list.includes(id)), unl = all.filter((id) => E.lvOf(b, id) === 0);
    // r6: สกิลที่ยังไม่เรียนแสดงตลอด (ไม่พับ) แยกตามขั้นอาชีพตามสายของอาชีพนี้ (เช่น นักบวช / บิชอป / นักบุญแสงดาว)
    const tiers = j.path.map((pid) => [pid, unl.filter((id) => skFrom(j, id) === pid)]).filter(([, a]) => a.length);
    return `<div class="lb-blk" role="group" aria-label="สกิล"><div class="lb-bh"><h3>สกิล</h3><span class="lb-left mono">แต้มสกิลเหลือ ${r.skill.left}</span></div>
      <p class="lb-sbl">AUTO <small>กดตามลำดับนี้ · แตะสกิลเพื่อแก้เลเวล AUTO และรูน</small></p>
      <div class="lb-hot">${list.map((id, i) => skTile(b, id, i + 1)).join('') || '<p class="cap">ยังไม่มีสกิลใน AUTO แตะสกิลด้านล่างแล้วเปิด AUTO</p>'}</div>
      ${learned.length ? `<p class="lb-sbl">เรียนแล้ว <small>ติดตัว หรือไม่อยู่ใน AUTO</small></p><div class="lb-hot">${learned.map((id) => skTile(b, id, 0)).join('')}</div>` : ''}
      ${tiers.length ? `<p class="lb-sbl lb-unlh">ยังไม่ได้เรียน (${unl.length}) <small>แตะเพื่อเรียน · 🔒 = ต้องเรียนสกิลอื่นก่อน</small></p>
        ${tiers.map(([pid, a]) => `<div class="lb-unlg" data-tier="${pid}"><p class="lb-tierh">${esc((E.job(pid) || {}).n || pid)}</p><div class="lb-hot">${a.map((id) => skTile(b, id, 0)).join('')}</div></div>`).join('')}` : ''}
    </div>`;
  }
  // (r6) สกิลนี้มาจากอาชีพขั้นไหนในสาย: อาชีพแรกในสายที่มีสกิลนี้
  const skFrom = (j, id) => j.path.find((pid) => { const x = E.job(pid); return x && x.sk.includes(id); }) || j.id;
  // (r6) สิ่งที่ยังขาดก่อนเรียนสกิลได้: [[สกิล, เลเวล, มีแล้วไหม]] · ra = อย่างใดอย่างหนึ่ง
  const reqRows = (b, id) => ((E.sk(id) || {}).req || []).map(([q, n]) => [q, n, E.lvOf(b, q) >= n]);
  const reqLine = (b, id) => { const s = E.sk(id), R = reqRows(b, id); if (E.reqMet(b, id)) return ''; const miss = s.ra ? R : R.filter((x) => !x[2]);
    if (!miss.length && E.reqFnWhy(b, id)) return 'ต้อง ' + E.reqFnWhy(b, id); // (เงื่อนไขพิเศษ reqFn ของเกม)
    return 'ต้อง ' + miss.map(([q, n]) => (E.sk(q) ? E.sk(q).n : q) + ' Lv ' + n).join(s.ra ? ' หรือ ' : ' · ') + (E.reqFnWhy(b, id) ? ' · ' + E.reqFnWhy(b, id) : ''); };
  // (r6) แผนเพิ่มสกิลที่ต้องมีให้ครบก่อนเรียน id (ตามเกม: ทุกครั้งที่เพิ่มเลเวลต้องมีสกิลก่อนหน้าครบ) · reqAny เลือกทางที่ใช้แต้มน้อยสุด
  function reqPlan(b, id) {
    const plan = {}, cur = (q) => (plan[q] != null ? plan[q] : E.lvOf(b, q));
    const need = (q, n, seen) => { if (cur(q) >= n || seen.has(q)) return; seen.add(q); const s = E.sk(q); if (!s) return;
      const R = s.req || [];
      if (cur(q) === 0 && R.length) { if (s.ra) { let best = null, bc = 1e9; for (const opt of R) { const p0 = Object.assign({}, plan); need(opt[0], opt[1], new Set(seen)); const c = cost(); if (c < bc) { bc = c; best = Object.assign({}, plan); } Object.keys(plan).forEach((k) => delete plan[k]); Object.assign(plan, p0); } Object.assign(plan, best || {}); }
        else for (const [q2, n2] of R) need(q2, n2, seen); }
      plan[q] = Math.min(s.max, n); };
    const cost = () => Object.keys(plan).reduce((a, q) => a + Math.max(0, plan[q] - E.lvOf(b, q)), 0);
    need(id, Math.max(1, E.lvOf(b, id) + (E.lvOf(b, id) ? 0 : 1)), new Set());
    return { plan, cost: cost() };
  }
  // (r6) ไอคอนสกิล · สกิลที่เกมไม่มีรูปในคู่มือ (ร่างกายแข็งแกร่ง / สมาธิแน่วแน่) ใช้ไอคอนกลางของสกิลติดตัว/บัฟ แทนตัวอักษร
  const ICO_PAS = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>';
  const skIco = (s, z) => (s && s.ic ? SKI(s, z) : `<i class="lb-rowi lb-noic lb-pasic" style="width:${z}px;height:${z}px" aria-hidden="true">${ICO_PAS}</i>`);

  // ---- การ์ด 3 ช่อง · อาหาร/เครื่องดื่ม · เป้า · บัฟ ----
  function extrasBox(b, r) {
    const D0 = E.data(), tg = r.target, t = b.tgt || {}, mo = t.mode === 'mon' && E.mons().find((m) => m.key === t.key), ex = b.extra || {}, p = b.party || {};
    if (!IMG && !imgLoading && !imgFailed) loadCards();
    const card = (i) => { const c = b.cards[i] && D0.cards.find((x) => x.id === b.cards[i]);
      return `<div class="lb-tw2"><button type="button" class="lb-ct${c ? '' : ' empty'}" data-pk="card" data-ci="${i}" aria-label="การ์ดช่อง P${i + 1}: ${c ? esc(c.n) : 'ว่าง แตะเพื่อใส่การ์ด'}">${c ? cardImg(c.id, 52) : '<i class="lb-plus" aria-hidden="true">+</i>'}<span><small>P${i + 1}</small><b>${c ? esc(c.n) : 'ใส่การ์ด'}</b>${c ? `<small>${esc(c.p)}</small>` : ''}</span></button>${c ? `<button type="button" class="lb-x" data-card="${i}" aria-label="ถอดการ์ด P${i + 1}">✕</button>` : ''}</div>`; };
    // ท่าการ์ดช่อง 7/8 (เปิดตามขั้นอาชีพ: LV.ap.open.act = [0, 1] ของ bl_arts.js:178)
    const tier = (E.job(b.job) || {}).t || 0, actOpen = (((D0.arts || {}).LV || {}).ap || {}).open || {};
    const art = (i) => { const id = (b.arts || [])[i], c = id && D0.cards.find((x) => x.id === id), lock = tier < (((actOpen.act || [])[i]) || 0);
      if (lock) return `<div class="lb-tw2"><span class="lb-ct empty" aria-disabled="true"><i class="lb-plus" aria-hidden="true">🔒</i><span><small>${7 + i}</small><b>ปลดเมื่อเปลี่ยนอาชีพขั้น ${actOpen.act[i]}</b></span></span></div>`;
      return `<div class="lb-tw2"><button type="button" class="lb-ct${c ? '' : ' empty'}" data-pk="art" data-ai2="${i}" aria-label="ท่าการ์ดช่อง ${7 + i}: ${c ? esc(c.a.n) : 'ว่าง แตะเพื่อใส่'}">${c ? cardImg(c.id, 52) : '<i class="lb-plus" aria-hidden="true">+</i>'}<span><small>${7 + i}</small><b>${c ? esc(c.a.n) : 'ใส่ท่าการ์ด'}</b>${c ? `<small>${esc(c.n)} · คูล ${esc(c.a.cd)} วิ</small>` : ''}</span></button>${c ? `<button type="button" class="lb-x" data-art="${i}" aria-label="ถอดท่าการ์ดช่อง ${7 + i}">✕</button>` : ''}</div>`; };
    const cardLvs = [...new Set((b.arts || []).filter(Boolean))].map((id) => D0.cards.find((x) => x.id === id)).filter(Boolean);
    const dish = (dr) => { const id = (b.food || []).find((x) => { const f = (D0.dishes || []).find((y) => y.id === x); return f && !!f.dr === !!dr; }), f = id && D0.dishes.find((y) => y.id === id);
      return `<div class="lb-tw2"><button type="button" class="lb-ct${f ? '' : ' empty'}" data-pk="food" data-dr="${dr ? 1 : 0}" aria-label="${dr ? 'เครื่องดื่ม' : 'อาหาร'}: ${f ? esc(f.n) : 'ไม่กิน แตะเพื่อเลือก'}">${f ? SPR('mats', f.ic, 36, '') : '<i class="lb-plus" aria-hidden="true">+</i>'}<span><small>${dr ? 'เครื่องดื่ม' : 'อาหาร'}</small><b>${f ? esc(f.n) : 'ไม่กิน'}</b>${f ? `<small>${esc(f.tag)}</small>` : ''}</span></button>${f ? `<button type="button" class="lb-x" data-unfood="${esc(f.id)}" aria-label="เลิกกิน ${esc(f.n)}">✕</button>` : ''}</div>`; };
    const num = (k, n, v) => `<label>${n} <input type="number" step="any" data-x="${k}" value="${esc(v ?? '')}" class="mono"></label>`;
    const tog = (k, n) => `<button type="button" class="lb-tog" data-flagb="${k}" aria-pressed="${!!b[k]}">${n}</button>`;
    return `<div class="lb-blk" role="group" aria-label="การ์ด และอาหาร">
      <div class="lb-bh"><h3>การ์ด</h3><span class="cap">ค่าเดียวกันหลายใบนับใบที่แรงสุด ${tagOf('e')}</span></div>
      <div class="lb-cts">${[0, 1, 2].map(card).join('')}</div>
      <div class="lb-bh"><h3>ท่าการ์ด (ปุ่ม 7 / 8)</h3><span class="cap">AUTO กดเมื่อพร้อม ใช้เวลาตัวละคร ${esc(String((D0.arts && D0.arts.artAcd) || 1.2))} วิ ${tagOf('c')}</span></div>
      <div class="lb-cts">${[0, 1].map(art).join('')}</div>
      ${cardLvs.length ? `<div class="lb-f lb-alv">${cardLvs.map((c) => `<label>${esc(c.n)} Lv <input type="number" min="1" max="10" data-alv="${esc(c.id)}" value="${(b.artLv && b.artLv[c.id]) || 1}" class="mono"></label>`).join('')}<span class="cap">เลเวลการ์ด (1–10) มีผลกับท่าการ์ด: พลัง ×${esc(((D0.arts && D0.arts.LV && D0.arts.LV.k) || []).slice(-1)[0] || 1.5)} ที่ Lv 10 + ความสามารถเสริมที่ Lv 3 / 6 / 10</span></div>` : ''}
      <div class="lb-bh"><h3>อาหาร</h3></div>
      <div class="lb-cts">${dish(0)}${dish(1)}</div>
      <div class="lb-f lb-tgnw"><span class="lb-lab">เป้าที่ตี (เลือกที่แถบบน: ${esc(tg.name)})</span><span class="lb-tgn" role="group" aria-label="จำนวนมอน"><button type="button" data-tgn="1" aria-pressed="${tg.n === 1}">ตัวเดียว</button><button type="button" data-tgn="5" aria-pressed="${tg.n === 5}">ฝูง 5</button><button type="button" data-tgboss aria-pressed="${!!tg.boss}" title="บอส: ประหารใต้จันทร์ ×2 ตอนเลือดต่ำ · วิญญาณสุกซ้ำเร็ว 3 วิ">บอส</button></span>${tg.n > 1 ? `<label class="lb-tgr">มอนในระยะสกิลวง <input type="number" min="1" max="${tg.n}" data-tgr value="${esc(t.r || tg.n)}" class="mono"> ตัว</label>` : ''}</div>
      <div class="lb-f"><span class="lb-lab">กลางวัน/กลางคืน (รูนจันทร์)</span><span class="lb-tgn" role="group" aria-label="กลางวันหรือกลางคืน">${[['', 'เฉลี่ยทั้งวัน'], ['day', 'กลางวัน'], ['night', 'กลางคืน']].map(([k, n]) => `<button type="button" data-night="${k}" aria-pressed="${(b.night || '') === k}">${n}</button>`).join('')}</span></div>
      <div class="lb-togs">${r.sim.bless && r.sim.bless.own ? `<span class="lb-tog on" aria-disabled="true">อวยพรปาฏิหาริย์ ×1.15: ร่ายเอง ติดจริง ${Math.round(r.sim.bless.up * 100)}%</span>` : ''}${D0.c3[b.job] ? tog('awake', 'ร่างตื่น (ขั้น 3)' + (r.sim.awake ? ' ติดจริง ' + Math.round(r.sim.awake.up * 100) + '% (' + r.sim.awake.n + ' ครั้ง/นาที)' : '')) : ''}${r.sim.souls ? `<span class="lb-tog on" aria-disabled="true">วิญญาณจริงเฉลี่ย ${Math.round(r.sim.souls.avg * 10) / 10} ดวง · เกี่ยว ${r.sim.souls.reaps} ครั้ง/นาที${r.sim.souls.cres ? ' · เสี้ยวจันทร์ ' + r.sim.souls.cres + ' ครั้ง' : ''}</span>` : ''}</div>
      <details class="lb-pty" data-keep="pty" ${keepOpen.has('pty') ? 'open' : ''}><summary>ยา · ฮีลตัวเอง</summary>
        <p class="cap">บัฟของเราให้ MATK % ตามแพตช์ 4 ธ.ค. ${tagOf('c')} <label><input type="checkbox" data-rule="prMatk" ${b.rules && b.rules.prMatk ? 'checked' : ''}> ใช้กติกาแพตช์ 4 ธ.ค.</label></p>
        <h4>ยา / อื่น ๆ (ใส่ค่าจากคำอธิบายในเกมเอง)</h4>
        <div class="lb-f">${num('matk', 'MATK %', ex.matk)}${num('atk', 'ATK %', ex.atk)}${num('heal', 'ฮีล %', ex.heal)}${num('int', 'INT', ex.int)}${num('dex', 'DEX', ex.dex)}${num('vit', 'VIT', ex.vit)}${num('str', 'STR', ex.str)}${num('acd', 'ดีเลย์หลังร่าย −%', ex.acd)}${num('cdr', 'คูลดาวน์ −%', ex.cdr)}</div>
        <h4>ฮีลตัวเอง</h4>
        <div class="lb-f"><label>เราเสียเลือด/วิ <input type="number" min="0" data-pt="dmgIn" value="${esc(p.dmgIn ?? '')}" placeholder="${r.sim.inc}" class="mono"></label>
        <label>ฮีลเมื่อเลือดต่ำกว่า % <input type="number" min="10" max="100" data-pt="thr" value="${esc(p.thr || 90)}" class="mono"></label>
        <label>โหมด AUTO <select data-pt="mode"><option value="">อัตโนมัติ</option><option value="heal" ${p.mode === 'heal' ? 'selected' : ''}>ฮีลก่อน ไม่ตี</option><option value="dmg" ${p.mode === 'dmg' ? 'selected' : ''}>ตีมอน</option></select></label></div>
        <p class="cap">ผลอาหารจากตารางเกม ${tagOf('c')} · เราเสียเลือด/วิ ว่างไว้ = ประมาณจากพลังโจมตีของมอนที่เลือก (หุ่นทดสอบไม่ตีกลับ = 0) ${tagOf('e')}</p>
      </details>
    </div>`;
  }

  // ---- ผลลัพธ์: สรุป · ที่มาของตัวเลข · ตัวเลขในเกม · กราฟ · สถานะ · เทียบ A/B (วาดเฉพาะแท็บที่เปิด) ----
  const RTABS = [['sum', 'สรุป'], ['src', 'ที่มาของตัวเลข'], ['exp', 'ตัวเลขในเกม'], ['gr', 'กราฟ'], ['st', 'สถานะ'], ['ab', 'เทียบ A/B']];
  function resPane(b, r, ro, sv, svo) {
    let h = '';
    try {
      if (rtab === 'src') h = srcTable(r);
      else if (rtab === 'exp') h = expectBox(b, r);
      else if (rtab === 'gr') h = graph(r);
      else if (rtab === 'st') h = statusBox(b, r);
      else if (rtab === 'ab') h = ro ? abTable(slots.A === b ? r : ro, slots.B === b ? r : ro) : '<p class="cap">ยังไม่มีช่อง B</p>';
      else h = sumPane(b, r, ro, sv, svo);
    } catch (e) { h = '<p class="cap">คำนวณส่วนนี้ไม่สำเร็จ: ' + esc(e.message) + '</p>'; }
    return `<div class="lb-rtabs" role="tablist" aria-label="ผลลัพธ์">${RTABS.map(([k, n]) => `<button type="button" role="tab" data-rt="${k}" aria-selected="${rtab === k}">${n}</button>`).join('')}</div>
      <div class="lb-rp" role="tabpanel" aria-label="${esc((RTABS.find((x) => x[0] === rtab) || RTABS[0])[1])}">${h}</div>`;
  }
  function sumPane(b, r, ro, sv, svo) {
    const d = r.derived, mag = d.job.main === 'int' || d.wm;
    const tg = (k) => (srvOk(b, d, k) ? tagS() : tagOf('v'));
    return `${ro && (Math.abs(r.dps - ro.dps) > 1e-6 || Math.abs(r.hps - ro.hps) > 1e-6 || Math.abs(r.hpsCap - ro.hpsCap) > 1e-6) ? `<p class="cap lb-vs">เทียบอีกช่อง: ดาเมจ/วิ ${dl(r.dps, ro.dps)}${r.hpsCap > 0 || ro.hpsCap > 0 ? ' · ฮีล ' + (r.sim.inc > 0 ? dl(r.hps, ro.hps) : dl(r.hpsCap, ro.hpsCap)) : ''}${sv && svo ? ' · ยืนได้ ' + dlS(sv.secs, svo.secs).replace(' เทียบอีกช่อง', '').replace('= อีกช่อง', 'เท่ากัน') : ''}</p>` : ''}
      <h3 class="lb-h">ค่าของตัวละคร</h3>
      <dl class="lb-kv">
        <div><dt>HP ${tg('maxHp')}</dt><dd class="mono">${fmt(d.maxHp)}</dd></div>
        <div><dt>${mag ? 'MATK ' + tg('matk') : 'ATK ' + tagOf('v')}</dt><dd class="mono">${mag ? d.matk[0] + '–' + d.matk[1] : (d.batk + ' + ' + d.watk[0] + '–' + d.watk[1])}</dd></div>
        <div><dt>พลังฮีล</dt><dd class="mono">×${d.healK.toFixed(2)}</dd></div>
        ${r.hpsCap ? `<div><dt>ฮีลเต็มกำลัง/วิ</dt><dd class="mono">${fmt(r.hpsCap)}</dd></div>` : ''}
        ${r.sp ? `<div><dt>SP ${fmt(r.sp.max)} · ใช้ ${fmt(r.sp.use)}/วิ ฟื้น ${fmt(r.sp.regen)}/วิ</dt><dd class="mono">${r.sp.empty != null ? 'หมดที่ ' + Math.max(1, Math.round(r.sp.empty)) + ' วิ' : r.sp.tEmpty ? (r.sp.tEmpty >= 600 ? 'ไม่หมดใน 10 นาที' : 'พอราว ' + Math.round(r.sp.tEmpty) + ' วิ') : 'ไม่หมด'}</dd></div>` : ''}
        ${r.sp && r.sp.sus ? `<div><dt>หลัง SP หมด (ยืนระยะ)</dt><dd class="mono">${fmt(r.sp.sus.dps)}${r.sp.sus.hps > 0.05 ? ' · ฮีล ' + fmt(r.sp.sus.hps) : ''}/วิ</dd></div>` : ''}
        <div><dt>FLEE · หลบเด็ดขาด</dt><dd class="mono">${fmt(d.flee)} · ${fmt(d.pdodge)}%</dd></div>
        <div><dt>DEF · MDEF</dt><dd class="mono">${fmt(d.def)}% · ${fmt(d.mdef)}%</dd></div>
        <div><dt>ฟื้น HP/วิ (ตอนสู้ครึ่งเดียว)</dt><dd class="mono">${fmt(d.hpRegen)}</dd></div>
        ${sv ? `<div><dt>ยืนรับมอน ${sv.n} ตัว Lv ${esc(b.lv)} ${tagOf('e')}</dt><dd class="mono">${secTxt(sv.secs)}</dd></div>` : ''}
        ${r.faith ? `<div><dt>ดาวพิพากษา</dt><dd class="mono">${r.faith.perMin} ครั้ง/นาที</dd></div>` : ''}
      </dl>
      ${sv ? svDetail(sv) : ''}
      <div class="lb-conf"><small>ความมั่นใจของตัวเลข: ดาเมจ</small>${confBadge(r.conf.dps)}<small>ฮีล</small>${confBadge(r.conf.hps)}</div>
      ${b.live ? liveCmp(b, d) : ''}
      ${r.warnings.length ? `<ul class="lb-warn">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
  }
  const dl = (a, c) => { if (!(c > 0) && !(a > 0)) return '–'; const x = c > 0 ? a / c - 1 : 1; return Math.abs(x) < 0.0005 ? '<small class="lb-d">เท่ากัน</small>' : `<small class="lb-d ${x > 0 ? 'up' : 'dn'}">${pct(x)}</small>`; };
  // เทียบกับค่าจริงจากเซิร์ฟเวอร์ (ทีละช่อง ✓ / ต่าง) + ค่าในหน้าสเตตัสของเกม (ซีซัน 1)
  function liveCmp(b, d) {
    const L = b.live, rows = srvRows(b, d), s1 = d.s1 || {};
    const okN = rows.filter((x) => x.ok).length;
    const pg = [['MATK', L.matk, s1.matk], ['HP', L.maxHp, s1.maxHp], ['พลังฮีล', L.healK, d.healK], ['INT รวม', L.int, d.S.int]].filter((x) => x[1] != null && x[2] != null);
    return `<details class="gd lb-live" data-keep="live" ${keepOpen.has('live') || (rows.length && !keepOpen.has('live-c')) ? 'open' : ''}><summary><b>เทียบกับค่าจริงจากเซิร์ฟเวอร์</b><span>${rows.length ? `ตรง ${okN} จาก ${rows.length} ช่อง` : 'รหัสนี้ไม่มีค่าจากเซิร์ฟเวอร์'}</span></summary>
      ${rows.length ? `<div class="lb-tw"><table class="gtab lb-srv"><thead><tr><th></th><th>เซิร์ฟเวอร์</th><th>แล็บ</th><th></th></tr></thead><tbody>
        ${rows.map((x) => `<tr class="${x.ok ? 'ok' : 'df'}"><td>${esc(x.n)}</td><td class="mono">${nTxt(x.s)}</td><td class="mono">${nTxt(x.l)}</td><td class="mono">${x.ok ? '<span class="lb-ok" aria-label="ตรง">✓</span>' : '<span class="dn">ต่าง ' + esc(x.diff) + '</span>'}</td></tr>`).join('')}</tbody></table></div>
        ${L.bf ? `<p class="cap lb-bfn">ตั้งบัฟของเราเองตามที่ติดตัวตอนดึง (ปรับได้ที่แผ่นสกิล) · บัฟที่เพื่อนให้ไม่นับ (แล็บคิดแค่ตัวเรา) ถ้าตอนดึงมีบัฟเพื่อนติดอยู่ ค่าเซิร์ฟเวอร์จะสูงกว่าแล็บ${L.bf.bless > 1 ? ' · ตอนนั้นมีพร ×' + L.bf.bless + ' ติดอยู่ แล็บนับพรเฉพาะที่เราร่ายเอง' : ''}</p>` : ''}
        <p class="cap">ค่าเซิร์ฟเวอร์อ่านตอนกดบุ๊กมาร์ก ถ้าตอนนั้นบัฟบางตัวหมดหรือยังไม่ติด ตัวเลขจะต่างได้ ลองปิดบัฟนั้นในแผ่นสกิล (แตะไอคอนสกิลบัฟ) · ช่องที่ตรงขึ้นป้าย ${tagS()}</p>`
      : '<p class="cap">รหัสที่ทำก่อน 5 ธ.ค. หรือเล่นออฟไลน์ ไม่มีค่าที่เซิร์ฟเวอร์ใช้ตีจริงติดมา กด "ดึงจากเกม" แล้วกดบุ๊กมาร์กใหม่ตอนออนไลน์</p>'}
      ${pg.length ? `<p class="lb-sbl">หน้าสเตตัสในเกม <small>ค่าซีซัน 1 ที่หน้าเกมแสดง ไม่ใช่ค่าที่เซิร์ฟเวอร์ตี</small></p><div class="lb-tw"><table class="gtab"><thead><tr><th></th><th>ในเกม</th><th>แล็บ</th></tr></thead><tbody>
        ${pg.map(([n, g, m]) => `<tr><td>${n}</td><td class="mono">${nTxt(g)}</td><td class="mono">${nTxt(m)}</td></tr>`).join('')}</tbody></table></div>` : ''}</details>`;
  }

  function srcTable(r) {
    const rows = r.rows.filter((x) => x.dps > 0.05 || x.hps > 0.05 || /^(ap|art):/.test(x.id) || (x.id === 'shield' && x.casts > 0)); // (รอบ P1: การ์ดลุ้นที่ไม่มีดาเมจตรง ๆ ก็แสดง พร้อมจำนวนครั้ง/เหตุผล)
    if (!rows.length) return '<p class="cap">ยังไม่มีสกิลที่ทำดาเมจหรือฮีล ลองอัปสกิลหรือเปิดสกิลใน AUTO</p>';
    const one = (x) => `<details class="lb-row"><summary><span class="lb-n">${esc(x.n)}${x.lv ? ' <small>Lv ' + x.lv + '</small>' : ''}</span>
      <span class="lb-v mono">${x.dps > 0.05 ? fmt(x.dps) + ' <small>(' + Math.round(x.pd * 100) + '%)</small>' : '–'}</span>
      <span class="lb-v mono">${x.hps > 0.05 ? fmt(x.hps) + ' <small>(' + Math.round(x.ph * 100) + '%)</small>' : '–'}</span>
      <span class="lb-bar"><i style="width:${Math.round(Math.max(x.pd, x.ph) * 100)}%"></i></span></summary>
      <div class="lb-chain">${x.casts ? `<p class="cap">ใช้ ${x.casts} ครั้งใน 60 วิ ${tagOf(x.conf)}${x.runes && x.runes.length ? ' · รูน: ' + esc(x.runes.join(', ')) : ''}</p>` : `<p class="cap">${tagOf(x.conf)}</p>`}
      ${x.steps && x.steps.length && x.dps > 0 ? `<ol>${x.steps.map(([l, v]) => `<li><span>${esc(l)}</span><b class="mono">${v === '' ? '' : fmt(+v)}</b></li>`).join('')}</ol>` : ''}
      ${x.hsteps ? `<ol class="h">${x.hsteps.map(([l, v]) => `<li><span>${esc(l)}</span><b class="mono">${v === '' ? '' : fmt(+v)}</b></li>`).join('')}</ol>` : ''}
      ${x.notes && x.notes.length ? `<ul>${x.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div></details>`;
    return `<div class="lb-src"><div class="lb-head"><span></span><span>ดาเมจ/วิ</span><span>ฮีล/วิ</span><span></span></div>${rows.slice(0, 6).map(one).join('')}</div>
      ${rows.length > 6 ? `<details class="gd" data-keep="srcall" ${keepOpen.has('srcall') ? 'open' : ''}><summary><b>ดูทั้งหมด</b><span>อีก ${rows.length - 6} อย่าง</span></summary><div class="lb-src">${rows.slice(6).map(one).join('')}</div></details>` : ''}
      <p class="cap">แตะแต่ละแถวเพื่อดูว่าตัวเลขมาจากไหน · ฮีล/วิ = เลือดที่เราได้คืนจริงตอนโดนตี (ส่วนที่ล้นหลอดไม่นับ · หุ่นทดสอบไม่ตีกลับ = 0) · ฮีลเต็มกำลัง = ถ้าเราเลือดพร่องตลอด ฮีลออกได้เท่าไร · AUTO เลือกสกิลตามลำดับในแถบสกิล (กติกาจริงของ AUTO ยังไม่รู้ ใช้แบบง่าย)</p>`;
  }

  // ---- เครื่องมือ (ปิดไว้ก่อน): บิวด์แนะนำ · จัดชุดจากไอเทมที่มี · ลองทุกธาตุ · สูตร · บันทึกบิลด์ ----
  function elBox(b, r) {
    const D0 = E.data();
    return `<div class="lb-f"><label>ธาตุที่เคลือบ <select data-coat><option value="">ไม่เคลือบ (${esc(D0.elTh[r.derived.atkEl] || r.derived.atkEl)})</option>${D0.el.map((el) => `<option value="${el}" ${b.coat === el ? 'selected' : ''}>${esc(D0.elTh[el] || el)}</option>`).join('')}</select></label>
      <button type="button" class="lb-btn" data-act="elrank">เรียงทุกธาตุกับเป้านี้</button></div><div id="lb-elr"></div>
      <p class="cap">น้ำมันเคลือบธาตุเปลี่ยนธาตุของทุกการโจมตีขณะมีผล (ถ้าสกิลบัฟเคลือบธาตุเปิดอยู่ด้วย ตัวไหนชนะกันเป็นของเซิร์ฟเวอร์ ${tagOf('e')}) · ดรอปและแมพดูได้ที่แท็บ <a href="#maps">ฟาร์มที่ไหน</a> และ <a href="#where">หาของ</a></p>`;
  }
  // ---- เครื่องมือ: แผ่นด้านขวา (มือถือ: แผ่นล่างเต็มจอ) · ปิดด้วย ✕ Esc หรือแตะพื้นหลัง ----
  function toolSheet(b, r) {
    if (!tool) return '';
    const T = TOOLS.find((x) => x[0] === tool); if (!T) { tool = null; return ''; }
    const f = { ai: () => aiBox(b), own: () => ownBox(b), el: () => elBox(b, r), fm: () => paneFm(r), save: () => saveBox() }[tool];
    return `<div class="lb-shbg" data-act="toolx" aria-hidden="true"></div>
      <div class="lb-sheet" role="dialog" aria-modal="true" aria-labelledby="lb-sheet-h" data-tsheet="${tool}">
        <div class="lb-sheeth"><span><b id="lb-sheet-h">${T[1]}</b><small>${T[2]}</small></span><button type="button" class="lb-x" data-act="toolx" aria-label="ปิด${T[1]} (Esc)">✕</button></div>
        <div class="lb-sheetb" ${tool === 'ai' ? 'id="lb-ai"' : ''}>${f()}</div></div>`;
  }
  function openTool(k) { tool = k; tmOpen = false; menuOpen = false; draw(); const s = box.querySelector('.lb-sheet [data-act="toolx"]'); if (s) s.focus(); }
  function closeTool() { if (!tool) return; tool = null; draw(); const t = [...box.querySelectorAll('[data-act="tmenu"], [data-act="menu"]')].find((x) => x.offsetParent); if (t) t.focus(); }
  function closeTm(focus) { tmOpen = false; const t = box && box.querySelector('.lb-tm'); if (!t) return; t.classList.remove('open'); const bt = t.querySelector('[data-act="tmenu"]'); if (bt) { bt.setAttribute('aria-expanded', 'false'); if (focus) bt.focus(); } }

  // ---- คอลัมน์กลาง "แก้บิลด์": แท็บ ของ | สกิล | รูน | การ์ด·อาหาร·เป้า เห็นทีละส่วน (ทุกส่วนวาดไว้ ค้นหาเจอได้หมด) ----
  function midCol(b, r) {
    const P = { eq: () => slotPanel(b, r) + eqList(b), sk: () => skillBar(b, r), rn: () => runeBox(b), s2: () => s2Box(b, r), cf: () => extrasBox(b, r) };
    return `<div class="lb-mtabs" role="tablist" aria-label="แก้บิลด์">${MTABS.map(([k, n]) => `<button type="button" role="tab" id="lb-mt-${k}" data-mt="${k}" aria-selected="${mtab === k}" aria-controls="lb-mp-${k}" tabindex="${mtab === k ? 0 : -1}">${n}</button>`).join('')}</div>
      ${MTABS.map(([k]) => `<div class="lb-mp" id="lb-mp-${k}" data-mp="${k}" role="tabpanel" aria-labelledby="lb-mt-${k}" ${mtab === k ? '' : 'hidden'}>${P[k]()}</div>`).join('')}`;
  }
  // (รายการของที่ใส่ทั้ง 10 ช่อง: แตะเพื่อเปิดแผงตีบวก/ออฟด้านบน)
  function eqList(b) {
    const D0 = E.data();
    return `<div class="lb-blk" role="group" aria-label="ไอเทมที่ใส่"><div class="lb-bh"><h3>ไอเทมที่ใส่</h3><span class="cap">แตะชิ้นไหนเพื่อแก้ตีบวกและออฟ</span></div>
      <div class="lb-eql">${EQR.concat(EQL).map((sl) => { const id = b.eq[sl], it = id && D0.items[id], ref = sl === 'weapon' ? (b.ref && b.ref.weapon) || 0 : 0, nr = (b.rows || []).filter((x) => x.s === sl).length;
        if (sl === 'shield' && E.twoH(b)) return `<span class="lb-eqrow empty lb-no2h" role="note"><i class="lb-plus" aria-hidden="true">✕</i><span><small>${SLS[sl]}</small><b>ใส่ไม่ได้ (อาวุธสองมือ)</b></span></span>`;
        return `<button type="button" class="lb-eqrow${it ? '' : ' empty'}${selSl === sl ? ' sel' : ''}" data-pk="slot" data-sl="${sl}" aria-label="${SLN[sl]}: ${it ? esc(it.n) + (ref ? ' +' + ref : '') + (nr ? ' ออฟ ' + nr + ' แถว' : '') : 'ว่าง แตะเพื่อใส่ไอเทม'}">${it ? IIC(it, 32) : '<i class="lb-plus" aria-hidden="true">+</i>'}<span><small>${SLS[sl]}</small><b>${it ? esc(it.n) + (ref ? ' +' + ref : '') : 'ใส่ไอเทม'}</b></span>${nr ? `<i class="lb-eqo mono" aria-hidden="true">ออฟ ${nr}</i>` : ''}</button>`; }).join('')}</div></div>`;
  }
  // (รูนรวมทุกสกิลโจมตีที่เรียนแล้ว: แตะแถวเพื่อเปิดแผ่นสกิลที่ใส่/เปลี่ยนรูน)
  function runeBox(b) {
    const D0 = E.data(), ids = E.job(b.job).sk.filter((id) => { const s = E.sk(id); return s && (s.k === 'active' || s.k === 'buff' || (b.runes && b.runes[id])) && E.lvOf(b, id) > 0 && !['q', 'e'].includes(id); });
    const RT = ['I', 'II', 'III'];
    // r6: ช่องปลดตามเลเวลสกิล (ช่อง 1 ครึ่งหนึ่งของเลเวลสูงสุด ช่อง 2 เลเวลสูงสุด) · ช่องล็อกบอก "🔒 ปลดที่ Lv N" · รูนที่ไม่ทำงานจาง + เหตุผล
    // (6 ธ.ค.) แถวตีปกติ (bl_basic): 3 ช่อง ปลดตามเลเวลตัวละคร Lv 40/70/90 · ใส่ได้เฉพาะรูนตีปกติ/รูนลุ้น (E.basicFits) · ผู้ทำ: Claude · 6 ธ.ค. 2026
    const BID = E.BASIC_ID, brn = (b.runes && b.runes[BID]) || [], bst = E.runeSlots(b, BID), clv = b.lv || 1;
    const bcell = (k) => { const need = E.basicLv(k), x = brn[k], lock = clv < need;
      if (!x) return lock ? `<i class="lb-rnx empty locked" role="note" aria-label="ช่องตีปกติ ${k + 1} ล็อก ปลดที่ตัวละคร Lv ${need}">🔒 ปลดที่ Lv ${need}</i>`
        : `<button type="button" class="lb-rnx empty" data-brn="${k}" aria-label="ใส่รูนตีปกติช่อง ${k + 1}">+ ใส่รูน</button>`;
      const R0 = D0.runes.find((y) => y.n === x[0]), T0 = R0 && R0.tiers[Math.min(R0.tiers.length - 1, x[1])], y = bst.find((z) => z[0] === k);
      const why = !y || !y[4] ? '' : y[4] === 'lock' ? `ไม่ทำงาน: ช่องนี้ปลดที่ตัวละคร Lv ${need} (ตอนนี้ Lv ${clv})` : 'ไม่ทำงาน: รูนชนิดนี้ใส่ตีปกติไม่ได้';
      return `<span class="lb-rnw${why ? ' dead' : ''}"><button type="button" class="lb-rnx${why ? ' dead' : ''}" data-brn="${k}" ${why ? `title="${esc(why)}"` : ''} aria-label="เปลี่ยนรูนตีปกติช่อง ${k + 1}: ${esc(x[0])} ${RT[x[1]] || ''}${why ? ' · ' + esc(why) : ''}">${SPR('runes', T0 ? T0.i : null, 22, '')}<span>${esc(x[0].replace(/^รูน/, ''))} ${RT[x[1]] || ''}${why ? `<small class="lb-rwhy">${why}</small>` : ''}</span></button><button type="button" class="lb-x" data-brndel="${k}" aria-label="ถอดรูน ${esc(x[0])} ออกจากตีปกติ">✕</button></span>`; };
    const basicRow = `<div class="lb-rnr lb-rnb" role="group" aria-label="รูนตีปกติ 3 ช่อง"><span class="lb-rnn"><b>ตีปกติ</b><small class="mono">ตัวละคร Lv ${clv}</small></span><span class="lb-rnc lb-rnc3">${[0, 1, 2].map(bcell).join('')}</span></div>`;
    return `<div class="lb-blk" role="group" aria-label="รูน"><div class="lb-bh"><h3>รูน</h3><span class="cap">ตีปกติ 3 ช่อง ปลดที่ตัวละคร Lv 40/70/90 · สกิลที่เรียนแล้ว สกิลละ 2 ช่อง ปลดตามเลเวลสกิล · แตะเพื่อแก้</span></div>
      <div class="lb-rnl">${basicRow}</div>
      ${ids.length ? `<div class="lb-rnl">${ids.map((id) => { const s = E.sk(id), rn = (b.runes && b.runes[id]) || [], lv = E.lvOf(b, id), rst = E.runeSlots(b, id);
        const cell = (k) => { const need = E.slotLv(id, k); if (need > s.max) return '<i class="lb-rnx none" aria-hidden="true"></i>'; const x = rn[k];
          if (!x) return lv < need ? `<i class="lb-rnx empty locked" data-rlock="${k}">🔒 ปลดที่ Lv ${need}</i>` : '<i class="lb-rnx empty">ว่าง</i>';
          const R0 = D0.runes.find((y) => y.n === x[0]), T0 = R0 && R0.tiers[Math.min(R0.tiers.length - 1, x[1])], why = runeWhy(rst.find((y) => y[0] === k), need, lv);
          return `<i class="lb-rnx${why ? ' dead' : ''}" ${why ? `title="${esc(why)}"` : ''}>${SPR('runes', T0 ? T0.i : null, 22, '')}<span>${esc(x[0])} ${RT[x[1]] || ''}${why ? `<small class="lb-rwhy">${why}</small>` : ''}</span></i>`; };
        const al = [0, 1].map((k) => { const need = E.slotLv(id, k), x = rn[k]; return need > s.max ? '' : 'ช่อง ' + (k + 1) + ' ' + (x ? esc(x[0]) + ' ' + (RT[x[1]] || '') + (runeWhy(rst.find((y) => y[0] === k), need, lv) ? ' (ไม่ทำงาน)' : '') : lv < need ? 'ล็อก ปลดที่ Lv ' + need : 'ว่าง'); }).filter(Boolean).join(', ');
        return `<button type="button" class="lb-rnr" data-skt="${id}" aria-label="รูนของ ${esc(s.n)} Lv ${lv}: ${al} (แตะเพื่อแก้)">${skIco(s, 36)}<span class="lb-rnn"><b>${esc(s.n)}</b><small class="mono">Lv ${lv}/${s.max}</small></span>
          <span class="lb-rnc">${cell(0)}${cell(1)}</span></button>`; }).join('')}</div>` : '<p class="cap">ยังไม่มีสกิลที่เรียนแล้ว เรียนสกิลที่แท็บสกิลก่อน</p>'}</div>`;
  }
  // (คอมพิวเตอร์และแท็บเล็ต: ห้องแล็บสูงเท่าที่เหลือในจอ หน้าไม่ต้องเลื่อน · จอเตี้ยมากให้สูงอย่างน้อย FITMIN แล้วเลื่อนหน้าได้)
  function fit() {
    const w = box && box.querySelector('.lb2'); if (!w) return;
    if (isPhone() || !box.offsetParent) { w.style.height = ''; w.style.marginBottom = ''; return; }
    const top = w.getBoundingClientRect().top + window.scrollY;
    let tail = 0; for (let e = w.parentElement; e && e !== document.documentElement; e = e.parentElement) { const c = getComputedStyle(e); tail += (parseFloat(c.paddingBottom) || 0) + (parseFloat(c.borderBottomWidth) || 0) + (parseFloat(c.marginBottom) || 0); }
    // r5: คอลัมน์ต้องสูงอย่างน้อย ~520px ถ้าจอเตี้ยกว่านั้นให้ทั้งหน้าเลื่อนแทน
    const tb = w.querySelector('.lb-stk'), mn = Math.max(FITMIN, (tb ? tb.offsetHeight + 10 : 60) + 520);
    let h = Math.max(mn, Math.floor(window.innerHeight - top - 8));
    w.style.height = h + 'px'; w.style.marginBottom = -tail + 'px';
    const over = document.documentElement.scrollHeight - window.innerHeight;
    if (over > 0 && h > mn) { h = Math.max(mn, h - over); w.style.height = h + 'px'; }
  }
  function abTable(a, c) {
    const da = a.derived, dc = c.derived;
    const row = (n, x, y, f) => { const dx = x > 0 ? y / x - 1 : 0; return `<tr><td>${n}</td><td class="mono">${f(x)}</td><td class="mono">${f(y)}</td><td class="mono ${dx > 0.0005 ? 'up' : dx < -0.0005 ? 'dn' : ''}">${Math.abs(dx) < 0.0005 ? '=' : pct(dx)}</td></tr>`; };
    return `<table class="gtab lb-abt"><thead><tr><th></th><th>A</th><th>B</th><th>B เทียบ A</th></tr></thead><tbody>
      ${row('ดาเมจ/วิ', a.dps, c.dps, fmt)}${row('ฮีล/วิ', a.hps, c.hps, fmt)}${row('ฮีลเต็มกำลัง/วิ', a.hpsCap, c.hpsCap, fmt)}${row('HP', da.maxHp, dc.maxHp, fmt)}${row('MATK เฉลี่ย', da.matkAvg, dc.matkAvg, fmt)}${row('ATK ตัว', da.batk, dc.batk, fmt)}${row('พลังฮีล', da.healK, dc.healK, (x) => x.toFixed(2))}</tbody></table>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="copyab">คัดลอกช่องนี้ไปอีกช่อง</button><span class="cap">สลับช่อง A/B ได้ที่แถบบน</span></div>`;
  }
  function saveBox() {
    const st = store.get(), pre = st.pre || [];
    return `<div class="lb-f">${[0, 1, 2, 3, 4].map((i) => `<span class="lb-pre"><button type="button" class="lb-btn" data-load="${i}" ${pre[i] ? '' : 'disabled'}>${pre[i] ? esc(pre[i].name) : 'ช่อง ' + (i + 1) + ' ว่าง'}</button><button type="button" data-save="${i}" aria-label="บันทึกลงช่อง ${i + 1}">บันทึก</button></span>`).join('')}</div>
      <p class="cap">บิลด์ที่บันทึกเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ไม่มีการส่งไปที่ไหน · ปุ่ม "แชร์" ที่แถบบนคัดลอกลิงก์ที่มีบิลด์อยู่ในตัว</p>`;
  }

  // ---- แผ่นสกิล: ไอคอนใหญ่ · เลเวล (ตามแต้มและสกิลที่ต้องมีก่อน) · AUTO + ลำดับ · รูน 2 ช่อง · คำอธิบายและตัวเลข ----
  let SKSback = null;
  function openSks(id) {
    let dlg = document.getElementById('lb-sks');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'lb-sks'; dlg.className = 'lb-pk lb-sks'; dlg.setAttribute('aria-labelledby', 'lb-sks-h'); document.body.appendChild(dlg);
      dlg.addEventListener('close', () => { const id0 = SKS; SKS = null; const t = box && box.querySelector(`[data-skt="${id0}"]`); if (t) t.focus(); });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); }
    SKS = id; renderSks();
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    const f = dlg.querySelector('[data-sks="up"]:not([disabled])') || dlg.querySelector('[data-sksx]'); if (f) f.focus();
  }
  // (r6) ทำไมรูนช่องนี้ไม่ทำงาน ('' = ทำงาน)
  const runeWhy = (x, need, lv) => (!x || !x[4] ? '' : x[4] === 'lock' ? `ไม่ทำงาน: ช่องนี้ปลดที่สกิล Lv ${need} (ตอนนี้ Lv ${lv})` : 'ไม่ทำงาน: รูนชนิดนี้ใส่สกิลนี้ไม่ได้');
  const atL = (v, lv) => (Array.isArray(v) ? v[Math.max(0, Math.min(v.length - 1, Math.max(1, lv) - 1))] : v);
  function renderSks() {
    const dlg = document.getElementById('lb-sks'); if (!dlg || !SKS) return;
    const b = B(), id = SKS, s = E.sk(id); if (!s || !E.job(b.job).sk.includes(id)) { if (dlg.open) dlg.close(); return; }
    const fsel = dlg.contains(document.activeElement) ? focusSel(document.activeElement) : null;
    const lv = E.lvOf(b, id), sp = E.skillPts(b), list = E.autoList(b), oi = list.indexOf(id), act = s.k === 'active' || s.k === 'buff', D0 = E.data();
    const reqMiss = E.reqMet(b, id) ? [] : (s.req || []).filter(([q, n]) => E.lvOf(b, q) < n), minLv = s.free ? 1 : 0;
    const rp = reqMiss.length ? reqPlan(b, id) : null;
    const dep = E.job(b.job).sk.filter((x) => E.sk(x) && (E.sk(x).req || []).some(([q, n]) => q === id && E.lvOf(b, x) > 0 && lv - 1 < n));
    const fnWhy = lv ? '' : E.reqFnWhy(b, id), canUp = lv < s.max && sp.left > 0 && !reqMiss.length && !fnWhy, canDn = lv > minLv && !dep.length;
    const why = [reqMiss.length || fnWhy ? reqLine(b, id) + ' ก่อน' : '', lv < s.max && sp.left <= 0 && !reqMiss.length ? 'แต้มสกิลหมดแล้ว (เพิ่ม Job Lv หรือลดสกิลอื่น)' : '', dep.length && lv > minLv ? 'ลดไม่ได้: ' + dep.map((x) => E.sk(x).n).join(', ') + ' ต้องใช้สกิลนี้' : ''].filter(Boolean);
    const r = lastR, row = r && r.rows.find((x) => x.id === id); let cm = null; try { cm = r && lv ? E.castModel(b, r.derived, r.target, id) : null; } catch (e) { cm = null; }
    const nums = [['ดาเมจต่อครั้ง', cm && cm.dmg > 0 ? fmt(cm.dmg) : null], ['ฮีลต่อครั้ง', cm && cm.heal ? (cm.heal.hp ? 'HP ' + Math.round(cm.heal.hp * 100) + '% + ' : '') + fmt(cm.heal.mkv * cm.heal.k) : null],
      ['เวลาร่าย', atL(s.ct, lv) ? atL(s.ct, lv) + ' วิ' : null], ['คูลดาวน์', atL(s.cd, lv) ? atL(s.cd, lv) + ' วิ' : null], ['ใช้ SP', atL(s.sp, lv) || null],
      ['ใช้ใน 60 วิ', row && row.casts ? row.casts + ' ครั้ง' : null], ['ดาเมจ/วิ', row && row.dps > 0.05 ? fmt(row.dps) : null], ['ฮีล/วิ', row && row.hps > 0.05 ? fmt(row.hps) : null]].filter((x) => x[1] != null);
    const rn = (b.runes && b.runes[id]) || [];
    // r6: ช่องรูนปลดตามเลเวลสกิล (เกม slotLv) · ช่องที่ล็อกใส่ไม่ได้ · รูนที่อยู่ในช่องล็อก/ใส่ไม่ได้ ไม่มีผล (จาง + บอกเหตุผล)
    const rst = E.runeSlots(b, id);
    const runeSlot = (k) => { const need = E.slotLv(id, k); if (need > s.max) return ''; const x = rn[k], lock = lv < need;
      if (!x) return lock ? `<span class="lb-rs empty locked" data-rlock="${k}" role="note" aria-label="ช่องรูน ${k + 1} ล็อก ปลดที่สกิล Lv ${need}"><i class="lb-plus" aria-hidden="true">🔒</i><span>ปลดที่ Lv ${need}<small>ตอนนี้ Lv ${lv}</small></span></span>`
        : `<button type="button" class="lb-rs empty" data-sksr="${k}" aria-label="ใส่รูนช่อง ${k + 1}"><i class="lb-plus" aria-hidden="true">+</i><span>ใส่รูน</span></button>`;
      const R0 = D0.runes.find((y) => y.n === x[0]), T0 = R0 && R0.tiers[Math.min(R0.tiers.length - 1, x[1])], why = runeWhy(rst.find((y) => y[0] === k), need, lv);
      return `<span class="lb-rsw${why ? ' dead' : ''}"><button type="button" class="lb-rs" data-sksr="${k}" ${lock ? 'disabled' : ''} aria-label="${lock ? '' : 'เปลี่ยน'}รูนช่อง ${k + 1}: ${esc(x[0])} ขั้น ${['I', 'II', 'III'][x[1]] || ''}${why ? ' · ' + why : ''}">${SPR('runes', T0 ? T0.i : null, 36, '')}<span><b>${esc(x[0])} ${['I', 'II', 'III'][x[1]] || ''}</b>${why ? `<small class="lb-rwhy">${why}</small>` : T0 && T0.e ? `<small>${esc(T0.e)}</small>` : ''}</span></button><button type="button" class="lb-x" data-sksdel="${k}" aria-label="ถอดรูน ${esc(x[0])}">✕</button></span>`; };
    dlg.innerHTML = `<div class="lb-pkin"><header><h3 id="lb-sks-h" class="lb-sksh">${skIco(s, 56)}<span>${esc(s.n)}<small>${s.k === 'passive' ? 'ติดตัว' : s.k === 'buff' ? 'บัฟ' : 'กดใช้'}</small></span></h3><button type="button" class="lb-x" data-sksx aria-label="ปิด">✕</button></header>
      <div class="lb-sksb">
        <div class="lb-f"><span class="lb-lab">เลเวล</span><span class="lb-stp big"><button type="button" data-sks="dn" ${canDn ? '' : 'disabled'} aria-label="ลดเลเวล ${esc(s.n)}">−</button><b class="mono">${lv}<small>/${s.max}</small></b><button type="button" data-sks="up" ${canUp ? '' : 'disabled'} aria-label="เพิ่มเลเวล ${esc(s.n)}">+</button></span><span class="cap">แต้มสกิลเหลือ ${sp.left}</span></div>
        ${why.length ? `<p class="cap lb-why">${why.map(esc).join(' · ')}</p>` : ''}
        ${(s.req || []).length || s.rf ? `<div class="lb-req"><p class="lb-sbl">ต้องเรียนก่อน${s.ra ? ' <small>(อย่างใดอย่างหนึ่ง)</small>' : ''}</p><ul>${reqRows(b, id).map(([q2, n2, ok]) => `<li class="${ok ? 'ok' : 'no'}"><i aria-hidden="true">${ok ? '✓' : '✗'}</i>${skIco(E.sk(q2), 22)}<span>${esc(E.sk(q2) ? E.sk(q2).n : q2)} Lv ${n2}</span><small class="mono">ตอนนี้ Lv ${E.lvOf(b, q2)}</small><span class="sr">${ok ? 'มีแล้ว' : 'ยังไม่ถึง'}</span></li>`).join('')}${s.rf ? `<li class="warn"><i aria-hidden="true">!</i><span>ต้องมี ${esc(s.rf)}</span><small>แล็บตรวจข้อนี้ไม่ได้ ดูในเกม</small></li>` : ''}</ul>
          ${rp ? `<button type="button" class="lb-btn lb-reqadd" data-sks="req" ${rp.cost + 0 <= sp.left ? '' : 'disabled'}>เพิ่มสกิลที่ต้องมีให้ด้วย (ใช้ ${rp.cost} แต้ม)</button>${rp.cost > sp.left ? `<p class="cap lb-why">แต้มไม่พอ: ต้องใช้ ${rp.cost} แต้ม เหลือ ${sp.left}</p>` : ''}` : ''}</div>` : ''}
        ${act && lv ? `<div class="lb-f"><button type="button" class="lb-tog" data-sks="auto" aria-pressed="${!(b.off || []).includes(id)}">AUTO ${(b.off || []).includes(id) ? 'ปิด' : 'เปิด'}</button>
          ${oi >= 0 ? `<span class="lb-lab">ลำดับ ${oi + 1}</span><button type="button" class="lb-ic" data-sks="o-1" ${oi > 0 ? '' : 'disabled'} aria-label="เลื่อนลำดับขึ้น">↑</button><button type="button" class="lb-ic" data-sks="o1" ${oi < list.length - 1 ? '' : 'disabled'} aria-label="เลื่อนลำดับลง">↓</button>` : ''}
          ${s.k === 'buff' ? `<button type="button" class="lb-tog" data-sks="buff" aria-pressed="${!(b.buffOff || []).includes(id)}">บัฟติดตัว ${(b.buffOff || []).includes(id) ? 'ไม่นับ' : 'นับ'}</button>` : ''}</div>` : ''}
        ${s.k === 'active' && lv ? `<p class="lb-sbl">รูน <small>${tagOf('e')}</small></p><div class="lb-rss">${runeSlot(0)}${runeSlot(1)}</div>` : ''}
        ${s.d ? `<p class="lb-skd">${esc(s.d)}</p>` : ''}
        ${(() => { const cv = E.skillCover(id); return `<p class="cap lb-cov">แล็บคิดสกิลนี้: ${cv.k === 'n' ? '<span class="lb-t est">ไม่มีผลต่อดาเมจ/ฮีล</span>' : tagOf(cv.k === 'x' ? 'e' : cv.k)} ${esc(cv.why)}</p>`; })()}
        ${nums.length ? `<dl class="lb-kv">${nums.map(([n, v]) => `<div><dt>${n}</dt><dd class="mono">${typeof v === 'number' ? fmt(v) : v}</dd></div>`).join('')}</dl><p class="cap">ตัวเลขกับเป้าตอนนี้ ${r ? esc(r.target.name) : ''} ${row ? tagOf(row.conf) : ''}</p>` : ''}
      </div></div>`;
    const q = (sel) => dlg.querySelectorAll(sel);
    q('[data-sksx]').forEach((x) => x.onclick = () => dlg.close());
    q('[data-sks]').forEach((x) => x.onclick = () => { const a = x.dataset.sks; upd((nb) => {
      if (a === 'req') { const pl = reqPlan(nb, id); if (pl.cost <= E.skillPts(nb).left) for (const q2 in pl.plan) nb.sk[q2] = Math.max(E.lvOf(nb, q2), pl.plan[q2]); }
      else if (a === 'up' || a === 'dn') nb.sk[id] = Math.max(minLv, Math.min(s.max, E.lvOf(nb, id) + (a === 'up' ? 1 : -1)));
      else if (a === 'auto') { const off = (nb.off || []).includes(id); nb.off = (nb.off || []).filter((z) => z !== id); if (!off) nb.off.push(id); }
      else if (a === 'buff') { const off = (nb.buffOff || []).includes(id); nb.buffOff = (nb.buffOff || []).filter((z) => z !== id); if (!off) nb.buffOff.push(id); }
      else if (a === 'o-1' || a === 'o1') { const l = E.autoList(Object.assign({}, nb, { off: [] })), i = l.indexOf(id), t = i + (a === 'o1' ? 1 : -1); if (i >= 0 && t >= 0 && t < l.length) { [l[i], l[t]] = [l[t], l[i]]; } nb.auto = l; }
    }); });
    q('[data-sksr]').forEach((x) => x.onclick = () => pkRune(id, +x.dataset.sksr));
    q('[data-sksdel]').forEach((x) => x.onclick = () => upd((nb) => { const a = nb.runes && nb.runes[id]; if (!a) return; a[+x.dataset.sksdel] = null; while (a.length && !a[a.length - 1]) a.pop(); if (!a.length) delete nb.runes[id]; }));
    if (fsel) { const f = dlg.querySelector(fsel); if (f && !f.disabled) f.focus(); else { const g = dlg.querySelector('[data-sksx]'); if (g) g.focus(); } }
  }
  // (หน้าต่างดึงจากเกมอยู่นอกกล่องห้องแล็บ สร้างครั้งเดียว: วาดหน้าใหม่เบื้องหลัง (โหลดรูปการ์ดเสร็จ ค้นบิลด์เสร็จ) ไม่ปิดมันและไม่ลบรหัสที่วางไว้)
  function pullDialog() { return ''; }
  // pull2 (6 ธ.ค.): หน้าต่างดึงจากเกมเหลือ 2 ขั้น — ลากปุ่มครั้งเดียว · กดบุ๊กมาร์กในแท็บเกมแล้วกลับมา แล็บดึงเอง (วางที่ไหนในแล็บก็ได้ / อ่านคลิปบอร์ดตอนกลับมาที่หน้านี้)
  // ผู้ทำ: Claude sub-agent (opus) จากสเปกของ Claude · 5 ธ.ค. 2026
  const BMKEY = 'nc_lab_bm'; // (เคยดึงจากเกมสำเร็จ = ติดตั้งบุ๊กมาร์กแล้ว → ย่อขั้นที่ 1)
  const bmDone = () => { try { return localStorage.getItem(BMKEY) === '1'; } catch (e) { return false; } };
  const ICO_BM = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
  function pullHtml() {
    return `<dialog class="lb-dlg lb-pull2" id="lb-pull" aria-labelledby="lb-pull-h">
      <h3 id="lb-pull-h">ดึงบิลด์จากเกม</h3>
      <div class="lb-ps lb-ps1"><span class="lb-pn" aria-hidden="true">1</span><div class="lb-pb">
        <p class="lb-pt">ครั้งแรกครั้งเดียว: ลากปุ่มนี้ไปไว้บน<span class="lb-nw">แถบบุ๊กมาร์ก</span></p>
        <div class="lb-bmw"><a class="lb-bm" draggable="true" href="javascript:${encodeURIComponent(E.GAME_LINE)}" title="ลากไปไว้บนแถบบุ๊กมาร์ก">${ICO_BM}<span>ส่งบิลด์เข้าห้องแล็บ</span></a><span class="lb-bmu" aria-hidden="true">↑ ลากขึ้นไป</span></div>
        <p class="lb-ph">ไม่เห็นแถบบุ๊กมาร์ก? กด <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd></p>
        <p class="lb-pe" id="lb-bmmsg" role="status"></p></div></div>
      <p class="lb-psok">ติดตั้งแล้ว? ถ้ายัง <button type="button" class="lb-link" data-act="bmshow">กดที่นี่</button></p>
      <div class="lb-ps lb-ps2"><span class="lb-pn" aria-hidden="true">2</span><div class="lb-pb">
        <p class="lb-pt">ในแท็บเกม กดบุ๊กมาร์ก แล้วกลับมาหน้านี้ — แล็บจะดึงให้เอง</p>
        <p class="lb-pe" id="lb-pmsg" role="status" aria-live="polite"></p></div></div>
      <div class="lb-pfb"><label for="lb-paste">วางเองไม่ได้? วางรหัสที่นี่</label>
        <div class="lb-pfr"><textarea class="mono lb-code" rows="1" id="lb-paste" placeholder="NCLAB2:..."></textarea><button type="button" class="lb-btn" data-act="paste">ใช้รหัสนี้</button></div></div>
      <details class="gd lb-pcon"><summary><b>ใช้บุ๊กมาร์กไม่ได้?</b><span>เช่นบนมือถือ</span></summary>
        <p>คัดลอกบรรทัดนี้ เปิดหน้าเกม กด F12 ไปที่แท็บ Console วางแล้วกด Enter ผลเหมือนกดบุ๊กมาร์ก</p>
        <textarea readonly class="mono lb-code" rows="3" aria-label="บรรทัดดึงบิลด์">${esc(E.GAME_LINE)}</textarea>
        <div class="lb-f"><button type="button" class="lb-btn" data-act="copyline">คัดลอกบรรทัด</button><span class="cap" id="lb-cmsg" role="status"></span></div></details>
      <p class="lb-pnote">ปุ่มนี้อ่านตัวละครจากหน้าเกมในเครื่องของคุณ แล้วคัดลอกเป็นรหัส ไม่ส่งข้อมูลไปที่ไหน ไม่ต้องใส่รหัสผ่าน</p>
      <div class="lb-f"><button type="button" class="lb-btn" data-act="pullclose">ปิด</button></div>
    </dialog>`;
  }
  const pullDlg = () => document.getElementById('lb-pull');
  const pullIsOpen = () => { const d = pullDlg(); return !!(d && d.open); };
  const BM_MSG = 'ปุ่มนี้ต้องลากไปไว้บนแถบบุ๊กมาร์ก แล้วไปกดในแท็บเกม';
  const CTRLV_MSG = 'กด Ctrl+V ที่หน้านี้ได้เลย';
  const isBmText = (t) => /^\s*javascript:/i.test(t) || /__nc|btoa\(|%3D%3E/.test(t);
  const hasCode = (t) => /NCLAB[12]:[A-Za-z0-9+/=_-]{8,}/.test(t);
  function pullMsg(t) { const m = document.getElementById('lb-pmsg'); if (m) m.textContent = t; }
  function openPull(msg) {
    menuOpen = false; const dlg = ensurePull();
    if (!dlg.open) { dlg.classList.toggle('bmok', bmDone()); const bm = dlg.querySelector('#lb-bmmsg'); if (bm) bm.textContent = '';
      pullMsg(navigator.clipboard && navigator.clipboard.readText ? '' : CTRLV_MSG);
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    if (msg) pullMsg(msg);
    return dlg;
  }
  function closePull() { const d = pullDlg(); if (d && d.open) { if (d.close) d.close(); else d.removeAttribute('open'); } }
  let lastPull = '';
  // (รหัสถูก → ใส่บิลด์ ปิดหน้าต่าง ขึ้นแจ้ง "ดึงบิลด์ของ … แล้ว" · จำว่าติดตั้งบุ๊กมาร์กแล้ว)
  function importPull(text) {
    const nb = E.fromGame(text);
    lastPull = String(text).trim();
    try { localStorage.setItem(BMKEY, '1'); } catch (e) { /* (จำไม่ได้ก็ใช้ต่อได้) */ }
    const ta = document.getElementById('lb-paste'); if (ta) ta.value = ''; pullMsg('');
    closePull(); view = 'sug';
    const j = E.job(nb.job); dlMsg = `<span>ดึงบิลด์ของ ${esc(j ? j.n : nb.job)} Lv ${esc(nb.lv)} แล้ว</span>`; dlUntil = Date.now() + 3200;
    if (!slots.B || !slots.A) { slots.A = nb; slots.B = JSON.parse(JSON.stringify(nb)); cur = 'A'; save(); draw(); } else setSlot(cur, nb);
    return true;
  }
  const labOn = () => !!(box && box.isConnected && (box.offsetParent !== null || pullIsOpen()));
  // วางที่ไหนในห้องแล็บก็ได้ (ยกเว้นช่องพิมพ์อื่น): มีรหัส NCLAB → ดึงทันที · วางตัวปุ่มมา → บอกว่าเป็นตัวปุ่ม
  function onPaste(e) {
    if (!labOn()) return;
    const tg = e.target && e.target.closest ? e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') : null;
    const inBox = tg && tg.id === 'lb-paste'; if (tg && !inBox) return;
    const t = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if (hasCode(t) && !isBmText(t)) { e.preventDefault(); try { importPull(t); } catch (er) { openPull('ใช้ไม่ได้: ' + er.message); } return; }
    if (isBmText(t)) { e.preventDefault(); try { E.fromGame(t); } catch (er) { openPull(er.message); } return; }
    if (inBox && t.trim()) { try { E.fromGame(t); } catch (er) { pullMsg('ใช้ไม่ได้: ' + er.message); } }
  }
  // กลับมาที่หน้านี้ตอนหน้าต่างเปิดอยู่ → ลองอ่านคลิปบอร์ดเอง (เบราว์เซอร์ไม่ยอม/ไม่มี → บอกให้กด Ctrl+V)
  function pullFocus() {
    if (!pullIsOpen() || document.hidden) return;
    const cb = navigator.clipboard;
    if (!cb || !cb.readText) { pullMsg(CTRLV_MSG); return; }
    let p; try { p = cb.readText(); } catch (e) { pullMsg(CTRLV_MSG); return; }
    Promise.resolve(p).then((t) => {
      t = String(t || '');
      if (hasCode(t) && !isBmText(t) && t.trim() !== lastPull) { try { importPull(t); } catch (er) { pullMsg('ใช้ไม่ได้: ' + er.message); } }
      else if (pullIsOpen()) pullMsg(CTRLV_MSG);
    }, () => { if (pullIsOpen()) pullMsg(CTRLV_MSG); });
  }
  function wirePull(root0) {
    root0.querySelectorAll('[data-act="pull"]').forEach((x) => x.onclick = () => openPull());
  }
  function ensurePull() {
    let root0 = pullDlg(); if (root0) return root0;
    document.body.insertAdjacentHTML('beforeend', pullHtml()); root0 = pullDlg(); const dlg = root0;
    dlg.classList.toggle('bmok', bmDone());
    root0.querySelectorAll('[data-act="pullclose"]').forEach((x) => x.onclick = closePull);
    root0.querySelectorAll('[data-act="bmshow"]').forEach((x) => x.onclick = () => { dlg.classList.remove('bmok'); const a = dlg.querySelector('.lb-bm'); if (a) a.focus(); });
    root0.querySelectorAll('[data-act="paste"]').forEach((x) => x.onclick = () => {
      const t = root0.querySelector('#lb-paste').value;
      try { importPull(t); } catch (e) { pullMsg('ใช้ไม่ได้: ' + e.message); }
    });
    root0.querySelectorAll('[data-act="copyline"]').forEach((x) => x.onclick = () => { const m = root0.querySelector('#lb-cmsg'); if (navigator.clipboard) navigator.clipboard.writeText(E.GAME_LINE).then(() => { m.textContent = 'คัดลอกแล้ว'; }, () => { m.textContent = 'คัดลอกไม่ได้ ลองเลือกข้อความแล้วกด Ctrl+C'; }); else m.textContent = 'ลองเลือกข้อความแล้วกด Ctrl+C'; });
    // (กดปุ่มบุ๊กมาร์กในหน้าแล็บเอง: ไม่รันโค้ด บอกว่าต้องลากไปไว้บนแถบ)
    const bm = root0.querySelector('.lb-bm'); if (bm) bm.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); const m = root0.querySelector('#lb-bmmsg'); if (m) m.textContent = BM_MSG; });
    return root0;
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
  // r5: ของบางชิ้น (เช่น อาวุธดันเจียน) ไม่มีภาพในข้อมูล — ใช้ภาพของชนิดเดียวกันที่เลเวลใกล้สุดเป็นภาพตัวแทน (จาง + มีคำอธิบาย)
  const ALTIC = new Map();
  const IIC = (it, z) => { if (!it) return SPR('items', null, z, ''); if (it.ic != null) return SPR('items', it.ic, z, '');
    const k = it.s + '|' + (it.wt || '') + '|' + (it.lv || 0);
    if (!ALTIC.has(k)) { let best = null, bd = 1e9; for (const o of Object.values(E.data().items)) { if (o.ic == null || o.s !== it.s || (it.wt && o.wt !== it.wt)) continue; const dd = Math.abs((o.lv || 0) - (it.lv || 0)); if (dd < bd) { bd = dd; best = o.ic; } } ALTIC.set(k, best); }
    const a = ALTIC.get(k); return a == null ? SPR('items', null, z, '') : SPR('items', a, z, '').replace('class="spr"', 'class="spr alt" title="ภาพตัวแทน — ชิ้นนี้ไม่มีภาพในข้อมูลเกม"'); };
  const SKI = (s, z) => (s && s.ic ? `<img class="lb-ski" src="jimg/${esc(s.ic)}.webp" alt="" width="${z}" height="${z}" loading="lazy" onerror="this.style.visibility='hidden'">` : `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`);
  const jobImg = (j, z) => (j && j.head ? `<img class="lb-ski" src="jimg/${esc(j.head)}.webp" alt="" width="${z}" height="${z}" loading="lazy">` : `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`);
  let IMG = null, imgLoading = 0, imgFailed = 0;
  const cardImg = (id, z) => (id && IMG && IMG[id] ? `<img class="lb-cimg" src="${IMG[id]}" alt="" width="${z}" height="${z}">` : `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`);
  function loadCards(then) {
    if (IMG) { if (then) then(); return; } if (imgFailed) return; if (imgLoading) { if (then) cardWait.push(then); return; }
    imgLoading = 1; if (then) cardWait.push(then);
    fetch('card-images.json').then((r) => r.json()).then((m) => { IMG = m; const w = cardWait.splice(0); w.forEach((f) => f()); if (box && !PK && box.querySelector('.lb-ct')) draw(); }).catch(() => { imgLoading = 0; imgFailed = 1; cardWait.length = 0; }); // (โหลดไม่ได้: ไม่ลองใหม่ทุกครั้งที่วาด จนกว่าจะรีเฟรชหน้า)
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
    // (รอบ P1: ใช้ผลชุดเดียวกับที่บวกเข้าดาเมจ/วิ รวมแล้ว เพื่อให้ตัวเลขตรงกัน)
    let st = r.status; if (!st) { try { st = E.statusSim(b, r, { runs: 8 }); } catch (e) { st = null; } }
    if (!st) return '<p class="cap">คำนวณไม่สำเร็จ</p>';
    if (!st.rows.length && !st.rx.length) return `<p class="cap">ใน 60 วิ ไม่ติดสถานะอะไร (การโจมตีไม่มีธาตุ หรือเป้าเป็นธาตุที่ไม่ติดสถานะ)</p>`;
    const ex = st.base > 0 ? st.extra / st.base : 0;
    return `<div class="lb-tw"><table class="gtab"><thead><tr><th>สถานะ</th><th>ติดครั้ง/นาที</th><th>ติดอยู่</th><th>ดาเมจ/วิ</th></tr></thead><tbody>
      ${st.rows.map((x) => `<tr><td>${esc(x.th)}</td><td class="mono">${fmt(x.perMin)}</td><td class="mono">${Math.round(x.up * 100)}%</td><td class="mono">${x.dps > 0 ? fmt(x.dps) : '–'}</td></tr>`).join('')}
      ${st.vulnDps > 0 ? `<tr><td>คำสาป/ชำระ (โดนแรงขึ้น)</td><td></td><td></td><td class="mono">${fmt(st.vulnDps)}</td></tr>` : ''}${st.crackDps > 0 ? `<tr><td>ร้าว (DEF เหลือ 60%)</td><td></td><td></td><td class="mono">${fmt(st.crackDps)}</td></tr>` : ''}</tbody></table></div>
      ${st.rx.length ? `<div class="lb-tw"><table class="gtab"><thead><tr><th>ปฏิกิริยาธาตุ</th><th>ครั้ง/นาที</th><th>ดาเมจ/วิ</th></tr></thead><tbody>${st.rx.map((x) => `<tr><td>${esc(x.th)}</td><td class="mono">${fmt(x.perMin)}</td><td class="mono">${x.dps > 0 ? fmt(x.dps) : '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="cap">รวมแล้วเพิ่มดาเมจ/วิ ประมาณ <b class="mono">${fmt(st.extra)}</b> (${pct(ex)} ของดาเมจก่อนรวมสถานะ · รวมอยู่ในดาเมจ/วิ ด้านบนแล้ว เป็นแถว "สถานะ/ปฏิกิริยาธาตุ" ในที่มาของตัวเลข)${st.heal > 0 ? ' · ชำระล้างฮีลคืน ' + fmt(st.heal) + '/วิ' : ''}</p>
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
      <label>ไอเทมจาก ${sel('pool', [['mon', 'ดรอปมอน'], ['boss', 'ดรอปมอน + บอส'], ['all', 'ทุกอย่าง (รวมคราฟต์)']])}</label>
      <label>รูนขั้น ${sel('runeTier', [[0, 'I'], [1, 'II'], [2, 'III']])}</label>
      <label>การ์ดเลเวลไม่เกิน <input type="number" min="1" max="99" data-ai="cardLv" value="${esc(aiOpt.cardLv)}" class="mono"></label>
      <label>ออฟต่อชิ้น ${sel('rowsN', [[0, 'ไม่ใส่'], [1, '1 แถว'], [2, '2 แถว'], [3, '3 แถว']])}</label>
      <label>ขั้นออฟ ${sel('rowTier', [[0, 'ธรรมดา'], [1, 'ดี'], [2, 'เทพ']])}</label>
      <label><input type="checkbox" data-ai="lock" ${aiOpt.lock ? 'checked' : ''}> ล็อกไอเทมที่ใส่อยู่</label></div>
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
          <h4>ไอเทมและออฟ</h4><div class="lb-aig">${E.SLOTS.filter((sl) => nb.eq[sl]).map((sl) => { const it = D0.items[nb.eq[sl]], rows = (nb.rows || []).filter((r0) => r0.s === sl);
            return `<div>${IIC(it, 32)}<span><small>${SLN[sl]}</small><button type="button" class="wtxt" data-where="${esc(it.n)}">${esc(it.n)}</button>${rows.length ? `<small>${rows.map((r0) => esc(rowName(r0)) + ' +' + esc(r0.v)).join(' · ')}</small>` : ''}</span></div>`; }).join('')}</div>
          <h4>รูน</h4><p>${Object.entries(nb.runes || {}).filter(([, a]) => a && a.length).map(([id, a]) => `${esc(id === 'bl_basic' ? 'ตีปกติ' : (E.sk(id) || {}).n || id)}: ${a.filter(Boolean).map(([n, t]) => { const R0 = D0.runes.find((y) => y.n === n), T0 = R0 && R0.tiers[t]; return `<button type="button" class="hchip" data-where="${esc(n)}" title="${esc(n)} ดรอปจากไหน">${SPR('runes', T0 ? T0.i : null, 20, '')}<span>${esc(n)} ${['I', 'II', 'III'][t]}</span></button>`; }).join(' ')}`).join('<br>') || '–'}</p>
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
    const msg = Object.assign({ id, ov: E.overrides() }, q); let ov0 = null;
    if (!wkData) { ov0 = E.overrides(); E.setFormula({}); msg.data = E.data(); } // (ข้อมูลตั้งต้นจริง: worker ใช้เป็นค่าเดิมของปุ่ม "คืนค่าเดิม")
    let sent = true; try { w.postMessage(msg); } catch (e) { sent = false; } // (postMessage คัดลอกข้อมูลทันที คืนสูตรที่แก้ได้เลย)
    if (ov0) E.setFormula(ov0);
    if (sent) { if (msg.data) wkData = true; } else { JOBS.delete(id); wkKill(); WK = false; h.local(); }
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

  // ---------------- จัดชุดจากไอเทมที่มี ----------------
  let own = { goal: 'dmg', run: 0, res: null, msg: '' };
  function ownBox(b) {
    const bag = b.bag || [];
    if (!bag.length) return `<p class="cap">ต้องมีไอเทมในกระเป๋าจากเกมก่อน: กด "ดึงจากเกม" แล้ววางรหัส NCLAB2 แล็บจะจัดชุดที่ดีที่สุดจากไอเทมที่คุณมีจริง (พร้อมตีบวกและออฟของแต่ละชิ้น)</p><div class="lb-f"><button type="button" class="lb-btn" data-act="pull">ดึงจากเกม</button></div>`;
    const r0 = own.res, D0 = E.data();
    return `<div class="lb-f"><label>เป้าหมาย <select data-own="goal">${['dmg', 'bal', 'tank'].map((k) => `<option value="${k}" ${own.goal === k ? 'selected' : ''}>${AIGOAL[k]}</option>`).join('')}</select></label>
      ${own.run ? '<button type="button" class="lb-btn" data-act="ownstop">หยุด</button>' : `<button type="button" class="lb-btn" data-act="owngo" ${ai.run ? 'disabled title="รอค้นบิวด์แนะนำเสร็จก่อน"' : ''}>จัดชุด</button>`}<progress id="lb-ownp" max="1" value="0" ${own.run ? '' : 'hidden'} aria-label="ความคืบหน้า"></progress><span class="cap" id="lb-ownm" role="status">${esc(own.run ? 'กำลังจัดชุด: ' + (own.msg || 'ไอเทม ' + bag.length + ' ชิ้น') : own.msg || 'ไอเทมในกระเป๋า ' + bag.length + ' ชิ้น + ที่ใส่อยู่')}</span></div>
      ${r0 && r0.best ? `<p>${r0.changed.length ? 'เปลี่ยน ' + r0.changed.length + ' ช่อง' : 'ชุดที่ใส่อยู่ดีที่สุดแล้วสำหรับเป้าหมายนี้'} · ดาเมจ/วิ <b class="mono">${fmt(r0.base.dps)} → ${fmt(r0.score.dps)}</b>${own.goal !== 'dmg' ? ` · ยืนรับ <b class="mono">${secTxt(r0.base.secs)} → ${secTxt(r0.score.secs)}</b>` : ''}</p>
        <div class="lb-aig">${r0.changed.map((sl) => { const it = D0.items[r0.best.eq[sl]]; return it ? `<div>${IIC(it, 32)}<span><small>${SLN[sl]}</small><b>${esc(it.n)}</b></span></div>` : `<div><span><small>${SLN[sl]}</small><b>ถอดออก</b></span></div>`; }).join('')}</div>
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
    const items = Object.entries(D0.items).filter(([, it]) => it.s === want).sort((a, c) => c[1].lv - a[1].lv).map(([id, it]) => ({ id, n: it.n, ic: IIC(it, 40), sub: 'Lv ' + it.lv + (statTxt(it) ? ' · ' + statTxt(it) : '') + (it.set ? ' · เซ็ต' : ''), it,
      f: { use: it.lv <= b.lv && (want !== 'weapon' || j.wt.includes(it.wt)) ? 'y' : 'n', band: band(it.lv), src: (it.src || 'o').replace(/[^mbco]/g, '') } }));
    picker({ title: 'เลือก' + SLN[sl], items, cur: b.eq[sl], none: 'ไม่ใส่',
      filters: [{ k: 'use', th: 'ใช้ได้', opts: [['y', 'อาชีพนี้ เลเวลนี้'], ['', 'ทั้งหมด']], v: 'y' }, { k: 'band', th: 'เลเวล', opts: BANDS },
        { k: 'src', th: 'ได้จาก', opts: [['', 'ทุกที่'], ['m', 'ดรอปมอน'], ['b', 'ดรอปบอส'], ['c', 'คราฟต์'], ['o', 'ร้าน/อื่น ๆ']], test: (it, v) => it.f.src.includes(v) }],
      onPick: (id) => upd((x) => { E.swapSlot(x, sl, id || undefined); }) });
  }
  function pkRow(sl, ri) {
    const b = B(), D0 = E.data(), on = sl === 'weapon' ? 'W' : ['hat', 'glasses'].includes(sl) ? 'H' : sl.startsWith('acc') ? 'A' : 'D', items = [];
    for (const [k, O] of Object.entries(D0.opts)) {
      if (!O.on || !O.on.includes(on) || !O.t || !O.t.length) continue;
      const subs = O.key === 'sk_' ? E.autoList(b).filter((id) => E.sk(id).k !== 'buff') : O.sub || [null];
      for (const sub of subs) { const x = { k, sub }; items.push({ id: k + '|' + (sub || ''), n: rowName(x), sub: 'ธรรมดา ' + O.t[0].join('–') + (O.t[2] ? ' · เทพ ' + O.t[2].join('–') : ''), ic: `<i class="lb-rowi" aria-hidden="true">${esc((O.th || k).slice(0, 2))}</i>` }); }
    }
    const old = ri != null && b.rows && b.rows[ri];
    picker({ title: (old ? 'เปลี่ยนออฟของ' : 'เพิ่มออฟให้') + SLN[sl], items, cur: old ? old.k + '|' + (old.sub || '') : undefined, filters: [{ k: 't', th: 'ขั้น', opts: [['0', 'ธรรมดา'], ['1', 'ดี'], ['2', 'เทพ']], v: old ? String(old.tier | 0) : '1', param: true }],
      onPick: (id, fv) => { if (!id) return; const [k, sub] = id.split('|'), O = D0.opts[k], t = +fv.t || 0, tr = O.t[Math.min(O.t.length - 1, t)];
        upd((x) => { x.rows = x.rows || []; const nr = Object.assign({ s: sl, k, v: (tr[0] + tr[1]) / 2, tier: t }, sub ? { sub } : {}); if (old && x.rows[ri]) x.rows[ri] = nr; else x.rows.push(nr); }); } });
  }
  function pkRune(skid, ri) {
    if (skid === E.BASIC_ID) return pkBasicRune(ri);
    const D0 = E.data(), s = E.sk(skid);
    // r6: แสดงเฉพาะรูนที่ใส่สกิลนี้ได้จริง (เกม NC.BL.fits) · ใส่ลงช่องที่แตะ (ri) ตามตำแหน่ง
    const items = D0.runes.map((R, i) => [R, i]).filter(([R]) => E.runeFits(skid, R)).map(([R, i]) => ({ id: String(i), n: R.n, ic: SPR('runes', R.tiers[0] ? R.tiers[0].i : R.i, 40, ''), sub: R.tiers.map((T) => T.t + ': ' + T.e).join(' / '), f: { tg: /ลูกยิง/.test(R.tg) ? 'p' : /พื้นที่|วง/.test(R.tg) ? 'r' : 'a' } }));
    picker({ title: 'ใส่รูนให้ ' + s.n + ' ช่อง ' + ((ri | 0) + 1) + ' (เฉพาะรูนที่ใส่สกิลนี้ได้ ' + items.length + ' แบบ)', items, filters: [{ k: 't', th: 'ขั้น', opts: [['0', 'I'], ['1', 'II'], ['2', 'III']], v: '0', param: true }, { k: 'tg', th: 'ใส่ใน', opts: [['', 'ทุกแบบ'], ['a', 'ทุกสกิล'], ['p', 'สกิลลูกยิง'], ['r', 'สกิลวง']] }],
      onPick: (id, fv) => { if (id === '') return; upd((x) => { x.runes = x.runes || {}; const a = (x.runes[skid] || []).slice(0, 2), nr = [D0.runes[+id].n, +fv.t || 0], k = ri == null ? [0, 1].find((i) => !a[i]) : ri; if (k == null) return; a[k] = nr; for (let i = 0; i < 2; i++) if (!a[i]) a[i] = null; while (a.length && !a[a.length - 1]) a.pop(); x.runes[skid] = a; }); } });
  }
  // (6 ธ.ค.) เลือกรูนช่องตีปกติ: เฉพาะรูนตีปกติ/รูนลุ้น (E.basicFits = เกม on 'basic' / s2.proc) · 3 ช่อง · ผู้ทำ: Claude · 6 ธ.ค. 2026
  function pkBasicRune(ri) {
    const D0 = E.data(), BID = E.BASIC_ID;
    const items = D0.runes.map((R, i) => [R, i]).filter(([R]) => E.basicFits(R)).map(([R, i]) => ({ id: String(i), n: R.n, ic: SPR('runes', R.tiers[0] ? R.tiers[0].i : R.i, 40, ''), sub: R.tiers.map((T) => T.t + ': ' + T.e).join(' / ') }));
    picker({ title: 'ใส่รูนตีปกติ ช่อง ' + ((ri | 0) + 1) + ' (รูนที่ใส่ตีปกติได้ ' + items.length + ' แบบ)', items, filters: [{ k: 't', th: 'ขั้น', opts: [['0', 'I'], ['1', 'II'], ['2', 'III']], v: '0', param: true }],
      onPick: (id, fv) => { if (id === '') return; upd((x) => { x.runes = x.runes || {}; const a = (x.runes[BID] || []).slice(0, 3), k = ri | 0; a[k] = [D0.runes[+id].n, +fv.t || 0]; for (let i = 0; i < 3; i++) if (!a[i]) a[i] = null; while (a.length && !a[a.length - 1]) a.pop(); x.runes[BID] = a; }); } });
  }
  function pkCard(i) {
    const D0 = E.data(), b = B();
    const open = () => picker({ title: 'การ์ดช่อง P' + (i + 1), cur: b.cards[i], none: 'ว่าง',
      items: D0.cards.filter((c) => c.ap && c.ap.length).map((c) => ({ id: c.id, n: c.n, ic: cardImg(c.id, 44), sub: 'Lv ' + c.lv + ' · ' + c.p, f: { band: band(c.lv) } })),
      filters: [{ k: 'band', th: 'เลเวลมอน', opts: BANDS }], onPick: (id) => upd((x) => { x.cards = (x.cards || []).slice(); while (x.cards.length < i) x.cards.push(undefined); x.cards[i] = id || undefined; x.cards = x.cards.slice(0, 3); }) });
    if (IMG) open(); else { open(); loadCards(() => { if (PK && /^การ์ดช่อง/.test(PK.title)) { const q = PK.q; open(); const qi = document.getElementById('lb-pkq'); if (qi && q) { qi.value = q; qi.dispatchEvent(new Event('input')); } } }); }
  }
  // ท่าการ์ดช่อง 7/8: การ์ดที่มีท่า (ทุกใบ 338 ใบ ฟอร์มพิเศษ elite ใช้ใบของมอนปกติ: bl_arts.js:969)
  function pkArt(i) {
    const D0 = E.data(), b = B();
    const open = () => picker({ title: 'ท่าการ์ดช่อง ' + (7 + i), cur: (b.arts || [])[i], none: 'ว่าง',
      items: D0.cards.filter((c) => c.a).map((c) => ({ id: c.id, n: c.a.n + ' (' + c.n + ')', ic: cardImg(c.id, 44), sub: 'คูล ' + c.a.cd + ' วิ · ' + (c.a.d || ''), f: { band: band(c.lv) } })),
      filters: [{ k: 'band', th: 'เลเวลมอน', opts: BANDS }], onPick: (id) => upd((x) => { x.arts = (x.arts || []).slice(); while (x.arts.length < i) x.arts.push(null); x.arts[i] = id || null; x.arts = x.arts.slice(0, 2); }) });
    if (IMG) open(); else { open(); loadCards(() => { if (PK && /^ท่าการ์ด/.test(PK.title)) open(); }); }
  }
  function pkFood(dr) {
    const D0 = E.data(), b = B();
    const cur0 = (b.food || []).find((x) => { const f = D0.dishes.find((y) => y.id === x); return f && !!f.dr === !!dr; });
    picker({ title: dr ? 'เลือกเครื่องดื่ม' : 'เลือกอาหาร', cur: cur0, none: 'ไม่กิน', items: (D0.dishes || []).filter((f) => !!f.dr === !!dr).map((f) => ({ id: f.id, n: f.n, ic: SPR('mats', f.ic, 36, ''), sub: f.tag })),
      onPick: (id) => upd((x) => { x.food = (x.food || []).filter((y) => { const f = D0.dishes.find((z) => z.id === y); return f && !!f.dr !== !!dr; }); if (id) x.food.push(id); }) });
  }
  function pkMon() {
    const b = B(), D0 = E.data();
    // r6: แมพเดียวกับเป้าตอนนี้ขึ้นก่อน แล้วเรียงตามเลเวลใกล้เรา · มีตัวกรองแมพ · ค้นชื่อมอน/แมพได้
    const t0 = b.tgt && b.tgt.mode === 'mon' && E.mons().find((m) => m.key === b.tgt.key), map0 = t0 ? t0.map : '';
    const mid = (m) => (m.lv[0] + m.lv[1]) / 2;
    const items = E.mons().slice().sort((x, y) => ((y.map === map0) - (x.map === map0)) || Math.abs(mid(x) - b.lv) - Math.abs(mid(y) - b.lv)).map((m) => ({ id: m.key, n: m.n, ic: SPR('mons', m.ic, 44, ''), sub: 'Lv ' + m.lv[0] + '–' + m.lv[1] + ' · ' + (D0.elTh[m.el] || m.el) + ' · ' + m.map, f: { near: m.lv[1] >= b.lv - 12 && m.lv[0] <= b.lv + 12 ? 'y' : 'n', el: m.el, map: m.map, band: band(Math.round((m.lv[0] + m.lv[1]) / 2)) } }));
    const maps = [...new Set(E.mons().map((m) => m.map))];
    picker({ title: 'ตีใส่อะไร (เลือกเป้า)', items, cur: b.tgt && b.tgt.mode === 'mon' ? b.tgt.key : '', none: 'หุ่นทดสอบ (เลเวลเท่าเรา ไม่มีธาตุ)',
      filters: [{ k: 'near', th: 'เลเวล', opts: [['y', 'ใกล้เลเวลเรา'], ['', 'ทั้งหมด']], v: map0 ? '' : 'y' }, { k: 'map', th: 'แมพ', opts: [['', 'ทุกแมพ']].concat(maps.map((x) => [x, x])), v: map0 }, { k: 'el', th: 'ธาตุ', opts: [['', 'ทุกธาตุ']].concat(D0.el.map((e) => [e, D0.elTh[e] || e])) }],
      onPick: (id) => upd((x) => { x.tgt = x.tgt || {}; x.tgt.key = id; x.tgt.mode = id ? 'mon' : 'dummy'; }) });
  }
  function pkJob() {
    const b = B();
    picker({ title: 'เลือกอาชีพ', cur: b.job, items: E.jobs().map((j) => ({ id: j.id, n: j.n, ic: jobImg(j, 40), sub: 'ขั้น ' + j.t + (j.path.length > 1 ? ' · สาย' + (E.job(j.path[1]) || {}).n : ''), f: { t: String(j.t) } })),
      filters: [{ k: 't', th: 'ขั้น', opts: [['', 'ทุกขั้น'], ['0', '0'], ['1', '1'], ['2', '2'], ['3', '3']] }],
      onPick: (id) => { if (id && id !== b.job) upd(() => { slots[cur] = seed(id, b.lv); }); } });
  }

  // ---------------- ค้นหา ( / ): กระโดดไปที่ช่องนั้นแล้วไฮไลต์ ----------------
  function searchIndex() {
    const out = [], seen = new Set();
    const add = (el, t, where) => { t = String(t || '').replace(/\s+/g, ' ').replace(/\(แตะ[^)]*\)/g, '').trim(); if (!t || seen.has(t + where)) return; seen.add(t + where); out.push({ t: t.slice(0, 70), where, el }); };
    box.querySelectorAll(':is(.lb-chr, .lb-ed) :is([data-pk], [data-skt], [data-stc], .lb-tog, label, summary, h3, h4)').forEach((el) => add(el, el.getAttribute('aria-label') || el.textContent, 'บิลด์'));
    box.querySelectorAll('[data-rt]').forEach((el) => add(el, el.textContent, 'ผลลัพธ์'));
    box.querySelectorAll('[data-tool] > b').forEach((el) => add(el.parentNode, el.textContent, 'เครื่องมือ'));
    return out;
  }
  // (มือถือ: แท็บล่างสลับส่วน · ของ = แท็บกลาง ของ/การ์ด · สกิล = แท็บกลาง สกิล/รูน · สลับในหน้าเดิม ไม่วาดใหม่)
  function showView(v) {
    view = v; const w = box.querySelector('.lb2'); if (!w) return; w.dataset.v = v;
    if (v === 'eq' && !['eq', 'cf'].includes(mtab)) showMp('eq'); if (v === 'sk' && !['sk', 'rn', 's2'].includes(mtab)) showMp('sk');
    box.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.view === v));
  }
  function showMp(k) {
    setMtab(k);
    box.querySelectorAll('[data-mp]').forEach((p) => { p.hidden = p.dataset.mp !== k; });
    box.querySelectorAll('[data-mt]').forEach((t) => { t.setAttribute('aria-selected', t.dataset.mt === k); t.tabIndex = t.dataset.mt === k ? 0 : -1; });
  }
  const viewOfMp = (k) => (k === 'eq' || k === 'cf' ? 'eq' : 'sk');
  function wireSearch() {
    const qi = box.querySelector('#lb-q'), rl = box.querySelector('#lb-qr'); if (!qi) return;
    let idx = null, hits = [];
    const go = (h) => {
      if (!h) return; rl.hidden = true; qi.value = '';
      if (menuOpen) { menuOpen = false; const tb = box.querySelector('.lb-top'); if (tb) tb.classList.remove('mopen'); }
      if (h.el.dataset.tool) { openTool(h.el.dataset.tool); return; }
      if (h.el.dataset.rt) { rtab = h.el.dataset.rt; if (isPhone()) view = 'res'; draw(); const t = box.querySelector(`[data-rt="${rtab}"]`); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); t.classList.add('lb-flash'); setTimeout(() => t.classList.remove('lb-flash'), 1600); } return; }
      let el = h.el; const mp = el.closest('[data-mp]'); if (mp && mp.hidden) showMp(mp.dataset.mp);
      const part = el.closest('[data-part]');
      if (part && isPhone()) { const pv = part.dataset.part === 'edit' ? viewOfMp(mtab) : part.dataset.part; if (pv !== view) showView(pv); }
      for (let p = el.parentElement; p && p !== box; p = p.parentElement) if (p.tagName === 'DETAILS' && !p.open) { p.open = true; }
      if (el.tagName === 'SUMMARY' && el.parentElement.dataset.keep) { const k = el.parentElement.dataset.keep; if (!keepOpen.has(k)) { keepOpen.add(k); draw(); el = box.querySelector(`details[data-keep="${k}"] > summary`) || el; } }
      const f = el.matches('button, input, select, summary') ? el : el.querySelector('button, input, select') || el;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('lb-flash'); setTimeout(() => el.classList.remove('lb-flash'), 1600);
      if (f.focus) { if (!f.matches('button, input, select, summary')) f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); }
    };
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
    if (e.key === '/' && !typing && !SKS && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const q = box.querySelector('#lb-q'); if (!q) return; e.preventDefault();
      if (!q.offsetParent) { menuOpen = true; const tb = box.querySelector('.lb-top'); if (tb) tb.classList.add('mopen'); const m = box.querySelector('[data-act="menu"]'); if (m) m.setAttribute('aria-expanded', 'true'); }
      q.focus(); return;
    }
    if (e.key === 'Escape' && tmOpen && !SKS) { e.preventDefault(); closeTm(true); return; }
    if (e.key === 'Escape' && tool && !SKS && !document.querySelector('dialog[open]')) { e.preventDefault(); closeTool(); return; }
    if (e.key === 'Escape' && menuOpen && !SKS) { menuOpen = false; const tb = box.querySelector('.lb-top'); if (tb) tb.classList.remove('mopen'); const m = box.querySelector('[data-act="menu"]'); if (m) { m.setAttribute('aria-expanded', 'false'); m.focus(); } return; }
    if (typing || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  }

  function upd(fn) {
    const k = cur, before = JSON.stringify(slots[k]);
    fn(B());
    try { slots[k] = E.norm(slots[k]); } catch (e) { slots[k] = JSON.parse(before); } // (ค่าที่พิมพ์เกินช่วง: ตีบวกไม่เกิน 20, ดาเมจอาวุธ/HP/ดาเมจที่โดนไม่ติดลบ)
    if (JSON.stringify(slots[k]) !== before) { pushHist(k, before); pendD = 1; }
    save(); draw();
  }
  // ---- "ทำอะไรต่อให้แรงขึ้น" แบบรูปนำ: การ์ดนำด้วยรูปของสิ่งที่เปลี่ยน · แถบยาวตามผลดีที่สุด (ดาเมจส้ม ฮีลเขียว) · เรียงได้ ดาเมจ | ฮีล | สมดุล
  // 3 อันดับแรกเป็นการ์ดใหญ่ ที่เหลืออยู่ใน "ดูทั้งหมด" เป็นแถวเล็กพร้อมชิปกรองตามประเภท ----
  let sugMode = null, sugGroup = 'all', sugList = [], sugApplied = null;
  const SG_G = [['all', 'ทั้งหมด'], ['item', 'ไอเทม'], ['rune', 'รูน'], ['skill', 'สกิล'], ['stat', 'สเตตัส'], ['set', 'เซ็ต'], ['other', 'อื่น ๆ']];
  const sgGroup = (x) => { const t = x.vis && x.vis.t; return t === 'item' || t === 'set' || t === 'rune' || t === 'skill' || t === 'stat' ? t : 'other'; };
  const statChip = (k) => `<span class="lb-sch" style="--sc:var(--s-${esc(k)})">${SN[k] || esc(k)}</span>`;
  const ICO_RESET = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M2.5 2.5v3.2h3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICO_BAG = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 5.5h10l-.8 8H3.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5.8 5.5V4.2a2.2 2.2 0 0 1 4.4 0v1.3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  // (a thing with no picture in the game's sheets: a small tile with its kind's name, never an empty square)
  const noPic = (t, z) => `<i class="lb-sgfd" style="width:${z}px;height:${z}px" aria-hidden="true">${esc(t)}</i>`;
  // what one suggestion looks like: its picture, a one-line name, the change in a tiny line, badges (stat reset / an item not in the bag)
  function sgLook(x, b, z) {
    const D0 = E.data(), v = x.vis || {}, sk = (id) => E.sk(id) || {}, bag = Array.isArray(b.bag) ? b.bag : null, owned = (id) => !!(bag && bag.some((y) => y.i === id)) || Object.values(b.eq || {}).includes(id);
    const bd = []; let ic = '', n = x.label, ch = '';
    if (v.reset) bd.push(['rs', ICO_RESET, 'ต้องรีเซ็ตสเตตัส (ใช้ตั๋วรีสเตตัส)']);
    if (v.t === 'item') { const it = D0.items[v.id] || {}; ic = v.id && D0.items[v.id] ? IIC(it, z) : noPic(SLN[v.sl] || '', z); n = it.n || v.id; ch = 'เปลี่ยน' + (SLN[v.sl] || 'ไอเทม') + ' · Lv ' + (it.lv || '?') + (it.dmg ? ' · ดาเมจ ' + it.dmg.join('–') : ''); if (bag && !owned(v.id)) bd.push(['bag', ICO_BAG, 'ยังไม่มีในกระเป๋า ต้องหาหรือซื้อ']); }
    else if (v.t === 'set') { const ids = v.ids || [], it0 = D0.items[ids.find((id) => (D0.items[id] || {}).s === 'top') || ids[0]] || {}; ic = it0.s ? IIC(it0, z) : noPic('เซ็ต', z); n = 'เซ็ต ' + (v.n || ''); ch = 'ครบ 3 ชิ้น · ' + (v.tx || ''); if (bag && ids.some((id) => !owned(id))) bd.push(['bag', ICO_BAG, 'บางชิ้นยังไม่มีในกระเป๋า']); }
    else if (v.t === 'rune') { ic = `<span class="lb-sgst">${SPR('runes', v.ri, z, '')}<span class="lb-sgsub">${SKI(sk(v.id), Math.round(z * 0.55))}</span></span>`; n = v.r + ' I'; ch = 'ใส่ที่ ' + (v.id === 'bl_basic' ? 'ตีปกติ' : (sk(v.id) || {}).n || v.id) + (v.e ? ' · ' + v.e : ''); }
    else if (v.t === 'skill') { ic = SKI(sk(v.id), z); n = (sk(v.id) || {}).n || v.id; ch = 'Lv ' + v.a + ' → ' + v.c; }
    else if (v.t === 'stat') { ic = `<span class="lb-sgsc">${v.a ? statChip(v.a) + '<i aria-hidden="true">→</i>' : ''}${statChip(v.c)}</span>`; n = v.a ? SN[v.a] + ' → ' + SN[v.c] : 'ลงแต้มใน ' + SN[v.c]; ch = v.a ? 'ย้าย ' + v.k + ' แต้ม' : 'แต้มที่เหลือ ' + v.from + ' → ' + v.to; }
    else if (v.t === 'auto') { ic = `<span class="lb-sgst">${SKI(sk(v.id), z)}<i class="lb-sgo ${v.on ? 'on' : 'off'}" aria-hidden="true">${v.on ? '▶' : '■'}</i></span>`; n = (sk(v.id) || {}).n || v.id; ch = v.on ? 'เปิดใน AUTO' : 'ปิดใน AUTO'; }
    else if (v.t === 'food') { const f = v.id && (D0.dishes || []).find((y) => y.id === v.id); ic = f && f.ic != null ? SPR('mats', f.ic, z, '') : noPic(f && f.dr ? 'ดื่ม' : 'กิน', z); n = f ? f.n : 'อาหาร/ยา +5%'; ch = f ? (f.dr ? 'เครื่องดื่ม · ' : 'อาหาร · ') + (f.tag || '') : 'ATK และ MATK +5% (ตัวอย่าง)'; }
    return { ic: ic || `<i class="spr none" style="width:${z}px;height:${z}px" aria-hidden="true"></i>`, n, ch, bd };
  }
  const sgBars = (x, mx) => {
    const one = (k, val, nm) => { if (Math.abs(val) < 0.0005) return ''; const w = Math.max(3, Math.min(100, Math.abs(val) / mx * 100));
      return `<span class="lb-sgbr ${k}${val < 0 ? ' neg' : ''}" aria-label="${nm} ${pct(val)}"><i style="width:${w.toFixed(1)}%"></i><b class="mono">${pct(val)}</b></span>`; };
    return one('d', x.dd, 'ดาเมจ') + one('h', x.dh, 'ฮีล');
  };
  const sgScore = (x, m) => (m === 'd' ? x.dd : m === 'h' ? x.dh : x.dd + x.dh);
  function sgCard(x, i, b, mx, big) {
    const L = sgLook(x, b, big ? 48 : 32);
    return `<li class="lb-sgc${big ? ' big' : ''}" data-g="${sgGroup(x)}">
      <span class="lb-sgi">${L.ic}</span>
      <span class="lb-sgt"><span class="lb-sgtl"><b title="${esc(x.label)}">${esc(L.n)}</b>${L.bd.map(([k, svg, t]) => `<i class="lb-sgbd ${k}" role="img" aria-label="${t}" title="${t}">${svg}</i>`).join('')}</span><small title="${esc(L.ch)}">${esc(L.ch)}</small><span class="lb-sgbs">${sgBars(x, mx)}</span></span>
      <span class="lb-sga"><button type="button" class="lb-ap" data-apply="${i}" aria-label="ลองใช้: ${esc(x.label)}">ลองใช้</button></span></li>`;
  }
  function runSuggest() {
    const el = box.querySelector('#lb-sug'); if (!el) return; el.classList.remove('stale');
    const b = B(); let s;
    try { s = E.suggest(b); } catch (e) { el.innerHTML = '<p class="cap">คำนวณคำแนะนำไม่สำเร็จ</p>'; return; }
    sugCache = s;
    const heals = s.base.hpsCap > 0 || s.heal.length > 0;
    let m = sugMode || (heals ? 'b' : 'd'); if (!heals && m !== 'd') m = 'd';
    const list = (s.all || s.dmg).filter((x) => sgScore(x, m) > 0.0005).sort((x, y) => sgScore(y, m) - sgScore(x, m));
    sugList = list;
    const mx = Math.max(0.0001, ...list.map((x) => Math.max(Math.abs(x.dd), Math.abs(x.dh))));
    const cnt = {}; list.forEach((x) => { const g = sgGroup(x); cnt[g] = (cnt[g] || 0) + 1; }); cnt.all = list.length;
    if (!cnt[sugGroup]) sugGroup = 'all';
    const ap = sugApplied && sugApplied.k === cur && hist[cur].length === sugApplied.h ? sugApplied : null; if (!ap) sugApplied = null;
    el.innerHTML = `${heals ? `<div class="lb-sgm" role="group" aria-label="เรียงตาม">${[['d', 'ดาเมจ'], ['h', 'ฮีล'], ['b', 'สมดุล']].map(([k, nm]) => `<button type="button" data-sgm="${k}" aria-pressed="${m === k}">${nm}</button>`).join('')}</div>` : ''}
      ${ap ? `<div class="lb-sgc lb-sgok" role="status"><span class="lb-sgi">${ap.ic}</span><span class="lb-sgt"><b>✓ ใช้แล้ว: ${esc(ap.n)}</b><small>${esc(ap.ch)}</small></span><span class="lb-sga"><button type="button" class="lb-ap" data-act="undo">ย้อน</button></span></div>` : ''}
      ${list.length ? `<ol class="lb-sgl top">${list.slice(0, 3).map((x, i) => sgCard(x, i, b, mx, true)).join('')}</ol>` : '<p class="cap">ไม่มีทางที่แรงขึ้นในตัวเลือกที่ลอง</p>'}
      ${list.length > 3 ? `<details class="gd lb-sgall" data-keep="sgall" ${keepOpen.has('sgall') ? 'open' : ''}><summary><b>ดูทั้งหมด (${list.length})</b><span>กรองตามประเภท</span></summary>
        <div class="lb-sgf" role="group" aria-label="กรองตามประเภท">${SG_G.filter(([k]) => cnt[k]).map(([k, nm]) => `<button type="button" data-sgg="${k}" aria-pressed="${sugGroup === k}">${nm} <small>${cnt[k]}</small></button>`).join('')}</div>
        <ol class="lb-sgl mini">${list.map((x, i) => sgCard(x, i, b, mx, false)).join('')}</ol></details>` : ''}
      <p class="cap">% เทียบกับบิลด์ตอนนี้ · แถบยาวสุด = ทางที่ดีที่สุดในรายการ · "ลองใช้" ใส่ช่องนี้ทันที กด ↶ เพื่อย้อน</p>`;
    const flt = () => { el.querySelectorAll('.lb-sgl.mini > li').forEach((li) => { li.hidden = sugGroup !== 'all' && li.dataset.g !== sugGroup; }); el.querySelectorAll('[data-sgg]').forEach((y) => y.setAttribute('aria-pressed', y.dataset.sgg === sugGroup)); };
    flt();
    const da = el.querySelector('details.lb-sgall'); if (da) da.ontoggle = () => { if (da.open) { keepOpen.add('sgall'); keepOpen.delete('sgall-c'); } else { keepOpen.delete('sgall'); keepOpen.add('sgall-c'); } };
    el.querySelectorAll('[data-sgm]').forEach((y) => y.onclick = () => { sugMode = y.dataset.sgm; runSuggest(); const f = el.querySelector(`[data-sgm="${sugMode}"]`); if (f) f.focus(); });
    el.querySelectorAll('[data-sgg]').forEach((y) => y.onclick = () => { sugGroup = y.dataset.sgg; flt(); });
    el.querySelectorAll('[data-act="undo"]').forEach((y) => y.onclick = () => undo());
    el.querySelectorAll('[data-apply]').forEach((y) => y.onclick = () => { const x = sugList[+y.dataset.apply]; if (!x || !x.b) return; const L = sgLook(x, B(), 40);
      pendD = 1; setSlot(cur, x.b); sugApplied = { k: cur, h: hist[cur].length, ic: L.ic, n: L.n, ch: L.ch }; clearTimeout(sugT); runSuggest(); });
  }

  // สเตตัส: กด 1 ครั้ง = 1 แต้ม · กดค้าง = เปลี่ยนต่อเนื่อง (ระหว่างกดค้างแก้แค่ตัวเลข ปล่อยแล้วค่อยคิดใหม่ทั้งหมด และย้อนได้ทีเดียว)
  let hold = null;
  function stepStat(b, s, dd) {
    const v0 = b.base[s];
    if (dd < 0) b.base[s] = Math.max(5, b.base[s] - 1);
    else { const l = E.ptsOf(b) - E.spent(b.base); if (b.base[s] < 99 && E.cost1(b.base[s]) <= l) b.base[s]++; }
    return b.base[s] !== v0;
  }
  // (กดค้างหยุดเสมอ: ปล่อยนิ้วที่ไหนก็ได้ในหน้า สลับหน้าต่าง/แท็บ หรือค่าไม่เปลี่ยนแล้ว (ถึง 5 หรือแต้มหมด) · กดปุ่มที่สองระหว่างค้าง = จบอันแรก)
  function holdStart(x, e) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault(); if (hold) { holdEnd(true); return; }
    const k = cur, s = x.dataset.st, dd = +x.dataset.dd;
    hold = { k, s, dd, before: JSON.stringify(slots[k]), t: 0, n: 0 };
    const tick = () => { const b = slots[hold.k], ch = stepStat(b, s, dd); if (ch) hold.n++; const v = box.querySelector(`[data-stv="${s}"]`), l = box.querySelector('#lb-stleft'); if (v) v.textContent = b.base[s]; if (l) l.textContent = 'เหลือ ' + (E.ptsOf(b) - E.spent(b.base)) + ' แต้ม'; return ch; };
    const rep = () => { if (!hold) return; if (!tick()) { hold.t = 0; return; } hold.t = setTimeout(rep, 70); };
    if (tick()) hold.t = setTimeout(rep, 380);
    try { x.setPointerCapture(e.pointerId); } catch (er) { /* (ไม่ได้ก็ไม่เป็นไร: ปล่อยนิ้วที่ไหนในหน้าก็จบ) */ }
  }
  function holdEnd(commit) {
    if (!hold) return; const h = hold; hold = null; clearTimeout(h.t);
    if (commit === false) return;
    if (JSON.stringify(slots[h.k]) !== h.before) { slots[h.k] = E.norm(slots[h.k]); pushHist(h.k, h.before); pendD = 1; save(); }
    draw();
  }

  function wire(r) {
    const q = (s) => box.querySelectorAll(s);
    q('[data-slot]').forEach((x) => x.onclick = () => { cur = x.dataset.slot; draw(); });
    q('[data-lnk]').forEach((x) => x.onclick = () => linkPick(x.dataset.lnk));
    q('[data-act="menu"]').forEach((x) => x.onclick = () => { menuOpen = !menuOpen; const tb = box.querySelector('.lb-top'); tb.classList.toggle('mopen', menuOpen); x.setAttribute('aria-expanded', menuOpen); if (menuOpen) { const f = tb.querySelector('.lb-tact button:not([disabled])'); if (f) f.focus(); } });
    q('[data-view]').forEach((x) => x.onclick = () => { showView(x.dataset.view); const w = box.querySelector('.lb2'); if (w && w.getBoundingClientRect().top < 0) window.scrollTo(0, window.scrollY + w.getBoundingClientRect().top - 60); });
    q('[data-mt]').forEach((x) => { x.onclick = () => { showMp(x.dataset.mt); if (isPhone()) showView(viewOfMp(x.dataset.mt)); x.focus(); };
      x.onkeydown = (e) => { const all = [...q('[data-mt]')], i = all.indexOf(x), t = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key]; if (t == null) return; e.preventDefault(); const n = all[(t + all.length) % all.length]; showMp(n.dataset.mt); if (isPhone()) showView(viewOfMp(n.dataset.mt)); n.focus(); }; });
    q('[data-act="tmenu"]').forEach((x) => x.onclick = () => { if (tmOpen) { closeTm(false); return; } tmOpen = true; const t = x.closest('.lb-tm'); t.classList.add('open'); x.setAttribute('aria-expanded', 'true'); const f = t.querySelector('[data-tool]'); if (f) f.focus(); });
    q('.lb-tmm').forEach((m) => m.onkeydown = (e) => { const all = [...m.querySelectorAll('[data-tool]')], i = all.indexOf(document.activeElement), t = { ArrowDown: i + 1, ArrowUp: i - 1 }[e.key]; if (t == null || i < 0) return; e.preventDefault(); all[(t + all.length) % all.length].focus(); });
    q('[data-tool]').forEach((x) => x.onclick = () => openTool(x.dataset.tool));
    q('[data-act="toolx"]').forEach((x) => x.onclick = () => closeTool());
    q('[data-rt]').forEach((x) => x.onclick = () => { rtab = x.dataset.rt; draw(); });
    q('[data-rt]').forEach((x) => x.onkeydown = (e) => { const all = [...q('[data-rt]')], i = all.indexOf(x), t = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (t == null) return; e.preventDefault(); const n = all[(t + all.length) % all.length]; rtab = n.dataset.rt; draw(); const f = box.querySelector(`[data-rt="${rtab}"]`); if (f) f.focus(); });
    q('details[data-keep]').forEach((x) => x.ontoggle = () => { const k = x.dataset.keep, was = keepOpen.has(k); if (x.open) { keepOpen.add(k); keepOpen.delete(k + '-c'); } else { keepOpen.delete(k); keepOpen.add(k + '-c'); }
      if (x.classList.contains('lb-tool') && x.open && !was) { draw(); const s = box.querySelector(`details[data-keep="${k}"] > summary`); if (s) s.focus({ preventScroll: true }); } });
    q('[data-k]').forEach((x) => x.onchange = () => upd((b) => { const k = x.dataset.k; b[k] = Math.max(1, Math.min(k === 'lv' ? 99 : 50, +x.value || 1)); }));
    q('[data-lvb]').forEach((x) => x.onclick = () => upd((b) => { const k = x.dataset.lvb; b[k] = Math.max(1, Math.min(k === 'lv' ? 99 : 50, (+b[k] || 1) + (+x.dataset.dd))); }));
    q('[data-st]').forEach((x) => {
      x.onpointerdown = (e) => holdStart(x, e);
      x.onpointerup = () => holdEnd(true); x.onpointercancel = () => holdEnd(true); x.onlostpointercapture = () => holdEnd(true);
      x.onclick = (e) => { if (e.detail > 0 && window.PointerEvent) return; upd((b) => stepStat(b, x.dataset.st, +x.dataset.dd)); };
    });
    q('[data-act="recst"]').forEach((x) => x.onclick = () => upd((b) => { const nb = seed(b.job, b.lv); b.base = nb.base; }));
    q('[data-pk]').forEach((x) => x.onclick = () => { const k = x.dataset.pk;
      if (k === 'slot') { const sl = x.dataset.sl; selSl = sl; setMtab('eq'); if (isPhone()) view = 'eq'; draw();
        if (!B().eq[sl]) { pkEq(sl); return; }
        const p = box.querySelector('.lb-slp'); if (!p) return; const ed = box.querySelector('.lb-ed');
        if (isPhone()) { const w = box.querySelector('.lb2'); window.scrollTo(0, Math.max(0, w.getBoundingClientRect().top + window.scrollY - 70)); } else if (ed) ed.scrollTop = 0;
        const f = p.querySelector('[data-rf], .lb-ochb, [data-pk="row"]'); if (f) f.focus({ preventScroll: true }); }
      else if (k === 'eq') { const sl = x.dataset.sl; if (selSl !== sl) { selSl = sl; draw(); } pkEq(sl); }
      else if (k === 'row') pkRow(x.dataset.sl); else if (k === 'card') pkCard(+x.dataset.ci); else if (k === 'art') pkArt(+x.dataset.ai2); else if (k === 'food') pkFood(x.dataset.dr === '1'); else if (k === 'mon') pkMon(); else if (k === 'job') pkJob(); });
    q('[data-rowed]').forEach((x) => x.onclick = () => pkRow(selSl, +x.dataset.rowed));
    q('[data-delrow]').forEach((x) => x.onclick = () => upd((b) => { b.rows.splice(+x.dataset.delrow, 1); }));
    q('[data-unequip]').forEach((x) => x.onclick = () => { const sl = x.dataset.unequip; selSl = null; upd((b) => { E.swapSlot(b, sl, undefined); }); const t = box.querySelector(`.lb-slt[data-sl="${sl}"]`); if (t) t.focus({ preventScroll: true }); });
    q('[data-act="slx"]').forEach((x) => x.onclick = () => { const sl = selSl; selSl = null; draw(); const t = box.querySelector(`.lb-slt[data-sl="${sl}"]`); if (t) t.focus({ preventScroll: true }); });
    q('[data-rf]').forEach((x) => x.onclick = () => upd((b) => { const sl = selSl || 'weapon'; b.ref = Object.assign({ weapon: 0 }, b.ref || {}); b.ref[sl] = Math.max(0, Math.min(sl === 'weapon' ? 20 : 10, (b.ref[sl] || 0) + (+x.dataset.rf))); }));
    // รอบ P3: ช่องตัวเลข/ตัวเลือกแบบ path (dur.top · grade.weapon · taint.hat · ks.dot · stars.atk · pet · tgt.front)
    q('[data-p3]').forEach((x) => x.onchange = () => upd((b) => { const ks = x.dataset.p3.split('.'), last = ks.pop(); let o = b;
      for (const k of ks) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
      const v = x.tagName === 'SELECT' && !/^(grade|ks)$/.test(ks[0] || '') ? x.value : (x.value === '' ? null : +x.value);
      if (v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) delete o[last]; else o[last] = v; }));
    q('[data-p3r]').forEach((x) => x.onclick = () => upd((b) => { const k = x.dataset.p3r, a = (b.relics || []).slice(), i = a.indexOf(k); if (i >= 0) a.splice(i, 1); else a.push(k); b.relics = a; }));
    q('[data-wd]').forEach((x) => x.onchange = () => upd((b) => { const d = r.derived.wdmg.slice(); d[+x.dataset.wd] = +x.value || 1; b.wdmg = d; }));
    q('[data-skt]').forEach((x) => x.onclick = () => openSks(x.dataset.skt));
    q('[data-brn]').forEach((x) => x.onclick = () => pkRune(E.BASIC_ID, +x.dataset.brn));
    q('[data-brndel]').forEach((x) => x.onclick = () => upd((nb) => { const a = nb.runes && nb.runes[E.BASIC_ID]; if (!a) return; a[+x.dataset.brndel] = null; while (a.length && !a[a.length - 1]) a.pop(); if (!a.length) delete nb.runes[E.BASIC_ID]; }));
    q('button[data-card]').forEach((x) => x.onclick = () => upd((b) => { b.cards = (b.cards || []).slice(); b.cards[+x.dataset.card] = undefined; }));
    q('[data-unfood]').forEach((x) => x.onclick = () => upd((b) => { b.food = (b.food || []).filter((y) => y !== x.dataset.unfood); }));
    q('[data-tgn]').forEach((x) => x.onclick = () => upd((b) => { b.tgt = b.tgt || {}; b.tgt.n = +x.dataset.tgn; }));
    q('[data-tgboss]').forEach((x) => x.onclick = () => upd((b) => { b.tgt = b.tgt || {}; if (b.tgt.boss) delete b.tgt.boss; else b.tgt.boss = 1; }));
    q('[data-tgr]').forEach((x) => x.onchange = () => upd((b) => { b.tgt = b.tgt || {}; b.tgt.r = x.value === '' ? undefined : +x.value; }));
    q('[data-night]').forEach((x) => x.onclick = () => upd((b) => { if (x.dataset.night) b.night = x.dataset.night; else delete b.night; }));
    q('[data-alv]').forEach((x) => x.onchange = () => upd((b) => { b.artLv = Object.assign({}, b.artLv || {}); b.artLv[x.dataset.alv] = Math.max(1, Math.min(10, +x.value || 1)); }));
    q('[data-art]').forEach((x) => x.onclick = () => upd((b) => { b.arts = (b.arts || []).slice(); b.arts[+x.dataset.art] = null; }));
    q('[data-flagb]').forEach((x) => x.onclick = () => upd((b) => { const k = x.dataset.flagb; b[k] = b[k] ? 0 : 1; }));
    q('[data-rule]').forEach((x) => x.onchange = () => upd((b) => { b.rules = b.rules || {}; b.rules[x.dataset.rule] = x.checked ? 1 : 0; }));
    q('[data-x]').forEach((x) => x.onchange = () => upd((b) => { b.extra = b.extra || {}; const v = x.value === '' ? 0 : +x.value; if (v) b.extra[x.dataset.x] = v; else delete b.extra[x.dataset.x]; }));
    q('[data-pt]').forEach((x) => x.onchange = () => upd((b) => { b.party = b.party || {}; const k = x.dataset.pt; b.party[k] = k === 'mode' ? (x.value || undefined) : (x.value === '' ? (k === 'dmgIn' ? null : 0) : +x.value); }));
    q('[data-coat]').forEach((x) => x.onchange = () => upd((b) => { if (x.value) b.coat = x.value; else delete b.coat; }));
    q('[data-act="elrank"]').forEach((x) => x.onclick = () => {
      const el = box.querySelector('#lb-elr'), D0 = E.data(); let er; try { er = E.elementRank(B(), r.target); } catch (e) { el.innerHTML = '<p class="cap">คำนวณไม่สำเร็จ</p>'; return; }
      el.innerHTML = `<ol class="lb-elr">${er.list.map((y) => `<li><span>${elImg(y.el, 16)} ${esc(y.th)}</span><b class="mono">${fmt(y.dps)}</b><small class="mono ${y.d > 0.0005 ? 'up' : y.d < -0.0005 ? 'dn' : ''}">${Math.abs(y.d) < 0.0005 ? '=' : pct(y.d)}</small><button type="button" class="lb-ap" data-usecoat="${y.el}">ใช้</button></li>`).join('')}</ol><p class="cap">ดาเมจ/วิ กับ ${esc(er.target.name)} เมื่อเคลือบแต่ละธาตุ เทียบกับตอนนี้ (${esc(D0.elTh[B().coat || r.derived.atkEl] || '')})</p>`;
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
    q('[data-act="copyab"]').forEach((x) => x.onclick = () => { const k0 = cur; setSlot(k0 === 'A' ? 'B' : 'A', B()); cur = k0; draw(); });
    q('[data-save]').forEach((x) => x.onclick = () => { const st = store.get(); st.pre = st.pre || []; const j = E.job(B().job); st.pre[+x.dataset.save] = { name: j.n + ' Lv ' + B().lv + ' (' + new Date().toLocaleDateString('th-TH') + ')', b: shareable(B()) }; store.set(st); draw(); });
    q('[data-load]').forEach((x) => x.onclick = () => { const st = store.get(), p = (st.pre || [])[+x.dataset.load]; if (p) { try { setSlot(cur, p.b); } catch (e) { /* (a broken preset is skipped) */ } } });
    q('[data-act="share"]').forEach((x) => x.onclick = () => {
      const url = location.href.split('#')[0] + '#lab=' + E.encode(shareable(B())), m = box.querySelector('#lb-shmsg');
      const ok = () => { dlMsg = '<span>คัดลอกลิงก์แชร์แล้ว · บิลด์อยู่ในลิงก์เอง ไม่ได้ส่งไปไหน</span>'; dlUntil = Date.now() + 2600; toast(dlMsg, 2600); };
      const fail = () => { m.textContent = 'คัดลอกไม่ได้ ลองคัดลอกลิงก์นี้เอง: ' + url; };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, fail); else fail();
    });
    q('[data-act="undo"]').forEach((x) => x.onclick = undo); q('[data-act="redo"]').forEach((x) => x.onclick = redo);
    q('[data-act="repick"]').forEach((x) => x.onclick = () => drawPick());
    wirePull(box);
    wireSearch();
  }

  root.LabUI = { mount, refresh: () => box && loaded && draw(), current: () => B() };
})(typeof window !== 'undefined' ? window : globalThis);
