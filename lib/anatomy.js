// Étude d'un corps : Aya situe les articulations d'un croquis ou d'une photo, et explique sa construction.
// La page dessine ensuite le squelette et les volumes elle-même ("Html code/js/anatomy.js") : aucune image n'est décomptée.

const { askGemini, failure } = require('./services');
const { IMAGE_PATTERN } = require('./aya');

// Mêmes noms que dans "Html code/js/anatomy.js".
const POINTS = ['head_top', 'nose', 'chin', 'neck',
  ...['_a', '_b'].flatMap(side => ['shoulder', 'elbow', 'wrist', 'hand', 'hip', 'knee', 'ankle', 'toe'].map(name => name + side))];

const INSTRUCTIONS = `You are a life drawing teacher. An illustrator shows you a picture and wants to understand how the body in it is constructed. Find the skeleton of the main person or character of the picture.

"person": false only if the picture shows no body at all.
"joints": for every body part give "point": [y, x], from 0 to 1000 in the picture, at the centre of the joint inside the body, not on the outline or the clothes. "head_top" is the top of the skull, under the hair; "nose" the tip of the nose; "chin" the tip of the chin; "neck" the pit of the neck, between the collarbones; "hand" the tip of the fingers; "toe" the tip of the foot. Side "a" is the side whose shoulder is on the left of the picture, "b" the other; follow each limb from its own shoulder or hip. "seen" is false when the part is hidden or outside the picture: then estimate where it is, even beyond 0 or 1000.
"tips": 3 short sentences, 25 words each at most, in the language given, friendly: what to draw first in this pose, what the ribs and hips do (tilt, twist, what hides what), and which part is foreshortened or easy to get wrong. Speak about this picture only. Plain text.`;

const JOINT = {
  type: 'object',
  properties: { point: { type: 'array', items: { type: 'integer' } }, seen: { type: 'boolean' } },
  required: ['point', 'seen'] // "seen" ne sert pas à la page, mais les points cachés sont mieux placés quand Gemini doit le dire
};
const SCHEMA = {
  type: 'object',
  properties: {
    person: { type: 'boolean' },
    joints: { type: 'object', properties: Object.fromEntries(POINTS.map(name => [name, JOINT])), required: POINTS },
    tips: { type: 'array', items: { type: 'string' }, maxItems: 3 }
  },
  required: ['person', 'joints', 'tips']
};

/** Articulations en [x, y] de 0 à 1 (un peu au-delà hors de l'image), ou null si une seule manque. */
function readJoints(joints) {
  const read = POINTS.map(name => {
    const [y, x] = Array.isArray(joints?.[name]?.point) ? joints[name].point : [];
    return [y, x].every(n => Number.isFinite(n) && n >= -1000 && n <= 2000) ? [name, [x / 1000, y / 1000]] : null;
  });
  return read.every(Boolean) ? Object.fromEntries(read) : null;
}

/**
 * Trouve les articulations du personnage et donne 3 conseils pour le construire.
 * @param {{image: string, text?: string}} body text : dernier message de l'artiste, pour répondre dans sa langue
 * @returns {Promise<{status: number, body: {joints: object, tips: string[]} | {error: {code: string}}}>}
 */
async function study(body) {
  if (typeof body?.image !== 'string' || !IMAGE_PATTERN.test(body.image)) return failure(400, 'bad_request');
  const words = typeof body.text === 'string' ? body.text.slice(0, 300) : '';
  const { text, failed } = await askGemini({
    messages: [{ role: 'system', content: INSTRUCTIONS }, {
      role: 'user',
      content: [{ type: 'text', text: `Write the tips in the language of this message: "${words || 'How is this body built?'}"` }, { type: 'image_url', image_url: { url: body.image } }]
    }],
    schema: SCHEMA
  });
  if (failed) return failed;
  let answer = null;
  try { answer = JSON.parse(text); } catch { /* traité juste après */ }
  if (answer?.person === false) return failure(422, 'no_body');
  const joints = readJoints(answer?.joints);
  if (!joints) {
    console.error('Articulations illisibles :', text.slice(0, 500));
    return failure(502, 'upstream');
  }
  const tips = (Array.isArray(answer.tips) ? answer.tips : []).filter(tip => typeof tip === 'string' && tip.trim()).map(tip => tip.trim().slice(0, 300));
  return { status: 200, body: { joints, tips: tips.slice(0, 3) } };
}

module.exports = { study, POINTS };
