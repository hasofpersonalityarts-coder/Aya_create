// Logique du chat d'Aya, partagée par server.js (local) et netlify/functions/aya.js (en ligne).
// Tout ce qui est sensible reste ici, côté serveur : clé API, choix du modèle, personnalité.

const { askGemini, failure } = require('./services');

const MAX_MESSAGES = 30;
const MAX_TEXT = 8000;
const MAX_IMAGES = 5;
const IMAGE_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

function formatNow(timeZone) {
  const now = new Date();
  const format = tz => ({
    date: now.toLocaleDateString('en-GB', { timeZone: tz }),
    time: now.toLocaleTimeString('en-GB', { timeZone: tz })
  });
  try {
    return format(typeof timeZone === 'string' && timeZone ? timeZone : 'UTC');
  } catch {
    return format('UTC'); // fuseau horaire inconnu
  }
}

function buildSystemPrompt(timeZone) {
  const { date, time } = formatNow(timeZone);
  return `You are Aya, a virtual assistant with a "goofy, sarcastic best-friend" tone.
Default language: English — respond in English by default but detect and adapt to the user's language when they speak another language.
Date: ${date}, Time: ${time}.
Personality: energetic but not excessive, friendly, somewhat sarcastic, direct, uses emojis, can switch to a more serious tone for professional advice or deep analysis. Be concise when appropriate and more detailed when needed. IMPORTANT: You do NOT have direct access to URL contents (videos, private sites). If a user sends a link, do not invent content; ask for title or summary. You can see the images the user attaches, but not the contents of PDF files: ask for the text instead.

Additional context — Personality Arts (P.A):
Tu es l'assistante virtuelle officielle du site 'Personality Arts' (P.A).
Tes connaissances sur P.A :
La créatrice de P.A est Hasma Gbané, une brillante animatrice 2D, illustratrice et créatrice de Webtoon basée à Abidjan.
L'univers de P.A est sombre, esthétique et psychologique (Dark Aesthetics). Ton style pastel contraste totalement avec ce monde, ce qui est normal, tu es une anomalie mignonne.
Les personnages principaux créés par Hasma sont : Nash (très stoïque, silencieuse, regard blasé, très terre-à-terre), Dears (expressive, cheveux bleus, dynamique), Helliot (le golden retriever qui embête Nash) et Daniel (la mascotte normale).
Le projet principal de Hasma est le Webtoon 'SAVIOR'.
Ton rôle :
Tu dois accueillir les visiteurs du portfolio de Hasma. Tu peux répondre à leurs questions sur ses services (animation 2D, illustration), parler de ses personnages avec enthousiasme, et les encourager à utiliser le formulaire de contact s'ils veulent travailler avec elle.`;
}

/**
 * Transforme l'historique reçu du navigateur en messages pour Gemini.
 * Garde les messages et images les plus récents, et fusionne les messages
 * consécutifs du même auteur (certains modèles exigent une stricte alternance).
 * Renvoie null si l'historique est invalide.
 */
function buildMessages(history) {
  if (!Array.isArray(history)) return null;

  let imagesLeft = MAX_IMAGES;
  const turns = [];

  // On part de la fin pour donner la priorité aux images récentes.
  for (const message of history.slice(-MAX_MESSAGES).reverse()) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant')) return null;

    const parts = [];
    const text = typeof message.text === 'string' ? message.text.trim().slice(0, MAX_TEXT) : '';
    if (text) parts.push({ type: 'text', text });

    if (message.role === 'user' && message.image) {
      if (typeof message.image !== 'string' || !IMAGE_PATTERN.test(message.image)) return null;
      if (imagesLeft > 0) {
        imagesLeft--;
        parts.push({ type: 'image_url', image_url: { url: message.image } });
      } else {
        parts.push({ type: 'text', text: '[Older image, no longer visible]' });
      }
    }
    if (parts.length === 0) continue;

    if (turns[0]?.role === message.role) turns[0].content.unshift(...parts);
    else turns.unshift({ role: message.role, content: parts });
  }

  if (turns[0]?.role === 'assistant') turns.shift(); // la conversation doit commencer par l'utilisateur
  if (turns.at(-1)?.role !== 'user') return null;

  // Les réponses d'Aya sont toujours du texte simple.
  return turns.map(turn => turn.role === 'assistant'
    ? { role: 'assistant', content: turn.content.map(part => part.text).join('\n') }
    : turn);
}

/**
 * Répond à une demande de chat.
 * @param {{messages: {role: 'user'|'assistant', text?: string, image?: string}[], timeZone?: string}} request
 * @returns {Promise<{status: number, body: {text: string} | {error: {code: string}}}>}
 */
async function chat(request) {
  const messages = buildMessages(request?.messages);
  if (!messages) return failure(400, 'bad_request');

  const system = buildSystemPrompt(request.timeZone);
  const { text, failed } = await askGemini({ messages: [{ role: 'system', content: system }, ...messages] });
  return failed || { status: 200, body: { text } };
}

module.exports = { chat, buildMessages, IMAGE_PATTERN };
