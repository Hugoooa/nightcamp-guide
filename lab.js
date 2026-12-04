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
  const LabEngine = (() => {
    let D = null, J = {}, MON = {};
    function setData(d) {
      D = d; J = {}; MON = {};
      d.jobs.forEach((j) => { J[j.id] = j; });
      d.mons.forEach((m, i) => { m.key = m.id + '@' + i; MON[m.key] = m; });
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
        .map((r) => ({ s: r.s, k: r.k, v: n(r.v, -1e4, 1e4, 0), sub: ST.includes(r.sub) ? r.sub : undefined }));
      const rv0 = o(b.rv); b.rv = {}; SLOTS.forEach((sl) => { const x = o(rv0[sl]), y = {}; for (const k in x) if (/^[a-zA-Z_]+$/.test(k)) y[k] = n(x[k], -1e4, 1e4, 0); if (Object.keys(y).length) b.rv[sl] = y; });
      b.ref = { weapon: n(o(b.ref).weapon, 0, 20, 0) | 0 };
      const rn0 = o(b.runes); b.runes = {}; for (const k in rn0) if (D.sk[k] && Array.isArray(rn0[k])) b.runes[k] = rn0[k].filter((x) => Array.isArray(x) && D.runes.some((R0) => R0.n === x[0])).slice(0, 2).map((x) => [x[0], n(x[1], 0, 2, 0) | 0]);
      b.cards = (Array.isArray(b.cards) ? b.cards : []).slice(0, 3).map((x) => (D.cards.some((c) => c.id === x) ? x : undefined));
      const pb0 = o(b.pbuf); b.pbuf = {}; for (const k in pb0) if (D.sk[k]) b.pbuf[k] = n(pb0[k], 0, D.sk[k].max, 0) | 0;
      const ex0 = o(b.extra); b.extra = {}; for (const k in ex0) if (/^[a-zA-Z_]+$/.test(k)) { const v = n(ex0[k], -1e4, 1e4, 0); if (v) b.extra[k] = v; }
      const p = o(b.party); b.party = { n: n(p.n, 1, 5, 1) | 0, hurt: n(p.hurt, 0, 5, 1) | 0, hpF: n(p.hpF, 0, 1e7, 0), thr: n(p.thr, 10, 100, 90),
        dmgIn: p.dmgIn == null || p.dmgIn === '' ? null : n(p.dmgIn, 0, 1e7, null), mode: ['heal', 'dmg'].includes(p.mode) ? p.mode : undefined };
      const t = o(b.tgt); b.tgt = { mode: t.mode === 'mon' && MON[t.key] ? 'mon' : 'dummy', key: MON[t.key] ? t.key : '', n: n(t.n, 1, 5, 1) === 5 ? 5 : 1 };
      b.mir = b.mir ? 1 : 0; b.awake = b.awake ? 1 : 0; b.rules = { prMatk: o(b.rules).prMatk === 0 ? 0 : 1 };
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

    // ---------------- gear ----------------
    function gearOf(b) {
      const g = {}, worn = [], setN = {};
      let W = null;
      for (const sl of SLOTS) {
        const id = b.eq && b.eq[sl]; const it = id && D.items[id]; if (!it) continue;
        worn.push({ sl, id, it });
        add(g, it.st); if (b.rv && b.rv[sl]) add(g, b.rv[sl]); // (ค่าสุ่มของชิ้นนี้ เช่น HP −4)
        if (sl === 'weapon') W = it;
        if (it.set) setN[it.set] = (setN[it.set] || 0) + 1;
      }
      return { g, worn, W, setN };
    }

    // ---------------- every mod, with where it came from ----------------
    function modsOf(b, gear) {
      const m = {}, src = [];
      const put = (o, from, k0) => { if (!o) return; add(m, o, k0); for (const k in o) if (o[k]) src.push({ k, v: o[k] * (k0 || 1), from }); };
      const j = J[b.job], wt = gear.W && gear.W.wt;
      // passives of every skill the character has
      for (const id of j.sk) {
        const s = sk(id), lv = lvOf(b, id); if (!s || !lv) continue;
        if (s.pass) put(at(s.pass, lv), s.n);
        if (s.passW && wt && s.passW[wt]) put(at(s.passW[wt], lv), s.n);
      }
      // own buffs (on unless switched off) and friends' buffs (pbuf), blessing family never adds up
      const bufs = {};
      for (const id of j.sk) { const s = sk(id), lv = lvOf(b, id); if (s && s.k === 'buff' && lv && !(b.buffOff || []).includes(id) && (s.buff || s.buffW)) bufs[id] = { lv, who: 'self' }; }
      for (const id in (b.pbuf || {})) { const lv = b.pbuf[id] | 0; if (lv > 0 && sk(id) && (!bufs[id] || bufs[id].lv < lv)) bufs[id] = { lv, who: 'friend' }; }
      if (bufs.bi_clementia) delete bufs.blessing;
      if (bufs.bi_canto) delete bufs.pr_agi;
      for (const id in bufs) {
        const s = sk(id), lv = bufs[id].lv;
        let o = s.buff ? at(s.buff, lv) : (s.buffW && wt && s.buffW[wt] ? at(s.buffW[wt], lv) : null);
        if (!o) continue;
        o = Object.assign({}, o);
        if (s.p4 && b.rules && !b.rules.prMatk) delete o.matk; // (ก่อนแพตช์ 4 ธ.ค.)
        if (id === 'bi_clementia' || id === 'bi_canto') { const ex = Math.floor((bufs[id].who === 'self' ? b.jlv : 0) / 10); for (const k of ['str', 'int', 'dex', 'agi']) if (o[k]) o[k] += ex; }
        put(o, s.n + (bufs[id].who === 'friend' ? ' (เพื่อน)' : ''));
      }
      // gear option rows
      for (const r of (b.rows || [])) {
        if (!r || !r.k) continue;
        const k = r.k === 'stat' ? r.sub : r.k === 'resBoss' ? 'rboss' : r.k;
        if (k) put({ [k]: +r.v || 0 }, 'ออฟ ' + ((D.opts[r.k] && D.opts[r.k].th) || r.k));
      }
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
      put(b.extra, 'ใส่เอง (อื่น ๆ)');
      return { m, src };
    }

    // ---------------- derived numbers (season-2 sheet, as online) ----------------
    function derive(b) {
      const j = J[b.job], L = b.lv | 0, gear = gearOf(b), { m, src } = modsOf(b, gear), g = gear.g, sw = D.sw;
      const W = gear.W || { wt: (j.wt && j.wt[0]) || 'sword', dmg: [1, 1] };
      const wdmg = (b.wdmg && b.wdmg.length === 2 && b.wdmg[0] > 0) ? b.wdmg : (W.dmg || [1, 1]);
      const wt = W.wt || 'sword';
      const S = {};
      ST.forEach((k) => { S[k] = (b.base[k] || 5) + (g[k] || 0) + (m[k] || 0); });
      const ranged = !!(W.rg && ['bow', 'xbow', 'pistol', 'shotgun'].includes(wt));
      const main = ranged ? 'dex' : 'str';
      const lvM = lvOf(b, 'mastery'), lvBody = lvOf(b, 'body'), lvMind = lvOf(b, 'mind');
      const batk = Math.round(sw.atk * eff(S[main], L) + sw.lv * L + lvM * 4 + (m.batk || 0));
      const magicW = !!W.mg;
      const watk = magicW ? wdmg.slice() : wdmg.map((x) => Math.round(x * (sw.w1[wt] || 1)));
      const blessK = b.mir ? 1.15 : 1;
      const atkMul = (1 + (g.atk || 0) + (m.atk || 0) / 100) * blessK;
      const skillMul = 1 + (g.skill || 0) + (m.skill || 0) / 100;
      // MATK: (1.6 eff(INT) + 0.6 L) ±10% + weapon dmg × wm, × (1 + MATK%) — matched the live sheet 2 Dec (416–518)
      const M = sw.matk * eff(S.int, L) + sw.lv * L;
      const wm = magicW ? 1 : ((sw.wm && sw.wm[wt]) || 0);
      const wavg = (wdmg[0] + wdmg[1]) / 2, a0 = D.starter[wt] || 0;
      const wpct = !magicW && wm > 0 && a0 ? (20 * Math.max(0, wavg / a0 - 1) + 4 * ((b.ref && b.ref.weapon) || 0)) * wm : 0;
      const mm = (1 + ((m.matk || 0) + wpct) / 100) * blessK;
      const matk = [Math.round((M * (1 - sw.matkRoll) + wdmg[0] * wm) * mm), Math.round((M * (1 + sw.matkRoll) + wdmg[1] * wm) * mm)];
      // บวกตรงท้ายสูตร (s2sheet.js apply): ชำนาญคทา + ถือคทา/ลูกแก้ว = ATK ตัว × 2% × เลเวล · ตะเกียงแกว่ง + ถือตะเกียง = AGI ทั้งหมด
      const smLv = lvOf(b, 'mg_staffmastery'), lsLv = lvOf(b, 'wl_swing');
      if (smLv > 0 && (wt === 'staff' || wt === 'orb')) { const a = Math.round(batk * 0.02 * smLv); matk[0] += a; matk[1] += a; }
      if (lsLv > 0 && wt === 'lantern') { const a = Math.round(Math.max(0, S.agi)); matk[0] += a; matk[1] += a; }
      // HP / SP (season-1 frame, the S2 VIT soft cap on top) — matched the live sheet 2 Dec (HP 1,592 · SP 2,022)
      const hp1 = Math.round((35 + L * j.hp + L * L * 0.04) * (1 + S.vit / 100) * (1 + lvBody * 0.02)) + (g.hp || 0) + (m.hp || 0);
      const hp2 = Math.round(hp1 * (1 + sw.hp * eff(S.vit, L)) / (1 + sw.hp * S.vit));
      const maxHp = Math.round(hp2 * (1 + (m.hpPct || 0) / 100));
      const sp1 = Math.round((10 + L * j.sp + L * L * 0.01) * (1 + S.int / 100) * (1 + lvMind * 0.02)) + (g.sp || 0) + (m.sp || 0);
      const maxSp = Math.round(sp1 * (1 + (m.spPct || 0) / 100));
      const crit = Math.round(1 + sw.crit * eff(S.luk, L) + ((g.crit || 0) + 0) * 100 + (m.crit || 0));
      const aspdMul = Math.min(sw.allAspdCap, Math.min(sw.aspdCap, 1 + sw.aspd * eff(S.agi, L)) * (1 + (m.aspd || 0) / 100 + (g.spd || 0)));
      const cdr = Math.min(0.6, (g.cdr || 0) + (m.cdr || 0) / 100);
      const castRed = Math.min(60, (m.castRed || 0) + (m.cast || 0));
      const acdCut = Math.min(0.5, cdr + (m.acd || 0) / 100);
      const healK = 1 + (m.heal || 0) / 100;
      const elDmg = {}; for (const k in m) if (k.startsWith('el_')) elDmg[k.slice(3)] = m[k];
      return {
        job: j, L, S, cap: cap(L), eff: ST.reduce((o, k) => (o[k] = eff(S[k], L), o), {}), W, wt, wdmg, ranged, magicW,
        batk, watk, atkMul, skillMul, M, wm, wpct, mm, matk, matkAvg: (matk[0] + matk[1]) / 2, blessK,
        maxHp, maxSp, hit: L + S.dex + (g.hit || 0) + (m.hit || 0), crit: Math.min(100, crit), critDmg: Math.min(100, m.critDmg || 0),
        aspdMul, cdr, castRed, castFixed0: !!m.castFixed0, acdCut, healK, elDmg, pierceDef: m.pierceDef || 0, pierceMdef: m.pierceMdef || 0,
        taken: Math.min(80, m.taken || 0), def: Math.min(90, (g.def || 0) + (m.def || 0)), vsDark: m.vsDark || 0, leech: m.leech || 0,
        mods: m, src, gear, lv: { mastery: lvM, body: lvBody, mind: lvMind },
      };
    }

    // ---------------- the target ----------------
    function baseHp(lv) { const A = D.hpA; let i = 0; while (i < A.length - 2 && A[i + 1][0] < lv) i++; const [l0, h0] = A[i], [l1, h1] = A[i + 1]; return Math.round((h0 + (h1 - h0) * (lv - l0) / (l1 - l0)) / 5) * 5; }
    function targetOf(b) {
      const t = b.tgt || {}; let lv = b.lv, el = 'neutral', K = [1, 1, 1, 1, 1], ar = null, n = t.n || 1, name = 'หุ่นทดสอบ', map = '';
      if (t.mode === 'mon' && MON[t.key]) { const mo = MON[t.key]; lv = Math.round((mo.lv[0] + mo.lv[1]) / 2); el = mo.el; K = mo.k; ar = mo.ar; name = mo.n; map = mo.map; }
      const [defK, mdefK, agiK, hpK, atkK] = K;
      return { name, map, lv, el, ar, n, def: Math.min(60, Math.round(defK * lv * 0.4)), vdef: Math.round(defK * lv * 0.3),
        mdef: Math.min(60, Math.round(mdefK * lv * 0.3)), imdef: Math.round(lv * 0.2), flee: Math.round(lv + lv * agiK),
        hp: Math.round(hpK * baseHp(lv)), atk: atkK * (6 + 2.2 * lv), dummy: t.mode !== 'mon' };
    }
    function elMod(el, def, innate) {
      if (innate && INNATE[el] === def) return 1.5;
      const i = D.el.indexOf(el || 'neutral'), k = D.el.indexOf(def || 'neutral');
      return Math.max(0, (D.et[i < 0 ? 0 : i][k < 0 ? 0 : k]) / 100);
    }

    // ---------------- one hit (expected value), with every step labelled ----------------
    function hitOf(d, tg, o) {
      // o: {mul, el, magic, skill, sid, ro, c3, label}
      const steps = [], el = o.el || (o.magic ? 'neutral' : (d.W.el || 'neutral'));
      const innate = !!o.sid && sk(o.sid) && sk(o.sid).el === el;
      const mod = elMod(el, tg.el, innate);
      const elk = 1 + (d.elDmg[el] || 0) / 100;
      const ark = tg.ar && D.arm.k[tg.ar] ? (o.magic ? D.arm.k[tg.ar].magic : 1) : 1;
      let v;
      if (o.magic) {
        v = d.matkAvg; steps.push(['MATK เฉลี่ย', Math.round(v)]);
        v *= o.mul; steps.push(['× สกิล ' + Math.round(o.mul * 100) + '%', Math.round(v)]);
        if (o.skill && d.skillMul !== 1) { v *= d.skillMul; steps.push(['× พลังสกิล ' + d.skillMul.toFixed(2), Math.round(v)]); }
        if (o.ro && o.ro !== 1) { v *= o.ro; steps.push(['× ตัวคูณแฝงของสกิล ' + o.ro, Math.round(v)]); }
        v *= mod; steps.push(['× ธาตุ ' + (D.elTh[el] || el) + '→' + (D.elTh[tg.el] || tg.el) + ' ' + Math.round(mod * 100) + '%', Math.round(v)]);
        if (elk !== 1) { v *= elk; steps.push(['× ดาเมจธาตุ +' + (d.elDmg[el] || 0) + '%', Math.round(v)]); }
        if (ark !== 1) { v *= ark; steps.push(['× เกราะ ' + tg.ar + ' (เวท) ' + ark, Math.round(v)]); }
        const md = tg.mdef * (1 - Math.min(100, d.pierceMdef) / 100);
        v = v * (1 - md / 100) - tg.imdef; steps.push(['× MDEF มอน ' + Math.round(md) + '% − ' + tg.imdef, Math.round(v)]);
        v = mod > 0 ? Math.max(1, v) : 0;
      } else {
        const lo = d.watk[0] + (d.watk[1] - d.watk[0]) * Math.min(0.9, d.S.dex / 120), wroll = (lo + d.watk[1]) / 2;
        const A = (d.batk + wroll) * d.atkMul * o.mul * (o.skill ? d.skillMul : 1) * mod * elk * (o.ro || 1);
        steps.push(['ATK ตัว ' + d.batk + ' + อาวุธเฉลี่ย ' + Math.round(wroll), Math.round(d.batk + wroll)]);
        if (d.atkMul !== 1) steps.push(['× ATK% ' + d.atkMul.toFixed(2), Math.round((d.batk + wroll) * d.atkMul)]);
        steps.push(['× สกิล ' + Math.round(o.mul * 100) + '%' + (o.ro && o.ro !== 1 ? ' × แฝง ' + o.ro : '') + ' × ธาตุ ' + Math.round(mod * 100) + '%', Math.round(A)]);
        const pc = Math.min(1, d.crit / 100), ph = Math.max(5, Math.min(100, 80 + d.hit - tg.flee)) / 100;
        const def = tg.def * (1 - Math.min(100, d.pierceDef) / 100);
        const norm = Math.max(1, A * (1 - def / 100) - tg.vdef), cr = A * 1.4 * (1 + d.critDmg / 100);
        v = mod > 0 ? pc * cr + (1 - pc) * ph * norm : 0;
        steps.push(['คริ ' + Math.round(pc * 100) + '% (×1.4 ไม่โดนเกราะ) · ตีโดน ' + Math.round(ph * 100) + '% · DEF มอน ' + Math.round(def) + '% − ' + tg.vdef, Math.round(v)]);
      }
      if (o.c3 && o.c3 !== 1) { v *= o.c3; steps.push(['× พลังขั้น 3 ' + o.c3.toFixed(3), Math.round(v)]); }
      return { v, steps };
    }

    // ---------------- timing ----------------
    function castT(d, id, runes) {
      const s = sk(id); const base = s.ct || 0; if (!base) return 0;
      let t = base * (0.8 * Math.max(0, 1 - d.S.dex / 150) + (d.castFixed0 ? 0 : 0.2)) * (1 - d.castRed / 100);
      return t < 0.05 ? 0 : t;
    }
    function clsOf(s) { return s.cls || (s.k === 'buff' ? 'buff' : s.ult ? 'B' : (s.cd || 0) >= 8 ? 'a' : 's'); }
    function delayOf(d, id, rf) {
      const s = sk(id), c = clsOf(s), magic = ['magic', 'heal', 'debuff'].includes(s.ty);
      let a = (ACD_CLS[c] || [0.5, 0.5])[magic ? 0 : 1];
      if (a === 'p') a = Math.max(0.25, Math.min(0.7, 0.7 / d.aspdMul));
      if (a === 'pa') a = Math.max(0.35, Math.min(0.9, 0.9 / d.aspdMul));
      let k = 1 - d.acdCut; if (rf) { if (rf.acd) k *= 1 - rf.acd / 100; if (rf.acdUp) k *= 1 + rf.acdUp / 100; }
      return +(a * k).toFixed(2);
    }
    function cdOf(d, id, rf) { const s = sk(id); let c = (s.cd || 0) * (1 - d.cdr); if (rf && rf.cd) c *= 1 - rf.cd / 100; return c; }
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
    const HEALS = {
      // (target maxHp share, MATK share, uses healK, K.heal so it feeds faith, who, conf)
      pr_heal: (d, lv) => ({ hp: at(sk('pr_heal').heal, lv) / 100, mk: 1.2 + 0.25 * lv, hk: false, kh: false, conf: 'c' }),
      bi_heal: (d, lv) => ({ hp: 0.10, mk: 1.5 + 0.3 * lv, hk: true, kh: true, conf: 'e' }),
      bi_sanctuary: (d, lv) => ({ hp: at(sk('bi_sanctuary').heal, lv) / 100, mk: 0, hk: true, kh: true, pulses: 16, every: 0.5, conf: 'e' }),
      bi_miracle: () => ({ hp: 0.6, mk: 0, hk: true, kh: true, conf: 'c' }),
      pal_layhands: (d, lv) => ({ hp: (at(sk('pal_layhands').heal, lv) || 0) / 100, mk: 0, hk: true, kh: true, conf: 'e' }),
      ws_burst: (d, lv) => ({ hp: 0, mk: 1.2 + 0.2 * lv, hk: true, kh: true, conf: 'e' }),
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
      const s = sk(id), lv = lvOf(b, id), rf = runeFx(b, id), c3 = c3Of(b, id);
      const out = { id, n: s.n, lv, heal: null, dmg: 0, hitsEach: [], steps: [], conf: s.mulEst ? 'e' : 'c', notes: [], rf };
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
        out.steps = h.steps.concat([[(hits > 1 ? hits + ' ครั้ง × ' : '') + targets + ' ตัว' + (dmgK !== 1 ? ' × รูน ' + dmgK.toFixed(2) : ''), Math.round(out.dmg)]]);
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
        out.heal = { hp: f.hp, mk: f.mk, mkv: d.matkAvg * f.mk, k: healK * pk * (id === 'pr_heal' && b.awake && D.c3[b.job] && D.c3[b.job].perk ? 1 + D.c3[b.job].perk.heal / 100 : 1),
          kh: f.kh, pulses: f.pulses || 1, every: f.every || 0, one: !!f.one, conf: f.conf, healK, pk };
        if (c3 && c3.E.fx === 'heal') out.heal.extra = { n: c3.n, amt: d.matkAvg * (0.6 + c3.lv * 0.06) * d.healK * (c3.big ? 1.3 : 1), name: sk(c3.E.id).n, lv: c3.lv };
      }
      return out;
    }

    // ---------------- 60-second rotation, the party's HP and the Star Saint's faith ----------------
    function autoList(b) {
      const j = J[b.job];
      const act = j.sk.filter((id) => { const s = sk(id); return s && (s.k === 'active' || s.k === 'buff') && lvOf(b, id) > 0 && !['q', 'e'].includes(id) && !/^wp_/.test(id); });
      let order = Array.isArray(b.auto) ? b.auto.filter((id) => act.includes(id)) : null;
      if (!order || !order.length) {
        const score = (id) => { const s = sk(id); if (HEALS[id]) return 3; if (s.k === 'buff') return 2; return 1 + (at(s.mul, lvOf(b, id)) || 0) / 100; };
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
      const ready = {}, buffEnd = {}, pend = [];
      let t = 0, free = 0, basicT = 0, basicN = 0;
      const faithOn = d.job.id === 'starsaint' && lvOf(b, 'ss_faith') > 0;
      let faith = 0, busy = false, judg = 0, judgDmg = 0, extraHealOut = 0, extraHealGot = 0;
      const judgHit = faithOn ? hitOf(d, tg, { mul: at(sk('ss_faith').mul, lvOf(b, 'ss_faith')), el: 'holy', magic: true, skill: true, sid: 'ss_faith', ro: 1 }) : null;
      const heal = (who, amt, kh, row) => {
        const got = Math.max(0, Math.min(amt, who.mx - who.hp)); who.hp += got;
        if (row) { row.healOut += amt; row.healGot += got; }
        if (kh && faithOn) {
          const f = 3 + Math.max(0, amt - got) / who.mx * 100; faith = Math.min(100, faith + f); if (row) row.faith += f;
          // (one judgment at a time: p._ssBusy in class3_skills_c.js, faith goes back to 0 when it lands)
          if (faith >= 100 && !busy) { busy = true; pend.push({ at: t + 0.2, fn: () => { busy = false; faith = 0; judg++; judgDmg += judgHit.v * Math.min(Math.max(1, tg.n), 3); } }); }
        }
        return got;
      };
      const someoneLow = () => mem.some((x) => x.hp < x.mx * thr);
      const sw = (d.W.sw || 0.64) / ((d.W.as || 1) * d.aspdMul);
      // (BASIC_JOB: ขั้น 3 ใช้ค่าของอาชีพขั้น 2 ก่อนหน้า ขั้น 2 ไม่เอาค่าของขั้น 1 — rotiming.js)
      const bj = D.basicJob, k2 = d.job.t >= 3 ? bj[d.job.path[d.job.path.length - 2]] : undefined;
      const basicK = 1.05 * (bj[d.job.id] ?? k2 ?? 1);
      const basicHit = hitOf(d, tg, { mul: basicK, magic: false, skill: false, el: d.W.el || 'neutral' });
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
          if (mode !== 'heal' && t >= basicT) { basicN++; basicT = t + sw; free = t + Math.min(sw, 0.25); }
          continue;
        }
        const m = M[pick], s = sk(pick), rf = m.rf, ct = castT(d, pick), de = delayOf(d, pick, rf), cd = cdOf(d, pick, rf);
        m.casts++; const tl = t + ct;
        free = tl + de; ready[pick] = t + Math.max(cd, 0) + ct;
        if (s.k === 'buff') { buffEnd[pick] = tl + (at(s.dur, m.lv) || 60); continue; }
        if (m.dmg) m.dmgT += m.dmg;
        if (m.heal) {
          const H = m.heal, targets = H.one ? [mem.reduce((a, c) => (c.hp / c.mx < a.hp / a.mx ? c : a), mem[0])] : mem;
          for (let p = 0; p < H.pulses; p++) {
            pend.push({ at: tl + p * H.every, fn: () => { for (const w of targets) heal(w, (w.mx * H.hp + H.mkv) * H.k, H.kh, m); } });
          }
          if (H.extra) for (let e = 0; e < H.extra.n; e++) pend.push({ at: tl + e * 0.35, fn: () => { for (const w of mem) { const a = H.extra.amt, g = heal(w, a, true, null); extraHealOut += a; extraHealGot += g; } } });
        }
      }
      pend.sort((x, y) => x.at - y.at).forEach((p) => { if (p.at <= T + 1) p.fn(); });
      const rows = list.map((id) => M[id]).filter((m) => m.casts > 0);
      return { rows, basicN, basicHit, sw, judg, judgDmg, judgHit, extraHealOut, extraHealGot, inc, mode, mem, faithOn, list };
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
      if (d.leech > 0) { const dps0 = rows.reduce((a, r) => a + r.dps, 0); rows.push({ id: 'leech', n: 'ดูดเลือดจากออฟ', casts: 0, dps: 0, hps: dps0 * d.leech / 100, conf: 'e', steps: [], notes: ['ดาเมจ × ' + d.leech + '% (ประมาณ)'] }); }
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
      return { dps, hps, hpsCap, rows, derived: d, target: tg, sim: { judg: sim.judg, inc: sim.inc, mode: sim.mode, list: sim.list },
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
      const m = String(text || '').trim().match(/NCLAB1:([A-Za-z0-9+/=_-]+)/); if (!m) throw new Error('ไม่พบรหัส NCLAB1');
      const p = decode(m[1]);
      if (!J[p.job]) throw new Error('ไม่รู้จักอาชีพ ' + p.job);
      const b = defaultBuild(p.job, p.lv);
      b.jlv = p.jobLv || 1; b.base = Object.assign(b.base, p.base || {}); b.sk = Object.assign({}, p.skills || {});
      b.eq = {}; for (const k of SLOTS) if (p.equip && p.equip[k] && D.items[p.equip[k]]) b.eq[k] = p.equip[k];
      b.rows = []; for (const r of (p.rows || [])) b.rows.push({ s: r.s, k: r.k, v: r.v, sub: r.sub });
      if (p.rv) b.rv = p.rv;
      if (p.wdmg) b.wdmg = p.wdmg;
      if (p.ref) b.ref = { weapon: p.ref };
      if (p.hotbar) { const ord = []; for (const k of ['q', 'e', 'r', 'f', '3', '4', '5', '6', '2:q', '2:e', '2:r', '2:f', '2:3', '2:4', '2:5', '2:6']) { const id = p.hotbar[k]; if (id && sk(id) && !ord.includes(id)) ord.push(id); } b.auto = ord; }
      b.live = p.sheet || null;
      return norm(b);
    }
    const GAME_LINE = "(()=>{const p=__nc.game.player,s=p.sheet||p.d||{},wu=p.wu||{},rows=[],rv={};for(const sl in wu){const it=(p.bag||[]).find(x=>x.u===wu[sl]);if(it&&it.rows)for(const r of it.rows)rows.push({s:sl,k:r.k,v:r.v,sub:r.sub});if(it&&it.rv)rv[sl]=it.rv}const w=(p.bag||[]).find(x=>x.u===wu.weapon);const o={job:p.job,lv:p.lv,jobLv:p.jobLv,base:p.base,skills:p.skills,equip:p.equip,rows,rv,hotbar:p.hotbar,ref:w&&w.ref||0,wdmg:(p.d&&p.d.watk)||null,sheet:{matk:s.matk,maxHp:s.maxHp,healK:s.healK,int:s.int}};const t='NCLAB1:'+btoa(unescape(encodeURIComponent(JSON.stringify(o))));(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>alert('คัดลอกรหัสบิลด์แล้ว เอาไปวางในห้องแล็บ'),()=>prompt('คัดลอกข้อความนี้ไปวางในห้องแล็บ',t))})()";

    return { setData, data, derive, compute, suggest, targetOf, castModel, defaultBuild, lvOf, skillPts, ptsAt, spent, cost1, cap, eff,
      encode, decode, fromGame, GAME_LINE, friendHp, norm, swapSlot, CONF, SLOTS, ST, autoList, jobs: () => D.jobs, job: (id) => J[id], sk, mons: () => D.mons };
  })();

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

  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }, set(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* (private mode) */ } } };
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
    let job = 'starsaint'; try { const nl = JSON.parse(localStorage.getItem('nc_last') || 'null'); if (nl && E.job(nl.job)) job = nl.job; } catch (e) { /* */ }
    return seed(job, 60);
  }
  function seed(job, lv) {
    const b = E.defaultBuild(job, lv); lv = b.lv;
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
    load(() => { if (!slots.A) slots.A = startBuild(); if (!slots.B) slots.B = JSON.parse(JSON.stringify(slots.A)); draw(); });
  }

  function draw() {
    const b = B(); let r;
    try { r = E.compute(b); } catch (e) { box.innerHTML = '<p class="empty">คำนวณไม่สำเร็จ: ' + esc(e.message) + '</p>'; return; }
    const o = slots[cur === 'A' ? 'B' : 'A'], ro = o ? E.compute(o) : null;
    const d = r.derived, j = d.job;
    sugCache = null;
    box.innerHTML = `
    <div class="lb">
      <aside class="lb-sum" aria-label="สรุปบิลด์">
        <div class="lb-ab" role="group" aria-label="ช่องบิลด์">${['A', 'B'].map((k) => `<button type="button" class="lb-slot" data-slot="${k}" aria-pressed="${k === cur}">บิลด์ ${k}</button>`).join('')}</div>
        <div class="lb-who"><b>${esc(j.n)}</b> <span class="mono">Lv ${esc(b.lv)} · Job ${esc(b.jlv)}</span></div>
        <div class="lb-big"><div><span>ดาเมจ/วิ</span><b class="mono">${fmt(r.dps)}</b>${ro ? dl(r.dps, ro.dps) : ''}</div>${r.sim.inc > 0 ? `<div><span>ฮีล/วิ</span><b class="mono">${fmt(r.hps)}</b>${ro ? dl(r.hps, ro.hps) : ''}</div>` : `<div><span>ฮีลเต็มกำลัง/วิ</span><b class="mono">${fmt(r.hpsCap)}</b>${ro ? dl(r.hpsCap, ro.hpsCap) : ''}</div>`}</div>
        <button type="button" class="lb-more" aria-expanded="false">ดูค่าอื่น ▾</button>
        <dl class="lb-kv">
          <div><dt>HP ${tagOf('v')}</dt><dd class="mono">${fmt(d.maxHp)}</dd></div>
          <div><dt>${d.job.main === 'int' || d.wm ? 'MATK' : 'ATK'} ${tagOf('v')}</dt><dd class="mono">${d.job.main === 'int' || d.wm ? d.matk[0] + '–' + d.matk[1] : (d.batk + '+' + d.watk[0] + '–' + d.watk[1])}</dd></div>
          <div><dt>พลังฮีล</dt><dd class="mono">×${d.healK.toFixed(2)}</dd></div>
          ${r.hpsCap ? `<div><dt>ฮีลเต็มกำลัง/วิ</dt><dd class="mono">${fmt(r.hpsCap)}${ro && ro.hpsCap ? ' ' + dl(r.hpsCap, ro.hpsCap) : ''}</dd></div>` : ''}
          <div><dt>เป้า</dt><dd>${esc(r.target.name)} Lv ${esc(r.target.lv)}${r.target.n > 1 ? ' ×' + esc(r.target.n) : ''}</dd></div>
          ${r.faith ? `<div><dt>ดาวพิพากษา</dt><dd class="mono">${r.faith.perMin} ครั้ง/นาที</dd></div>` : ''}
        </dl>
        <div class="lb-conf"><small>ความมั่นใจ ดาเมจ</small>${confBadge(r.conf.dps)}<small>ฮีล</small>${confBadge(r.conf.hps)}</div>
        ${b.live ? liveCmp(b.live, d) : ''}
        ${r.warnings.length ? `<ul class="lb-warn">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        <p class="cap">แต้มสเตตัสเหลือ <b class="mono">${r.statLeft}</b> · แต้มสกิลเหลือ <b class="mono">${r.skill.left}</b></p>
      </aside>
      <div class="lb-main">
        <section class="lb-card" aria-labelledby="lb-next"><h3 id="lb-next">ทำอะไรต่อให้แรงขึ้น</h3><div id="lb-sug" class="lb-sug"><button type="button" class="lb-btn" id="lb-sugbtn">คำนวณคำแนะนำ</button><span class="cap">ลองทุกทาง (อัปสกิล ย้ายแต้ม อาวุธ เซ็ต รูน ออโต้ อาหาร) แล้วเรียงตาม % ที่ได้</span></div></section>
        <section class="lb-card"><h3>ที่มาของตัวเลข</h3>${srcTable(r)}</section>
        <section class="lb-card"><h3>ตั้งค่าบิลด์</h3>${settings(b, r)}</section>
        ${ro ? `<section class="lb-card"><h3>เทียบ A/B</h3>${abTable(slots.A === b ? r : ro, slots.B === b ? r : ro)}</section>` : ''}
        <section class="lb-card"><h3>บันทึก · แชร์ · ดึงจากเกม</h3>${saveBox()}</section>
      </div>
    </div>`;
    wire(r);
    if (tab && box.querySelector(`[data-tab="${tab}"]`)) showTab(tab);
    setTimeout(runSuggest, 30);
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
    const tabs = [['char', 'ตัวละคร'], ['gear', 'ของ'], ['skill', 'สกิลและออโต้'], ['rune', 'รูน'], ['card', 'การ์ด'], ['buff', 'บัฟ/อาหาร/ปาร์ตี้'], ['tgt', 'เป้า']];
    return `<div class="lb-tabs" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="false">${n}</button>`).join('')}</div>
      <div class="lb-pane" data-pane="char">${paneChar(b, r)}</div><div class="lb-pane" data-pane="gear" hidden>${paneGear(b, r)}</div>
      <div class="lb-pane" data-pane="skill" hidden>${paneSkill(b, r)}</div><div class="lb-pane" data-pane="rune" hidden>${paneRune(b, r)}</div>
      <div class="lb-pane" data-pane="card" hidden>${paneCard(b)}</div><div class="lb-pane" data-pane="buff" hidden>${paneBuff(b, r)}</div>
      <div class="lb-pane" data-pane="tgt" hidden>${paneTgt(b, r)}</div>`;
  }
  function paneChar(b, r) {
    const d = r.derived, jobs = E.jobs();
    const opt = jobs.map((j) => `<option value="${j.id}" ${j.id === b.job ? 'selected' : ''}>${esc(j.n)} (ขั้น ${j.t})</option>`).join('');
    return `<div class="lb-f"><label>อาชีพ <select data-k="job">${opt}</select></label>
      <label>Base Lv <input type="number" min="1" max="99" value="${esc(b.lv)}" data-k="lv" class="mono"></label>
      <label>Job Lv <input type="number" min="1" max="50" value="${esc(b.jlv)}" data-k="jlv" class="mono"></label>
      <button type="button" class="lb-btn" data-act="recst">ใช้สเตตัสแนะนำของคู่มือ</button></div>
      <div class="sm-stats lb-st">${E.ST.map((s) => `<div class="sm-r"><span class="sm-n"><b>${SN[s]}</b><small>รวม ${Math.round(d.S[s])}</small></span>
        <button type="button" data-st="${s}" data-dd="-10">−10</button><button type="button" data-st="${s}" data-dd="-1">−</button>
        <span class="sm-v mono ${d.S[s] > d.cap ? 'over' : ''}">${b.base[s]}</span>
        <button type="button" data-st="${s}" data-dd="1">+</button><button type="button" data-st="${s}" data-dd="10">+10</button>
        <small class="cap">ผลจริง ${Math.round(d.eff[s] * 10) / 10}</small></div>`).join('')}</div>
      <p class="cap">เพดานสเตตัส Lv ${b.lv} = ${Math.round(d.cap * 100) / 100} (รวมของและบัฟ) เกินแล้วได้ผล 40% · ${tagOf('v')} MATK/HP/SP ตรงกับหน้าสเตตัสของเล็กจง 2 ธ.ค.</p>`;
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
    const rowOpts = (sl) => Object.entries(D0.opts).filter(([, o]) => o.on.includes(sl === 'weapon' ? 'W' : ['hat', 'glasses'].includes(sl) ? 'H' : sl.startsWith('acc') ? 'A' : 'D'));
    const sets = Object.keys(d.gear.setN).map((s) => `${esc(D0.sets[s] ? D0.sets[s].tx : s)} (${d.gear.setN[s]} ชิ้น)`);
    return `<div class="lb-gear">${E.SLOTS.map((sl) => `<label>${SLN[sl]} <select data-eq="${sl}">${itemOpts(sl, b)}</select></label>`).join('')}</div>
      <div class="lb-f"><label>ดาเมจอาวุธชิ้นนี้ (ต่ำ–สูง) <input type="number" data-wd="0" value="${esc(d.wdmg[0])}" class="mono"> – <input type="number" data-wd="1" value="${esc(d.wdmg[1])}" class="mono"></label>
      <label>ตีบวกอาวุธ +<input type="number" min="0" max="20" data-ref value="${esc((b.ref && b.ref.weapon) || 0)}" class="mono"></label></div>
      ${d.wpct ? `<p class="cap">คัมภีร์/อาวุธเวท: MATK +${Math.round(d.wpct * 10) / 10}% จากความแรงอาวุธเทียบอาวุธเริ่มต้น ${tagOf('v')}</p>` : ''}
      <p class="cap">เซ็ตที่ใส่: ${sets.length ? sets.join(' · ') : 'ไม่มี'}</p>
      <h4>ออฟ (สุ่ม) ของแต่ละชิ้น</h4>
      <div class="lb-rows">${(b.rows || []).map((x, i) => `<div class="lb-rw"><span>${SLN[x.s] || x.s}</span><span>${esc((D0.opts[x.k] && D0.opts[x.k].th) || x.k)}${x.sub ? ' ' + x.sub.toUpperCase() : ''}</span><b class="mono">+${esc(x.v)}</b><button type="button" data-delrow="${i}" aria-label="ลบแถว">ลบ</button></div>`).join('') || '<p class="cap">ยังไม่มีแถวออฟ</p>'}</div>
      <div class="lb-f"><select data-nr="s">${E.SLOTS.filter((s) => b.eq[s]).map((s) => `<option value="${s}">${SLN[s]}</option>`).join('')}</select>
        <select data-nr="k">${Object.entries(D0.opts).map(([k, o]) => `<option value="${k}">${esc(o.th)}</option>`).join('')}</select>
        <select data-nr="sub"><option value="">-</option>${E.ST.map((s) => `<option value="${s}">${SN[s]}</option>`).join('')}</select>
        <select data-nr="t"><option value="0">ธรรมดา</option><option value="1">ดี</option><option value="2">เทพ</option></select>
        <button type="button" class="lb-btn" data-act="addrow">เพิ่มแถวออฟ</button></div>
      <p class="cap">ค่าออฟใช้ค่ากลางของขั้นนั้น (ธรรมดา/ดี/เทพ) จากตารางของเกม ${tagOf('c')}</p>`;
  }
  function paneSkill(b, r) {
    const j = E.job(b.job), list = E.autoList(b), all = j.sk.filter((id) => E.sk(id) && !['q', 'e'].includes(id));
    const sp = r.skill;
    return `<p class="cap">แต้มสกิล ${sp.used} / ${sp.total} (เหลือ ${sp.left}) · สกิลที่เป็นปุ่ม ✓ = อยู่ใน AUTO · ลำดับ AUTO = ลำดับที่ AUTO เลือกกดก่อน</p>
      <div class="lb-auto">${list.map((id, i) => `<span class="lb-chip">${i + 1}. ${esc(E.sk(id).n)} <button type="button" data-up="${id}" aria-label="เลื่อนขึ้น" ${i ? '' : 'disabled'}>▲</button></span>`).join('')}</div>
      <div class="lb-sk">${all.map((id) => { const s = E.sk(id), lv = E.lvOf(b, id), act = s.k === 'active' || s.k === 'buff';
        return `<div class="lb-skr"><span class="lb-skn">${esc(s.n)} <small>${s.k === 'passive' ? 'ติดตัว' : s.k === 'buff' ? 'บัฟ' : 'กดใช้'}</small></span>
        <button type="button" data-sk="${id}" data-dd="-1" aria-label="ลด ${esc(s.n)}">−</button><b class="mono">${lv}/${s.max}</b><button type="button" data-sk="${id}" data-dd="1" aria-label="เพิ่ม ${esc(s.n)}">+</button>
        ${act && lv ? `<label class="lb-on"><input type="checkbox" data-auto="${id}" ${(b.off || []).includes(id) ? '' : 'checked'}> AUTO</label>` : '<span></span>'}</div>`; }).join('')}</div>`;
  }
  function paneRune(b, r) {
    const D0 = E.data(), list = E.autoList(b).filter((id) => E.sk(id).k !== 'buff');
    if (!list.length) return '<p class="cap">ยังไม่มีสกิลกดใช้ใน AUTO</p>';
    const ro = D0.runes.map((R, i) => `<option value="${i}">${esc(R.n)}</option>`).join('');
    return list.map((id) => { const s = E.sk(id), cur0 = (b.runes && b.runes[id]) || [];
      return `<div class="lb-rn"><b>${esc(s.n)}</b> ${cur0.map(([n, t], i) => `<span class="lb-chip">${esc(n)} ${['I', 'II', 'III'][t] || ''} <button type="button" data-delrune="${id}|${i}" aria-label="ถอดรูน">✕</button></span>`).join('')}
      ${cur0.length < 2 ? `<select data-rn="${id}"><option value="">+ ใส่รูน</option>${ro}</select><select data-rnt="${id}"><option value="0">ขั้น I</option><option value="1">ขั้น II</option><option value="2">ขั้น III</option></select>` : ''}</div>`; }).join('')
      + `<p class="cap">แล็บนับเฉพาะผลรูนที่เป็นตัวเลข: ดาเมจ ±% · คูลดาวน์/ดีเลย์ · ร่ายซ้ำ · ลูกยิงเพิ่ม ${tagOf('e')} (ผลอื่นของรูนยังไม่นับ)</p>`;
  }
  function paneCard(b) {
    const D0 = E.data(), withM = D0.cards.filter((c) => c.m);
    return `<p class="cap">ช่องการ์ดติดตัว P1–P3 (ค่าเดียวกันหลายใบนับใบที่แรงสุดใบเดียว)</p>${[0, 1, 2].map((i) => `<label class="lb-cd">P${i + 1} <select data-card="${i}"><option value="">— ว่าง —</option>${withM.map((c) => `<option value="${c.id}" ${b.cards[i] === c.id ? 'selected' : ''}>${esc(c.n)} · ${esc(c.p)}</option>`).join('')}</select></label>`).join('')}
      <p class="cap">นับเฉพาะพาสซีฟที่เป็นตัวเลข (ร่ายเร็ว คูลดาวน์ ATK/MATK % ฮีล คริ ดาเมจธาตุ) ${tagOf('e')}</p>`;
  }
  function paneBuff(b, r) {
    const ex = b.extra || {}, p = b.party || {};
    const num = (k, n, v, extra) => `<label>${n} <input type="number" step="any" data-x="${k}" value="${esc(v ?? '')}" class="mono" ${extra || ''}></label>`;
    return `<h4>บัฟจากเพื่อนในปาร์ตี้ (ใส่เลเวลสกิลของเพื่อน)</h4><div class="lb-f">${PARTY_BUFFS.filter((id) => E.sk(id)).map((id) => `<label>${esc(E.sk(id).n)} <input type="number" min="0" max="${E.sk(id).max}" data-pb="${id}" value="${(b.pbuf && b.pbuf[id]) || 0}" class="mono"></label>`).join('')}</div>
      <p class="cap">พรศักดิ์สิทธิ์กับพรทั่วทัพไม่บวกกัน (ใช้พรทั่วทัพ) · บัฟให้ MATK % ตามแพตช์ 4 ธ.ค. ${tagOf('c')} <label><input type="checkbox" data-rule="prMatk" ${b.rules && b.rules.prMatk ? 'checked' : ''}> ใช้กติกาแพตช์ 4 ธ.ค.</label></p>
      <div class="lb-f"><label><input type="checkbox" data-flag="mir" ${b.mir ? 'checked' : ''}> อวยพรปาฏิหาริย์ ATK/MATK ×1.15 (ช่วง 20 วิ)</label>
      ${E.data().c3[b.job] ? `<label><input type="checkbox" data-flag="awake" ${b.awake ? 'checked' : ''}> อยู่ในร่างตื่น (ขั้น 3)</label>` : ''}</div>
      <h4>อาหาร / ยา / อื่น ๆ (ใส่ค่าจากคำอธิบายในเกมเอง)</h4>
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
    const t = b.tgt || {}, mons = E.mons(), tg = r.target;
    const near = mons.filter((m) => m.lv[1] >= b.lv - 12 && m.lv[0] <= b.lv + 12);
    return `<div class="lb-f"><label>เป้า <select data-tg="key"><option value="">หุ่นทดสอบ (เลเวลเท่าเรา ไม่มีธาตุ)</option>${near.map((m) => `<option value="${m.key}" ${t.key === m.key && t.mode === 'mon' ? 'selected' : ''}>${esc(m.n)} · Lv ${m.lv[0]}–${m.lv[1]} · ${esc(E.data().elTh[m.el] || m.el)} · ${esc(m.map)}</option>`).join('')}</select></label>
      <label>จำนวนมอน <select data-tg="n"><option value="1" ${tg.n === 1 ? 'selected' : ''}>ตัวเดียว</option><option value="5" ${tg.n === 5 ? 'selected' : ''}>ฝูง 5 ตัว</option></select></label></div>
      <p class="cap">มอน Lv ${tg.lv} · ธาตุ ${esc(E.data().elTh[tg.el] || tg.el)} · DEF ${tg.def}% · MDEF ${tg.mdef}% · หลบ ${tg.flee}${tg.ar ? ' · เกราะ ' + tg.ar : ''} · HP ~${fmt(tg.hp)} ${tagOf('c')}</p>
      <p class="cap">ดรอปและแมพดูได้ที่แท็บ <a href="#maps">ฟาร์มที่ไหน</a> และ <a href="#where">หาของ</a></p>`;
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
      <details class="gd"><summary><b>ดึงจากเกม</b><span>คัดลอกรหัสจากเกมมาวาง</span></summary>
        <p>1) เปิดเกม กด F12 → แท็บ Console วางบรรทัดนี้แล้วกด Enter (หรือลากปุ่ม <a class="lb-bm" href="javascript:${encodeURIComponent(E.GAME_LINE)}">ดึงบิลด์ Night Camp</a> ไปไว้บนแถบบุ๊กมาร์ก แล้วกดตอนเปิดเกม)</p>
        <textarea readonly class="mono lb-code" rows="3">${esc(E.GAME_LINE)}</textarea>
        <p>2) เกมจะคัดลอกรหัสที่ขึ้นต้นด้วย NCLAB1: ไว้ให้ เอามาวางช่องนี้แล้วกด "ใช้รหัสนี้"</p>
        <textarea class="mono lb-code" rows="2" id="lb-paste" placeholder="NCLAB1:..."></textarea>
        <div class="lb-f"><button type="button" class="lb-btn" data-act="paste">ใช้รหัสนี้</button><span class="cap" id="lb-pmsg">รหัสอยู่ในเครื่องเท่านั้น ไม่ส่งไปที่ไหน</span></div></details>`;
  }

  function showTab(k) {
    tab = k;
    box.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', x.dataset.tab === k));
    box.querySelectorAll('[data-pane]').forEach((x) => { x.hidden = x.dataset.pane !== k; });
  }
  function upd(fn) { fn(B()); save(); draw(); }

  function runSuggest() {
    const el = box.querySelector('#lb-sug'); if (!el) return;
    const b = B(); let s;
    try { s = E.suggest(b); } catch (e) { el.innerHTML = '<p class="cap">คำนวณคำแนะนำไม่สำเร็จ</p>'; return; }
    sugCache = s;
    const list = (arr, key, n) => arr.slice(0, n).map((x, i) => `<li><span>${esc(x.label)}</span><b class="mono up">${pct(x[key])}</b><button type="button" class="lb-ap" data-apply="${key}|${i}">ลองใช้</button></li>`).join('') || '<li class="cap">ไม่มีทางที่แรงขึ้นในตัวเลือกที่ลอง</li>';
    el.innerHTML = `<div class="lb-two"><div><h4>ดาเมจ</h4><ol>${list(s.dmg, 'dd', 3)}</ol></div><div><h4>ฮีล</h4><ol>${list(s.heal, 'dh', 3)}</ol></div></div>
      <details class="gd"><summary><b>ดูทั้งหมด</b><span>${s.dmg.length + s.heal.length} ทาง</span></summary><div class="lb-two"><div><h4>ดาเมจ</h4><ol>${list(s.dmg, 'dd', 40)}</ol></div><div><h4>ฮีล</h4><ol>${list(s.heal, 'dh', 40)}</ol></div></div></details>
      <p class="cap">% เทียบกับบิลด์ตอนนี้ · "ย้ายแต้ม" ต้องรีเซ็ตสเตตัส · กด "ลองใช้" เพื่อเอาไปใส่ช่องนี้ (กลับคืนได้ด้วยช่อง A/B)</p>`;
    el.querySelectorAll('[data-apply]').forEach((x) => x.onclick = () => { const [k, i] = x.dataset.apply.split('|'); const arr = k === 'dd' ? sugCache.dmg : sugCache.heal; const nb = arr[+i] && arr[+i].b; if (nb) { slots[cur] = JSON.parse(JSON.stringify(nb)); save(); draw(); } });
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
    q('[data-act="copyab"]').forEach((x) => x.onclick = () => { slots[cur === 'A' ? 'B' : 'A'] = JSON.parse(JSON.stringify(B())); save(); draw(); });
    q('[data-save]').forEach((x) => x.onclick = () => { const st = store.get(); st.pre = st.pre || []; const j = E.job(B().job); st.pre[+x.dataset.save] = { name: j.n + ' Lv ' + B().lv + ' (' + new Date().toLocaleDateString('th-TH') + ')', b: B() }; store.set(st); draw(); });
    q('[data-load]').forEach((x) => x.onclick = () => { const st = store.get(), p = (st.pre || [])[+x.dataset.load]; if (p) { try { slots[cur] = E.norm(JSON.parse(JSON.stringify(p.b))); save(); draw(); } catch (e) { /* (a broken preset is skipped) */ } } });
    q('[data-act="share"]').forEach((x) => x.onclick = () => {
      const url = location.href.split('#')[0] + '#lab=' + E.encode(B()), m = box.querySelector('#lb-shmsg');
      const ok = () => { m.textContent = 'คัดลอกลิงก์แล้ว'; };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, () => { m.textContent = url; }); else m.textContent = url;
    });
    q('[data-act="paste"]').forEach((x) => x.onclick = () => {
      const t = box.querySelector('#lb-paste').value, m = box.querySelector('#lb-pmsg');
      try { const nb = E.fromGame(t); slots[cur] = nb; save(); draw(); } catch (e) { m.textContent = 'ใช้ไม่ได้: ' + e.message; }
    });
    const bm = box.querySelector('.lb-bm'); if (bm) bm.onclick = (e) => e.preventDefault();
  }

  root.LabUI = { mount, refresh: () => box && loaded && draw(), current: () => B() };
})(typeof window !== 'undefined' ? window : globalThis);
