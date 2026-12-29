// Appels aux deux services d'IA, gratuits dans certaines limites :
//  - Gemini (Google AI Studio) parle et regarde les images ;
//  - FLUX.2 klein (Cloudflare Workers AI) dessine.
// Chaque panne est traduite en code simple, affiché ensuite par "Html code/js/api.js".

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
// Du plus rapide au plus puissant. Au niveau gratuit, chacun est souvent saturé : il en faut plusieurs.
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
const GEMINI_DEADLINE_MS = 45000; // en tout, pour répondre avant les 60 s de Netlify
const FLUX_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';

function failure(status, code) {
  return { status, body: { error: { code } } };
}

function toFailure(status, details) {
  // Google répond 400 (et non 401) quand la clé est fausse.
  if (status === 401 || status === 403 || /API[ _]key/i.test(details)) return failure(502, 'invalid_key');
  if (status === 429) return failure(429, 'rate_limited');
  if (status === 503) return failure(503, 'busy');
  // Filtre de sécurité de Cloudflare : la demande elle-même est refusée.
  if (status === 400 && /flagged|safety|nsfw|content policy/i.test(details)) return failure(422, 'refused');
  return failure(502, 'upstream');
}

/** @returns {Promise<{data: object} | {failed: {status: number, body: object}}>} */
async function post(name, url, key, body, timeoutMs) {
  const isForm = body instanceof FormData;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, ...(!isForm && { 'Content-Type': 'application/json' }) },
      body: isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const raw = await response.text();
    if (!response.ok) {
      console.error(`Erreur ${name} :`, response.status, raw.slice(0, 500));
      return { failed: toFailure(response.status, raw) };
    }
    return { data: JSON.parse(raw) };
  } catch (error) {
    console.error(`${name} ne répond pas :`, error.name, error.message);
    return { failed: error.name === 'TimeoutError' ? failure(504, 'timeout') : failure(502, 'upstream') };
  }
}

/**
 * Demande un texte à Gemini. Les modèles gratuits sont souvent saturés :
 * on essaie chacun à son tour, deux fois si besoin, et on renvoie la première réponse.
 * Modifiable sans toucher au code avec AYA_MODELS dans .env (noms séparés par des virgules).
 * @param {{messages: object[], schema?: object}} options schema : format JSON imposé à la réponse
 * @returns {Promise<{text: string} | {failed: object}>}
 */
async function askGemini({ messages, schema }) {
  const key = process.env.AYA_API_KEY;
  if (!key) return { failed: failure(500, 'missing_key') };

  const chosen = (process.env.AYA_MODELS || '').split(',').map(name => name.trim()).filter(Boolean);
  const models = chosen.length ? chosen : GEMINI_MODELS;
  const deadline = Date.now() + GEMINI_DEADLINE_MS;
  let failed = failure(502, 'upstream');
  for (const model of [...models, ...models]) {
    const timeoutMs = Math.min(15000, deadline - Date.now());
    if (timeoutMs < 2000) break;
    const body = { model, messages, reasoning_effort: 'low' };
    if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'answer', schema } };
    const result = await post(`Gemini (${model})`, GEMINI_URL, key, body, timeoutMs);
    const text = result.data?.choices?.[0]?.message?.content?.trim();
    if (text) return { text };
    failed = result.failed || failure(502, 'upstream');
    if (failed.body.error.code === 'invalid_key') break; // les autres modèles utilisent la même clé
  }
  return { failed };
}

/**
 * Dessine une image avec FLUX.
 * @param {{prompt: string, width: number, height: number, images?: string[]}} options images : références en data:, 511 px maximum
 * @returns {Promise<{image: string} | {failed: object}>}
 */
async function drawWithFlux({ prompt, width, height, images = [] }) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!account || !token) return { failed: failure(500, 'missing_art_key') };

  const form = new FormData();
  form.append('prompt', prompt);
  form.append('width', String(width));
  form.append('height', String(height));
  images.forEach((image, i) => {
    const [, type, base64] = image.match(/^data:([^;]+);base64,(.+)$/);
    form.append(`input_image_${i}`, new Blob([Buffer.from(base64, 'base64')], { type }), 'reference');
  });

  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${FLUX_MODEL}`;
  let { data, failed } = await post('Cloudflare', url, token, form, 60000);
  // Le filtre de sécurité juge l'image obtenue, qui change à chaque essai : il se trompe souvent une seule fois.
  if (failed?.body.error.code === 'refused') ({ data, failed } = await post('Cloudflare', url, token, form, 60000));
  if (failed) return { failed: failed.body.error.code === 'invalid_key' ? failure(502, 'invalid_art_key') : failed };

  const base64 = data.result?.image;
  if (!base64) {
    console.error('Aucune image reçue de Cloudflare :', JSON.stringify(data).slice(0, 500));
    return { failed: failure(422, 'refused') };
  }
  const type = base64.startsWith('/9j/') ? 'image/jpeg' : 'image/png';
  return { image: `data:${type};base64,${base64}` };
}

module.exports = { askGemini, drawWithFlux, failure };
