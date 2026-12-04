// Site officiel d'une entreprise quand le deviner à partir du nom ne suffit pas : on le demande à l'IA
// (avec recherche Google si disponible), par lots. Les propositions ne sont jamais crues sur parole :
// find-contact.mjs vérifie ensuite le site (SIREN ou nom exact présents dans ses pages).
import { gemini } from './gemini.mjs';

export async function suggestWebsites(companies, env) {
  const out = {}; out.asked = new Set();
  if (!env.GEMINI_API_KEY || !companies.length) return out;
  for (let i = 0; i < companies.length; i += 15) {
    if (i) await new Promise(r => setTimeout(r, 6000));
    const batch = companies.slice(i, i + 15);
    const prompt = `Pour chaque entreprise française ou suisse ci-dessous, donne l'adresse de son site web officiel (le site de l'entreprise elle-même, pas un annuaire, pas LinkedIn, pas societe.com, pas pappers, pas pagesjaunes, pas une page Facebook).
Si tu n'es pas sûr, réponds null. N'invente pas de domaine.
Réponds uniquement par un tableau JSON : [{"n": numéro, "site": "https://..." ou null}].

${batch.map((c, k) => `${k + 1}. ${c.name}${c.city ? ` — ${c.city}` : ''}${c.postcode ? ` (${c.postcode})` : ''}${c.siret ? ` — SIREN ${String(c.siret).slice(0, 9)}` : ''}${c.sector ? ` — ${c.sector}` : ''}`).join('\n')}`;
    let text;
    try { text = await gemini(prompt, env, { search: true, temperature: 0 }); }
    catch { try { text = await gemini(prompt, env, { json: true, temperature: 0 }); } catch (e) { console.log(`Recherche des sites : ${e.message}`); break; } }
    const json = (text || '').match(/\[[\s\S]*\]/)?.[0];
    if (!json) continue;
    batch.forEach(c => out.asked.add(c.key)); // ce lot a obtenu une réponse : inutile de le redemander
    try {
      for (const r of JSON.parse(json)) {
        const c = batch[(r.n || 0) - 1];
        if (c && typeof r.site === 'string' && /^https?:\/\/[^\s/]+\.[a-z]{2,}/i.test(r.site)
          && !/(linkedin|facebook|societe\.com|pappers|pagesjaunes|verif\.com|infogreffe|annuaire|indeed|welcometothejungle|google\.)/i.test(r.site)) out[c.key] = r.site;
      }
    } catch {}
  }
  return out;
}
