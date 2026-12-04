/* แผนอัปตามเลเวล + ตัวลองบิ้ว · ใช้กับ JobView (ไฟล์ข้อมูล jobs-data.json ต้องมี hpsp และ planLv)
   สูตรจากเกม (ดึงจาก client 27 พ.ย. 2026):
   - แต้มสเตตัสสะสม: 48 ที่ Lv1 แล้ว Lv L ได้เพิ่ม floor((L-1)/5)+3
   - ค่าอัป 1 แต้ม จากค่า x: floor((x-1)/10)+2 · เริ่มทุกค่าที่ 5 · สูงสุด 99
   - เพดาน = 30 + 0.55 × Lv (ไม่เกิน 80) เกินแล้วได้ผล 40%
   - ATK = 1.6 × ค่าหลัก(STR หรือ DEX ถ้าอาวุธยิงไกล) + 0.6 × Lv · MATK = 1.6 × INT + 0.6 × Lv (±10%)
   - HP/SP = ตารางจากตัวคำนวณของเกมเอง (ไม่รวมอุปกรณ์)
   ผู้ทำ: Claude · 27 พ.ย. 2026 */
(() => {
  const ST = ["str","agi","vit","int","dex","luk"];
  const STN = {str:"STR",agi:"AGI",vit:"VIT",int:"INT",dex:"DEX",luk:"LUK"};
  const STT = {str:"พลัง",agi:"ว่องไว",vit:"อึด",int:"ปัญญา",dex:"แม่นยำ",luk:"โชค"};
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const ptsAt = lv => { let n = 48; for (let L = 2; L <= lv; L++) n += Math.floor((L - 1) / 5) + 3; return n; };
  const cost1 = x => Math.floor((x - 1) / 10) + 2;
  const spent = b => ST.reduce((a, s) => { let t = 0; for (let x = 5; x < b[s]; x++) t += cost1(x); return a + t; }, 0);
  const cap = lv => Math.min(80, Math.round(30 + 0.55 * lv));
  const eff = (x, lv) => { const c = cap(lv); return Math.min(x, c) + 0.4 * Math.max(0, x - c); };

  function hpsp(D, id, lv, vit, int) {
    const T = D.hpsp, row = (T.J[id] || T.J.traveler), K = T.K;
    let i = 0; while (i < K.length - 1 && K[i + 1] < lv) i++;
    const a = row[i], b = row[Math.min(i + 1, K.length - 1)], k0 = K[i], k1 = K[Math.min(i + 1, K.length - 1)];
    const t = k1 === k0 ? 0 : (lv - k0) / (k1 - k0), L = (p, q) => p + (q - p) * t;
    const hp5 = L(a[0], b[0]), hp99 = L(a[1], b[1]), sp5 = L(a[2], b[2]), sp99 = L(a[3], b[3]);
    return { hp: Math.round(hp5 + (hp99 - hp5) * (vit - 5) / 94), sp: Math.round(sp5 + (sp99 - sp5) * (int - 5) / 94) };
  }

  // อาชีพที่จะเป็นอยู่ที่เลเวลนี้ (ตามเส้นทางของอาชีพที่ดู)
  function jobAt(D, J, j, lv) {
    const P = D.planLv, path = ["traveler", ...j.path];
    const byTier = t => path.find(p => J[p] && J[p].tier === t);
    const want = lv < P.t1 ? 0 : lv < P.t2 ? 1 : lv < P.t3 ? 2 : 3;
    for (let t = want; t >= 0; t--) { const p = byTier(t); if (p) return J[p]; }
    return J.traveler;
  }

  // สเตตัสแนะนำที่เลเวลนี้: ค่าหลักถึงเพดานก่อน แล้วค่ารองตามสัดส่วนเป้าที่ Lv 60
  let STYLE = 0;
  const STAGE = {};
  let LVSEL = 60;     // the level the plan card shows   // jobId -> chosen style index for earlier jobs on the path
  const BUILDS = {};
  function realBuild(D, j, lv, st) {
    const B = D && D.builds && D.builds[j.id]; if (!B || !B.length) return null;
    const S = B[Math.min(st, B.length - 1)]; if (!S._r) S._r = S.b.split(";").map(r => r.split(",").map(Number));
    const r = S._r[Math.max(1, Math.min(99, lv)) - 1]; const b = {}; ST.forEach((s, i) => b[s] = r[i]);
    return { b, left: ptsAt(lv) - spent(b), extra: null, style: S };
  }
  function recommend(j, lv, D, st) {
    const rb = realBuild(D || window.__JD, j, lv, st == null ? STYLE : st); if (rb) return rb;
    const b = {str:5,agi:5,vit:5,int:5,dex:5,luk:5}; let left = ptsAt(lv);
    const c = cap(lv), r = c / cap(60), S60 = j.stats60 || {};
    const order = [...(j.plan || []).map(p => p.stat), ...ST.filter(s => (S60[s] || 5) > 5 && !(j.plan || []).some(p => p.stat === s))];
    const steps = order.map((s, i) => ({ s, to: i === 0 ? c : Math.max(5, Math.min(c, Math.round(5 + ((S60[s] || 5) - 5) * r))) }));
    const add = (s, to) => { while (b[s] < to && b[s] < 99) { const k = cost1(b[s]); if (k > left) return false; left -= k; b[s]++; } return true; };
    let ok = true; for (const st of steps) if (!add(st.s, st.to)) { ok = false; break; }
    if (ok) for (const st of steps.slice(1, 3)) if (!add(st.s, c)) break;
    return { b, left, extra: order[1] || order[0] };
  }

  function derived(D, j, lv, b) {
    const ranged = (j.weapons || []).length && j.weapons.every(w => w.ranged);
    const m = ranged ? "dex" : "str";
    const atk = Math.round(1.6 * eff(b[m], lv) + 0.6 * lv);
    const mt = 1.6 * eff(b.int, lv) + 0.6 * lv;
    const h = hpsp(D, j.id, lv, b.vit, b.int);
    const hp = Math.round(h.hp * (1 + 0.01 * eff(b.vit, lv)) / (1 + 0.01 * b.vit));
    return { atk, atkSrc: STN[m], matk: [Math.round(mt * 0.9), Math.round(mt * 1.1)], hp, sp: h.sp,
      hit: Math.max(5, Math.min(100, Math.round(80 + lv + b.dex - lv * 1.8))), flee: Math.max(5, Math.min(95, Math.round(80 + lv * 1.9 - (lv + b.agi)))),
      crit: Math.round(1 + 0.3 * eff(b.luk, lv)), aspd: Math.round(Math.min(50, 0.5 * eff(b.agi, lv))),
      cast: Math.round((1 - (0.8 * Math.max(0, 1 - b.dex / 150) + 0.2)) * 100), red: Math.min(30, b.vit * 0.2) };
  }

  const statRow = (b, lv, hl, cols) => (cols || ST).map(s => `<td class="${hl && hl.includes(s) ? "hl" : ""}${b[s] > cap(lv) ? " over" : ""}">${b[s]}</td>`).join("");

  function mount(box, D, j, img) {
    if (!D.hpsp || !D.planLv) { box.remove(); return; }
    window.__JD = D;
    const SB = (D.builds && D.builds[j.id]) || []; if (STYLE >= SB.length) STYLE = 0;
    const b60 = recommend(j, 60).b, ord60 = ST.filter(s => b60[s] > 5).sort((x, y) => b60[y] - b60[x]);
    const J = {}; D.jobs.forEach(x => J[x.id] = x);
    const P = D.planLv, main = SB.length ? ord60 : (j.plan || []).map(p => p.stat);
    const path = ["traveler", ...j.path].filter(p => J[p]);
    // ช่วงเปลี่ยนคลาส
    const changes = [];
    path.forEach((p, i) => { const nx = path[i + 1]; if (!nx) return; const t = J[nx].tier; const lv = t === 1 ? P.t1 : t === 2 ? P.t2 : P.t3;
      const need = t === 1 ? `Job Lv ${J[p].maxJob}` : t === 3 ? `Job Lv ${J[p].maxJob} และ Lv ${P.c3} ขึ้นไป` : `Job Lv ${J[p].maxJob}`;
      changes.push({ from: J[p], to: J[nx], lv, need }); });
    const kids = D.jobs.filter(x => x.from === j.id);
    const stopLv = kids.length ? (j.tier === 0 ? P.t1 : j.tier === 1 ? P.t2 : P.t3) : 99;
    const farm = lv => { const M = (P.maps || []).filter(m => m[1] <= lv && lv <= m[2]).sort((a, b) => (a[2] - a[1]) - (b[2] - b[1])); return M[0] ? M[0][0] : ""; };
    const marks = [1, 5, 10, ...changes.map(c => c.lv), 20, 30, 40, 50, 60, 70, 80, 90, 99, stopLv].filter(v => v <= stopLv).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    const chLv = new Set(changes.map(c => c.lv));
    const used = ST.filter(s => marks.some(lv => recommend(j, lv).b[s] > 5));
    // stages of the path: [job, first base Lv, last base Lv]
    const stg = path.map((pid, i) => { const x = J[pid], a = x.tier === 0 ? 1 : x.tier === 1 ? P.t1 : x.tier === 2 ? P.t2 : P.t3;
      const nx = path[i + 1] ? J[path[i + 1]] : null, e = nx ? (nx.tier === 1 ? P.t1 : nx.tier === 2 ? P.t2 : P.t3) : stopLv; return { x, a, e }; });
    const stIdx = x => { const n = x.mech && x.mech.styles ? x.mech.styles.length : 0; if (!n) return -1; if (x.id === j.id) return Math.min(STYLE, n - 1); return Math.min(STAGE[x.id] != null ? STAGE[x.id] : STYLE, n - 1); };
    const baseOrd = x => { const st = stIdx(x) >= 0 ? x.mech.styles[stIdx(x)] : null;
      return (st && st.skillOrder && st.skillOrder.length ? st.skillOrder : (x.dev && x.dev.order) || []); };
    // Skill prerequisites across jobs, from the game's own data (skills[].req, reqAny = any one is enough).
    // Walk from the last job back: whatever a later job's skills need from an earlier job is put first in that
    // earlier job's order (with its own prerequisites), then the order is cut to that job's real skill points.
    const SKALL = {}; stg.forEach(q => (q.x.skills || []).forEach(k => { SKALL[k.id] = Object.assign({ job: q.x.id }, k); }));
    const FIX = {}, WHY = {};
    (() => {
      const need = {}, why = {};
      const addNeed = (id, lv, by) => {
        const sk = SKALL[id]; if (!sk || (need[id] || 0) >= lv) return;
        need[id] = lv; why[id] = why[id] || by;
        const R = (sk.req || []).map(r => Array.isArray(r) ? [r[0], r[1] || 1] : [r, 1]);
        if (!R.length) return;
        if (sk.reqAny) { const pick = R.find(([r, l]) => (need[r] || 0) >= l) || R.find(([r]) => SKALL[r]) || R[0]; addNeed(pick[0], pick[1], by); }
        else R.forEach(([r, l]) => addNeed(r, l, by));
      };
      for (let i = stg.length - 1; i >= 0; i--) {
        const x = stg[i].x, budget = x.tier === 0 ? 9 : (x.maxJob || 50) - 1;
        const base = baseOrd(x).map(z => ({ id: z.id, to: z.to }));
        const have = {}; base.forEach(z => { have[z.id] = Math.max(have[z.id] || 0, z.to); });
        const mine = Object.keys(need).filter(id => SKALL[id].job === x.id);
        // put needed skills in prerequisite order (a skill after everything it needs inside this job)
        const pre = [], done = {};
        const place = id => { if (done[id]) return; done[id] = 1; const sk = SKALL[id];
          (sk.req || []).forEach(r => { const rid = Array.isArray(r) ? r[0] : r; if (mine.includes(rid)) place(rid); });
          pre.push({ id, to: need[id], need: true, by: why[id] }); };
        mine.forEach(place);
        let left = budget; const out = [], lv = {}; (x.skills || []).forEach(k => { if (k.free) lv[k.id] = 1; });
        for (const z of pre.concat(base)) {
          const cur = lv[z.id] || 0; if (z.to <= cur) continue; if (left <= 0) break;
          const g = Math.min(z.to - cur, left); lv[z.id] = cur + g; left -= g; out.push(Object.assign({}, z, { to: cur + g }));
        }
        FIX[x.id] = out;
        // what this job's chosen skills need from earlier jobs
        out.forEach(z => { const sk = SKALL[z.id]; if (!sk) return;
          const R = (sk.req || []).map(r => Array.isArray(r) ? [r[0], r[1] || 1] : [r, 1]).filter(([r]) => SKALL[r] && SKALL[r].job !== x.id);
          if (!R.length) return;
          if (sk.reqAny) { const inJob = (sk.req || []).some(r => { const rid = Array.isArray(r) ? r[0] : r; return SKALL[rid] && SKALL[rid].job === x.id && (lv[rid] || 0) >= (Array.isArray(r) ? r[1] || 1 : 1); });
            if (!inJob) { const p2 = R.find(([r, l]) => (need[r] || 0) >= l) || R[0]; addNeed(p2[0], p2[1], sk.name); } }
          else R.forEach(([r, l]) => addNeed(r, l, sk.name)); });
      }
    })();
    // forward pass: one running set of skill levels across the whole path (skills the game gives at Lv 1 free start at 1,
    // shared passives raised in an earlier job count later), each job cut to its own new points
    (() => { const G = {};
      stg.forEach(q => { const x = q.x, budget = x.tier === 0 ? 9 : (x.maxJob || 50) - 1; (x.skills || []).forEach(k => { if (k.free) G[k.id] = Math.max(G[k.id] || 0, 1); });
        let left = budget; const out = [];
        for (const z of (FIX[x.id] || baseOrd(x))) { const cur = G[z.id] || 0; if (z.to <= cur) continue; if (left <= 0) break;
          const g = Math.min(z.to - cur, left); G[z.id] = cur + g; left -= g; out.push(Object.assign({}, z, { to: cur + g, from: cur })); }
        FIX[x.id] = out; q.left = left; });
    })();
    window.JobPlan._plan = { job: j.id, stages: stg.map(q => ({ id: q.x.id, order: FIX[q.x.id] })) };
    const ordOf = x => FIX[x.id] || baseOrd(x);
    const prevLv = x => { const m = {}; for (const q of stg) { (q.x.skills || []).forEach(k => { if (k.free) m[k.id] = Math.max(m[k.id] || 0, 1); }); if (q.x === x) break; (ordOf(q.x) || []).forEach(o => { m[o.id] = Math.max(m[o.id] || 0, o.to); }); } return m; };
    const skAt = (x, pts) => { const m = prevLv(x); let left = pts; for (const o of ordOf(x)) { const cur = m[o.id] || 0, need = o.to - cur; if (need <= 0) continue; if (left <= 0) break; const g = Math.min(need, left); m[o.id] = cur + g; left -= g; } return m; };
    const stageAt = lv => stg.filter(q => q.a <= lv).pop() || stg[0];
    const jlAt = (q, lv) => Math.max(1, Math.min(q.x.maxJob, 1 + Math.floor((lv - q.a) / Math.max(1, q.e - q.a) * (q.x.maxJob - 1))));
    const SKN = {}; stg.forEach(q => (q.x.skills || []).forEach(k => SKN[k.id] = k));
    let prevQ = null, prevM = {};
    const skillCell = lv => { const q = stageAt(lv), jl = jlAt(q, lv), m = skAt(q.x, jl - 1);
      const base = prevQ === q ? prevM : {}; prevQ = q; prevM = m;
      const ups = Object.keys(m).filter(k => m[k] > (base[k] || 0)).map(k => { const sk = SKN[k] || {}; return `<span class="psk">${sk.icon ? `<img src="${img}${sk.icon}.webp" alt="">` : ""}${esc(sk.name || k)} <b class="mono">${base[k] ? base[k] + "→" : ""}${m[k]}</b></span>`; });
      return `<td class="psks"><small class="mono">Job ประมาณ ${jl}</small>${ups.join("") || `<span class="cap">—</span>`}</td>`; };
    const rows = marks.map(lv => { const r = recommend(j, lv), jb = jobAt(D, J, j, lv); const ch = changes.find(c => c.lv === lv);
      return `<tr class="${ch ? "ch" : ""}"><th class="mono">Lv ${lv}</th><td class="jn">${jb.head ? `<img src="${img}${jb.head}.webp" alt="">` : ""}${esc(jb.name)}${ch ? `<span class="chg">เพิ่งเปลี่ยนจาก${esc(ch.from.name)}</span>` : ""}</td>${statRow(r.b, lv, main.slice(0, 1), used)}<td class="mono cap2">${cap(lv)}</td>${skillCell(lv)}<td class="fm">${esc(farm(lv))}</td></tr>`; }).join("");
    const skl = x => { const o = ordOf(x), S = {}, top = {}; (x.skills || []).forEach(k => S[k.id] = k); o.forEach(q => top[q.id] = Math.max(top[q.id] || 0, q.to)); return o.filter((q, i, a) => a.findIndex(z => z.id === q.id) === i).map(q => S[q.id] ? (q.need ? `<b class="pl-need" title="ต้องมีถึงเลเวลนี้ ไม่งั้นอัป ${esc(q.by || "")} ของอาชีพถัดไปไม่ได้">${esc(S[q.id].name)} ${top[q.id]} (จำเป็นต่อ ${esc(q.by || "อาชีพถัดไป")})</b>` : `${esc(S[q.id].name)} ${top[q.id]}`) : "").filter(Boolean).join(" → "); };
    const stBtns = x => { const n = x.mech && x.mech.styles ? x.mech.styles.length : 0; if (n < 2) return ""; const cur = stIdx(x); return `<span class="pl-stst" role="group" aria-label="สายของ${esc(x.name)}">${x.mech.styles.map((st, i) => `<button type="button" data-stst="${x.id}:${i}" aria-pressed="${i === cur}">${esc(st.name)}</button>`).join("")}</span>`; };
    const chHtml = changes.map(c => `<li><span class="mono lvp">Job ${c.from.maxJob}</span><span>${esc(c.from.name)} → <b>${esc(c.to.name)}</b></span><span class="cap">เปลี่ยนได้เมื่อ ${c.need} แล้วกด <b>K</b> (หน้าสกิล) → เปลี่ยนอาชีพ · มักถึงตอนเลเวลตัวละครราว ${c.lv}</span>${c.from.mech ? `<span class="pl-sk">ตอนเป็น${esc(c.from.name)} เล่นสาย: ${stBtns(c.from)}</span>` : ""}${skl(c.from) ? `<span class="pl-sk">ลงสกิล: ${skl(c.from)}</span>` : ""}</li>`).join("")
      + (stopLv < 99 ? `<li class="pl-next"><span>อาชีพนี้ต้องเปลี่ยนต่อเป็นขั้น ${j.tier + 1} เลือกดูแผนต่อ:</span>${kids.map(k => `<a href="#${k.id}">${esc(k.name)}</a>`).join("")}</li>` : "");
    const rule = SB.length ? `ที่ Lv 60 สายนี้ควรมี ${ord60.map(s => `<b>${STN[s]} ${b60[s]}</b>`).join(" · ")} · ทุกเลเวลอัปตามตัวเลขในตาราง` : (j.plan || []).map((p, i) => `<b>${STN[p.stat]}</b> ${i === 0 ? "ให้เท่าเพดานทุกเลเวล" : "รองลงมา"}`).join(" → ");
    const twin = SB.length ? SB.map((x, i) => i).filter(i => i !== STYLE && SB[i].b.split(";")[59] === SB[STYLE].b.split(";")[59]) : [];
    const styleBar = SB.length ? `<div class="pl-styles" role="group" aria-label="เลือกสายการเล่น"><span class="pl-k">เลือกสายการเล่น</span>${SB.map((x, i) => `<button type="button" data-st="${i}" aria-pressed="${i === STYLE}"><b>${esc(x.n)}</b><small>${esc(x.d)}</small></button>`).join("")}</div>${twin.length ? `<p class="pl-twin">สายนี้ใช้สเตตัสเหมือน ${twin.map(i => esc(SB[i].n)).join(", ")} เพราะดาเมจคิดด้วยสูตรเดียวกัน ต่างกันที่สกิลและคอมโบ (ดูแท็บ สายเล่น·สูตรพัฒนา)</p>` : ""}<p class="cap">ตัวเลขทุกช่องคำนวณจากสูตรของเกม เลือกแบบที่แรงที่สุดในแต่ละเลเวล และอัปต่อจากเลเวลก่อนได้เลยโดยไม่ต้องรีเซ็ต · ${esc(D.buildNote || "")}</p>` : "";
    const why = SB.length && j.main !== "int" ? `<p class="cap"><b>ทำไมต้องมี DEX:</b> DEX ทำให้ตีโดน ถ้า DEX น้อยจะขึ้น MISS บ่อย (ยิ่งมอนเลเวลสูงยิ่งหลบเก่ง) · LUK เพิ่มโอกาสคริ ซึ่งตีโดนแน่และไม่โดนเกราะลด · AGI ทำให้ตีเร็วขึ้น</p>` : SB.length ? `<p class="cap"><b>ทำไมต้องมี DEX:</b> DEX ทำให้ร่ายเร็วขึ้น · INT ทำให้เวทและฮีลแรงขึ้น · เวทตีไม่พลาด</p>` : "";

    box.innerHTML = `<h3>แผนอัปตามเลเวล <span class="cap">ต้องอัปอะไรตอนไหน · ก่อนเปลี่ยนคลาสต้องมีเท่าไหร่</span></h3>
      ${styleBar}<div class="pl-rule"><span class="pl-k">ทุกครั้งที่เลเวลขึ้น</span><p>${rule} </p><p class="cap">แต่ละค่ามี "เพดาน" ตามเลเวล (Lv 60 = 63, สูงสุด 80) ลงเกินเพดานได้ผลแค่ 40% · ทุกเลเวลได้แต้มสเตตัส 3 แต้มขึ้นไป (ยิ่งเลเวลสูงยิ่งได้เยอะ) · ค่ายิ่งสูง ยิ่งใช้แต้มเยอะขึ้นต่อ 1 หน่วย</p>${why}</div>
      <div class="pl-ch"><span class="pl-k">เปลี่ยนคลาส</span><ol>${chHtml || "<li>อาชีพนี้ไม่ต้องเปลี่ยนคลาส</li>"}</ol><p class="cap">เกมเช็กการเปลี่ยนคลาสจาก Job Lv (ขั้น 3 ต้องมีเลเวลตัวละคร 80 ด้วย) · เลเวลตัวละครที่บอกเป็นค่าประมาณจากตาราง EXP ของเกม (Job EXP ≈ 75% ของ EXP ตัวละคร) ไปปาร์ตี้หรือมีบัฟ EXP จะเร็วกว่านี้</p></div>
      <div class="pl-lv">
        <div class="pl-lvc"><label><span class="pl-k">ดูแผนที่เลเวล</span><input type="range" min="1" max="${stopLv}" value="${Math.min(LVSEL, stopLv)}" class="pl-lvr" aria-label="เลือกเลเวล"></label>
          <input type="number" min="1" max="${stopLv}" value="${Math.min(LVSEL, stopLv)}" class="pl-lvn mono" aria-label="พิมพ์เลเวล">
          <span class="pl-lvq">${[...new Set([1, 10, ...changes.map(c => c.lv - 1), ...changes.map(c => c.lv), 40, 60, 80, stopLv])].filter(v => v >= 1 && v <= stopLv).sort((x, y) => x - y).map(v => { const c = changes.find(c => c.lv - 1 === v); return `<button type="button" data-lvq="${v}">${c ? `${esc(c.from.name)} Job ${c.from.maxJob} (~Lv ${v})` : `Lv ${v}`}</button>`; }).join("")}</span>
          <span class="pl-jobpick"><span class="pl-k">หรือเลือกตาม Job ที่เป็นอยู่</span><select class="pl-js" aria-label="อาชีพตอนนี้">${stg.map((q, i) => `<option value="${i}">${esc(q.x.name)}</option>`).join("")}</select>
            <input type="number" min="1" value="1" class="pl-jl mono" aria-label="Job Lv"><button type="button" class="pl-jgo">ดูแผน</button></span></div>
        <div class="pl-card" aria-live="polite"></div>
      </div>
      <details class="pl-all"><summary><span class="pl-allt">ตารางเต็มทุกเลเวล</span><span class="pl-alls">สเตตัส + สกิลของทุกช่วงเลเวลในตารางเดียว ตั้งแต่ Lv 1 จนจบอาชีพ · แตะเพื่อเปิด</span><span class="pl-allb">เปิดตาราง ▾</span></summary>
      <div class="pl-tw"><table class="pl-t"><thead><tr><th>เลเวล</th><th>อาชีพตอนนั้น</th>${used.map(s => `<th>${STN[s]}</th>`).join("")}<th>เพดาน</th><th>อัปสกิลช่วงนี้</th><th>ที่ฟาร์ม</th></tr></thead><tbody>${rows}</tbody></table></div>
      </details>
      <p class="cap pl-hint">ตารางเลื่อนซ้าย–ขวาได้ ← → · อัปสกิลช่วงนี้ = สกิลที่ควรลงระหว่างแถวก่อนหน้าถึงแถวนี้ (Job Lv โดยประมาณ ได้ 1 แต้มสกิลต่อ Job Lv) ตามสายที่เลือก · แถวสีส้ม = จุดเปลี่ยนคลาส ตัวเลขในแถวนั้นคือสเตตัสที่ควรมี "ก่อนกดเปลี่ยนคลาส" · ช่องตัวหนา = ค่าหลักของอาชีพนี้ · ค่าที่ไม่มีในตารางคือไม่ต้องลง (ปล่อย 5) · ที่ฟาร์ม = แมพที่มอนเลเวลพอดี ดูมอนในแท็บ แมพ · มอน</p>
      <button type="button" class="pl-open" aria-expanded="false">ลองบิ้วเอง ▸</button>
      <div class="pl-sim" hidden></div>`;

    (() => { const rule = box.querySelector(".pl-rule"), ch = box.querySelector(".pl-ch"), all = box.querySelector(".pl-all"), lvb = box.querySelector(".pl-lv");
      if (!all || !lvb) return; lvb.after(all);
      const more = document.createElement("details"); more.className = "pl-more";
      more.innerHTML = '<summary><span>เปลี่ยนอาชีพเมื่อไหร่ · กติกาการลงสเตตัส</span><span class="mstb">แตะเพื่อดู ▾</span></summary>';
      [rule, ch, box.querySelector(".pl-why")].forEach(n => { if (n) more.appendChild(n); }); all.after(more); })();
    const cardEl = box.querySelector(".pl-card");
    const drawCard = (lv, jlo, qo) => {
      const asked = lv | 0; lv = Math.max(1, Math.min(stopLv, asked)); LVSEL = lv;
      const clampNote = asked < 1 ? `<p class="plc-ch">เลเวลต่ำสุดคือ 1 · แสดง Lv 1 ให้แทน</p>` : asked > stopLv && !kids.length ? `<p class="plc-ch">เลเวลสูงสุดของเกมคือ ${stopLv} · แสดง Lv ${stopLv} ให้แทน</p>` : asked > stopLv && kids.length ? `<p class="plc-ch">${esc(j.name)}เล่นถึงราว Lv ${stopLv} แล้วเปลี่ยนเป็นอาชีพขั้นถัดไป · Lv ${asked} ให้ดูที่หน้า ${kids.map(k => `<a href="#${k.id}">${esc(k.name)}</a>`).join(" หรือ ")}</p>` : "";
      const r = recommend(j, lv).b, q = qo || stageAt(lv), jl = jlo || jlAt(q, lv), m = skAt(q.x, jl - 1), mNext = skAt(q.x, Math.min(q.x.maxJob, jl + 5) - 1);
      const ch = changes.find(c => c.lv - 1 === lv || c.lv === lv), nextCh = changes.find(c => c.lv > lv);
      const skl2 = (mm, base) => Object.keys(mm).filter(k => !base || mm[k] > (base[k] || 0)).map(k => { const sk = SKN[k] || {}; return `<span class="psk">${sk.icon ? `<img src="${img}${sk.icon}.webp" alt="">` : ""}${esc(sk.name || k)} <b class="mono">${base && base[k] ? base[k] + "→" : ""}${mm[k]}</b></span>`; }).join("") || `<span class="cap">ยังไม่มี</span>`;
      cardEl.innerHTML = clampNote + `<div class="plc-h">${q.x.head ? `<img src="${img}${q.x.head}.webp" alt="">` : ""}<div><b>Lv ${lv} · ${esc(q.x.name)}</b><span class="cap">Job Lv ประมาณ ${jl} / ${q.x.maxJob} · เพดานสเตตัส ${cap(lv)} · ฟาร์ม: ${esc(farm(lv) || "-")}</span><span class="cap">สเตตัสคิดตามเลเวลตัวละคร (แต้มได้จากเลเวล) · สกิลคิดตาม Job Lv (1 แต้มต่อ Job)</span></div></div>
        ${ch ? `<p class="plc-ch">${ch.lv - 1 === lv ? `ช่วงนี้ Job ของ${esc(ch.from.name)}ใกล้เต็ม — พอ Job ถึง ${ch.from.maxJob}${ch.to.tier === 3 ? ` และเลเวลตัวละคร 80 ขึ้นไป` : ""} ก็เปลี่ยนเป็น <b>${esc(ch.to.name)}</b> ได้เลย (เกมดูที่ Job ไม่ได้ดูเลเวลตัวละคร) · สเตตัสด้านล่างคือที่ควรมีตามเลเวลนี้` : `ช่วงที่มักได้เปลี่ยนเป็น <b>${esc(ch.to.name)}</b> (เมื่อ Job ของ${esc(ch.from.name)}ถึง ${ch.from.maxJob})`}</p>` : nextCh ? `<p class="cap">เปลี่ยนคลาสครั้งถัดไป: ${esc(nextCh.from.name)} → ${esc(nextCh.to.name)} เมื่อ ${nextCh.need} (ตอนนี้ Job ประมาณ ${jl}, มักถึงตอน Lv ~${nextCh.lv})</p>` : ""}
        <div class="plc-st">${ST.map(k => `<div class="${r[k] > 5 ? "on" : ""}${r[k] > cap(lv) ? " over" : ""}"><span>${STN[k]}</span><b class="mono">${r[k]}</b></div>`).join("")}</div>
        <div><span class="pl-k">สกิลที่ควรมีตอนนี้ (${esc(q.x.name)})</span><div class="plc-sk">${skl2(m)}</div></div>
        <div><span class="pl-k">อัปต่อในอีก 5 Job Lv</span><div class="plc-sk">${skl2(mNext, m)}</div></div>`;
      const r1 = box.querySelector(".pl-lvr"), n1 = box.querySelector(".pl-lvn"); if (r1 && +r1.value !== lv) r1.value = lv; if (n1 && +n1.value !== lv) n1.value = lv;
    };
    box.querySelector(".pl-lvr").oninput = e => drawCard(+e.target.value);
    box.querySelector(".pl-lvn").onchange = e => drawCard(+e.target.value);
    box.querySelectorAll("[data-lvq]").forEach(x => x.onclick = () => drawCard(+x.dataset.lvq));
    const js = box.querySelector(".pl-js"), jlIn = box.querySelector(".pl-jl");
    const syncJl = () => { const q = stg[+js.value]; jlIn.max = q.x.maxJob; if (+jlIn.value > q.x.maxJob) jlIn.value = q.x.maxJob; };
    js.onchange = syncJl; syncJl();
    const jobGo = () => { const q = stg[+js.value], jlv = Math.max(1, Math.min(q.x.maxJob, +jlIn.value || 1)); jlIn.value = jlv; const lv = Math.round(q.a + (jlv - 1) / Math.max(1, q.x.maxJob - 1) * (q.e - q.a)); drawCard(Math.min(stopLv, Math.max(1, lv)), jlv, q); };
    box.querySelector(".pl-jgo").onclick = jobGo; jlIn.onchange = jobGo;
    drawCard(Math.min(LVSEL, stopLv));
    box.querySelectorAll("[data-stst]").forEach(x => x.onclick = () => { const [jid, i] = x.dataset.stst.split(":"); STAGE[jid] = +i; mount(box, D, j, img); const n = box.querySelector(`[data-stst="${x.dataset.stst}"]`); n && n.focus(); });
    box.querySelectorAll("[data-st]").forEach(x => x.onclick = () => { STYLE = +x.dataset.st; if (window.JobPlan.onStyle) window.JobPlan.onStyle(); else mount(box, D, j, img); });
    const sim = box.querySelector(".pl-sim"), btn = box.querySelector(".pl-open");
    let lv = Math.min(60, stopLv), b = recommend(j, lv).b, edited = false;
    function skel() {
      sim.innerHTML = `<div class="sm-top"><label>เลเวล <input type="range" min="1" max="99" value="${lv}" class="sm-lv" aria-label="เลเวล"> <input type="number" min="1" max="99" value="${lv}" class="sm-lvn mono" aria-label="เลเวลแบบพิมพ์"></label><span class="sm-info"></span></div><div class="sm-body"></div>`;
      const r = sim.querySelector(".sm-lv"), n = sim.querySelector(".sm-lvn");
      r.oninput = () => { lv = +r.value; n.value = lv; if (!edited) b = recommend(j, lv).b; drawSim(); };
      n.onchange = () => { lv = Math.max(1, Math.min(99, +n.value || 1)); n.value = lv; r.value = lv; if (!edited) b = recommend(j, lv).b; drawSim(); };
    }
    function drawSim() {
      const total = ptsAt(lv), used = spent(b), left = total - used, d = derived(D, j, lv, b), c = cap(lv);
      sim.querySelector(".sm-info").innerHTML = `<span class="sm-pts ${left < 0 ? "bad" : ""}">แต้มเหลือ <b class="mono">${left}</b> / ${total}</span> <span class="cap">อาชีพตอนนี้ (ประมาณ): ${esc(jobAt(D, J, j, lv).name)} · เพดาน ${c}</span>${edited ? '<span class="cap">· คุณแก้ค่าเองอยู่ (เปลี่ยนเลเวลจะไม่รีเซ็ต)</span>' : '<span class="cap">· ใช้สูตรแนะนำอยู่ (เปลี่ยนเลเวลแล้วค่าตามให้)</span>'}`;
      const body = sim.querySelector(".sm-body");
      body.innerHTML = `<div class="sm-g"><div class="sm-stats">${ST.map(s => `<div class="sm-r ${main[0] === s ? "main" : ""}"><span class="sm-n"><b>${STN[s]}</b><small>${STT[s]}</small></span>
          <button type="button" data-d="-10" data-s="${s}" aria-label="ลด ${STN[s]} 10">−10</button><button type="button" data-d="-1" data-s="${s}" aria-label="ลด ${STN[s]}">−</button>
          <span class="sm-v mono ${b[s] > c ? "over" : ""}">${b[s]}</span>
          <button type="button" data-d="1" data-s="${s}" aria-label="เพิ่ม ${STN[s]}" ${cost1(b[s]) > left || b[s] >= 99 ? "disabled" : ""}>+</button><button type="button" data-d="10" data-s="${s}" aria-label="เพิ่ม ${STN[s]} 10" ${cost1(b[s]) > left || b[s] >= 99 ? "disabled" : ""}>+10</button>
          <span class="sm-bar"><i style="width:${Math.min(100, b[s] / 99 * 100)}%"></i><em style="left:${c / 99 * 100}%"></em></span>
          <small class="cap">แต้มถัดไปใช้ ${cost1(b[s])}</small></div>`).join("")}</div>
        <div class="sm-out">
          <div><span>HP</span><b class="mono">${d.hp.toLocaleString()}</b></div><div><span>SP</span><b class="mono">${d.sp.toLocaleString()}</b></div>
          <div><span>ATK (จาก ${d.atkSrc})</span><b class="mono">${d.atk}</b></div><div><span>MATK</span><b class="mono">${d.matk[0]}–${d.matk[1]}</b></div>
          <div><span>โอกาสตีโดน (มอนเลเวลเท่าเรา)</span><b class="mono">${d.hit}%</b></div><div><span>โอกาสมอนตีโดนเรา</span><b class="mono">${d.flee}%</b></div>
          <div><span>โอกาสคริ</span><b class="mono">${d.crit}%</b></div><div><span>ตีเร็วขึ้น</span><b class="mono">+${d.aspd}%</b></div><div><span>ร่ายเร็วขึ้น</span><b class="mono">${d.cast}%</b></div>
          <div><span>ลดดาเมจที่โดน</span><b class="mono">${d.red.toFixed(1)}%</b></div>
        </div></div>
        ${ST.some(s => b[s] > c) ? `<p class="sm-warn">${ST.filter(s => b[s] > c).map(s => STN[s]).join(", ")} เกินเพดาน ${c} · แต้มที่เกินได้ผลแค่ 40% ควรย้ายไปลงค่าอื่น</p>` : ""}
        ${left > 0 && left < 30 && !edited && recommend(j, lv).extra ? `<p class="cap">เหลือ ${left} แต้ม ไม่พออัปค่าหลักต่อ เก็บไว้เลเวลหน้า หรือลง ${STN[recommend(j, lv).extra]} ก็ได้</p>` : ""}
        ${left < 0 ? `<p class="sm-warn">แต้มไม่พอ เกินมา ${-left} แต้ม ลดค่าอื่นลงก่อน</p>` : ""}
        <div class="sm-act"><button type="button" class="sm-rec">ใช้สูตรแนะนำของเลเวลนี้</button><button type="button" class="sm-reset">เริ่มใหม่ (ทุกค่า 5)</button></div>
        <p class="cap">ตัวเลขคิดจากสเตตัสอย่างเดียว ยังไม่รวมอาวุธ ชุด การ์ด และบัฟ</p>`;
      body.querySelectorAll("[data-d]").forEach(x => x.onclick = () => { const s = x.dataset.s, dd = +x.dataset.d; edited = true; if (dd < 0) b[s] = Math.max(5, b[s] + dd); else { let k = dd, l = ptsAt(lv) - spent(b); while (k-- > 0 && b[s] < 99 && cost1(b[s]) <= l) { l -= cost1(b[s]); b[s]++; } } drawSim(); const n = body.querySelector(`[data-s="${s}"][data-d="${dd}"]`); n && n.focus(); });
      body.querySelector(".sm-rec").onclick = () => { b = recommend(j, lv).b; edited = false; drawSim(); };
      body.querySelector(".sm-reset").onclick = () => { b = {str:5,agi:5,vit:5,int:5,dex:5,luk:5}; edited = true; drawSim(); };
    }
    btn.onclick = () => { const o = sim.hidden; sim.hidden = !o; btn.setAttribute("aria-expanded", o); btn.textContent = o ? "ปิดตัวลองบิ้ว ▾" : "ลองบิ้วเอง ▸"; if (o) { if (!sim.firstChild) skel(); drawSim(); } };
  }
  window.JobPlan = { mount, recommend, ptsAt, getStyle: () => STYLE, setStyle: (i) => { STYLE = i | 0; }, onStyle: null };
})();
