/* JobView — renders one job's dossier from jobs-data.json. Shared by the guide page and the personal plan page.
   JobView.render(rootEl, data, jobId, {img:"jimg/", nav:(id)=>{}, linkable:(id)=>bool}) */
(function () {
  const ROLE = {melee:{n:"ตีใกล้",c:"--r-melee"},ranged:{n:"ยิงไกล",c:"--r-ranged"},magic:{n:"เวท",c:"--r-magic"},support:{n:"ฮีล·บัฟทีม",c:"--r-support"},tank:{n:"HP สูง",c:"--r-tank"}};
  const STAT = [["str","STR"],["agi","AGI"],["vit","VIT"],["int","INT"],["dex","DEX"],["luk","LUK"]];
  const MAINN = {str:"STR",int:"INT",dex:"DEX",agi:"AGI",vit:"VIT",luk:"LUK"};
  const TYPEN = {phys:"กายภาพ",magic:"เวท",best:"ATK/MATK ตัวสูง",hybrid:"ผสม",buff:"บัฟ",heal:"ฮีล",debuff:"ดีบัฟ"};
  const KINDN = {active:"กดใช้",passive:"ติดตัว",buff:"บัฟ",heal:"ฮีล"};
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const cv = v => `var(${v})`;
  function meter(lbl, val, max, c, cap, show, extra) {
    return `<div class="jvm${extra||""}"><span class="lab">${lbl}</span><span class="jvt"><span class="fill" style="width:${Math.min(100,val/max*100)}%;--c:${cv(c)}"></span>${cap?`<span class="capline" style="left:${cap/max*100}%" title="เพดาน Lv 60"></span>`:""}</span><span class="val mono">${show}</span></div>`;
  }
  function tile(D, s, maxMul, top, img) {
    const tn = TYPEN[s.type]||"", kn = KINDN[s.kind]||"";
    const mm = s.igmax ?? s.mulmax;
    const pw = mm ? `<div class="pw"><span class="mini"><i style="width:${Math.max(4,mm/maxMul*100)}%"></i></span><span class="mono">${mm}%</span></div>` : "";
    return `<article class="jvs${top?" top":""}" style="--c:${cv("--el-"+(s.el||"neutral"))}">${top?`<span class="star">แรงสุด</span>`:""}<div class="ic">${s.icon?`<img src="${img}${s.icon}.webp" alt="" loading="lazy">`:""}</div><div style="min-width:0"><div class="nm">${esc(s.name)}</div><div class="meta">${kn?`<span class="jc k" style="--c:${cv(s.kind==="passive"?"--muted":"--jv-night")}">${kn}</span>`:""}${tn?`<span class="jc">${tn}</span>`:""}<span class="jc">${esc(D.el[s.el]||"ไม่มีธาตุ")}</span><span class="jc">สูงสุด Lv ${s.max||"-"}</span>${s.cd?`<span class="jc">คูล ${s.cd} วิ</span>`:""}</div>${pw}<div class="d">${esc(s.dmax||s.d1)}</div></div></article>`;
  }
  let LAST = "over", SUB = "1";
  function render(root, D, id, o) {
    o = o || {}; const img = o.img || "jimg/"; const nav = o.nav || (()=>{}); const can = o.linkable || (()=>true);
    const J = {}; D.jobs.forEach(x => J[x.id] = x); const j = J[id]; if (!j) { root.innerHTML = `<p class="empty">ไม่พบอาชีพนี้</p>`; return; }
    const path = j.path.map(p => p === j.id ? `<b>${esc(J[p] ? J[p].name : p)}</b>` : (J[p] && can(p) ? `<button data-nav="${p}">${esc(J[p].name)}</button>` : esc(J[p] ? J[p].name : p))).join(" → ");
    const maxHp = D.maxHp || Math.max(...D.jobs.map(x => x.hp)), maxSp = D.maxSp || Math.max(...D.jobs.map(x => x.sp));
    const plan = new Set(j.plan.map(p => p.stat));
    const MC = j.mech, NST = MC && MC.styles ? MC.styles.length : 0;
    const SEL = window.JobPlan ? Math.min(window.JobPlan.getStyle(), Math.max(0, NST - 1)) : 0;
    if (window.JobPlan) window.JobPlan.setStyle(SEL);
    const STY = NST ? MC.styles[SEL] : null;
    const S60 = window.JobPlan && j.plan ? window.JobPlan.recommend(j, 60, D, SEL).b : j.stats60;
    const stats = STAT.map(([k,n]) => meter(n, S60[k], 99, `--s-${k}`, 63, S60[k], (S60[k] > 5 || plan.has(k)) ? "" : " off")).join("");
    const hasB = D.builds && D.builds[j.id];
    const order = hasB ? STAT.filter(([k]) => S60[k] > 5).sort((a, b) => S60[b[0]] - S60[a[0]]).map(([k, n]) => `<b>${n} ${S60[k]}</b>`).join(" · ") + ` (ที่ Lv 60 · ${STY ? esc(STY.name) : ""})` : j.plan.map((p,i) => `<b>${MAINN[p.stat]||p.stat}</b> ${i===0?"ถึงเพดาน":"รอง"}`).join(" → ");
    const w = j.weapons.length ? j.weapons.map(x => `<div class="wpn"><b>${esc(x.name)}</b><span class="k">${x.ranged?"ยิงไกล · ใช้ DEX":"ความแรงของอาวุธ"} <span class="mono">×${x.k ?? "-"}</span></span><span class="mini"><i style="width:${Math.min(100,(x.k||0)/1.4*100)}%"></i></span></div>`).join("") : `<span class="empty">ใช้อาวุธเดียวกับขั้นก่อนหน้า</span>`;
    const sk = j.skills, lines = j.lines.filter(l => sk.some(s => s.line === l.id));
    const maxMul = Math.max(1, ...sk.map(s => (s.igmax ?? s.mulmax) || 0)), tops = new Set(j.top);
    const prev = j.path.slice(0,-1).filter(p => J[p] && can(p)).map(p => `<button class="ln" data-nav="${p}">ดูสกิล ${esc(J[p].name)}</button>`).join("");
    const detail = D.detail && D.detail[j.id] ? `<details class="box detail"><summary><h3 style="display:inline">ตัวเลขละเอียด (สำหรับคนอยากรู้ลึก)</h3></summary><p class="cap">ตัวเลขในส่วนนี้เป็นช่วงที่ยืดหยุ่นได้ ถ้าไม่แน่ใจ ให้ทำตามแท็บ "อัปตามเลเวล"</p>${D.detail[j.id]}</details>` : "";
    const SK = {}; sk.forEach(s => SK[s.id] = s);
    const TIERN = {S:"เมต้า (กลุ่มบนสุด)",A:"เมต้า",B:"กลาง ๆ",C:"ต่ำกว่าอาชีพอื่น","-":"อาชีพเริ่มต้น"};
    const CATN = {lv:"เลเวล",kills:"ฆ่ามอน",boss:"ล่าบอส",pvp:"ประลอง"};
    const m = j.meta || {tier:"-",counts:{}};
    const bar = (l, v, t) => `<div class="mc"><span>${l}</span><span class="mini"><i style="width:${Math.max(3, v || 0)}%"></i></span><span class="mono">${t}</span></div>`;
    const metaBox = `<div class="box metabox"><div class="mt t-${m.tier}"><b>${m.tier}</b><span>${TIERN[m.tier]||""}</span></div><div style="min-width:0;display:grid;gap:6px"><h3>ระดับเมต้า <span class="cap">${esc(m.note||"")}</span></h3>${m.rank ? bar("ความแรงจากสูตร", m.pPower, `อันดับ ${m.powerRank}/${m.of}`) + bar("ความอึด", m.pTough, `ดีกว่า ${m.pTough}% ของขั้นเดียวกัน`) + bar("คนเล่นในท็อป", m.pPeople, `ท็อป100: ${((m.counts||{}).lv||[0])[0]+((m.counts||{}).kills||[0])[0]+((m.counts||{}).boss||[0])[0]+((m.counts||{}).pvp||[0])[0]} ครั้งในทุกอันดับ`) + `<p class="cap">คิดเป็นคะแนน: ความแรงจากสูตร 60% · ความอึด 20% · คนเล่น 20% เทียบกับอาชีพขั้นเดียวกัน · ความแรงมาจากสูตรสกิลในเกม (คูณดาเมจ คูลดาวน์ ดีเลย์ เวลาร่าย ตัวคูณแฝง ปลุกพลัง) ยังนับกลไกพิเศษบางอย่างได้ไม่ครบ เช่น หุ่น/สัตว์เรียกที่ตีเอง</p>` : Object.keys(CATN).map(c => { const v = (m.counts||{})[c] || [0,0]; return `<div class="mc"><span>${CATN[c]}</span><span class="mini"><i style="width:${Math.min(100,v[0]/30*100)}%"></i></span><span class="mono">ท็อป100: ${v[0]} คน · ท็อป20: ${v[1]} คน</span></div>`; }).join("")}</div></div>`;
    const dv = j.dev || {order:[],cards:[],runes:[],sets:[]};
    const SKA = {}; j.path.forEach(p => J[p] && J[p].skills.forEach(s => SKA[s.id] = s));
    const styleOrd = STY && (STY.skillOrder || []).length ? STY.skillOrder.map((o, i) => { const s = SK[o.id] || SKA[o.id] || {}; return `<li class="${i<6?"first":""}"><span class="n mono">${i+1}</span>${s.icon?`<img src="${img}${s.icon}.webp" alt="">`:""}<span class="on">${esc(s.name||o.id)} <b class="mono">→ Lv ${o.to}</b></span></li>`; }).join("") : "";
    const ord = styleOrd || dv.order.map((o,i) => { const s = SK[o.id] || {}; return `<li class="${i<6?"first":""}"><span class="n mono">${i+1}</span>${s.icon?`<img src="${img}${s.icon}.webp" alt="">`:""}<span class="on">${esc(s.name||o.id)} <b class="mono">→ Lv ${o.to}</b></span>${o.why?`<span class="ow">${esc(o.why)}</span>`:""}</li>`; }).join("");
    const WC = n => window.goCard ? `<button type="button" class="wtxt" data-card="${esc(n)}" title="เปิดการ์ดใบนี้ในหน้าการ์ดมอน">${esc(n)}</button>` : esc(n);
    const WL = n => window.goWhere ? `<button type="button" class="wtxt" data-where="${esc(n)}">${esc(n)}</button>` : esc(n);
    const why = a => (a && a.length) ? `<span class="whyl">เพราะ ${a.map(esc).join(" · ")}</span>` : "";
    const SH = D.sheets, sp = (k, i, z) => { if (!SH || !SH[k] || i == null) return ""; const m = SH[k]; return `<i class="jvspr" style="width:${z}px;height:${z}px;background:url(${m.f}) -${(i%m.c)*z}px -${Math.floor(i/m.c)*z}px/${m.c*z}px ${m.r*z}px no-repeat"></i>`; };
    const REC = STY && STY.rec;
    const recSets = REC && REC.sets && REC.sets.length ? REC.sets.map(s => `<div class="dset"><span class="lvb mono">Lv ${s.lv}</span>${s.pi&&s.pi.length?`<span class="dpcs">${s.pi.map(i=>sp("items",i,44)).join("")}</span>`:""}<b>${esc(s.pass)}</b>${s.b3?`<span class="cap">ครบ 3 ชิ้น: ${esc(s.b3)}</span>`:""}<span class="cap">${s.pc.map(WL).join(" · ")}</span>${why(s.why)}</div>`).join("") : "";
    const SLOTN = ["ช่อง 1 · ใช้ได้ตั้งแต่แรก", "ช่อง 2 · อาชีพขั้น 2", "ช่อง 3 · อาชีพขั้น 3", "ปลายเกม (Lv 60+)"];
    const recCards = REC && REC.cards && REC.cards.length ? REC.cards.map((c, ci) => `<div class="dcard"><span class="slotn">${SLOTN[ci] || ""}</span><span class="dci">${sp("mons",c.i,48)}</span><div class="dcn"><b>${WC(c.n)}</b><span class="cap">${c.boss?"การ์ดบอส":"มอน Lv "+c.lv}</span></div><p class="dfx">${esc(c.a)}</p></div>`).join("") : "";
    const planLv = id => Math.max(0, ...((STY && STY.skillOrder) || []).filter(o => o.id === id).map(o => o.to));
    const runeNote = r => { const sk = SKA[r.skill]; if (!sk) return ""; const half = Math.ceil((sk.max || 10) / 2), mine = (sk.id in SK); const pl = planLv(r.skill); return mine ? (pl >= half ? `<span class="cap">ช่องรูนเปิดเมื่อสกิลนี้ถึง Lv ${half} (สายนี้อัปถึง Lv ${pl})</span>` : `<span class="cap warnc">ต้องอัป ${esc(sk.name)} ถึง Lv ${half} ก่อน ถึงจะมีช่องรูน (ลำดับสกิลของสายนี้อัปถึง Lv ${pl})</span>`) : `<span class="cap">สกิลของอาชีพก่อนหน้า · ช่องรูนเปิดเมื่อถึง Lv ${half}</span>`; };
    const recRunes = REC && REC.runes && REC.runes.length ? REC.runes.map((r, ri) => `<div class="dcard"><span class="slotn">อันดับ ${ri + 1} · ใส่ที่ ${esc(r.skn)}</span><span class="dci">${sp("runes",r.i,44)}</span><div class="dcn"><b>${WL(r.n)}</b>${runeNote(r)}</div><p class="dfx">${esc(r.eff)}</p></div>`).join("") : "";
    const sets = recSets || dv.sets.map(s => `<div class="dset"><span class="lvb mono">Lv ${s.lv}</span>${s.pi&&s.pi.length?`<span class="dpcs">${s.pi.map(i=>sp("items",i,44)).join("")}</span>`:""}<b>${esc(s.pass)}</b><span class="cap">${s.pc.map(WL).join(" · ")}</span></div>`).join("");
    const cards = recCards || dv.cards.map(c => `<div class="dcard">${sp("mons",c.i,48)}<div><b>${WC(c.n)}</b> <span class="cap">${c.boss?"การ์ดบอส":"Lv "+c.lv}</span><span>${esc(c.a)}</span></div></div>`).join("");
    const runes = recRunes || dv.runes.map(r => `<div class="drune">${sp("runes",r.i,40)}<div><b>${WL(r.n)}</b><span class="cap">${esc(r.why)}</span></div></div>`).join("");
    const S6 = ["str","agi","vit","int","dex","luk"];
    const FX = (STY && STY.statFx) || {};
    const statWhy = k => { const ex = (((STY && STY.model && STY.model.extra) || []).filter(e => e.stat === k && !/ไม่ช่วย|ไม่มีผล|ไม่เพิ่ม|ไม่ต้อง/.test(e.effect || "")).map(e => String(e.effect || "").replace(/^(STR|AGI|VIT|INT|DEX|LUK)\s+/i, "")))[0];
      const ds = FX.dmgStat || (j.plan[0] && j.plan[0].stat);
      const tankSt = STY && /แทงก์|ปราการ|โล่/.test(STY.name || "");
      if (tankSt && k === "vit") return "ค่าหลักของสายแทงก์: HP +1% ต่อแต้ม และรับดาเมจลดลง 0.2% ต่อแต้ม (สูงสุด 30%)";
      if (tankSt && k === ds) return "ดาเมจตอนตีตอบ: ATK เพิ่ม 1.6 ต่อแต้ม (สายแทงก์ลงรองจาก VIT)";
      if (k === ds) return `ค่าหลักของดาเมจสายนี้: ${k === "int" ? "MATK" : "ATK"} เพิ่ม 1.6 ต่อแต้ม · ลงเต็มประสิทธิภาพถึงเพดาน (30 + 0.55 × เลเวล) เกินจากนั้นได้ผล 40%`;
      if (ex) return ex;
      if (k === "vit") return "HP มากขึ้น อึดขึ้น (ลงหลังค่าหลักถึงเพดานแล้ว ตามสูตรว่าคุ้มกว่าลงค่าหลักเกินเพดาน)";
      if (k === "dex") return FX.castTime ? "ร่ายเร็วขึ้น: เวลาร่าย × (0.8 × (1 − DEX/150) + 0.2) · DEX สำหรับร่ายไม่มีเพดาน 40% แบบค่าดาเมจ ลงได้ถึง 150" : "ตีโดนบ่อยขึ้น: ความแม่น = 80 + เลเวล + DEX − การหลบของมอน";
      if (k === "agi") return FX.usesAspd ? "ตีเร็วขึ้น 0.5% ต่อแต้ม (สูงสุด ×1.5)" : "หลบการโจมตีได้มากขึ้น";
      if (k === "luk") return "คริบ่อยขึ้น 0.3% ต่อแต้ม · คริแรง ×1.4 และไม่สนการหลบ/DEF";
      if (k === "int") return "SP มากขึ้น ฟื้น SP เร็วขึ้น 0.5% ต่อแต้ม";
      if (k === "str") return "ATK กายภาพ และน้ำหนักแบกของ";
      return ""; };
    const PLV = D.planLv || {}; const ent = {0: 1, 1: PLV.t1 || 12, 2: PLV.t2 || 34, 3: PLV.t3 || 88}[j.tier] || 1, kidsN = D.jobs.some(x => x.from === j.id), ext = kidsN ? ({0: PLV.t1 || 12, 1: PLV.t2 || 34, 2: PLV.t3 || 88}[j.tier] || 99) : 99;
    const LVS = [...new Set([ent, ...[20, 40, 60, 80, 90].filter(v => v > ent && v < ext), ext])];
    const B = LVS.map(lv => window.JobPlan ? window.JobPlan.recommend(j, lv, D, SEL).b : S60);
    const base0 = Math.min(...STAT.map(([k]) => Math.min(...B.map(b => b[k] || 0)))); const usedS = STAT.filter(([k]) => B.some(b => (b[k] || 0) > base0));
    const statTable = `<div class="tbl"><table class="sttab"><thead><tr><th>สเตตัส</th>${LVS.map(v => `<th class="mono">Lv ${v}</th>`).join("")}</tr></thead><tbody>${usedS.map(([k, n]) => `<tr><th><b style="color:var(--s-${k})">${n}</b></th>${B.map(b => `<td class="mono">${b[k] || 1}</td>`).join("")}</tr>`).join("")}</tbody></table></div><ul class="stwhy">${usedS.map(([k, n]) => `<li><b style="color:var(--s-${k})">${n}</b> ${esc(statWhy(k))}</li>`).join("")}</ul>`;
    // skills this style needs: final level, the Job Lv it is reached at (points 1 per Job Lv; skills the game starts at Lv 1 count from 1)
    const skillSum = (() => { if (!STY || !(STY.skillOrder || []).length) return "";
      const L = {}; (j.skills || []).forEach(k => { if (k.free) L[k.id] = 1; });
      let pts = 0; const fin = {}, first = [];
      STY.skillOrder.forEach(o => { const cur = L[o.id] || 0; if (o.to <= cur) return; pts += o.to - cur; L[o.id] = o.to; if (!fin[o.id]) first.push(o.id); fin[o.id] = { to: o.to, job: (j.tier === 0 ? 1 : 1) + pts }; });
      const ALL = {}; D.jobs.forEach(x => (x.skills || []).forEach(k => ALL[k.id] = k));
      const own = new Set((j.skills || []).map(k => k.id)); first.sort((a, b) => fin[a].job - fin[b].job);
      const prevCore = (STY.core || []).filter(id => !own.has(id) && ALL[id] && !first.includes(id)).map(id => { const pj = D.jobs.find(x => (x.skills || []).some(k => k.id === id)); return `${esc(ALL[id].name)} (${esc(pj ? pj.name : "")})`; });
      return `<p class="cap">เรียงตาม Job Lv ของ${esc(j.name)} (Job Lv นับใหม่จาก 1 หลังเปลี่ยนอาชีพ · ได้ 1 แต้มต่อ Job Lv)</p>${prevCore.length ? `<p class="cap">สกิลจากอาชีพก่อนหน้าที่สายนี้ใช้: ${prevCore.join(" · ")} — อัปตอนยังเป็นอาชีพนั้น ดูในแท็บอัปตามเลเวล</p>` : ""}<ul class="sksum">${first.map(id => { const k = ALL[id] || {}, f = fin[id]; return `<li>${k.icon ? `<img src="${img}${k.icon}.webp" alt="">` : ""}<b>${esc(k.name || id)}</b><span class="mono">ถึง Lv ${f.to}${k.max ? ` / ${k.max}` : ""}</span><span class="cap">${k.max && f.to >= k.max ? "อัปเต็ม" : "อัปถึงเลเวลนี้"}ตอน Job Lv ${Math.min(f.job, j.maxJob || 50)} ของ${esc(j.name)}</span></li>`; }).join("")}</ul>`; })();
    const AI = (D.sheets || {}).all;
    const spA = (i, z) => { if (!AI || i == null) return ""; const k = z / AI.s; return `<i class="jvspr" style="width:${z}px;height:${z}px;background:url(${AI.f}) -${(i % AI.c) * z}px -${Math.floor(i / AI.c) * z}px/${AI.c * z}px ${AI.r * z}px no-repeat"></i>`; };
    const RN = { common: "ธรรมดา", rare: "หายาก", epic: "มหากาพย์", legend: "ตำนาน" };
    const recW = REC && (REC.weapons || []).length ? REC.weapons.map(w => `<div class="dset"><span class="lvb mono">Lv ${w.lv}</span><span class="dpcs">${spA(w.ic, 44)}</span><b>${WL(w.n)}</b><span class="cap">${esc(w.wt)} · ${RN[w.r] || esc(w.r)} · ATK ${w.atk}</span>${w.boost ? `<span>${esc(w.boost)}</span>` : ""}${w.ab ? `<span class="cap">ความสามารถ: ${esc(w.ab)}</span>` : ""}${why(w.why)}</div>`).join("") : "";
    const SLOTO = { W: "อาวุธ (มี 2 แถว · อาวุธบอส 3 แถว) เรียงจากสำคัญสุด", D: "เสื้อ · กางเกง · รองเท้า (ชิ้นละ 1 แถว)", H: "หมวก · แว่น (1 แถว)", A: "เครื่องประดับ (1 แถว)" };
    const recO = REC && REC.opts ? Object.keys(SLOTO).filter(k => (REC.opts[k] || []).length).map(k => `<div class="dopt"><b>${SLOTO[k]}</b><ol>${REC.opts[k].map(o => `<li><b>${esc(o.th)}</b> <span class="cap">(สูงสุด ${o.max}${/^(stat|hit|spKill|threat)/.test(o.k) ? "" : "%"})</span> — ${esc(o.why)}</li>`).join("")}</ol></div>`).join("") : "";
    const firstSk = (() => { if (!STY || !(STY.skillOrder || []).length) return []; const ALL = {}; D.jobs.forEach(x => (x.skills || []).forEach(k => ALL[k.id] = k)); const seen = []; STY.skillOrder.forEach(o => { if (!seen.includes(o.id) && ALL[o.id]) seen.push(o.id); }); const fin = {}; STY.skillOrder.forEach(o => { fin[o.id] = Math.max(fin[o.id] || 0, o.to); }); const good = seen.filter(id => fin[id] >= Math.min(5, ALL[id].max || 10)); return (good.length >= 3 ? good : seen).slice(0, 3).map(id => ALL[id].name); })();
    const W0 = REC && (REC.weapons || [])[0], S0 = REC && (REC.sets || [])[0];
    // กล่องเริ่มเร็ว: อาชีพที่ต้องเปลี่ยนต่อก่อน Lv 60 ให้บอกสเตตัสตอนจะเปลี่ยนอาชีพ ไม่ใช่ Lv 60
    const QL = ext < 60 ? ext : 60, SQ = QL === 60 ? S60 : (window.JobPlan && j.plan ? window.JobPlan.recommend(j, QL, D, SEL).b : S60);
    const orderQ = hasB ? STAT.filter(([k]) => SQ[k] > 5).sort((a, b) => SQ[b[0]] - SQ[a[0]]).map(([k, n]) => `<b>${n} ${SQ[k]}</b>`).join(" · ") + ` (ที่ Lv ${QL}${QL < 60 ? " ก่อนเปลี่ยนอาชีพ" : ""} · ${STY ? esc(STY.name) : ""})` : order;
    const quickBox = STY ? `<div class="box quick"><h3>เริ่มเล่น${esc(STY.name)} ทำ 3 อย่างนี้ก่อน</h3><ol class="qk">
      <li><b>ลงสเตตัส</b><span>${orderQ}</span><button type="button" class="qgo" data-sec="1">ดูทุกเลเวล + เหตุผล</button></li>
      <li><b>อัปสกิลก่อน</b><span>${firstSk.map(esc).join(" → ") || "-"}</span><button type="button" class="qgo" data-sec="2">ดูสกิลทั้งหมดของสาย</button></li>
      <li><b>หาของ</b><span>${W0 ? `อาวุธ ${WL(W0.n)} (Lv ${W0.lv})` : ""}${W0 && S0 ? " · " : ""}${S0 ? `ชุด ${WL(S0.pc[0])} ครบ 3 ชิ้น (Lv ${S0.lv})` : ""}</span><button type="button" class="qgo" data-sec="3">ดูของทุกช่วงเลเวล</button></li>
    </ol></div>` : "";
    const optL = k => REC && REC.opts && (REC.opts[k] || []).length ? `<div class="optl"><b>ออฟที่ควรหาบน${SLOTO[k]}</b><ol>${REC.opts[k].map(o => `<li><b>${esc(o.th)}</b> <span class="cap">(สูงสุด ${o.max}${/^(stat|hit|spKill|threat)/.test(o.k) ? "" : "%"})</span> ${esc(o.why)}</li>`).join("")}</ol></div>` : "";
    const devBox = `<div class="box dev"><h3>คอมโบทั้งชุดของ${STY ? esc(STY.name) : "อาชีพนี้"} <span class="cap">สเตตัส สกิล อาวุธ ชุด (พร้อมออฟ) การ์ด รูน เลือกให้เสริมกันตามวิธีเล่นของสายนี้ · แต่ละสายใช้ของไม่เหมือนกัน · ทุกข้อบอกเหตุผล</span></h3>
      <div class="dstep" id="dev1"><span class="dn">1</span><div style="min-width:0"><h4>สเตตัสที่ต้องลง <span class="cap">คำนวณจากสูตรในเกม ให้แรงสุดตามแต้มที่มีในแต่ละเลเวล (ค่าที่ไม่อยู่ในตาราง ไม่ต้องลง)</span></h4>${statTable}<button type="button" class="dgo" data-go="plan">ดูทีละเลเวล (สเตตัส + สกิลคู่กัน) →</button></div></div>
      <div class="dstep"><span class="dn">2</span><div style="min-width:0"><h4>สกิลที่สายนี้ต้องมี <span class="cap">คำนวณว่าแต้มลงตรงไหนแล้วดาเมจ/ความอึดเพิ่มมากที่สุด · ได้แต้มสกิล 1 แต้มต่อ Job Lv · สกิลที่เกมให้ Lv 1 ฟรี นับจาก Lv 1</span></h4>${skillSum || `<ol class="dord">${ord}</ol>`}<button type="button" class="dgo" data-go="plan">ดูว่าแต่ละเลเวลลงสกิลอะไร →</button></div></div>
      ${recW ? `<div class="dstep"><span class="dn">3</span><div style="min-width:0"><h4>อาวุธที่เข้าคอมโบกับสายนี้ ตามช่วงเลเวล <span class="cap">เลือกตัวที่เพิ่มพลังสกิลหลักของสายนี้ก่อน แล้วดูความสามารถที่เข้ากับวิธีเล่น</span></h4><div class="dsets">${recW}</div>${optL("W")}</div></div>` : ""}
      <div class="dstep"><span class="dn">4</span><div style="min-width:0"><h4>ชุดเกราะที่เหมาะกับสายนี้ ตามช่วงเลเวล <span class="cap">ใส่ครบ 3 ชิ้นได้โบนัสชุด</span></h4>${window.goWhere?`<p class="cap">แตะชื่อชุดหรือรูน เพื่อดูว่าดรอปจากมอนตัวไหน · แตะชื่อการ์ด เพื่อเปิดการ์ดใบนั้น</p>`:""}<div class="dsets">${sets}</div><div class="optg">${optL("D")}${optL("A")}${optL("H")}</div></div></div>
      
      <div class="dstep"><span class="dn">5</span><div style="min-width:0"><h4>การ์ดช่องพาสซีฟที่เหมาะกับสายนี้ <span class="cap">ใส่ได้เฉพาะพาสซีฟแบบติดตัว · แตะชื่อเพื่อเปิดการ์ด</span></h4><div class="dcards">${cards}</div></div></div>
      <div class="dstep"><span class="dn">6</span><div style="min-width:0"><h4>รูนที่เหมาะกับสายนี้ <span class="cap">${esc((D.slots || {}).rune || "")} · ใส่ได้กับสกิลที่บอกจริง (ตามชนิดสกิลในเกม) · ใส่ที่หน้าสกิล (K) · รวม 3 อันเป็นขั้นถัดไปที่ป๋าหมูหริ่ง (ช่างตีเหล็กในค่ายกลางป่า) · แนะนำเฉพาะรูนที่หาได้จากมอน</span></h4><div class="druns">${runes}</div></div></div>
    </div>`;
    const WR = D.wrules || {};
    const needW = st => { const ids = [...(st.core || []), ...((st.skillOrder || []).map(o => o.id))]; const m = {}; ids.forEach(id => { if (WR[id] && SKA[id]) (m[WR[id]] = m[WR[id]] || []).push(SKA[id].name); }); return Object.entries(m).map(([w, n]) => `<li><b>${esc(w)}</b> <span class="cap">ใช้กับ ${[...new Set(n)].map(esc).join(", ")}</span></li>`).join(""); };
    const fxTags = st => st.statFx ? `<p class="mfx">${[st.statFx.canCrit === false ? "ติดคริไม่ได้ (ไม่ต้องลง LUK)" : st.statFx.guaranteedCrit ? "ท่าหลักติดคริเองทุกครั้ง (ไม่ต้องลง LUK)" : "ติดคริได้ (LUK ช่วย)", st.statFx.canMiss === false ? "ตีไม่พลาด (ไม่ต้องลง DEX เพื่อความแม่น)" : "ตีพลาดได้ (ต้องลง DEX ให้แม่น)", st.statFx.usesAspd ? "ตีเร็วขึ้นแล้วแรงขึ้น (AGI ช่วย)" : "ตีเร็วไม่ได้ช่วย", st.statFx.castTime ? "ต้องร่าย (DEX ช่วยให้ร่ายเร็ว)" : "", st.statFx.magicShare ? "มีดาเมจเวทปน (INT ช่วย)" : ""].filter(Boolean).map(x => `<span>${x}</span>`).join("")}</p>` : "";
    const styleBox = STY ? `<div class="box mech"><h3>เลือกสายการเล่น <span class="cap">แตะเลือกสายที่อยากเล่น ทั้งหน้าจะเปลี่ยนเป็นของสายนั้น</span></h3>
      <div class="mpick" role="tablist" aria-label="สายการเล่น">${MC.styles.map((st, i) => `<button type="button" role="tab" class="mpb" data-sty="${i}" aria-selected="${i === SEL}"><span class="mi mono">${i + 1}</span><b>${esc(st.name)}</b>${st.hl ? `<small class="plus">จุดเด่น: ${esc(st.hl.plus)}</small>${(st.hl.tags || []).length ? `<span class="htags">${st.hl.tags.map(t => `<i>${esc(t)}</i>`).join("")}</span>` : ""}` : `<small>${esc(st.desc || "")}</small>`}</button>`).join("")}</div>
      ${quickBox}
      ${STY.hl ? `<p class="hlrow"><span class="hlp">✓ จุดเด่น: ${esc(STY.hl.plus)}</span><span class="hlm">✕ จุดด้อย: ${esc(STY.hl.minus)}</span></p>` : ""}
      <details class="mstd"><summary><span>ทำไมต้องสายนี้ · วิธีเล่น · อาวุธที่ต้องถือ</span><span class="mstb">แตะเพื่อดู ▾</span></summary>
      <article class="mst">
        <h4>${esc(STY.name)}</h4>
        <p>${esc(STY.desc || "")}</p>
        ${(STY.core || []).length ? `<div><span class="cap">สกิลหลักของสาย</span><div class="mcore">${STY.core.map(id => { const s = SKA[id]; return s ? `<span class="mcs">${s.icon ? `<img src="${img}${s.icon}.webp" alt="">` : ""}${esc(s.name)}</span>` : ""; }).join("")}</div></div>` : ""}
        ${(STY.combo || []).length ? `<div><span class="cap">คอมโบ / วิธีเล่น ทำตามลำดับ</span><ol class="mcombo">${STY.combo.map(c => `<li>${esc(c)}</li>`).join("")}</ol></div>` : ""}
        ${(() => { const EX = (STY.model && STY.model.extra) || [], oth = EX.filter(e => !S6.includes(e.stat)); return oth.length ? `<div><span class="cap">กลไกพิเศษของสายนี้</span><ul class="mext">${oth.map(e => `<li>${esc(e.effect || "")}</li>`).join("")}</ul></div>` : ""; })()}
        ${needW(STY) ? `<div><span class="cap">อาวุธที่ต้องถือ (ตามกฎในเกม ถ้าไม่ถือ สกิลเหล่านี้กดไม่ได้หรือไม่ได้ผล)</span><ul class="mwpn">${needW(STY)}</ul></div>` : ""}
        ${(STY.gear || []).length ? `<p class="cap">หมายเหตุอาวุธ: ${STY.gear.map(esc).join(" · ")}</p>` : ""}
      </article></details>
      ${(MC.mechanics || []).length ? `<details class="mmech"><summary>รายละเอียดสกิลแบบเจาะลึก (${MC.mechanics.length} ข้อ) แตะเพื่อดู</summary><ul>${MC.mechanics.map(x => `<li><b>${esc(x.name || x.skill)}</b> ${esc(x.rule || "")}</li>`).join("")}</ul></details>` : ""}
      <p class="cap">ข้อมูลดึงมาจากตัวเกมเอง ตัวเลขในเกมจริงอาจต่างไปเล็กน้อย</p></div>` : "";
    root.classList.add("jv");
    const ownW = j.weapons.map(x => x.name); const JB = {}; D.jobs.forEach(x => JB[x.id] = x);
    // ขั้น 2–3 ถืออาวุธของขั้นก่อนได้ด้วย (สกิลของอาชีพเองก็ต้องใช้ เช่น เรนเจอร์ต้องใช้ธนู) — แสดงรวมกัน
    const inhW = [...new Set((j.path || []).slice(0, -1).flatMap(id => ((JB[id] || {}).weapons || []).map(x => x.name)))].filter(n => !ownW.includes(n));
    const wnames = (ownW.join(" / ") || "") + (inhW.length ? `${ownW.length ? " + " : ""}${inhW.join(" / ")} (จากขั้นก่อน)` : "") || "ตามขั้นก่อนหน้า";
    const top2 = STAT.filter(([k]) => S60[k] > 5).sort((a, b) => S60[b[0]] - S60[a[0]]).slice(0, 2).map(([k, n]) => n);
    const mainSt = top2.length ? top2.join(" + ") : (j.plan[0] ? MAINN[j.plan[0].stat] : "-");
    const TABS = [["over","ภาพรวม"],["dev","สายเล่น · สูตรพัฒนา"],["plan","อัปตามเลเวล"],["skills",`สกิล (${sk.length})`]];
    if (!TABS.some(t => t[0] === LAST)) LAST = "over";
    root.innerHTML = `
    <header class="jvh">
      <div class="jvp">${j.head?`<img src="${img}${j.head}.webp" alt="">`:""}</div>
      <div class="jvh-t"><div class="path">${path}</div>
        <h2>${esc(j.name)}${j.tier>=1&&j.meta&&(j.meta.tier==="S"||j.meta.tier==="A")?` <span class="mk2">(เมต้า${j.meta.tier==="S"?" ★":""})</span>`:""}</h2>
        <p>${esc(j.desc)}</p>
        <div class="tags">${j.roles.map(r => `<span class="tag" style="--c:${cv(ROLE[r].c)}">${ROLE[r].n}</span>`).join("")}<span class="tag o">ขั้น ${j.tier}</span><span class="tag o">Job สูงสุด ${j.maxJob}</span></div>
      </div>
      <dl class="facts">
        <div class="f-tier t-${m.tier}"><dt>ระดับเมต้า</dt><dd><b>${m.tier}</b><span>${TIERN[m.tier]||""}</span></dd></div>
        <div><dt>ค่าหลัก${STY ? " · " + esc(STY.name) : ""}</dt><dd><b class="mono">${mainSt}</b><span>ตามบิ้วของสายที่เลือก</span></dd></div>
        <div><dt>อาวุธ</dt><dd><b>${esc(wnames)}</b><span>${j.roles.map(r => ROLE[r].n).join(" · ")}</span></dd></div>
        <div><dt>HP · SP</dt><dd><b class="mono">×${j.hp} · ×${j.sp}</b><span>เลขยิ่งสูง ยิ่งเลือดเยอะ/มานาเยอะ</span></dd></div>
      </dl>
    </header>
    <nav class="jvtabs" role="tablist" aria-label="หัวข้อของอาชีพนี้">${TABS.map(([k,n]) => `<button role="tab" type="button" data-tab="${k}" aria-selected="${k===LAST}">${n}</button>`).join("")}</nav>
    <section class="jvpanel" data-p="over" ${LAST==="over"?"":"hidden"}>
      ${metaBox}
      <div class="jvg">
        <div class="box"><h3>สเตตัสแนะนำที่ Lv 60${STY ? ` · ${esc(STY.name)}` : ""}</h3><span class="cap">ลงตามลำดับ: ${order} · เส้นตั้ง = เพดาน 63</span>${stats}</div>
        <div class="box"><h3>ความทน · มานา</h3><span class="cap">เทียบทุกอาชีพ (ยิ่งยาว HP/SP ต่อเลเวลยิ่งเยอะ)</span>
          ${meter("HP", j.hp, maxHp, "--r-melee", 0, "×"+j.hp)}${meter("SP", j.sp, maxSp, "--r-magic", 0, "×"+j.sp)}
          <h3 style="margin-top:6px">อาวุธ</h3><div class="wpns">${w}</div>
          ${j.traps.length?`<h3 style="margin-top:6px">ระวัง</h3><div class="traps">${j.traps.map(t => `<div class="trap">${esc(t)}</div>`).join("")}</div>`:""}
        </div>
      </div>
      <div class="next"><span>เริ่มเล่นอาชีพนี้:</span><button type="button" data-go="dev">ดูสูตรพัฒนา →</button><button type="button" data-go="plan">ดูว่าแต่ละเลเวลอัปอะไร →</button></div>
    </section>
    <section class="jvpanel" data-p="dev" ${LAST==="dev"?"":"hidden"}>${styleBox}${devBox}</section>
    <section class="jvpanel" data-p="plan" ${LAST==="plan"?"":"hidden"}><div class="box plan"></div></section>
    <section class="jvpanel" data-p="skills" ${LAST==="skills"?"":"hidden"}>
    <div class="box"><h3>สกิลของ${esc(j.name)} <span class="cap">${sk.length} สกิล</span></h3>
      <div class="lines"><button class="ln" data-l="all" aria-pressed="true">ทั้งหมด</button>${lines.map(l => `<button class="ln" data-l="${l.id}" aria-pressed="false" style="--c:${cv("--el-"+(l.el||"neutral"))}"><i></i>${esc(l.name)}</button>`).join("")}${prev}</div>
      <div class="legend"><span><i style="--c:var(--jv-lamp)"></i>กรอบส้ม = แรงสุดของอาชีพ</span><span>แถบ = % ของ ATK/MATK ที่ Lv สูงสุด</span><span>สีขอบไอคอน = ธาตุ</span></div>
      <div class="jvskills"></div></div>
    ${detail}
    </section>`;
    const show = k => { LAST = k; root.querySelectorAll(".jvtabs [data-tab]").forEach(t => t.setAttribute("aria-selected", t.dataset.tab === k)); root.querySelectorAll(".jvpanel").forEach(p => p.hidden = p.dataset.p !== k); };
    root.querySelectorAll(".jvtabs [data-tab]").forEach(t => t.onclick = () => show(t.dataset.tab));
    root.querySelector(".jvtabs").onkeydown = e => { const L = [...root.querySelectorAll(".jvtabs [data-tab]")], i = L.findIndex(t => t.dataset.tab === LAST); const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : -9; if (n === -9) return; const t = L[(n + L.length) % L.length]; show(t.dataset.tab); t.focus(); };
    (() => { const box = root.querySelector(".box.dev"); if (!box) return; const steps = [...box.querySelectorAll(":scope > .dstep")]; if (steps.length < 2) return;
      const LBL = { "1": "สเตตัส", "2": "สกิล", "3": "อาวุธ + ออฟ", "4": "ชุดเกราะ + ออฟ", "5": "การ์ด", "6": "รูน" };
      steps.forEach(d => { d.dataset.sec = (d.querySelector(".dn") || {}).textContent || ""; });
      const bar = document.createElement("div"); bar.className = "subtabs"; bar.setAttribute("role", "tablist"); bar.setAttribute("aria-label", "หัวข้อคอมโบ");
      bar.innerHTML = steps.map(d => `<button type="button" role="tab" data-sub="${d.dataset.sec}">${LBL[d.dataset.sec] || d.dataset.sec}</button>`).join("");
      box.insertBefore(bar, steps[0]);
      const pick = k => { if (!steps.some(d => d.dataset.sec === k)) k = steps[0].dataset.sec; SUB = k; steps.forEach(d => d.hidden = d.dataset.sec !== k); bar.querySelectorAll("[data-sub]").forEach(b => b.setAttribute("aria-selected", b.dataset.sub === k)); };
      bar.querySelectorAll("[data-sub]").forEach(b => b.onclick = () => pick(b.dataset.sub));
      root.querySelectorAll(".qgo[data-sec]").forEach(b => b.onclick = () => { pick(b.dataset.sec); box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); });
      pick(SUB); })();
    try { localStorage.setItem("nc_last", j.id + "|" + SEL); } catch (e) {}
    root.querySelectorAll("[data-jump]").forEach(b => b.onclick = () => { const t = root.querySelector("#" + b.dataset.jump); if (t) t.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); });
    root.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { show(b.dataset.go); root.querySelector(".jvtabs").scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start"}); });
    let line = "all";
    const grid = root.querySelector(".jvskills");
    const draw = () => { grid.innerHTML = sk.filter(s => line === "all" || s.line === line).map(s => tile(D, s, maxMul, tops.has(s.id), img)).join("") || `<p class="empty">ไม่มีสกิลในสายนี้</p>`; };
    draw();
    root.querySelectorAll(".ln[data-l]").forEach(b => b.onclick = () => { line = b.dataset.l; root.querySelectorAll(".ln[data-l]").forEach(x => x.setAttribute("aria-pressed", x === b)); draw(); });
    root.querySelectorAll("[data-nav]").forEach(b => b.onclick = () => nav(b.dataset.nav));
    const rerender = () => { const y = window.scrollY; render(root, D, id, o); window.scrollTo(0, y); };
    root.querySelectorAll("[data-sty]").forEach(b => b.onclick = () => { window.JobPlan && window.JobPlan.setStyle(+b.dataset.sty); rerender(); const n = root.querySelector(`[data-sty="${b.dataset.sty}"]`); n && n.focus(); });
    if (window.JobPlan) window.JobPlan.onStyle = rerender;
    const pb = root.querySelector(".box.plan"); if (pb) { if (window.JobPlan) window.JobPlan.mount(pb, D, j, img); else pb.remove(); }
  }
  window.JobView = { render, ROLE, MAINN };
})();
