// Dessine les croquis du mode artiste, décidés par lib/studio.js. Chaque appel produit une seule image :
// pour 3 propositions, la page fait 3 appels en parallèle et affiche chaque croquis dès qu'il est prêt.

const { drawWithFlux, failure } = require('./services');
const { IMAGE_PATTERN } = require('./aya');

const MAX_PROMPT = 2000;

// Mêmes valeurs publiques que "Html code/js/config.js".
const SUPABASE_URL = 'https://kwojxrayoitsmqigjwiv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_vmq5mrcHJ3mCyGtK-04fxg_Ly0LA92M';

const FORMATS = { portrait: 3 / 4, square: 1, landscape: 16 / 9 }; // largeur / hauteur
const PIXELS = 1024 * 1024; // en dessous, Cloudflare compte quand même une image entière

// new : à partir de rien. reference : s'inspire d'une image. convert : redessine une image. edit : la modifie.
const KINDS = ['new', 'reference', 'convert', 'edit'];

// FLUX prend tout au pied de la lettre : on décrit seulement ce qu'on veut voir. Nommer des volumes
// les fait dessiner sur le personnage, ce qui n'est voulu que pour un crayonné.
const STYLES = {
  clean: 'Black and white ink line art on a pure white background, like an uncolored coloring book page: a few confident black outlines of even weight, every shape left white inside.',
  rough: 'Loose construction sketch in pencil on a pure white background, the first stage of a drawing, made only of quick overlapping lines. Black and white, no shading.',
  mannequin: 'Black and white pose reference base on a pure white background: thin clean dark outlines with one flat, very light gray fill, no shading.'
};

// "mine" : le style vient d'une planche des références de l'artiste (images.styleBoard dans la page).
const STYLE_NAMES = [...Object.keys(STYLES), 'mine'];
const MAX_NOTES = 600;

// Ce que montre l'image à suivre, préparée par la page : la pose (anatomy.toGuide) ou le contour (images.outline).
const CONTROLS = { pose: 'the gray mannequin', outline: 'what its outlines show' };

// Ce qui rend chaque sujet lisible : silhouette claire, proportions justes, mains simples.
const SUBJECTS = {
  figure: 'Clear silhouette, natural proportions, balanced weight, simple well-formed hands and feet. Every person has exactly two arms, two hands and two legs.',
  hands: 'Only hands, each ending at the wrist or forearm, with no body and no face. Every hand has exactly four fingers and one thumb, with clear knuckles and simple nails. Hands are well separated from each other.',
  heads: 'Only heads and necks, with no body. The direction of each head is clear, with correct proportions. Every head has wide empty space around it and touches no other head.',
  scene: 'A place drawn with correct, consistent perspective: parallel edges meet at the same vanishing points. Clear foreground, middle ground and background. No people unless they are described.',
  object: 'Clear silhouette, simple forms and correct perspective.'
};

// Les vêtements sont précisés exprès : sans eux, FLUX dessine des personnages déshabillés.
const FIGURE_LOOK = {
  mine: 'People wear the clothes described, or a T-shirt and trousers.',
  clean: 'People wear the clothes described, or a T-shirt and trousers.',
  rough: 'The figure is built from simple shapes: a boxy torso, tube-shaped arms and legs, circles at the joints, simplified hands. A T-shirt and trousers, or the clothes described, are hinted over these shapes with a few quick lines. The shapes show through the clothes.',
  mannequin: "Every person is a smooth, faceless, genderless artist's mannequin made of plain plastic, with a bald oval head marked by light cross guidelines and simple round joints."
};

// Les têtes d'un crayonné restent vides, sauf si l'artiste demande une expression ou une ressemblance.
const BLANK_HEADS = 'Every head is an egg shape crossed by one curved vertical line and one curved horizontal line, with no eyes, no nose and no mouth.';

/** Consignes de la planche de style. Elle est l'image 1, car FLUX suit surtout le début ; seul un guide de pose passe avant. */
function boardPrompt({ notes, colors, face, control }) {
  return `Picture ${control ? 2 : 1} is a board of sketches by one artist. It sets the drawing style: same kind of line, ${colors ? 'same colors of line, ' : ''}same way to simplify folds${face ? ' and hands' : ', hands and heads'}, same level of finish, but none of its characters, poses or objects.${notes ? ` Style: ${notes}` : ''}${colors ? '' : ' Black and white.'}`;
}

// Un croquis d'après une image : les plis et la forme d'abord, et pas de texte recopié de travers.
const REDRAWN = 'Every line follows a form or a fold. Lettering, logos and watermarks are left out.';
// Devant une photo, FLUX ombre tout, même si les références ne le font pas.
const UNSHADED = 'Only outlines and a few fold lines, drawn fast by hand: no shading, no hatching, no fills. The paper stays white inside every shape, hair included.';
const isShaded = notes => /shad|hatch|tone/i.test(notes) && !/(no|without|any|minimal|little)\s([\w-]+\s){0,3}(shad|hatch|tone)/i.test(notes);

// Gemini nomme parfois des couleurs malgré la consigne : FLUX colorierait alors le croquis.
const COLORS = /\b((bright|dark|light|pale|deep)[ -])?(red|blue|green|yellow|purple|pink|brown|blonde?|black|white|gr[ae]y|golden|silver)\b(,? (?=\w))?/gi;

function buildPrompt(request) {
  const { kind, prompt, style, subject, face, faces, blocks } = request;
  const mine = style === 'mine';
  const look = mine ? boardPrompt(request) : STYLES[style];
  if (kind === 'convert' && blocks) {
    return `This picture is a construction diagram of a body, made of blocks and tubes. Draw it again as one clean, smooth, faceless artist's mannequin made of plain plastic, in exactly the same pose, at the same place and the same size. The egg is its head, with light cross guidelines; the circles are its round joints. Arms, legs and hands follow the tubes. ${STYLES.mannequin}\nNo red, no blue, no numbers, no text.`;
  }
  if (kind === 'convert') {
    const source = mine ? 'picture 2' : face ? 'picture 1' : 'this picture';
    return [
      mine && look,
      `Redraw ${source} as ${mine ? 'a sketch in exactly that style' : 'an uncolored drawing'}. Keep the pose, the camera angle, the framing, the proportions and the design of the clothes: every part of the body stays at the same place in the picture. ${prompt}`,
      face && `Picture ${mine ? 3 : 2} is a close-up of the same face: copy its exact likeness: how open the eyelids are, the direction of the eyes, the calm or lively expression, the eyebrows, the lips, the tilt of the head, the shape of the hair. No frown unless the close-up shows one.${mine ? ' The head has its full hair and face, even if the board shows blank heads or construction lines.' : ''}`,
      !mine && look,
      mine && !isShaded(request.notes) && UNSHADED,
      mine && 'Pure white background.',
      REDRAWN
    ].filter(Boolean).join('\n');
  }
  if (request.control) {
    return [
      `Redraw picture 1, turning ${CONTROLS[request.control]} into this: ${prompt}`,
      'Keep exactly the same pose, composition, camera angle, framing and size: every part stays at the same place in the picture, and what the edge cuts stays cut. Hair, face, clothes and details come from the description.',
      look,
      subject === 'figure' && !mine && FIGURE_LOOK[style],
      style === 'rough' && !faces && subject === 'figure' && BLANK_HEADS,
      mine && !isShaded(request.notes) && UNSHADED,
      'Pure white background, with no gray areas. No text, no signature, no frame.'
    ].filter(Boolean).join('\n');
  }
  if (kind === 'edit') {
    return `Edit this drawing. Change only this: ${prompt}\nKeep the same person, clothes, camera angle, framing, line style and everything else exactly as it is.${face ? ' The second picture is a close-up of the same face: copy its features, expression and hair exactly.' : ''}${subject === 'figure' ? ' Every person has exactly two arms and two hands.' : ''}`;
  }
  return [
    look, // en premier : c'est ce que FLUX respecte le mieux
    mine ? `Draw one new, different picture in that style: ${prompt}` : prompt,
    kind === 'reference' && `Use the pose and composition of ${mine ? 'picture 2' : 'the reference picture'}.`,
    SUBJECTS[subject],
    subject === 'figure' && FIGURE_LOOK[style],
    mine && faces && 'Faces are drawn with their features and expression, even if the board shows blank heads.',
    style === 'rough' && !faces && ['figure', 'heads'].includes(subject) && BLANK_HEADS,
    subject !== 'scene' && 'Plain, empty paper around the subject. Everything fits inside the picture.',
    'No text, no signature, no frame.'
  ].filter(Boolean).join('\n');
}

/** Dimensions d'environ 1 mégapixel, multiples de 16 comme le demande FLUX. */
function sizeFor(ratio) {
  const round = value => Math.round(value / 16) * 16;
  return { width: round(Math.sqrt(PIXELS * ratio)), height: round(Math.sqrt(PIXELS / ratio)) };
}

const isImage = value => typeof value === 'string' && IMAGE_PATTERN.test(value);

/** Vérifie la demande et ne garde que les champs attendus. Renvoie null si elle est invalide. */
function readRequest(body) {
  const { kind, image, face, board, control, style = 'clean', subject = 'figure', format = 'portrait', ratio } = body || {};
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, MAX_PROMPT) : '';
  if (!KINDS.includes(kind) || !prompt) return null;
  if (control && (kind !== 'new' || !Object.hasOwn(CONTROLS, control))) return null;
  const usesImage = kind !== 'new' || Boolean(control);
  if (usesImage && !isImage(image)) return null;
  if ((face && !isImage(face)) || (board && !isImage(board))) return null;
  if (style === 'mine' && kind !== 'edit' && !board) return null; // une retouche garde le trait du croquis
  if (!STYLE_NAMES.includes(style) || !Object.hasOwn(SUBJECTS, subject) || !Object.hasOwn(FORMATS, format)) return null;

  // Une image redessinée ou modifiée garde ses propres proportions.
  const keepsRatio = kind === 'convert' || kind === 'edit' || Boolean(control);
  if (keepsRatio && !(typeof ratio === 'number' && ratio >= 0.4 && ratio <= 2.5)) return null;
  return {
    kind, style, subject,
    prompt: kind === 'edit' ? prompt : prompt.replace(COLORS, ''), // une retouche peut demander un aplat noir
    control,
    image: usesImage ? image : undefined,
    face: keepsRatio && !control ? face : undefined,
    board: style === 'mine' && kind !== 'edit' ? board : undefined,
    notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, MAX_NOTES) : '',
    faces: body.faces === true,
    colors: body.colors === true,
    blocks: body.blocks === true,
    ratio: keepsRatio ? ratio : FORMATS[format]
  };
}

/**
 * Vérifie que la personne est connectée et décompte une image de ses limites du jour.
 * Les limites sont dans supabase/art-mode.sql, pour rester justes même après un redémarrage.
 */
async function takeCredit(authorization) {
  if (!/^Bearer \S+$/.test(authorization || '')) return { failed: failure(401, 'login_required') };
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/take_art_credit`, {
      method: 'POST',
      headers: { 'apikey': SUPABASE_KEY, 'Authorization': authorization, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(15000)
    });
    const result = await response.json().catch(() => null);
    if (response.status === 401 || response.status === 403) return { failed: failure(401, 'login_required') };
    if (response.status === 404) return { failed: failure(503, 'setup_needed') };
    if (!response.ok || typeof result !== 'number') {
      console.error('Limites du mode artiste illisibles :', response.status, result);
      return { failed: failure(502, 'upstream') };
    }
    if (result === -1) return { failed: failure(429, 'user_limit') };
    if (result === -2) return { failed: failure(429, 'global_limit') };
    return { remaining: result };
  } catch (error) {
    console.error('Supabase injoignable :', error);
    return { failed: failure(502, 'upstream') };
  }
}

/**
 * Dessine un croquis.
 * @param {{kind: string, control?: 'pose'|'outline', prompt: string, style?: string, subject?: string, format?: string, image?: string, face?: string, board?: string, notes?: string, colors?: boolean, blocks?: boolean, faces?: boolean, ratio?: number}} body
 *   prompt : description en anglais préparée par lib/studio.js. image, face et board : 511 px maximum.
 *   board : planche de références pour le style "mine". notes : ce style décrit en anglais. colors : ses traits sont en couleurs.
 *   control : pour un nouveau croquis, image est un guide dont il suit la pose ou le contour.
 *   face : gros plan du visage à garder. blocks : image est la construction dessinée par la page, à changer en mannequin.
 *   faces : dessiner les traits du visage, même en crayonné.
 *   format sert aux nouveaux croquis, ratio (largeur / hauteur) à ceux qui partent d'une image à garder.
 * @param {string} authorization en-tête "Bearer ..." de la personne connectée
 * @returns {Promise<{status: number, body: {image: string, remaining: number} | {error: {code: string}}}>}
 */
async function draw(body, authorization) {
  const request = readRequest(body);
  if (!request) return failure(400, 'bad_request');
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
    return failure(500, 'missing_art_key'); // avant de décompter une image
  }

  const credit = await takeCredit(authorization);
  if (credit.failed) return credit.failed;

  const { image, failed } = await drawWithFlux({
    prompt: buildPrompt(request),
    images: (request.control ? [request.image, request.board] : [request.board, request.image, request.face]).filter(Boolean),
    ...sizeFor(request.ratio)
  });
  return failed || { status: 200, body: { image, remaining: credit.remaining } };
}

module.exports = { draw, STYLES, STYLE_NAMES, SUBJECTS, FORMATS, KINDS, CONTROLS };
