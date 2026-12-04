// Appel à Gemini (offre gratuite) avec nouvelles tentatives et modèles de repli :
// les erreurs 429 / 500 / 503 (surcharge) sont fréquentes sur l'offre gratuite.
const RETRY = new Set([429, 500, 502, 503, 504]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Liste des modèles réellement disponibles pour cette clé (les noms changent souvent chez Google).
let cached = null;
async function availableModels(key) {
  if (cached) return cached;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${key}`, { signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    cached = (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /flash/.test(m.name) && !/(image|tts|audio|live|embedding|thinking|preview|exp)/.test(m.name))
      .map(m => m.name.replace(/^models\//, ''))
      .sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || b.localeCompare(a, 'en', { numeric: true }));
  } catch { cached = []; }
  return cached;
}

export async function gemini(prompt, env, { json = false, temperature = 0.3, fast = false, search = false } = {}) {
  const key = env.GEMINI_API_KEY;
  if (!key) return null;
  const models = [...new Set([env.GEMINI_MODEL, ...(await availableModels(key)), 'gemini-flash-latest', 'gemini-flash-lite-latest'].filter(Boolean))].slice(0, fast ? 3 : 5);
  const errors = [];
  const deadline = Date.now() + (fast ? 25000 : 60000); // budget total : on n'attend jamais Gemini indéfiniment
  for (const model of models) {
    if (Date.now() > deadline) break;
    for (let attempt = 0; attempt < (fast ? 1 : 3); attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // search : l'IA peut consulter la recherche Google (réponse en texte, le JSON imposé n'est pas compatible).
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], ...(search ? { tools: [{ google_search: {} }] } : {}), generationConfig: { temperature, ...(json && !search ? { responseMimeType: 'application/json' } : {}) } }),
        signal: AbortSignal.timeout(fast ? 25000 : 90000),
      }).catch(e => ({ ok: false, status: 0, text: async () => e.message }));
      if (res.ok) {
        const j = await res.json();
        const text = j.candidates?.[0]?.content?.parts?.map(p => p.text).join('').trim();
        if (text) return text;
        errors.push(`${model}: réponse vide`);
        break;
      }
      errors.push(`${model}: ${res.status}`);
      if (!RETRY.has(res.status)) break; // 400/403/404 : inutile d'insister sur ce modèle
      if (res.status === 429 || Date.now() > deadline) break; // quota atteint : modèle suivant
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error(`Gemini indisponible (${[...new Set(errors)].slice(-3).join(', ')})`);
}
