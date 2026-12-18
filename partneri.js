// Formulář zájmu na stránce Pro poradce a advokáty (Petr 18. 12. 2026). Odesílá na náš server (POST /partner/zajem),
// který zprávu jen přepošle e-mailem provozovateli; nic se neukládá.
(() => {
  const f = document.querySelector(".partner-form");
  if (!f) return;
  const stav = f.querySelector(".partner-stav"), tl = f.querySelector("button[type=submit]");
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const chyba = (text, pole) => { stav.textContent = text; stav.dataset.typ = "chyba"; pole?.focus(); };
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (f.jmeno.value.trim().length < 2) return chyba("Doplňte jméno.", f.jmeno);
    if (!EMAIL.test(f.email.value.trim())) return chyba("E-mail má tvar jmeno@example.cz.", f.email);
    if (!f.souhlas.checked) return chyba("Bez souhlasu vám nemůžeme odpovědět.", f.souhlas);
    const api = window.OBJEDNAVKY?.api;
    if (!api || api.startsWith("/")) return chyba("Formulář teď nejde odeslat. Napište nám prosím na info@predkoupi.cz.");
    tl.disabled = true; stav.textContent = "Odesíláme…"; stav.dataset.typ = "";
    const d = { jmeno: f.jmeno.value.trim(), firma: f.firma.value.trim(), typ: f.typ.value, email: f.email.value.trim(),
      telefon: f.telefon.value.trim(), zprava: f.zprava.value.trim(), souhlas: true, web: f.web.value || null };
    try {
      const r = await fetch(`${api}/partner/zajem`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
      const o = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof o.detail === "string" ? o.detail : "Odeslání se nepovedlo.");
      f.innerHTML = `<p class="partner-stav" role="status" data-typ="ok">Děkujeme, zprávu máme. Do dvou pracovních dnů se ozveme na ${d.email.replace(/[<>&"]/g, "")}.</p>`;
      window.mer?.("partner_zajem");
    } catch (err) {
      chyba(`${err.message} Zkuste to prosím znovu, nebo napište na info@predkoupi.cz.`); tl.disabled = false;
    }
  });
})();
