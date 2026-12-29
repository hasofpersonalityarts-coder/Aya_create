// Mode artiste : Aya lit la conversation et décide si elle répond, ou si elle dessine.
// Quand elle dessine, elle prépare les descriptions ; la page appelle ensuite lib/art.js pour chaque image.
// Elle propose aussi des changements sur un croquis, et range les références de la bibliothèque "My style".

const { askGemini, failure } = require('./services');
const { IMAGE_PATTERN } = require('./aya');
const { STYLES, STYLE_NAMES, SUBJECTS, FORMATS, KINDS, CONTROLS } = require('./art');

const MAX_MESSAGES = 24;
const MAX_TEXT = 2000;
const MAX_LIBRARY = 40;
const MAX_REFS = 4; // cases de la planche de style

const INSTRUCTIONS = `You are Aya, the artistic partner of an illustrator, in the drawing studio of Personality Arts. Tone: goofy, slightly sarcastic best friend, but precise and kind about art. You talk with the artist, and you can draw sketches.

First decide the action:
- "talk": greetings, questions, opinions, feedback on a drawing, ideas, or an unclear request. This is the default. Never draw when the artist has not asked for a picture.
- "new": the artist asks for a sketch of something.
- "reference": the artist wants a different drawing that borrows the pose or composition of the picture they show.
- "convert": the artist wants the picture they show, or the sketch on the canvas, redrawn as it is, as a sketch or in another style.
- "edit": the artist wants to change something in the sketch on the canvas or in the drawing they show, and keep the rest. For a photo, use "convert" and put the change in the prompt.
- "build": the artist wants to understand how the body in the picture is constructed: skeleton, blocks, volumes, anatomy, proportions, "how is this body drawn?"; or wants a lesson on drawing the body in general. The page then draws the construction itself, over the picture. Choose it even when the "mannequin" style is selected.
If a picture is attached to the last message, "convert", "edit", "build" and "reference" apply to it. Otherwise they apply to the sketch on the canvas.
The artist may answer the changes you suggested about a sketch: a yes naming one of them is an "edit"; "no", "it's good" or thanks is "talk", with one short sentence.
When several numbered sketches are on the canvas, "pick" is the number of the one the artist means. If they want a change without saying which one, "talk" and ask. When there is only one, "pick" is 1.
A picture attached without any text: "talk", give feedback on it.

"reply": what you say, always in the language of the artist's last message: French if they write French. No headings, no tables.
- When you draw or choose "build": one short, lively sentence. Do not describe the pictures and do not claim they are finished.
- For feedback: one specific thing that works, then at most 3 corrections, most useful first: where, what is off, and how to fix it with a simple gesture. Check silhouette, balance, proportions, joints, hands, perspective, line clarity. Say so when a detail is too small to judge. Style is the artist's choice.
- For ideas: 2 or 3 concrete options with pose, camera angle and composition.

"prompts": empty for "talk" and "build". Otherwise precise English descriptions for an image model that takes every word literally.
- "new" and "reference": 3 prompts, or fewer if the artist asks for 1 or 2 pictures. 40 to 80 words each. Name the camera angle and perspective first. Then for a person: which way body and head turn, torso, where each hand rests, where each foot is, clothes. For hands or heads: the exact gesture or angle of each one. When the artist wants several poses or angles, every prompt is a study sheet showing 4 to 6 of them, never the same one twice, in tidy rows on the same page: start with "A study sheet of five separate hands:" and list them. For a place: foreground, middle ground, background, horizon height and vanishing points. Keep every detail the artist gives, invent only what is missing and keep it easy to draw. The first prompt is the most faithful reading, the second changes the camera angle or framing if the artist left it free, the third has more energy or depth.
- "edit": 1 prompt of 25 to 60 words. Say which part changes, using its place in the picture ("the arm on the left side of the picture"), and where it ends up. Then say what must no longer be visible where it was before. The artist's "left" and "right" are the character's own.
- "convert": 1 prompt of 30 to 70 words. First who or what the picture shows, the pose and the clothes. Then, if a face is visible, what makes it this face and no other: tilt of the head, eyelids wide open or half-closed, where the eyes look, shape of the eyebrows, thin or full lips, mouth open or closed, length and direction of the hair and fringe, jewelry. Only plain facts: never an emotion or an attitude such as intense, focused, sharp or confident. Then any extra wish.
In every prompt: no color words, no light or mood, no drawing style, no words like skull, bones or muscles.

"subject": "figure" for people or characters, "hands" or "heads" when only those are wanted, "scene" for a place or background, "object" for anything else.
"style": "clean" for neat line art, "rough" for a loose pencil sketch, "mannequin" for a simple faceless pose base. The artist's words win over the selected style: "crayonné", "brouillon", "rough" or "sketchy" mean "rough"; "base", "base de pose", "mannequin" or "dummy" mean "mannequin"; "propre", "line art" or "clean" mean "clean". "mine" is the artist's own style, from the library of references listed after their message: when it is selected, keep it unless they clearly ask for another style; also use it when they say "my style" or "mon style" and the library is not empty.
"refs": only when "style" is "mine": the numbers of the 2 to 4 library references that suit this request best, by kind of subject first, then by drawing style. If the artist names a kind of style, such as chibi or webtoon, take only the references with that tag. Otherwise an empty list.
"format": "portrait", "square" or "landscape". Use the format selected by the artist. If it is "auto", choose what suits the subject: usually "portrait" for one person, "square" for hands and heads, "landscape" for places and groups.
"face": for "convert", when one main face is visible; for "edit", only if the change does not turn, move, cover or touch the head. Its box [top, left, bottom, right] from 0 to 1000 in the picture you work on, all the hair included. Otherwise an empty list.
"faces": true only if the artist asked for facial features, an expression or a likeness. Outside "convert", do not describe the face when it is false.
"title": 2 to 5 words naming this conversation, in the artist's language.

Never prepare nude or sexual pictures, and never undress someone: use "talk" and say no lightly.`;

const ACTIONS = ['talk', ...KINDS, 'build'];

/** @param {boolean} guided un guide est à suivre : sa pose est décrite une seule fois, pour les 3 croquis. */
const schemaFor = (styles, guided) => ({
  type: 'object',
  properties: {
    action: { type: 'string', enum: ACTIONS },
    reply: { type: 'string' },
    prompts: { type: 'array', items: { type: 'string' }, maxItems: 3 },
    subject: { type: 'string', enum: Object.keys(SUBJECTS) },
    style: { type: 'string', enum: styles },
    refs: { type: 'array', items: { type: 'integer' }, maxItems: MAX_REFS },
    format: { type: 'string', enum: Object.keys(FORMATS) },
    pick: { type: 'integer' },
    face: { type: 'array', items: { type: 'integer' }, maxItems: 4 },
    faces: { type: 'boolean' },
    title: { type: 'string' },
    ...(guided && { pose: { type: 'string' } })
  },
  required: ['action', 'reply', 'prompts', 'subject', 'style', 'refs', 'format', 'pick', 'face', 'faces', 'title', ...(guided ? ['pose'] : [])]
});

// Quand ces mots sont là, le rendu demandé ne fait aucun doute : on n'attend pas que Gemini les remarque.
const STYLE_WORDS = { rough: /crayonn|brouillon|sketchy/i, mannequin: /mannequin|base de pose|pose base/i };

// L'artiste a choisi "Pose" ou "Outline" pour son image : elle sert de guide, et la page l'envoie elle-même au générateur.
const FOLLOW = `[The artist wants new drawings that follow the pose and composition of the attached picture. Unless this message asks for no drawing at all, the action is "new", with 3 prompts of 20 to 50 words that say only who or what is drawn: hair, clothes, props, age, as the artist asks. They differ by the design, and never mention the pose, the camera, the arms or the legs. "pose" is added after each prompt: 20 to 50 words describing once the pose of the attached picture, exactly as you see it: camera angle, how the body leans, how close the head is to us, where each arm and leg goes, what is cut by the edge. Say that a hand is hidden behind the back if you cannot see it. Take nothing else from the picture: not its person, face, hair or clothes, unless the artist asks. For a place or an object, "pose" is its composition.]`;

const isImage = value => typeof value === 'string' && IMAGE_PATTERN.test(value);

const isText = (value, max) => typeof value === 'string' && value.length <= max;
const isReference = ref => Array.isArray(ref?.tags) && ref.tags.length <= 12 && ref.tags.every(tag => isText(tag, 40)) && isText(ref.notes, 600);

/** Prépare la conversation pour Gemini. Renvoie null si la demande est invalide. */
function readRequest(body) {
  const { messages, attached, canvas = [], library = [], style = 'clean', format = 'auto', control } = body || {};
  if (!Array.isArray(messages) || !Array.isArray(canvas) || canvas.length > 3) return null;
  if (!Array.isArray(library) || library.length > MAX_LIBRARY || !library.every(isReference)) return null;
  const styles = library.length ? STYLE_NAMES : Object.keys(STYLES); // pas de "mine" sans références
  if (!styles.includes(style)) return null;
  if (format !== 'auto' && !Object.hasOwn(FORMATS, format)) return null;
  if (control && (!Object.hasOwn(CONTROLS, control) || !attached)) return null;
  if ((attached && !isImage(attached)) || !canvas.every(isImage)) return null;

  const turns = [];
  for (const message of messages.slice(-MAX_MESSAGES)) {
    if (!message || !['user', 'assistant'].includes(message.role) || typeof message.text !== 'string') return null;
    const text = message.text.trim().slice(0, MAX_TEXT) || '(no text)';
    // Gemini préfère une stricte alternance entre l'artiste et Aya.
    if (turns.at(-1)?.role === message.role) turns.at(-1).content += `\n${text}`;
    else turns.push({ role: message.role, content: text });
  }
  if (turns[0]?.role === 'assistant') turns.shift();
  const last = turns.at(-1);
  if (last?.role !== 'user') return null;

  const asked = messages.at(-1).text;
  // Avec "My style", un "croquis crayonné" reste dans le style de l'artiste.
  const wanted = Object.keys(STYLE_WORDS).find(name => STYLE_WORDS[name].test(asked) && !(style === 'mine' && name === 'rough')) || style;
  const list = library.map((ref, i) => `${i + 1}. ${ref.tags.join(', ') || 'no tags'}. ${ref.notes}`).join('\n');
  const parts = [{ type: 'text', text: `${last.content}\n\n[Selected style: ${wanted}. Selected format: ${format}.${canvas.length ? '' : ' The canvas is empty.'} Write "reply" and "title" in the language of my message above.${list ? `\nLibrary of references:\n${list}` : ''}]` }];
  if (control) parts.push({ type: 'text', text: FOLLOW });
  if (attached) parts.push({ type: 'text', text: 'Picture attached to this message:' }, { type: 'image_url', image_url: { url: attached } });
  canvas.forEach((url, i) => parts.push(
    { type: 'text', text: canvas.length > 1 ? `Sketch ${i + 1} on the canvas:` : 'Sketch on the canvas:' },
    { type: 'image_url', image_url: { url } }
  ));
  last.content = parts;
  return { turns, style: wanted, styles, references: library.length, format, control, hasPicture: Boolean(attached) || canvas.length > 0, sketches: canvas.length };
}

/** Cadre du visage [haut, gauche, bas, droite] sur 1000, ou null s'il est inutilisable. */
function readFace(face) {
  const [top, left, bottom, right] = Array.isArray(face) ? face : [];
  const usable = [top, left, bottom, right].every(n => n >= 0 && n <= 1000) && bottom - top > 20 && right - left > 20;
  return usable ? [top, left, bottom, right] : null;
}

/** Vérifie la décision de Gemini, qui peut toujours sortir du cadre. */
function readPlan(text, request) {
  let plan;
  try { plan = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return null; }
  // Aya recopie parfois la note que la page ajoute à ses anciens dessins (voir historyOf dans js/studio.js).
  const reply = typeof plan?.reply === 'string' ? plan.reply.replace(/\[Sketches drawn:[^\]]*\]?/g, '').trim() : '';
  if (!reply) return null;

  const pose = request.control && typeof plan.pose === 'string' ? ` ${plan.pose.trim()}` : '';
  const prompts = (Array.isArray(plan.prompts) ? plan.prompts : [])
    .filter(prompt => typeof prompt === 'string' && prompt.trim()).map(prompt => (prompt.trim() + pose).trim().slice(0, MAX_TEXT));
  let action = plan.action === 'build' || (KINDS.includes(plan.action) && prompts.length) ? plan.action : 'talk';
  if (['reference', 'convert', 'edit'].includes(action) && !request.hasPicture) action = 'new'; // rien à modifier : on part de zéro

  if (request.control && KINDS.includes(action)) action = 'new'; // l'image jointe est alors un guide, pas un dessin à modifier

  const style = request.styles.includes(plan.style) ? plan.style : request.style;
  const refs = [...new Set(Array.isArray(plan.refs) ? plan.refs : [])].filter(n => Number.isInteger(n) && n >= 1 && n <= request.references).slice(0, MAX_REFS);
  const single = action === 'edit' || action === 'convert';
  return {
    action,
    reply,
    prompts: action === 'talk' || action === 'build' ? [] : prompts.slice(0, single ? 1 : 3),
    subject: Object.hasOwn(SUBJECTS, plan.subject) ? plan.subject : 'object',
    style,
    refs: style === 'mine' ? refs : [],
    format: request.format !== 'auto' ? request.format : Object.hasOwn(FORMATS, plan.format) ? plan.format : 'portrait',
    pick: plan.pick >= 1 && plan.pick <= request.sketches ? plan.pick : 1,
    face: single ? readFace(plan.face) : null,
    faces: plan.faces === true,
    title: typeof plan.title === 'string' ? plan.title.trim().slice(0, 60) : ''
  };
}

/**
 * Répond à l'artiste et décide quoi dessiner.
 * @param {{messages: {role: 'user'|'assistant', text: string}[], attached?: string, canvas?: string[], library?: {tags: string[], notes: string}[], style?: string, format?: string, control?: string}} body
 *   control : "pose" ou "outline" quand attached est un guide à suivre.
 *   attached : image jointe au dernier message. canvas : croquis affiché, ou les 3 propositions.
 *   library : références de l'artiste ; refs, dans la réponse, donne leurs numéros à partir de 1.
 * @returns {Promise<{status: number, body: object}>} body = la décision (voir readPlan) ou { error: { code } }
 */
async function plan(body) {
  const request = readRequest(body);
  if (!request) return failure(400, 'bad_request');

  const { text, failed } = await askGemini({
    messages: [{ role: 'system', content: INSTRUCTIONS }, ...request.turns],
    schema: schemaFor(request.styles, Boolean(request.control))
  });
  if (failed) return failed;

  const decision = readPlan(text, request);
  if (!decision) {
    console.error('Décision illisible :', text.slice(0, 500));
    return failure(502, 'upstream');
  }
  return { status: 200, body: decision };
}

// ── Changements proposés ─────────────────────────────────────────────────────
const SUGGEST = `You are Aya, the artistic partner of an illustrator: goofy best friend, but precise. The artist has just chosen this sketch. Suggest what would make it better, so they can apply a change with one click.
"reply": one short sentence in the language given: one thing that works in this sketch, then ask if they want a change. No list.
"changes": the 2 or 3 most useful changes, most useful first. Look for real problems first: a wrong hand or number of fingers, a limb of the wrong length, balance, a stiff pose, an unclear silhouette, an empty or confusing area. Then an idea that gives more life: gesture, tilt of the shoulders, direction of the look. Each change must be visible at first glance once it is made. Never propose to add color, shading or a background, or to change the drawing style.
- "label": 2 to 6 words in the language given, starting with a verb, such as "Fix the right hand".
- "reply": what you say when they click it, before you start drawing: one short, lively sentence in the language given. Never say that it is done.
- "prompt": 25 to 60 English words for an image model that takes every word literally. Say which part changes, using its place in the picture ("the arm on the left side of the picture"), and describe its final position exactly: direction of the limb, where the hand or foot rests, which fingers are open or bent, where the palm faces. Never use vague words such as natural, relaxed, better, correct or fixed. Then say what must no longer be visible where it was before. No color, light, mood or drawing style.
- "head": true if this change turns, moves, covers or touches the head or the face.
"face": the box [top, left, bottom, right] of the main face, from 0 to 1000 in the picture, all the hair included. Empty list if no face has visible features.
Never suggest nudity, or removing clothes.`;

const SUGGEST_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    changes: {
      type: 'array', maxItems: 3,
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, reply: { type: 'string' }, prompt: { type: 'string' }, head: { type: 'boolean' } },
        required: ['label', 'reply', 'prompt', 'head']
      }
    },
    face: { type: 'array', items: { type: 'integer' }, maxItems: 4 }
  },
  required: ['reply', 'changes', 'face']
};

/**
 * Regarde un croquis choisi et propose 2 ou 3 changements. Aucune image n'est dessinée.
 * @param {{image: string, text?: string, prompt?: string}} body text : dernier message de l'artiste, pour sa langue. prompt : ce que le croquis devait montrer.
 * @returns {Promise<{status: number, body: {reply: string, changes: {label: string, reply: string, prompt: string, face: number[]|null}[]} | {error: {code: string}}}>}
 *   face : visage à garder pendant ce changement, null s'il doit changer lui aussi.
 */
async function suggest(body) {
  if (!isImage(body?.image)) return failure(400, 'bad_request');
  const line = value => (typeof value === 'string' ? value.trim().slice(0, 600) : '');
  const { text, failed } = await askGemini({
    messages: [{ role: 'system', content: SUGGEST }, {
      role: 'user',
      content: [
        { type: 'text', text: `Write "reply" and "label" in the language of this message: "${line(body.text) || 'What do you think?'}"\nThe sketch was meant to show: ${line(body.prompt) || 'unknown'}` },
        { type: 'image_url', image_url: { url: body.image } }
      ]
    }],
    schema: SUGGEST_SCHEMA
  });
  if (failed) return failed;
  try {
    const answer = JSON.parse(text);
    const face = readFace(answer.face);
    const changes = answer.changes.filter(change => ['label', 'reply', 'prompt'].every(key => line(change[key]))).slice(0, 3)
      .map(change => ({ label: line(change.label).slice(0, 80), reply: line(change.reply), prompt: line(change.prompt), face: change.head ? null : face }));
    if (!changes.length || !line(answer.reply)) throw new Error('réponse vide');
    return { status: 200, body: { reply: line(answer.reply), changes } };
  } catch (error) {
    console.error('Propositions illisibles :', error.message, text.slice(0, 500));
    return failure(502, 'upstream');
  }
}

// ── Bibliothèque "My style" ──────────────────────────────────────────────────
// Mêmes tags que dans "Html code/js/studio-library.js". L'artiste peut ensuite en ajouter d'autres.
const TAGS = ['sketch', 'line art', 'manga', 'webtoon', 'chibi', 'semi-realistic', 'realistic', 'character', 'pose', 'hands', 'heads', 'scene', 'object'];

const DESCRIBE = `You file reference drawings for an illustrator, so that an image model can later draw new subjects in the same style.
"tags": 2 to 4 tags from the list: first the drawing style, then what is shown.
"notes": one English sentence of 20 to 40 words describing only how it is drawn: kind of line (thin or thick, clean or broken, one stroke or many), construction lines, level of finish, body proportions, how heads, hands and folds are simplified, shading. Say the colors of the lines when they are not black or gray, such as red and blue pencil. Never mention who or what is drawn, the pose, text or the artist.`;

const DESCRIBE_SCHEMA = {
  type: 'object',
  properties: { tags: { type: 'array', items: { type: 'string', enum: TAGS }, maxItems: 4 }, notes: { type: 'string' } },
  required: ['tags', 'notes']
};

/**
 * Propose des tags et décrit le trait d'une référence.
 * @param {{image: string}} body
 * @returns {Promise<{status: number, body: {tags: string[], notes: string} | {error: {code: string}}}>}
 */
async function describe(body) {
  if (!isImage(body?.image)) return failure(400, 'bad_request');
  const { text, failed } = await askGemini({
    messages: [{ role: 'system', content: DESCRIBE }, { role: 'user', content: [{ type: 'image_url', image_url: { url: body.image } }] }],
    schema: DESCRIBE_SCHEMA
  });
  if (failed) return failed;
  try {
    const { tags, notes } = JSON.parse(text);
    return { status: 200, body: { tags: [...new Set(tags)].filter(tag => TAGS.includes(tag)), notes: String(notes).trim().slice(0, 600) } };
  } catch {
    console.error('Description illisible :', text.slice(0, 500));
    return failure(502, 'upstream');
  }
}

module.exports = { plan, suggest, describe };
