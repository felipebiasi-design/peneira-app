// ====== Helpers ======
const $ = (id) => document.getElementById(id);
const fmt = (n, d=2) => (Number.isFinite(n) ? n.toFixed(d) : "—");
const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0,16);
};

function toNum(v){
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function varianceSample(arr){
  const xs = arr.filter(x => Number.isFinite(x));
  const n = xs.length;
  if(n < 2) return NaN;
  const mean = xs.reduce((a,b)=>a+b,0)/n;
  const ss = xs.reduce((a,b)=>a + (b-mean)**2, 0);
  return ss/(n-1);
}

function download(filename, text, mime="text/plain"){
  const blob = new Blob([text], {type: mime});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
}

function csvEscape(v){
  const s = String(v ?? "");
  if(/[",\n;]/.test(s)) return '"' + s.replaceAll('"','""') + '"';
  return s;
}

function formatSieveLabel(k){
  if(k==="pan") return "Fundo";
  // k comes as "7.50" etc. Convert to Brazilian format, trimming trailing zeros
  let s = String(k);
  if(s.includes(".")){
    let [a,b] = s.split(".");
    b = (b || "").replace(/0+$/,"");
    if(b.length===0) return a;
    return a + "," + b;
  }
  return s;
}

// ====== IndexedDB ======
const DB_NAME = "peneira_db";
const DB_VER = 1;
const STORE = "registros";

function openDB(){
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if(!db.objectStoreNames.contains(STORE)){
        const st = db.createObjectStore(STORE, {keyPath:"id"});
        st.createIndex("tipo", "tipo", {unique:false});
        st.createIndex("dt", "dt", {unique:false});
        st.createIndex("lote", "lote", {unique:false});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(obj){
  const db = await openDB();
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(obj);
    tx.oncomplete = ()=>resolve(true);
    tx.onerror = ()=>reject(tx.error);
  });
}

async function dbGetAll(){
  const db = await openDB();
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = ()=>resolve(req.result || []);
    req.onerror = ()=>reject(req.error);
  });
}

async function dbClear(){
  const db = await openDB();
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = ()=>resolve(true);
    tx.onerror = ()=>reject(tx.error);
  });
}

// ====== UI: status ======
function updateNet(){
  $("netStatus").textContent = navigator.onLine ? "Online" : "Offline";
}
window.addEventListener("online", updateNet);
window.addEventListener("offline", updateNet);

// ====== Tabs ======
function setTab(name){
  document.querySelectorAll(".tab").forEach(b=>{
    b.classList.toggle("active", b.dataset.tab===name);
  });
  document.querySelectorAll(".tabpane").forEach(p=>{
    p.classList.toggle("hidden", p.id !== "tab-"+name);
  });
}
document.querySelectorAll(".tab").forEach(b=>{
  b.addEventListener("click", ()=>setTab(b.dataset.tab));
});

// ====== PENEIRA calc ======
const sieveOrder = ["7.50","7.25","7.00","6.75","6.50","6.25","6.00","5.75","5.50","5.25","5.00","pan"];

function readSieveInputs(){
  const m = {};
  document.querySelectorAll("input.sieve").forEach(inp=>{
    m[inp.dataset.sieve] = toNum(inp.value);
  });
  return m;
}

function calcPeneira(){
  const w = readSieveInputs();
  const informado = toNum($("amostraTotal")?.value);
  const soma = sieveOrder.reduce((a,k)=>a + (w[k]||0), 0);
  // Se o usuário informar o peso total da amostra, usamos ele como base do % (mesmo que a soma não bata)
  const total = (informado>0) ? informado : soma;

  $("totalAmostra").textContent = total>0 ? fmt(total,1) : "—";

  // aviso simples se a soma dos retidos não bater com o total informado
  if(informado>0 && Math.abs(soma-informado) > Math.max(1, informado*0.005)){
    $("totalAmostra").textContent = fmt(total,1) + "  (⚠ soma=" + fmt(soma,1) + ")";
  }

  // predominant (highest % excluding pan by default)
  let best = null, bestPct = -1;
  const rows = [];
  let acc = 0;
  for(const k of sieveOrder){
    const g = w[k]||0;
    const pct = total>0 ? (g/total)*100 : 0;
    acc += pct;
    rows.push({k,g,pct,acc});
    if(k !== "pan" && pct > bestPct){
      bestPct = pct; best = k;
    }
  }
  $("predominante").textContent = (best && total>0) ? formatSieveLabel(best) : "—";

  // % above 6.0 (7 + 6.5 + 6.0)
  const above = (w["7.50"]||0)+(w["7.25"]||0)+(w["7.00"]||0)+(w["6.75"]||0)+(w["6.50"]||0)+(w["6.25"]||0)+(w["6.00"]||0);
  const abovePct = total>0 ? above/total*100 : NaN;
  $("acima6").textContent = total>0 ? fmt(abovePct,1)+"%" : "—";

  const tbody = $("tblPeneira");
  tbody.innerHTML = "";
  for(const r of rows){
    const tr = document.createElement("tr");
    const label = formatSieveLabel(r.k);
    tr.innerHTML = `
      <td>${label}</td>
      <td>${fmt(r.g,1)}</td>
      <td>${total>0 ? fmt(r.pct,1)+"%" : "—"}</td>
      <td>${total>0 ? fmt(r.acc,1)+"%" : "—"}</td>
    `;
    tbody.appendChild(tr);
  }

  return {total, w, predominant: best, abovePct: Number.isFinite(abovePct)?abovePct:null};
}

document.querySelectorAll("input.sieve").forEach(inp=>inp.addEventListener("input", calcPeneira));
$("amostraTotal")?.addEventListener("input", calcPeneira);

// ====== PMS (Excel logic) ======
function buildReps(){
  const wrap = $("reps8");
  wrap.innerHTML = "";
  for(let i=1;i<=8;i++){
    const lab = document.createElement("label");
    lab.innerHTML = `Rep ${i} (g)<input class="rep" data-i="${i}" type="number" step="0.1" inputmode="decimal" placeholder="Ex.: 18.0" />`;
    wrap.appendChild(lab);
  }
}
buildReps();

function calcPMS(){
  const reps = Array.from(document.querySelectorAll("input.rep")).map(i=>toNum(i.value)).filter(v=>v>0);
  const um = toNum($("pmsUmidade").value);
  const alvo = toNum($("pmsAlvo").value) || 13;
  const limite = toNum($("pmsLimite").value) || 0.04;

  const mean = reps.length ? reps.reduce((a,b)=>a+b,0)/reps.length : NaN;
  const varS = varianceSample(reps);
  const sd = Number.isFinite(varS) ? Math.sqrt(varS) : NaN;
  const cv = (Number.isFinite(sd) && Number.isFinite(mean) && mean!==0) ? (sd/mean) : NaN;

  $("pmsMedia").textContent = Number.isFinite(mean) ? fmt(mean,3) : "—";
  $("pmsVar").textContent = Number.isFinite(varS) ? fmt(varS,6) : "—";
  $("pmsCv").textContent = Number.isFinite(cv) ? fmt(cv,4) : "—";

  let pms = NaN;
  let status = "—";
  if(reps.length < 8){
    status = "Informe 8 repetições";
  } else if(Number.isFinite(cv) && cv < limite){
    pms = mean * 10;
    status = "OK (CV < limite)";
  } else if(Number.isFinite(cv)){
    status = "Pesar mais 8 amostras abaixo";
  }

  $("pms").textContent = Number.isFinite(pms) ? fmt(pms,2) : "—";
  // correção para umidade alvo: PMS_corr = PMS * ((100-um_atual)/(100-alvo))
  const pmsCorr = (Number.isFinite(pms) && um>0) ? pms * ((100-um)/(100-alvo)) : NaN;
  $("pmsCorr").textContent = Number.isFinite(pmsCorr) ? fmt(pmsCorr,2) : "—";
  $("pmsStatus").textContent = status;

  // pesos com +0,2% (mesmo do Excel)
  const plus = 0.2/100;
  const sac = [
    {nome:"Sacaria", sementes:200000, fator:0.2},
    {nome:"Big-bag", sementes:5000000, fator:5}
  ];
  const tb = $("tblSacos");
  tb.innerHTML = "";
  for(const s of sac){
    const kgAtual = Number.isFinite(pms) ? (pms*s.fator)*(1+plus) : NaN;
    const kgCorr  = Number.isFinite(pmsCorr) ? (pmsCorr*s.fator)*(1+plus) : NaN;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${s.nome}</td>
      <td>${s.sementes.toLocaleString("pt-BR")}</td>
      <td>${Number.isFinite(kgAtual) ? fmt(kgAtual,3) : "—"}</td>
      <td>${um ? fmt(um,1)+"%" : "—"}</td>
      <td>${Number.isFinite(kgCorr) ? fmt(kgCorr,3) : "—"}</td>
      <td>${alvo ? fmt(alvo,1)+"%" : "—"}</td>
    `;
    tb.appendChild(tr);
  }

  return {reps, mean, varS, sd, cv, pms, pmsCorr, um, alvo, limite};
}
document.addEventListener("input", (e)=>{
  if(e.target.matches("input.rep") || e.target.id==="pmsUmidade" || e.target.id==="pmsAlvo" || e.target.id==="pmsLimite"){
    calcPMS();
  }
});

// ====== Save / History ======
function newId(){
  return "R_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2,8);
}

async function refreshList(){
  const all = await dbGetAll();
  $("dbStatus").textContent = "DB: " + all.length;
  const q = ($("search").value || "").toLowerCase().trim();
  const list = $("list");
  list.innerHTML = "";

  const filtered = all
    .sort((a,b)=> (b.dt||"").localeCompare(a.dt||""))
    .filter(r=>{
      if(!q) return true;
      return JSON.stringify(r).toLowerCase().includes(q);
    });

  for(const r of filtered){
    const div = document.createElement("div");
    div.className = "item";
    const top = document.createElement("div");
    top.className = "itemTop";
    top.innerHTML = `
      <div>
        <strong>${r.tipo==="peneira" ? "Teste de peneira" : "PMS"}</strong>
        <div class="badge">${r.dt || ""}</div>
      </div>
      <div class="badge">ID: ${r.id}</div>
    `;
    const body = document.createElement("div");
    body.className = "small";
    if(r.tipo==="peneira"){
      body.textContent = `Lote: ${r.lote||"—"} | Cultivar: ${r.cultivar||"—"} | Amostra(g): ${fmt(r.amostra_total_g ?? r.total,1)} | Pred: ${r.predominante||"—"}`;
    } else {
      body.textContent = `Umidade: ${r.um||"—"}% | PMS(g): ${Number.isFinite(r.pms)?fmt(r.pms,2):"—"} | PMS corr(g): ${Number.isFinite(r.pmsCorr)?fmt(r.pmsCorr,2):"—"}`;
    }
    div.appendChild(top);
    div.appendChild(body);
    list.appendChild(div);
  }
}

$("search").addEventListener("input", refreshList);

// ====== Buttons ======
$("dt").value = nowLocal();
$("pmsUmidade").value = "12.5";
calcPeneira();
calcPMS();

$("btnLimparPeneira").addEventListener("click", ()=>{
  $("dt").value = nowLocal();
  $("lote").value = "";
  $("cultivar").value = "";
  $("umidade").value = "";
  $("amostraTotal").value = "";
  document.querySelectorAll("input.sieve").forEach(i=>i.value="");
  calcPeneira();
});

$("btnSalvarPeneira").addEventListener("click", async ()=>{
  const c = calcPeneira();
  const rec = {
    id: newId(),
    tipo: "peneira",
    dt: $("dt").value || nowLocal(),
    lote: $("lote").value?.trim() || "",
    cultivar: $("cultivar").value?.trim() || "",
    umidade: toNum($("umidade").value) || null,
    total: c.total,
    predominant: c.predominant,
    predominante: c.predominant ? formatSieveLabel(c.predominant) : null,
    acima6_pct: c.abovePct,
    amostra_total_g: c.total,
    soma_retidos_g: Object.values(c.w||{}).reduce((a,b)=>a+(Number(b)||0),0),
    pesos: c.w
  };
  await dbPut(rec);
  await refreshList();
  setTab("historico");
});

$("btnExportCsv").addEventListener("click", async ()=>{
  const all = await dbGetAll();
  const header = [
    "id","tipo","dt","lote","cultivar","umidade","amostra_total_g","soma_retidos_g","predominante",
    "p750_g","p725_g","p700_g","p675_g","p650_g","p625_g","p600_g","p575_g","p550_g","p525_g","p500_g","fundo_g",
    "pms_um","pms_alvo","pms_limite","pms_media_g","pms_var_g2","pms_cv","pms_g","pms_corr_g"
  ];
  const lines = [header.join(";")];
  for(const r of all){
    const p = r.pesos || {};
    lines.push(header.map(k=>{
      let v = "";
      if(k==="total_g") v = r.total ?? "";
      else if(k==="predominante") v = r.predominante ?? "";
      else if(k==="amostra_total_g") v = r.amostra_total_g ?? r.total ?? "";
      else if(k==="soma_retidos_g") v = r.soma_retidos_g ?? "";
      else if(k==="p750_g") v = p["7.50"] ?? "";
      else if(k==="p725_g") v = p["7.25"] ?? "";
      else if(k==="p700_g") v = p["7.00"] ?? "";
      else if(k==="p675_g") v = p["6.75"] ?? "";
      else if(k==="p650_g") v = p["6.50"] ?? "";
      else if(k==="p625_g") v = p["6.25"] ?? "";
      else if(k==="p600_g") v = p["6.00"] ?? "";
      else if(k==="p575_g") v = p["5.75"] ?? "";
      else if(k==="p550_g") v = p["5.50"] ?? "";
      else if(k==="p525_g") v = p["5.25"] ?? "";
      else if(k==="p500_g") v = p["5.00"] ?? "";
      else if(k==="fundo_g") v = p["pan"] ?? "";
      else if(k==="pms_um") v = r.um ?? "";
      else if(k==="pms_alvo") v = r.alvo ?? "";
      else if(k==="pms_limite") v = r.limite ?? "";
      else if(k==="pms_media_g") v = r.mean ?? "";
      else if(k==="pms_var_g2") v = r.varS ?? "";
      else if(k==="pms_cv") v = r.cv ?? "";
      else if(k==="pms_g") v = r.pms ?? "";
      else if(k==="pms_corr_g") v = r.pmsCorr ?? "";
      else v = r[k] ?? "";
      return csvEscape(v);
    }).join(";"));
  }
  download("registros_peneira_pms.csv", lines.join("\n"), "text/csv;charset=utf-8");
});

$("btnBackup").addEventListener("click", async ()=>{
  const all = await dbGetAll();
  download("backup_peneira_pms.json", JSON.stringify({exportedAt:new Date().toISOString(), records: all}, null, 2), "application/json");
});

$("importInput").addEventListener("change", async (e)=>{
  const f = e.target.files?.[0];
  if(!f) return;
  const txt = await f.text();
  let data;
  try{ data = JSON.parse(txt); }catch{ alert("JSON inválido"); return; }
  const recs = data.records || data;
  if(!Array.isArray(recs)){ alert("Formato inválido"); return; }
  for(const r of recs){
    if(r && r.id) await dbPut(r);
  }
  await refreshList();
  alert("Importado!");
  e.target.value = "";
});

$("btnWipe").addEventListener("click", async ()=>{
  if(!confirm("Apagar todos os registros?")) return;
  await dbClear();
  await refreshList();
});

// Save PMS snapshot (optional): double click on PMS title
document.querySelector("#tab-pms h2").addEventListener("dblclick", async ()=>{
  const c = calcPMS();
  const rec = {
    id: newId(),
    tipo: "pms",
    dt: nowLocal(),
    um: c.um,
    alvo: c.alvo,
    limite: c.limite,
    mean: c.mean,
    varS: c.varS,
    cv: c.cv,
    pms: c.pms,
    pmsCorr: c.pmsCorr
  };
  await dbPut(rec);
  await refreshList();
  alert("PMS salvo no histórico!");
});

// ====== Init ======
updateNet();
refreshList();

// ====== Service worker ======
if("serviceWorker" in navigator){
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
