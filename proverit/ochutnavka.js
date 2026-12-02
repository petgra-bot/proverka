// Ochutnávka zdarma přímo v prohlížeči (přepis nemo/nastroje/ochutnavka.py, 8. 11. 2026).
// Povodně, hluk, radon, územní plán a okolí pro jednu budovu; žádný server, žádné ukládání.
// Všechny služby (Geoportál Praha, ČGS, IPR, ČÚZK) povolují dotazy z prohlížeče (CORS).
// Barvy podle stejných pravidel jako plný report; plný report navíc posuzuje pozemky, zdroje hluku a výšku nad hladinou.

const OCH = {
  RUIAN: "https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/Prohlizeci_sluzba_nad_daty_RUIAN/MapServer",
  ZAPLAVY: "https://gs-pub.praha.eu/arcgis/rest/services/ti/zaplavy/MapServer",
  HLUK: "https://gs-pub.praha.eu/arcgis/rest/services/hm/hluk/MapServer",
  RADON: "https://mapy.geology.cz/arcgis/rest/services/Geohazardy/radon50/MapServer",
  MPP: "https://mp.iprpraha.cz/arcgis/rest/services/Hosted",
  ELEKTRINA: "https://gs-pub.praha.eu/arcgis/rest/services/ti/elektrina/MapServer",
  ZABAGED: "https://ags.cuzk.gov.cz/arcgis/rest/services/ZABAGED_POLOHOPIS/MapServer",
  ORTOFOTO: "https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO/MapServer",
  UAP: "https://gs-pub.praha.eu/arcgis/rest/services/uap/zamery/MapServer",
  // Okolí Prahy (okresy Praha-východ a Praha-západ, Petr 21. 11. 2026): celostátní záplavová území a hlukové mapy MZd.
  VUV: "https://ags.vuv.cz/arcgis/rest/services/isvs_voda/isvs_voda/MapServer",
  MZD: "https://geoportal.mzcr.cz/server/rest/services/SHM2022",
};
const OCH_HLUK_OKOLI = ["Silnice", "Zeleznice", "Letiste", "Aglomerace_Silnice", "Aglomerace_Zeleznice"];
// Plánované záměry města (územně analytické podklady) – stejné vrstvy jako uzemni_plan.py; v prohlížeči jedním dotazem identify.
const OCH_UAP_VRSTVY = "all:2,3,4,5,6,7,8,9,10,12,13,14,15,16,17,18,19,21,22,23,24,25,26,27,28,29,36,37";
// Vybavenost z OpenStreetMap: předem stažené dlaždice na našem webu (test/vybavenost.py), každá se načte jednou za návštěvu.
// Celá ČR po dlaždicích 0,2° × 0,3° (cca 22 × 22 km, 28. 11. 2026; dřív soubory po krajích): prohlížeč stáhne jen dlaždice
// v okruhu 3 km od domu. Chybějící dlaždice (404) = žádná místa (les, hranice státu). Rozměr musí sedět s test/vybavenost.py.
const OCH_DLAZDICE = [0.2, 0.3];
const OCH_VYBAVENOST_VERZE = 2;
const ochVybavenostSliby = {};
const OCH_VYBAVENOST = (klic) => (ochVybavenostSliby[klic] ||= fetch(`/proverit/vybavenost/${klic}.json?v=${OCH_VYBAVENOST_VERZE}`).then((r) => {
  if (r.status === 404) return {};
  if (!r.ok) { delete ochVybavenostSliby[klic]; throw new Error(`vybavenost ${r.status}`); }
  return r.json();
}));
// Nejvýš cca 4 řádky textu na oblast (Petr 1. 12. 2026): delší text zkrátit na celé věty a odkázat na Prověrku.
function ochKratce(t, max = 210) {
  t = String(t || "");
  if (t.length <= max) return t;
  const vety = t.match(/[^.!?]+[.!?]+(\s|$)/g) || [t];
  let out = "";
  for (const v of vety) { if ((out + v).length > max - 22) break; out += v; }
  out = (out || t.slice(0, max - 25).replace(/\s+\S*$/, "") + "…").trim();
  return /Prověr/.test(out) ? out : out + " Podrobně v Prověrce.";
}
const OCH_STAV = { zelena: "V pořádku", oranzova: "Ověřit", cervena: "Riziko", seda: "Nezjištěno", info: "Informace" };
// Radon: oranžově tam, kde doporučujeme měření (index 3, u rodinného domu i 2) – zelená s úkolem „změřte“ mátla (hodnocení 13. 11.).
const ochRadonBarva = (idx, rodinny) => idx === 3 || (rodinny && idx === 2) ? "oranzova" : idx === 1 || idx === 2 ? "zelena" : "seda";
const OCH_AREALY = {
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(102 + i), [100, "průmyslový areál"]])),
  "111": [300, "chov hospodářských zvířat (zápach)"], "303": [200, "stadion (hluk při akcích)"],
  "305": [300, "auto-moto areál (hluk)"], "307": [500, "střelnice (hluk)"], "315": [200, "zábavní park (hluk)"],
  "403": [100, "depo dopravy"], "404": [100, "technické služby"], "406": [300, "čistírna odpadních vod (zápach)"],
  "408": [100, "autobusové nádraží"], "409": [100, "čerpací stanice pohonných hmot"], "411": [100, "vysílač"],
  "414": [200, "věznice"], "415": [200, "kasárny, vojenský objekt"],
};

// ---------- dotazy ----------
// Ochutnávka má na všechno nejvýš 10 s (Petr 13. 11. 2026: 5 s; 15. 11.: 7 s; 21. 11.: 10 s kvůli vybavenosti): dotazy se ukončí v termínu OCH_KONEC.
// Každá oblast se ukáže, jakmile je hotová, takže pomalejší řádek nezdrží ostatní.
let OCH_KONEC = Infinity;

async function ochVolej(url, params, ms = 12000, pokus = 1) {
  ms = Math.max(300, Math.min(ms, OCH_KONEC - performance.now()));
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { method: "POST", body: new URLSearchParams({ f: "json", ...params }), signal: ctrl.signal });
    if (!r.ok) throw new Error(`služba odpověděla ${r.status}`);
    const d = await r.json();
    if (d.error) throw new Error(d.error.message || "chyba služby");
    return d;
  } catch (e) {
    if (pokus < 2 && OCH_KONEC - performance.now() > 1500) return ochVolej(url, params, ms, pokus + 1);  // jedno opakování, když je čas
    throw e;
  } finally { clearTimeout(t); }
}
function ochGeom(poly) {
  return { geometry: JSON.stringify({ rings: poly, spatialReference: { wkid: 5514 } }), geometryType: "esriGeometryPolygon",
           inSR: 5514, spatialRel: "esriSpatialRelIntersects" };
}
async function ochPrvky(vrstva, poly, { vzdalenost, pole = "*", geometrie = false, where = "1=1" } = {}) {
  const p = { where, outFields: pole, returnGeometry: geometrie, outSR: 5514, ...ochGeom(poly) };
  if (vzdalenost) Object.assign(p, { distance: vzdalenost, units: "esriSRUnit_Meter" });
  if (geometrie) p.maxAllowableOffset = 0.5;
  return (await ochVolej(`${vrstva}/query`, p)).features || [];
}
async function ochPocet(vrstva, poly, vzdalenost) {
  const p = { where: "1=1", returnCountOnly: true, ...ochGeom(poly) };
  if (vzdalenost) Object.assign(p, { distance: vzdalenost, units: "esriSRUnit_Meter" });
  return (await ochVolej(`${vrstva}/query`, p)).count || 0;
}

// ---------- geometrie (S-JTSK, metry) ----------
function ochSegDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function ochUvnitr(p, rings) {
  let in_ = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) in_ = !in_;
  }
  return in_;
}
function ochCary(g) { return g.rings || g.paths || (g.x !== undefined ? [[[g.x, g.y]]] : []); }
function ochVzdalenost(dum, g) {
  const b = ochCary(g); if (!b.length) return null;
  if (g.rings && dum.some((r) => r.some((p) => ochUvnitr(p, g.rings)))) return 0;
  if (b.some((r) => r.some((p) => ochUvnitr(p, dum)))) return 0;
  let min = Infinity;
  const hrany = (rs) => rs.flatMap((r) => r.slice(1).map((p, i) => [r[i], p]));
  const ha = hrany(dum), hb = hrany(b);
  for (const r of b) for (const p of r) for (const [a, c] of ha) min = Math.min(min, ochSegDist(p, a, c));
  for (const r of dum) for (const p of r) for (const [a, c] of hb.length ? hb : b.flat().map((p) => [p, p])) min = Math.min(min, ochSegDist(p, a, c));
  return min;
}
function ochStred(poly) {
  const r = poly[0]; const n = r.length - 1 || 1;
  return [r.slice(0, n).reduce((s, p) => s + p[0], 0) / n, r.slice(0, n).reduce((s, p) => s + p[1], 0) / n];
}

// Nejmenší vzdálenost k vrstvě do max_m: z geometrie, a když ji vrstva nevrací, půlením parametru distance.
async function ochVzdalenostKVrstve(vrstva, dum, maxM, bezGeometrie = false) {
  if (!bezGeometrie) {   // vrstvy, které geometrii nevracejí (elektřina), rovnou souběžnými počty
    const f = await ochPrvky(vrstva, dum, { vzdalenost: maxM, pole: "*", geometrie: true });
    if (!f.length) return null;
    const d = f.map((x) => x.geometry ? ochVzdalenost(dum, x.geometry) : null).filter((x) => x !== null);
    if (d.length) return Math.min(...d);
  }
  // Vrstva bez geometrie: vzdálenost ve dvou kolech souběžných dotazů (místo pomalého půlení), přesnost cca 5 m.
  const kolo = async (vzdalenosti) => (await Promise.all(vzdalenosti.map((v) => ochPocet(vrstva, dum, v || undefined).then((n) => n > 0))))
    .findIndex(Boolean);
  const hrube = [0, 25, 50, 100, 150, 200, 250, maxM];
  const i = await kolo(hrube);
  if (i <= 0) return i === 0 ? 0 : null;
  const lo = hrube[i - 1], krok = (hrube[i] - lo) / 5, jemne = [1, 2, 3, 4, 5].map((k) => Math.round(lo + k * krok));
  const j = await kolo(jemne);
  return j < 0 ? hrube[i] : jemne[j];
}
async function ochDomeny(vrstva) {
  const m = await ochVolej(vrstva, {});
  return Object.fromEntries((m.fields || []).filter((f) => f.domain?.codedValues).map((f) => [f.name, Object.fromEntries(f.domain.codedValues.map((c) => [c.code, c.name]))]));
}

// ---------- vyhodnocení ----------
const ochPasmo = (h) => h ? `${Math.round(h) - 5}–${Math.round(h)} dB` : "pod nejnižším pásmem";
function ochBarvaHluku(lden, ln) {
  const d = (lden || 0) - 5, n = (ln || 0) - 5;
  return d >= 70 || n >= 60 ? "cervena" : d >= 55 || n >= 50 ? "oranzova" : "zelena";
}
const ochOk = (x) => x.status === "fulfilled";

// Hluk z rastrů MZd: nejhorší pásmo na obrysu domu (getSamples = jeden dotaz na rastr), horní mez pásma z tabulky atributů.
async function ochHlukMzd(dum, ukazatel) {
  const body = dum[0].filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 8)) === 0).concat([ochStred(dum)]);
  const geom = JSON.stringify({ points: body, spatialReference: { wkid: 5514 } });
  const jeden = async (zdroj) => {
    const url = `${OCH.MZD}/${zdroj}_${ukazatel}/ImageServer`;
    const [tab, s] = await Promise.all([ochVolej(`${url}/rasterAttributeTable`, {}), ochVolej(`${url}/getSamples`,
      { geometry: geom, geometryType: "esriGeometryMultipoint", returnFirstValueOnly: true })]);
    const horni = Object.fromEntries((tab.features || []).map((f) => [String(f.attributes.Value), parseFloat(f.attributes.LDEN || f.attributes.IPEN)]));
    return Math.max(0, ...(s.samples || []).map((x) => horni[String(x.value).split(".")[0]] || 0)) || null;
  };
  const r = await Promise.allSettled(OCH_HLUK_OKOLI.map(jeden));
  if (r.every((x) => x.status === "rejected")) throw new Error("hluková mapa neodpověděla");
  return Math.max(0, ...r.filter(ochOk).map((x) => x.value || 0)) || null;
}

// Mimo Prahu (celá ČR od 28. 11. 2026): stejné řádky jako v Praze, ale z celostátních map; územní plán obce neověřujeme (Petr 21. 11. 2026).
function ochutnavkaOkoli(dum, rodinny, obec) {
  const radek = (oblast, barva, text) => ({ oblast, barva, stav: OCH_STAV[barva], text });
  // Historické povodně (rozlivy DIBAVOD a ČSÚ 2024 z kopie na našem serveru, 29. 11. 2026): jen když zasáhly dům;
  // výpadek nebo chybějící kopie řádek nezmění. Rozliv nezohledňuje pozdější ochranu → nanejvýš „Ověřit“.
  const historie = (async () => {
    const api = window.OBJEDNAVKY?.api;
    if (!api || api.startsWith("/")) return {};
    const [x, y] = ochStred(dum);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), Math.min(5000, Math.max(800, OCH_KONEC - performance.now())));
    try {
      const r = await fetch(`${api}/povodne-historie?x=${x.toFixed(1)}&y=${y.toFixed(1)}`, { signal: ctrl.signal });
      const d = r.ok ? await r.json() : null;
      return Array.isArray(d?.povodne) ? d.povodne : [];
    } catch (e) { return []; } finally { clearTimeout(t); }
  })();
  const povodne = (async () => {
    const [[d100, d20, d5, akt, d500], hist] = await Promise.all([
      Promise.all([13, 14, 15, 11, 12].map((v) => ochVzdalenostKVrstve(`${OCH.VUV}/${v}`, dum, 300))), historie]);
    // „při povodni 1997“ / „při povodních 1997, 2002 a 2013“
    const seznam = [...new Set(hist.map((p) => p.rok).filter(Boolean))].sort();
    const roky = seznam.length > 1 ? `${seznam.slice(0, -1).join(", ")} a ${seznam.at(-1)}` : (seznam[0] ? String(seznam[0]) : "");
    const povodni = seznam.length > 1 ? "povodních" : "povodni";
    const voda = roky ? ` Podle mapy rozlivů tu byla voda i při ${povodni} ${roky}.` : "";
    if (akt === 0 || d5 === 0 || d20 === 0) return radek("Povodně", "cervena", "Dům leží v záplavovém území častých povodní (aktivní zóna nebo 5–20letá voda)." + voda);
    if (d100 === 0) return radek("Povodně", "cervena", "Dům leží v záplavovém území stoleté vody." + voda);
    if (d500 === 0) return radek("Povodně", "oranzova", "Dům je mimo stoletou vodu, ale v rozlivu 500leté vody" + (d100 ? ` (stoletá voda ${Math.round(d100)} m).` : ".") + voda);
    if (d100 !== null && d100 <= 50) return radek("Povodně", "oranzova", `Hranice stoleté vody ${Math.round(d100)} m od domu; výšku domu nad hladinou ověříme v Prověrce.` + voda);
    if (roky) return radek("Povodně", "oranzova", `Mimo záplavové území, ale při ${povodni} ${roky} sem podle mapy rozlivů došla voda. Ověříme v Prověrce.`);
    return radek("Povodně", "zelena", "Mimo stanovené záplavové území" + (d100 ? `, hranice stoleté vody ${Math.round(d100)} m od domu.` : ", hranice dál než 300 m."));
  })();
  // Provoz ze sčítání dopravy ŘSD 2025 (kopie na našem serveru, 29. 11. 2026): jen tam, kde hluková mapa údaj nemá.
  const provoz = (async () => {
    const api = window.OBJEDNAVKY?.api;
    if (!api || api.startsWith("/")) return [];
    const [x, y] = ochStred(dum);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), Math.min(5000, Math.max(800, OCH_KONEC - performance.now())));
    try {
      const r = await fetch(`${api}/doprava?x=${x.toFixed(1)}&y=${y.toFixed(1)}`, { signal: ctrl.signal });
      const d = r.ok ? await r.json() : null;
      return { silnice: Array.isArray(d?.silnice) ? d.silnice : [], vlaky: d?.vlaky || null };
    } catch (e) { return {}; } finally { clearTimeout(t); }
  })();
  // Regionální trať mimo hlukovou mapu (Petr 2. 12. 2026, stejně jako report – nastroje/vlaky.py): „Ověřit“ do vzdálenosti
  // podle počtu osobních vlaků z jízdního řádu (40+ denně 200 m, 10–39 150 m, 1–9 60 m, žádný 50 m, neznámý 150 m);
  // bez kopie na serveru dřívějších 60 m. Trať v hlukové mapě (82+ vlaků denně) posuzuje mapa.
  const trat = (async () => {
    const { vlaky } = await provoz;
    if (vlaky?.v_mape) return null;
    const dosah = vlaky?.dosah_m ?? 60;
    const trate = await ochPrvky(`${OCH.ZABAGED}/75`, dum, { vzdalenost: dosah, pole: "OBJECTID", geometrie: true }).catch(() => []);
    const d = trate.filter((f) => f.geometry).map((f) => Math.round(ochVzdalenost(dum, f.geometry))).sort((a, b) => a - b)[0];
    if (d == null || d > dosah) return null;
    const pocet = vlaky?.vlaku_den;
    return { d, text: `železniční trať ${d} m` + (pocet == null ? "" : pocet < 0.5 ? " (bez osobních vlaků)" : ` (cca ${Math.round(pocet)} vlaků denně)`) };
  })();
  const hluk = (async () => {
    const [lden, ln] = await Promise.all([ochHlukMzd(dum, "Ldvn"), ochHlukMzd(dum, "Ln")]);
    if (!lden && !ln) {
      const scitane = (await provoz).silnice || [];
      const overit = scitane.find((s) => s.overit);
      const sProvozem = scitane.length ? ` Podle sčítání ŘSD 2025: ${(overit || scitane[0]).popis}.` : "";
      // Bez hlukové mapy rozhoduje vzdálenost ze ZABAGED (stejně jako report, Petr 28. 11. 2026): „Ověřit“ u dálnice
      // do 300 m, silnice I. třídy do 50 m a u trati podle počtu vlaků (výše) – mapa slabší silnice a tratě nepokrývá.
      const [silnice, blizkaTrat] = await Promise.all([
        ochPrvky(`${OCH.ZABAGED}/79`, dum, { vzdalenost: 300, pole: "typsil_k,silnice", geometrie: true,
          where: "typsil_k LIKE 'D%' OR typsil_k LIKE 'M%' OR typsil_k LIKE 'S1%'" }).catch(() => []), trat]);
      const blizke = silnice.filter((f) => f.geometry).map((f) => {
        const typ = String(f.attributes.typsil_k || ""), d = Math.round(ochVzdalenost(dum, f.geometry));
        const nazev = typ.startsWith("S1") ? "silnice I. třídy" : typ.startsWith("D") ? "dálnice" : "silnice pro motorová vozidla";
        const cislo = (String(f.attributes.silnice || "").match(/\d+/) || [""])[0];
        return { d, popis: `${nazev}${cislo ? " " + cislo : ""}`, limit: typ.startsWith("S1") ? 50 : 300 };
      }).filter((x) => x.d <= x.limit).sort((a, b) => a.d - b.d);
      const duvody = [...(blizke[0] ? [`${blizke[0].popis} ${blizke[0].d} m`] : []), ...(blizkaTrat ? [blizkaTrat.text] : [])];
      // Nejvýš 4 řádky na oblast (Petr 1. 12. 2026): podrobnosti (sčítání dopravy, zdroje) až v Prověrce.
      if (duvody.length) return radek("Hluk", "oranzova", `Blízko domu je ${duvody.join(" a ")}; hlukovou mapu tu stát nemá. ` +
        (blizke[0] ? "Hluk tam bývá nad doporučením WHO – podrobně v Prověrce." : "Průjezdy vlaků jsou slyšet – podrobně v Prověrce."));
      if (overit) return radek("Hluk", "oranzova", `Blízko domu je ${overit.popis}; při takovém provozu bývá hluk nad doporučením WHO. Podrobně v Prověrce.`);
      return radek("Hluk", "zelena", "Bez výrazného zdroje hluku blízko domu (dálnice, hlavní silnice, vytížená trať, letiště). Místní provoz ověřte při prohlídce." + sProvozem);
    }
    const b = ochBarvaHluku(lden, ln);
    const mapa = `U nejhlučnější fasády celodenní průměr ${ochPasmo(lden)}, v noci ${ochPasmo(ln)}`;
    // Mapa je zelená, ale blízko je regionální trať, kterou mapa nepokrývá (Zlín 2. 12. 2026) → „Ověřit“ jako v reportu.
    const blizkaTrat = b === "zelena" ? await trat : null;
    if (blizkaTrat) return radek("Hluk", "oranzova", `${mapa}; blízko je ${blizkaTrat.text}, kterou mapa nepokrývá – průjezdy jsou slyšet. Podrobně v Prověrce.`);
    return radek("Hluk", b, mapa + (b !== "zelena" ? " – nad doporučením WHO." : "."));
  })();
  // Typ plochy z mozaiky územních plánů kraje (kopie na našem serveru, 29. 11. 2026; Vysočina, Ústecký a Karlovarský kraj). Jinde a při
  // výpadku dosavadní šedý řádek. Zeleně jen dům na ploše bydlení, smíšené obytné nebo rekreace ve stavu bez rušivého
  // návrhu do 100 m (výroba, doprava, technická infrastruktura…).
  const plan = (async () => {
    // Bez mozaiky kraje neutrálně „Informace“, ne „Nezjištěno“ (Petr 1. 12. 2026: u krajského města to působí jako chyba).
    // Mapy plánů měst (nastroje/oblast.py → UP_MEST): přímý odkaz místo obecného „web obce“.
    // Odkazy na plány 62 měst (proverit/up-mest.js z nemo/nastroje/data/up_mest.json; Petr 1. 12. 2026).
    const um = (window.UP_MEST || {})[obec];
    const mapaMesta = um ? `${um.n} (${um.u.replace(/^https?:\/\//, "").replace(/\/$/, "")})` : null;
    const sedy = radek("Územní plán", "info", mapaMesta
      ? `Územní plán si prohlédnete v ${mapaMesta}. Záměry kraje u domu ukazuje řádek Plánované stavby.`
      : `Plán obce${obec ? " " + obec : ""} najdete na jejím webu nebo v Národním geoportálu územního plánování. Záměry kraje u domu ukazuje řádek Plánované stavby.`);
    const api = window.OBJEDNAVKY?.api;
    if (!api || api.startsWith("/")) return sedy;
    const [x, y] = ochStred(dum);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), Math.min(5000, Math.max(800, OCH_KONEC - performance.now())));
    let d;
    try {
      const r = await fetch(`${api}/plocha?x=${x.toFixed(1)}&y=${y.toFixed(1)}`, { signal: ctrl.signal });
      if (!r.ok) return sedy;
      d = await r.json();
    } catch (e) { return sedy; } finally { clearTimeout(t); }
    const pod = Array.isArray(d.pod_domem) ? d.pod_domem : [], navrhy = Array.isArray(d.navrhy) ? d.navrhy : [];
    if (!pod.length) return sedy;
    const obytna = ["plochy bydlení", "plochy smíšené obytné", "plochy rekreace"].includes(pod[0].skupina) && pod[0].stav === "stav"
      && !pod[0].stare_udaje;   // Ústecký a Karlovarský kraj: údaje obce před rokem 2022 → nikdy zeleně
    const rusive = navrhy.filter((n) => n.rusiva);
    const navrh = rusive[0] || navrhy[0];
    const okoli = navrh ? `; ${navrh.vzdalenost_m} m od domu je navržena plocha ${navrh.popis}` : "";
    return radek("Územní plán", obytna && !rusive.length ? "zelena" : "oranzova",
      `Podle ${pod[0].stare_udaje ? "podkladů" : "mozaiky územních plánů"} kraje leží dům na ploše ${pod[0].popis}${okoli}. ` +
      (pod[0].stare_udaje ? "Údaje obce jsou starší, platný územní plán obce ověříme v Prověrce." : "Platný územní plán obce ověříme v Prověrce."));
  })();
  const okoli = (async () => {
    const [vedeni, arealy] = await Promise.all([ochPrvky(`${OCH.ZABAGED}/88`, dum, { vzdalenost: 300, pole: "napeti", geometrie: true }).catch(() => []),
      ochPrvky(`${OCH.ZABAGED}/114`, dum, { vzdalenost: 500, pole: "typzast_k", geometrie: true }).catch(() => [])]);
    const nalezy = []; let barva = "zelena";
    const vvn = vedeni.filter((f) => f.geometry && parseInt(f.attributes.napeti) >= 110).map((f) => ochVzdalenost(dum, f.geometry));
    if (vvn.length) { const d = Math.round(Math.min(...vvn)); nalezy.push(`vedení velmi vysokého napětí ${d} m od domu` + (d > 25 ? " (mimo ochranné pásmo)" : "")); if (d <= 25) barva = "oranzova"; }
    for (const f of arealy) {
      const def = OCH_AREALY[String(f.attributes.typzast_k)]; if (!def || !f.geometry) continue;
      const d = Math.round(ochVzdalenost(dum, f.geometry));
      if (d <= def[0]) { nalezy.push(`${def[1]} ${d} m`); barva = "oranzova"; }
    }
    return radek("Rizika v okolí", barva, nalezy.length ? `V okolí: ${[...new Set(nalezy)].join("; ")}.` : "Bez průmyslu, čistírny, střelnice či vedení velmi vysokého napětí v blízkosti.");
  })();
  // Záměry kraje ze zásad územního rozvoje (ZÚR) do 500 m: kopie ploch a koridorů všech krajů na našem serveru
  // (nastroje/zur.py, 29. 11. 2026), Středočeský kraj živě. Barvy jako v reportu: dům v koridoru nebo okraj do 200 m
  // → „Ověřit“, dál jen informace. „Nic do 500 m“ smí zaznít, jen když server prověřil všechny kraje do 500 m (pokryto).
  const stavby = (async () => {
    const sedy = radek("Plánované stavby", "seda", "Záměry kraje se teď nepodařilo ověřit; záměry kraje i obce a posudky vlivu na okolí (EIA) prověříme v Prověrce.");
    const api = window.OBJEDNAVKY?.api;
    if (!api || api.startsWith("/")) return sedy;
    const [x, y] = ochStred(dum);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), Math.min(8000, Math.max(800, OCH_KONEC - performance.now())));
    let d;
    try {
      const r = await fetch(`${api}/zamery?x=${x.toFixed(1)}&y=${y.toFixed(1)}`, { signal: ctrl.signal });
      if (!r.ok) return sedy;
      d = await r.json();
    } catch (e) { return sedy; } finally { clearTimeout(t); }
    const z = Array.isArray(d.prvky) ? d.prvky : [];
    if (!z.length) return d.pokryto
      ? radek("Plánované stavby", "zelena", "Kraj do 500 m od domu neplánuje silnici, železnici, vedení ani jiný záměr. Záměry obce a posudky EIA prověříme v Prověrce.")
      : sedy;
    const kde = (p) => p.v_koridoru ? "dům leží v ploše nebo koridoru" : p.vzdalenost_m != null ? `cca ${p.vzdalenost_m} m od domu`
      : p.do_m === 200 ? "do 200 m od domu" : "200–500 m od domu";
    const blizko = (p) => p.v_koridoru || (p.vzdalenost_m ?? p.do_m ?? 1e9) <= 200;
    const popis = (p) => `${p.druh === "územní rezerva" ? "územní rezerva – " : ""}${p.popis}${p.oznaceni ? ` (${p.oznaceni})` : ""}, ${kde(p)}`;
    const pocet = Math.max(z.length, d.pocet || 0);   // server posílá nejvýš 6 nejbližších
    const dalsi = pocet > 1 ? ` (a ${pocet - 1} další)` : "";
    const oranz = z.some(blizko);
    // Nejvýš 4 řádky (Petr 1. 12. 2026): jen nejbližší záměr, ostatní a posudky EIA v Prověrce.
    return radek("Plánované stavby", oranz ? "oranzova" : "info",
      `Kraj počítá do 500 m od domu se záměrem: ${popis(z[0])}${dalsi}. Přesnou trasu a další záměry prověříme v Prověrce.`);
  })();
  return { povodne, hluk, plan, okoli, stavby };
}

// Každá oblast je samostatný slib: na webu se ukáže, jakmile je hotová (průběžné zobrazení, 13. 11. 2026).
function ochutnavkaOblasti(dum, rodinny = true, oblast = "praha", obec = "") {
  const maxPasmo = async (vrstva, pole) => {
    const h = (await ochPrvky(vrstva, dum, { pole })).map((f) => parseFloat(f.attributes[pole])).filter((x) => !isNaN(x));
    return h.length ? Math.max(...h) : null;
  };
  const stred = ochStred(dum);
  const radek = (oblast, barva, text) => ({ oblast, barva, stav: OCH_STAV[barva], text });
  const povodne = oblast === "okoli" ? null : (async () => {
    // Stejná pravidla jako placený report (povodne_hluk.py, D12 20. 11. 2026): ochrana městem → oranžová, hranice stoleté
    // vody do 50 m → oranžová (výšku domu nad hladinou ověří až Prověrka).
    const [d100, d2002, akt, chraneno] = await Promise.all([ochVzdalenostKVrstve(`${OCH.ZAPLAVY}/9`, dum, 300),
      ochVzdalenostKVrstve(`${OCH.ZAPLAVY}/10`, dum, 300), ochPocet(`${OCH.ZAPLAVY}/18`, dum).catch(() => 0),
      ochVolej(`${OCH.ZAPLAVY}/19/query`, { where: "KATEG=4", returnCountOnly: true, ...ochGeom(dum) }).then((x) => (x.count || 0) > 0).catch(() => false)]);
    if (akt > 0) return radek("Povodně", "cervena", "Dům leží v aktivní zóně záplavového území.");
    if (d100 === 0) return chraneno
      ? radek("Povodně", "oranzova", "Dům leží v záplavovém území stoleté vody, území chrání protipovodňová opatření města.")
      : radek("Povodně", "cervena", "Dům leží v záplavovém území stoleté vody.");
    if (d2002 === 0) return radek("Povodně", "oranzova", "Dům je mimo stoletou vodu, ale v rozlivu povodně 2002" + (d100 ? ` (stoletá voda ${Math.round(d100)} m).` : "."));
    if (d100 !== null && d100 <= 50) return radek("Povodně", "oranzova", `Hranice stoleté vody ${Math.round(d100)} m od domu; výšku domu nad hladinou ověříme v Prověrce.`);
    return radek("Povodně", "zelena", "Mimo záplavové území" + (d100 ? `, hranice stoleté vody ${Math.round(d100)} m od domu.` : ", hranice dál než 300 m."));
  })();
  const hluk = oblast === "okoli" ? null : (async () => {
    const [lden, ln] = await Promise.all([maxPasmo(`${OCH.HLUK}/9`, "LDEN"), maxPasmo(`${OCH.HLUK}/10`, "IPEN")]);
    const b = ochBarvaHluku(lden, ln);
    return radek("Hluk", b, `U nejhlučnější fasády celodenní průměr ${ochPasmo(lden)}, v noci ${ochPasmo(ln)}` + (b !== "zelena" ? " – nad doporučením WHO." : "."));
  })();
  const radon = (async () => {
    let a;
    try {
      // Kratší limit (4 s), ať při výpadku ČGS zbude čas na zálohu na našem serveru.
      const f = (await ochVolej(`${OCH.RADON}/1/query`, { where: "1=1", outFields: "radon_idx,radon_popis", returnGeometry: false,
        geometry: JSON.stringify({ x: stred[0], y: stred[1], spatialReference: { wkid: 5514 } }), geometryType: "esriGeometryPoint",
        inSR: 5514, spatialRel: "esriSpatialRelIntersects" }, 4000)).features || [];
      if (!f.length) return radek("Radon", "seda", "Mapa radonu pro tento bod nemá údaj.");
      a = f[0].attributes;
    } catch (e) {
      // Výpadek ČGS (28. 11. 2026 celý mapy.geology.cz): místní kopie mapy na našem serveru (nastroje/radon_zaloha.py).
      const api = window.OBJEDNAVKY?.api;
      if (!api || api.startsWith("/")) throw e;
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), Math.max(800, OCH_KONEC - performance.now()));
      try {
        const r = await fetch(`${api}/radon?x=${stred[0].toFixed(1)}&y=${stred[1].toFixed(1)}`, { signal: ctrl.signal });
        if (!r.ok) throw e;
        a = await r.json();
      } finally { clearTimeout(t); }
      if (a.radon_idx == null) return radek("Radon", "seda", "Mapa radonu pro tento bod nemá údaj.");
    }
    const idx = a.radon_idx;
    const b = ochRadonBarva(idx, rodinny);
    // Krátce (Petr 1. 12. 2026, nejvýš 4 řádky): slovní popis z mapy bývá dlouhý („kvartér, hlubší podloží nízký“).
    return radek("Radon", b, `Radonový index podloží ${["", "nízký", "střední", "vysoký"][idx] || a.radon_popis || idx} (${idx} ze 3)` +
      (b === "oranzova" ? "; doporučujeme radon v domě změřit." : "."));
  })();
  const plan = oblast === "okoli" ? null : (async () => {
    const url = `${OCH.MPP}/MPP_CUR_MPP_300_LOKALITY_P/FeatureServer/0`;
    const korP = ochPrvky(`${OCH.MPP}/MPP_CUR_MPP_600_DI_KORIDORY_P/FeatureServer/0`, dum, { vzdalenost: 100, pole: "objectid", geometrie: true })
      .then((f) => { const d = f.map((x) => x.geometry ? ochVzdalenost(dum, x.geometry) : null).filter((x) => x !== null); return d.length ? Math.min(...d) : null; })
      .catch(() => null);
    const [dom, f, kor] = await Promise.all([ochDomeny(url), ochPrvky(url, dum, { pole: "nazev,stabilita,vyuziti_lok" }), korP]);
    if (!f.length) return radek("Územní plán", "seda", "Metropolitní plán pro tento dům nemá údaj; ověříme v Prověrce.");
    const a = f[0].attributes;
    const l = { nazev: a.nazev, stabilita: dom.stabilita?.[a.stabilita] ?? a.stabilita, vyuziti: dom.vyuziti_lok?.[a.vyuziti_lok] ?? a.vyuziti_lok };
    let text = [`Lokalita ${l.nazev || ""}`.trim(), [l.stabilita, l.vyuziti].filter(Boolean).join(", ")].filter(Boolean).join(": ");
    if (kor !== null) text += kor < 1 ? "; dopravní koridor zasahuje až k domu" : `; dopravní koridor ${Math.round(kor)} m od domu`;
    return radek("Územní plán", String(l.stabilita).startsWith("stabilizovan") && kor === null ? "zelena" : "oranzova", text + ".");
  })();
  const okoli = oblast === "okoli" ? null : (async () => {
    const [vvn, arealy] = await Promise.all([ochVzdalenostKVrstve(`${OCH.ELEKTRINA}/13`, dum, 300, true).catch(() => null),
      ochPrvky(`${OCH.ZABAGED}/114`, dum, { vzdalenost: 500, pole: "typzast_k", geometrie: true }).catch(() => [])]);
    const nalezy = []; let barva = "zelena";
    if (vvn !== null) { nalezy.push(`vedení velmi vysokého napětí ${Math.round(vvn)} m od domu` + (vvn > 25 ? " (mimo ochranné pásmo)" : "")); if (vvn <= 25) barva = "oranzova"; }
    for (const f of arealy) {
      const def = OCH_AREALY[String(f.attributes.typzast_k)]; if (!def || !f.geometry) continue;
      const d = Math.round(ochVzdalenost(dum, f.geometry));
      if (d <= def[0]) { nalezy.push(`${def[1]} ${d} m`); barva = "oranzova"; }
    }
    return radek("Rizika v okolí", barva, nalezy.length ? `V okolí: ${[...new Set(nalezy)].join("; ")}.` : "Bez průmyslu, čistírny, střelnice či vedení velmi vysokého napětí v blízkosti.");
  })();
  const stavby = oblast === "okoli" ? null : (async () => {
    // Záměry do 300 m (identify: tolerance v pixelech, 1 px = 1 m). Posudky EIA jen v Prověrce – portál CENIA z prohlížeče číst nejde.
    const [x, y] = stred;
    const d = await ochVolej(`${OCH.UAP}/identify`, { geometry: JSON.stringify({ x, y }), geometryType: "esriGeometryPoint", sr: 5514,
      layers: OCH_UAP_VRSTVY, tolerance: 300, mapExtent: `${x - 500},${y - 500},${x + 500},${y + 500}`, imageDisplay: "1000,1000,96",
      returnGeometry: true, maxAllowableOffset: 5 });
    const veta = (s) => s && s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase().replace(/([–-]\s+)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s;
    const zamery = new Map();
    for (const r of d.results || []) {
      if (!r.geometry) continue;
      const a = r.attributes || {}, vzd = Math.round(ochVzdalenost(dum, r.geometry));
      if (vzd > 300) continue;
      const kod = a["Kód"] || a.KOD_ZAM || `${r.layerId}-${a.OBJECTID}`;
      const z = { nazev: veta(a["Název"] || a.NAZEV_ZAM || "záměr"), co: [a["Využití"] || a.VYUZITI_ZAM, a["Fáze"] || a.FAZE_ZAM].filter(Boolean).join(", "), vzd };
      if (!zamery.has(kod) || zamery.get(kod).vzd > vzd) zamery.set(kod, z);
    }
    const z = [...zamery.values()].sort((a, b) => a.vzd - b.vzd);
    if (!z.length) return radek("Plánované stavby", "zelena", "Do 300 m od domu město neeviduje plánované stavby ani dopravní záměry.");
    const seznam = z.slice(0, 2).map((x) => `${x.nazev}${x.co ? ` (${x.co})` : ""} ${x.vzd < 1 ? "zasahuje k domu" : `${x.vzd} m`}`).join("; ");
    return radek("Plánované stavby", z[0].vzd <= 100 ? "oranzova" : "info",
      `Do 300 m: ${seznam}${z.length > 2 ? ` a další ${z.length - 2}` : ""}. Podrobně v Prověrce.`);
  })();
  const vybavenost = (async () => {
    // Souřadnice domu ve WGS84 z RÚIAN (body OpenStreetMap jsou ve WGS84), pak dlaždice s body v okruhu cca 3 km.
    const [x, y] = stred;
    const b = await ochVolej(`${OCH.RUIAN}/3/query`, { geometry: JSON.stringify({ x, y, spatialReference: { wkid: 5514 } }), geometryType: "esriGeometryPoint",
      inSR: 5514, spatialRel: "esriSpatialRelIntersects", distance: 30, units: "esriSRUnit_Meter", outFields: "kod", returnGeometry: true, outSR: 4326 });
    const body = (b.features?.[0]?.geometry?.rings || []).flat();
    if (!body.length) throw new Error("souřadnice domu chybí");
    const lon = body.reduce((s, p) => s + p[0], 0) / body.length, lat = body.reduce((s, p) => s + p[1], 0) / body.length;
    // Body z předem stažených dlaždic (OpenStreetMap, test/vybavenost.py): z prohlížeče byl Overpass pomalý a často
    // neodpověděl vůbec (Petr 21. 11. 2026). Nejbližší místa počítáme tady, žádný další dotaz.
    const [dLat, dLon] = OCH_DLAZDICE, klice = new Set();
    for (const la of [lat - 0.03, lat + 0.03]) for (const lo of [lon - 0.045, lon + 0.045]) klice.add(`${Math.floor(la / dLat)}_${Math.floor(lo / dLon)}`);
    const casti = await Promise.all([...klice].map(OCH_VYBAVENOST));
    const data = {};
    for (const c of casti) for (const [k, v] of Object.entries(c)) if (Array.isArray(v)) (data[k] ||= []).push(...v);
    const km = (la, lo) => { const k = Math.PI / 180, a = Math.sin((la - lat) * k / 2) ** 2 + Math.cos(lat * k) * Math.cos(la * k) * Math.sin((lo - lon) * k / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(a)); };
    const NAZVY = { p: "potraviny", s: "škola", k: "školka", a: "lékárna", h: "hřiště nebo park",
      m: "metro", v: "vlak", t: "tramvaj", z: "autobus" };
    const nej = {};
    for (const [kod, nazev] of Object.entries(NAZVY)) {
      const b = data[kod] || [];
      for (let i = 0; i < b.length; i += 2) {
        if (Math.abs(b[i] - lat) > 0.03 || Math.abs(b[i + 1] - lon) > 0.045) continue;   // rychlé síto ~3 km
        const d = km(b[i], b[i + 1]);
        if (d <= 3000 && (!(nazev in nej) || d < nej[nazev])) nej[nazev] = Math.round(d);
      }
    }
    const zaokr = (d) => d < 100 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : d < 1000 ? `${Math.round(d / 50) * 50} m`
      : `${(Math.round(d / 100) / 10).toLocaleString("cs-CZ")} km`;
    // Bez místa do 3 km „v mapě do 3 km není“, ne „dál než 3 km“: OpenStreetMap v ČR chybí asi třetina školek (audit 28. 11. 2026).
    const vzd = (n) => n in nej ? zaokr(nej[n]) : "v mapě do 3 km není";
    // Rozšířeno 21. 11. 2026 (recenze): lékárna, hřiště nebo park a druh dopravy (metro, vlak, tramvaj, autobus).
    const zakl = ["potraviny", "škola", "školka", "lékárna", "hřiště nebo park"].map((n) => `${n} ${vzd(n)}`).join(" · ");
    const doprava = ["metro", "vlak", "tramvaj", "autobus"].filter((n) => (nej[n] ?? 1e9) <= 1000).map((n) => `${n} ${zaokr(nej[n])}`);
    const zastavka = Math.min(...["metro", "vlak", "tramvaj", "autobus"].map((n) => nej[n] ?? 1e9));
    const text = `${zakl} · doprava: ${doprava.length ? doprava.join(", ") : `nejbližší zastávka ${zastavka < 1e9 ? zaokr(zastavka) : "v mapě do 3 km není"}`}`;
    // Barva (Petr 21. 11. 2026, Zvánovice; 28. 11. 2026 bez školy a školky – OpenStreetMap jich v ČR třetinu nezná):
    // ověřit, když je obchod nebo zastávka dál než 1,5 km, nebo když jsou aspoň 2 ze 3 míst (potraviny, lékárna,
    // zastávka) dál než 1 km. Riziko nikdy – je to vlastnost místa, kterou kupující volí, ne vada nemovitosti.
    const daleko = [nej["potraviny"], nej["lékárna"], zastavka].filter((d) => (d ?? 1e9) > 1000).length;
    const pozor = (nej["potraviny"] ?? 1e9) > 1500 || zastavka > 1500 || daleko >= 2;
    return radek("Vybavenost", pozor ? "oranzova" : "zelena", `Nejblíž vzdušnou čarou: ${text}.` + (pozor ? " Na běžné nákupy budete nejspíš jezdit autem." : ""));
  })();
  let { povodne: pov, hluk: hl, plan: pl, okoli: ok, stavby: st } = oblast === "okoli" ? ochutnavkaOkoli(dum, rodinny, obec)
    : { povodne, hluk, plan, okoli, stavby };
  // Povodně a radon jednou řádkou jako v reportu (oblast „Povodně a radon“, Petr 21. 11. 2026): horší barva rozhoduje.
  const PORADI = { cervena: 0, oranzova: 1, seda: 2, zelena: 3, info: 4 };
  const povodneRadon = Promise.allSettled([pov, radon]).then(([pv, rd]) => {
    const casti = [pv.status === "fulfilled" ? pv.value : { barva: "seda", text: "Mapa záplav teď neodpověděla; ověříme v Prověrce." },
      rd.status === "fulfilled" ? rd.value : { barva: "seda", text: "Mapa radonu teď neodpověděla; ověříme v Prověrce." }];
    // Nezjištěný radon (výpadek mapy, bod bez údaje) nezešedí celý řádek: barvu dají povodně (Petr 28. 11. 2026).
    const barva = (casti.filter((c) => c.barva !== "seda").map((c) => c.barva).sort((a, b) => PORADI[a] - PORADI[b])[0]) || "seda";
    return radek("Povodně a radon", barva, `Povodně: ${casti[0].text.replace(/^./, (c) => c.toLowerCase())} Radon: ${casti[1].text.replace(/^Radonový index/, "index").replace(/^./, (c) => c.toLowerCase())}`);
  });
  return { "Povodně a radon": povodneRadon, "Hluk": hl, "Územní plán": pl, "Rizika v okolí": ok, "Vybavenost": vybavenost, "Plánované stavby": st };
}

// ---------- zobrazení ----------
const OCH_ZAMCENE = `
  <tr class="och-zamceno"><th scope="row">Zápisy v katastru</th><td><span class="och-znacka zam">V Prověrce</span></td><td>Věcná břemena, zástavy, exekuce a plomby z výpisu z katastru staženého v den prověrky.</td></tr>
  <tr class="och-zamceno"><th scope="row">Vlastník</th><td><span class="och-znacka zam">V Prověrce</span></td><td>Insolvence prodávajícího; v Prověrce PLUS navíc evidence exekucí.</td></tr>
  <tr class="och-zamceno"><th scope="row">Co udělat</th><td><span class="och-znacka zam">V Prověrce</span></td><td>Verdikt jednou větou a úkoly na míru před rezervací, podpisem a převodem.</td></tr>
  <tr class="och-zamceno och-cena"><th scope="row">Cena</th><td><span class="och-znacka zam">V Prověrce PLUS</span></td><td>Odhad ze skutečných prodejů v domě a okolí (katastr) proti ceně v inzerátu – víte, jestli nepřeplácíte.</td></tr>`;

async function ochutnavka(soKod, cil, { start = performance.now(), obrys: znamy, rodinny = true, adresa = "", oblast = "praha", obec = "" } = {}) {
  OCH_KONEC = start + 10000;
  cil.innerHTML = `<p class="tlumene">Prověřujeme povodně, hluk, radon, územní plán, okolí a vybavenost…</p>`;
  try {
    const dum = znamy || (await ochVolej(`${OCH.RUIAN}/3/query`, { where: `kod=${Number(soKod)}`, outFields: "kod", returnGeometry: true, outSR: 5514 }, 3000)).features?.[0]?.geometry?.rings;
    if (!dum) throw new Error("obrys budovy v RÚIAN chybí");
    cil.dataset.obrys = JSON.stringify(dum.map((r) => r.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])));   // pro stránku průběhu
    // Letecký snímek ČÚZK, dům bíle a šrafovaně s tmavým lemem (Petr 14. 11.: zpět k bílé; výřez 140 × 100 m kolem domu).
    const [cx, cy] = ochStred(dum), w = 140, h = 100, bbox = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    const obr = `${OCH.ORTOFOTO}/export?bbox=${bbox.join(",")}&bboxSR=5514&imageSR=5514&size=700,500&format=jpg&f=image`;
    const sx = (x) => ((x - bbox[0]) / w * 700).toFixed(1), sy = (y) => ((bbox[3] - y) / h * 500).toFixed(1);
    const body = dum.map((r) => r.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" "));
    const obrys = `<defs><pattern id="och-sraf" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="8" height="8" fill="rgba(255,255,255,.22)"/><line x1="0" y1="0" x2="0" y2="8" stroke="#fff" stroke-width="2.5"/></pattern></defs>` +
      body.map((b) => `<polygon points="${b}" fill="url(#och-sraf)" stroke="#0a1e3c" stroke-width="6"/><polygon points="${b}" fill="none" stroke="#fff" stroke-width="3"/>`).join("");
    const oblasti = ochutnavkaOblasti(dum, rodinny, oblast, obec);
    cil.innerHTML = `<details class="sbal ochutnavka" open>
      <summary><span class="hlavicka-sbal"><h2>Přehled zdarma</h2><span class="shrnuti">prověřujeme…</span></span><span class="prepinac" aria-hidden="true"></span></summary>
      <figure class="och-snimek"><img src="${obr}" alt="Letecký snímek okolí domu" width="700" height="500">
        <svg viewBox="0 0 700 500" aria-hidden="true">${obrys}</svg>${window.PRAHA?.mapka ? window.PRAHA.mapka(cx, cy, adresa, "och") : ""}<figcaption>Letecký snímek ČÚZK, prověřovaný dům bíle.</figcaption></figure>
      <table class="och-tabulka"><tbody>
        ${Object.keys(oblasti).map((n) => `<tr class="och-ceka" data-oblast="${esc(n)}"><th scope="row">${esc(n)}</th><td><span class="och-znacka ceka">Prověřujeme</span></td><td><span class="och-nacitani"></span></td></tr>`).join("")}
        ${OCH_ZAMCENE}
      </tbody></table>
      <p class="tlumene">Z veřejných map (${oblast === "okoli" ? "VÚV T. G. M., Ministerstvo zdravotnictví" : "Geoportál hl. m. Prahy, IPR Praha"}, ČGS, ČÚZK, OpenStreetMap) k dnešnímu dni. Orientační přehled pro celý dům; plná Prověrka posuzuje i pozemky, zdroje hluku a výšku nad hladinou. Není to právní ani znalecký posudek.</p>
    </details>`;
    const hotove = {};
    const vypln = (x) => {
      if (hotove[x.oblast]) return;
      hotove[x.oblast] = x;
      const tr = cil.querySelector(`tr[data-oblast="${x.oblast}"]`);
      tr.classList.remove("och-ceka");
      tr.innerHTML = `<th scope="row">${esc(x.oblast)}</th><td><span class="och-znacka ${x.barva}">${x.stav}</span></td><td>${esc(ochKratce(x.text))}</td>`;
    };
    const nestihlo = (n) => ({ oblast: n, barva: "seda", stav: OCH_STAV.seda, text: "Mapová služba teď neodpověděla včas; ověříme v Prověrce." });
    await Promise.race([
      Promise.all(Object.entries(oblasti).map(([n, p]) => p.then(vypln, () => vypln(n === "Vybavenost"
        ? { oblast: n, barva: "seda", stav: OCH_STAV.seda, text: "Vybavenost se teď nepodařilo načíst." } : nestihlo(n))))),
      new Promise((r) => setTimeout(r, Math.max(0, OCH_KONEC - performance.now()))),
    ]);
    Object.keys(oblasti).forEach((n) => vypln(n === "Vybavenost" && !hotove[n]
      ? { oblast: n, barva: "seda", stav: OCH_STAV.seda, text: "Vybavenost se teď nepodařilo načíst." } : nestihlo(n)));   // co nestihlo do 10 s
    const vsechny = Object.values(hotove);
    const pocty = ["cervena", "oranzova", "zelena", "seda"].map((k) => [k, vsechny.filter((x) => x.barva === k).length]).filter(([, n]) => n);
    cil.querySelector(".shrnuti").textContent = pocty.map(([k, n]) => `${n}×\u00a0${OCH_STAV[k].toLowerCase().replace(" ", "\u00a0")}`).join(" · ");
    ochEmail(cil, vsechny, adresa);
    ochZpetna(cil, vsechny, adresa);
    cil.dispatchEvent(new CustomEvent("ochutnavka-hotovo", { detail: { oblasti: vsechny, ms: Math.round(performance.now() - start) }, bubbles: true }));
  } catch (e) {
    cil.innerHTML = `<p class="poznamka">Přehled se teď nepodařilo načíst (${esc(e.message)}). Zkuste to prosím za chvíli znovu.</p>`;
  } finally {
    OCH_KONEC = Infinity;
  }
}


// ---------- zpětná vazba k přehledu (Petr 28. 11. 2026: známí testují web mimo Prahu) ----------
// Text jde e-mailem provozovateli spolu s adresou a řádky přehledu; nic se neukládá. E-mail pro odpověď je nepovinný.
function ochZpetna(cil, oblasti, adresa) {
  const api = window.OBJEDNAVKY?.api;
  if (!api || api.startsWith("/") || cil.querySelector(".och-zpetna")) return;
  cil.querySelector(".ochutnavka").insertAdjacentHTML("beforeend", `
    <details class="och-zpetna">
      <summary>Nesedí vám něco v přehledu? Napište nám</summary>
      <form novalidate>
        <label for="och-zpetna-text">Co nesedí nebo co by se hodilo</label>
        <textarea id="och-zpetna-text" name="text" rows="3" maxlength="1500" placeholder="Např. špatně určený dům, chybějící obchod, nesrozumitelný text…"></textarea>
        <label for="och-zpetna-email">E-mail pro odpověď <span>(nepovinné)</span></label>
        <div class="och-email-radek"><input id="och-zpetna-email" name="email" type="email" autocomplete="email" inputmode="email" placeholder="vas@email.cz">
          <button type="submit">Odeslat</button></div>
        <input type="text" name="web" tabindex="-1" autocomplete="off" class="skryte" aria-hidden="true">
        <p class="och-email-stav" role="status"></p>
      </form>
    </details>`);
  const f = cil.querySelector(".och-zpetna form"), stav = f.querySelector(".och-email-stav");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = f.text.value.trim(), email = f.email.value.trim();
    if (text.length < 3) { stav.textContent = "Napište prosím, co nesedí."; return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { stav.textContent = "E-mail má tvar jmeno@example.cz (nebo ho nechte prázdný)."; return; }
    const tl = f.querySelector("button"); tl.disabled = true; stav.textContent = "Posíláme…";
    try {
      const r = await fetch(`${api}/zpetna-vazba`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, email: email || null, adresa, web: f.web.value || null,
          oblasti: oblasti.map(({ oblast, barva, text }) => ({ oblast, barva, text })) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Zprávu se nepodařilo odeslat, napište prosím na info@predkoupi.cz.");
      stav.textContent = "Děkujeme, zpráva odešla." + (email ? " Odpovíme na váš e-mail." : "");
      f.text.value = ""; tl.disabled = false;
      window.mer?.("zpetna_vazba");
    } catch (err) {
      stav.textContent = err.message; tl.disabled = false;
    }
  });
}

// ---------- přehled e-mailem (Petr 21. 11. 2026) ----------
// Bez AI: server vloží hotové řádky přehledu do e-mailu. Souhlas s tipy je zvlášť a nezaškrtnutý; bez něj se e-mail neukládá.
function ochEmail(cil, oblasti, adresa) {
  const api = window.OBJEDNAVKY?.api;
  if (!api || cil.querySelector(".och-email")) return;
  cil.querySelector(".ochutnavka").insertAdjacentHTML("beforeend", `
    <form class="och-email" novalidate>
      <label for="och-email-pole">Pošlete mi přehled e-mailem</label>
      <div class="och-email-radek"><input id="och-email-pole" type="email" autocomplete="email" inputmode="email" placeholder="vas@email.cz" required>
        <button type="submit">Poslat</button></div>
      <label class="och-email-tipy"><input type="checkbox" name="tipy"> Pošlete mi 3 tipy, na co si dát pozor při koupi bytu (odhlášení jedním kliknutím)</label>
      <p class="och-email-stav" role="status"></p>
    </form>`);
  const f = cil.querySelector(".och-email"), stav = f.querySelector(".och-email-stav");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = f.querySelector("input[type=email]").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { stav.textContent = "Zadejte e-mail ve tvaru jmeno@example.cz."; return; }
    const tl = f.querySelector("button"); tl.disabled = true; stav.textContent = "Posíláme…";
    try {
      const r = await fetch(`${api}/prehled/email`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, adresa, tipy: f.tipy.checked, oblasti: oblasti.map(({ oblast, barva, text }) => ({ oblast, barva, text })) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || "Přehled se nepodařilo odeslat.");
      stav.textContent = "Odesláno. Přehled najdete v e-mailu za chvíli.";
      window.mer?.("prehled_email", f.tipy.checked ? "tipy" : "");
    } catch (err) {
      stav.textContent = err.message; tl.disabled = false;
    }
  });
}
