// Objednávky: kde jsou zapnuté a kam se posílají. Soubor je stejný na produkci i na testu.
// Do instalace serveru objednávek jen test (proverka.gratzer.cz); na produkci zapnout přepsáním PRODUKCE na true.
(() => {
  const PRODUKCE = true;   // zapnuto 14. 11. 2026, ostré platby od 16. 11. 2026
  const h = location.hostname;
  const lokalne = h === "localhost" || h === "127.0.0.1";
  const test = h.startsWith("proverka.") || lokalne;
  const q = new URLSearchParams(location.search);
  // Předváděcí průchod (Petr 13. 11. 2026): jen na testu, s ?predvedeni=1. Simulace serveru je ve složce /predvedeni/,
  // která existuje jen na testu; nic se neplatí ani neodesílá, průběh je zrychlený a končí vzorovým reportem.
  const predvedeni = test && q.has("predvedeni");
  // Značka zdroje z odkazu (?z=skupina apod., marketingová strategie 5. 12. 2026, Petr 11. 12. 2026): jen kategorie
  // z pevného seznamu, žádné ID člověka; nese se dál v odkazech webu (bez cookies a bez úložiště v prohlížeči).
  const ZNACKY = ["forum", "skupina", "partner", "clanek", "pr"];
  const znacka = ZNACKY.includes((q.get("z") || "").toLowerCase()) ? q.get("z").toLowerCase() : "";
  // Kód partnera z odkazu (?kod=NOVAK, Petr 18. 12. 2026): předvyplní se v objednávce a nese se v odkazech webu jako značka.
  const kod = /^[A-Za-z0-9-]{3,20}$/.test(q.get("kod") || "") ? q.get("kod").toUpperCase() : "";
  window.OBJEDNAVKY = {
    zapnute: PRODUKCE || test,
    // Ostré platby na predkoupi.cz od schválení Comgate (16. 11. 2026); test (proverka) zůstává ve zkušebním provozu.
    zkusebni: test,
    predvedeni,
    // Na vlastním počítači jde API přesměrovat parametrem ?api=http://127.0.0.1:8100 (jinde ne).
    // Test (proverka.gratzer.cz) má vlastní testovací server: https://api.predkoupi.cz/test (rozdělení 14. 11. 2026).
    api: predvedeni ? "/predvedeni" : (lokalne && q.get("api")) || (h.startsWith("proverka.") ? "https://api.predkoupi.cz/test" : "https://api.predkoupi.cz"),
    ceny: { proverka: 790, plus: 1390 },
    znacka,
    kod,
  };
  // Měření kroků objednávky (Petr 18. 11. 2026): jen počty po dnech, bez cookies a bez ID návštěvníka; každý krok
  // nejvýš jednou za načtení stránky. V předváděcím průchodu a na vlastním počítači se nic neposílá.
  const poslane = new Set();
  const zarizeni = matchMedia("(pointer: coarse)").matches ? "mobil" : "pocitac";
  window.mer = (krok, detail) => {
    const d = detail === undefined ? zarizeni : detail || "";
    if (predvedeni || lokalne || poslane.has(krok + d)) return;
    poslane.add(krok + d);
    try { navigator.sendBeacon(`${window.OBJEDNAVKY.api}/udalost`, new Blob([JSON.stringify({ k: krok, d })], { type: "text/plain" })); } catch { /* měření nesmí nic rozbít */ }
    // Hlavní kroky cesty ještě jednou se značkou zdroje: zvlášť spočítáme, kolik lidí z odkazu ?z= došlo k přehledu a k platbě.
    if (znacka && ["prehled", "formular", "zaplatit"].includes(krok)) window.mer(`znacka_${krok}`, znacka);
  };
  // Značku přidáme k odkazům uvnitř webu a do formulářů přehledu, ať se z průvodce nebo úvodu dostane až k objednávce.
  const nest = [["z", znacka], ["kod", kod]].filter(([, v]) => v);
  if (nest.length) {
    const oznac = () => {
      document.querySelectorAll("a[href]").forEach((a) => {
        try {
          const u = new URL(a.getAttribute("href"), location.href);
          if (u.origin !== location.origin || (u.pathname === location.pathname && u.hash)) return;
          nest.forEach(([n, v]) => { if (!u.searchParams.has(n)) u.searchParams.set(n, v); });
          a.setAttribute("href", u.pathname + u.search + u.hash);
        } catch { /* neplatný odkaz necháme */ }
      });
      document.querySelectorAll("form.zadani").forEach((f) => nest.forEach(([n, v]) => {
        if (f.querySelector(`input[name="${n}"]`)) return;
        const i = document.createElement("input");
        i.type = "hidden"; i.name = n; i.value = v;
        f.appendChild(i);
      }));
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", oznac); else oznac();
  }
  // Odkud lidé přišli (Petr 18. 11. 2026, W16a): jen při vstupu z jiného webu nebo přímo (odkaz uvnitř webu se nepočítá),
  // posílá se jen kategorie zdroje a typ vstupní stránky – žádná adresa odkazu, cookies ani úložiště v prohlížeči.
  try {
    const ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : "";
    if (ref !== h.replace(/^www\./, "")) {
      const utm = (q.get("utm_source") || "").toLowerCase(), placene = /cpc|ppc|paid|ads/.test((q.get("utm_medium") || "").toLowerCase());
      const je = (re) => re.test(ref);
      const zdroj =
        q.has("gclid") || q.has("gbraid") || q.has("wbraid") || (placene && utm.includes("google")) ? "reklama_google"
        : q.has("sznclid") || (placene && /seznam|sklik/.test(utm)) ? "reklama_sklik"
        // Reklama Meta (to-do 44): v odkazu reklamy utm_source=facebook&utm_medium=paid; fbclid sám nestačí (mají ho i běžné příspěvky)
        : placene && /facebook|instagram|meta|^fb|^ig/.test(utm) ? "reklama_facebook"
        : je(/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|copilot\.microsoft\.com|gemini\.google\.com)$/) ? "ai"
        : je(/^(mail\.google\.com|email\.seznam\.cz|outlook\.(live|office)\.com|.*\.mail\..*)$/) ? "email"
        : je(/(^|\.)google\.[a-z.]+$/) ? "google"
        : je(/(^|\.)seznam\.cz$/) ? "seznam"
        : je(/(^|\.)(bing\.com|duckduckgo\.com|search\.brave\.com|ecosia\.org|yahoo\.com)$/) ? "jine_hledani"
        : je(/(^|\.)(facebook\.com|fb\.com|messenger\.com)$/) ? "facebook"
        : je(/(^|\.)instagram\.com$/) ? "instagram"
        : je(/(^|\.)reddit\.com$/) ? "reddit"
        : je(/(^|\.)(linkedin\.com|lnkd\.in|x\.com|t\.co|twitter\.com)$/) ? "jina_sit"
        : ref ? "jiny_web" : "primo";
      const c = location.pathname;
      const vstup = c === "/" || c === "/index.html" ? "uvod" : c.startsWith("/pruvodce/") ? "pruvodce" : c.startsWith("/vzorov") ? "vzor"
        : c.startsWith("/dotazy") ? "dotazy" : c.startsWith("/pro-partnery") ? "partneri" : c.startsWith("/proverit") ? "proverit" : c.startsWith("/objednavka") ? "objednavka" : "jine";
      window.mer("zdroj", zdroj);
      window.mer("vstup", vstup);
      if (znacka) window.mer("znacka", znacka);
    }
  } catch { /* měření nesmí nic rozbít */ }
  if (predvedeni) document.write('<script src="/predvedeni/simulace.js?v=2"><\/script>');
})();
