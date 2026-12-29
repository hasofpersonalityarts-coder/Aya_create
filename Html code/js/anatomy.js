// Construction du corps : dessine la pose, le squelette, les volumes et les proportions par-dessus un croquis.
// Tout est calculé ici à partir des articulations trouvées par Aya (lib/anatomy.js) : aucune image n'est décomptée.
//
// Articulations : { nom: [x, y] }, de 0 à 1 dans l'image. "_a" est le côté gauche de l'image, "_b" le côté droit.
(function () {
    const SVG = "http://www.w3.org/2000/svg";
    const HEIGHT = 1000; // hauteur du dessin ; la largeur suit les proportions de l'image
    const RED = "#d63a5e";
    const BLUE = "#2b6fd6";
    const DARK = "#1d1238";

    const LIMBS = [["shoulder", "elbow"], ["elbow", "wrist"], ["wrist", "hand"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "toe"]];
    const SIDES = ["_a", "_b"];
    const POINTS = ["head_top", "nose", "chin", "neck",
        ...SIDES.flatMap(side => ["shoulder", "elbow", "wrist", "hand", "hip", "knee", "ankle", "toe"].map(name => name + side))];

    // Épaisseurs moyennes d'un corps adulte, en têtes : [au départ, à l'arrivée].
    const WIDTHS = { shoulder: [0.42, 0.3], elbow: [0.33, 0.19], hip: [0.68, 0.42], knee: [0.43, 0.22] };
    const JOINTS = { shoulder: 0.23, elbow: 0.15, wrist: 0.1, hip: 0.2, knee: 0.2, ankle: 0.12 };

    /** Corps adulte debout, de face, haut de 8 têtes : sert quand il n'y a aucun croquis à étudier. */
    const MODEL = {
        ratio: 0.62,
        joints: Object.fromEntries([
            ["head_top", 0, 0], ["nose", 0, 0.62], ["chin", 0, 1], ["neck", 0, 1.35],
            ["shoulder", 0.85, 1.55], ["elbow", 1.1, 3], ["wrist", 1.3, 4.1], ["hand", 1.36, 4.8],
            ["hip", 0.42, 3.95], ["knee", 0.5, 5.8], ["ankle", 0.52, 7.6], ["toe", 0.72, 7.95]
        ].flatMap(([name, x, y]) => {
            const at = side => [0.5 + side * x * 0.115 / 0.62, 0.04 + y * 0.115];
            return y < 1.4 ? [[name, at(0)]] : [[`${name}_a`, at(-1)], [`${name}_b`, at(1)]];
        }))
    };

    const STEPS = {
        gesture: "1. The gesture: one flowing line from the head to the feet, then the tilt of the shoulders and hips. Draw this first, in a few seconds.",
        skeleton: "2. The skeleton: joints first, then the bones between them. Drag a point if I placed it badly.",
        blocks: "3. The blocks: an egg for the head, a barrel for the ribs, a box for the hips, tubes for the limbs. Clothes and details go on top."
    };
    const FOLLOW = "I'll follow this pose. Drag any point to change it, then tell me who to draw.";
    const HEADS = "Lengths in heads. Standing adult: 7 to 8 heads tall, upper arm 1.5, forearm 1.2, thigh and lower leg 2 each. A smaller number means the limb points towards or away from you.";

    // ── Géométrie ──────────────────────────────────────────────────────────────
    const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
    const between = (p, q, t = 0.5) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const distance = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    /** Direction de p vers q, et sa perpendiculaire. */
    function axes(p, q) {
        const length = distance(p, q) || 1;
        const along = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
        return { length, along, across: [-along[1], along[0]] };
    }
    const at = p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

    // Chaque trait est tracé deux fois, un peu décalé, comme au crayon.
    const stroke = (d, color, width = 4, fill = "none") =>
        `<path d="${d}" fill="${fill}" stroke="${color}" stroke-width="${width}"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${width / 2}" opacity="0.5" transform="translate(3 -2)"/>`;
    const line = (points, color, width) => stroke(`M${points.map(at).join(" L")}`, color, width);
    const circle = (p, r, color, fill = "none") => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" stroke="${color}" stroke-width="3.5"/>`;
    const PAPER = "rgba(255,255,255,0.45)"; // volumes transparents : on voit ce qui passe derrière

    /** Tube qui s'affine de p à q, avec deux anneaux qui montrent sa rondeur. */
    function tube(p, q, [start, end], color) {
        const { along, across } = axes(p, q);
        const edge = (t, side) => add(between(p, q, t), across, side * (start + (end - start) * t) / 2);
        const ring = t => {
            const width = start + (end - start) * t;
            return `M${at(edge(t, -1))} Q${at(add(between(p, q, t), along, width * 0.35))} ${at(edge(t, 1))}`;
        };
        const bulge = side => at(add(edge(0.35, side), across, side * start * 0.09));
        const outline = `M${at(edge(0, -1))} Q${bulge(-1)} ${at(edge(1, -1))} Q${at(add(q, along, end * 0.4))} ${at(edge(1, 1))} Q${bulge(1)} ${at(edge(0, 1))} Q${at(add(p, along, -start * 0.4))} ${at(edge(0, -1))}Z`;
        return stroke(outline, color, 4, PAPER) + `<path d="${ring(0.33)} ${ring(0.7)}" fill="none" stroke="${color}" stroke-width="2" opacity="0.7"/>`;
    }

    /** Œuf de la tête, avec la ligne du milieu du visage et celle des yeux. */
    function head(p, unit) {
        const { along, across } = axes(p.head_top, p.chin);
        const place = (down, side) => add(add(p.head_top, along, down * unit), across, side * unit);
        const middle = place(0.5, 0);
        // Le nez dit de quel côté le visage est tourné, et s'il regarde vers le haut ou vers le bas.
        const nose = [p.nose[0] - middle[0], p.nose[1] - middle[1]];
        const limit = value => Math.max(-0.33, Math.min(0.33, value));
        const turn = limit((nose[0] * across[0] + nose[1] * across[1]) / unit);
        const nod = limit((nose[0] * along[0] + nose[1] * along[1]) / unit - 0.13);
        const egg = `M${at(place(0, 0))} C${at(place(0, 0.42))} ${at(place(0.62, 0.46))} ${at(place(0.86, 0.17))} Q${at(place(1.02, 0.1))} ${at(place(1, 0))} Q${at(place(1.02, -0.1))} ${at(place(0.86, -0.17))} C${at(place(0.62, -0.46))} ${at(place(0, -0.42))} ${at(place(0, 0))}Z`;
        return stroke(egg, RED, 4.5, PAPER)
            + stroke(`M${at(place(0.01, 0))} C${at(place(0.25, turn * 1.25))} ${at(place(0.75, turn * 1.25))} ${at(place(0.99, 0))}`, RED, 2.5)
            + stroke(`M${at(place(0.45, -0.35))} Q${at(place(0.5 + nod * 1.8, turn))} ${at(place(0.45, 0.35))}`, RED, 2.5);
    }

    /** Cage thoracique et bassin, le long de la colonne. */
    function torso(p, unit) {
        const hips = between(p.hip_a, p.hip_b);
        const { length, along } = axes(p.neck, hips);
        const slope = (a, b, least) => {
            const { length: width, along: across } = axes(p[a], p[b]);
            return { width: Math.max(width, least * unit), across };
        };
        const chest = slope("shoulder_a", "shoulder_b", 1.1);
        const pelvis = slope("hip_a", "hip_b", 0.55);
        const rib = (down, side) => add(add(p.neck, along, down * length), chest.across, side * chest.width * 0.43);
        const deep = Math.min(0.42 * unit, length * 0.35);
        const hip = (down, side) => add(add(hips, along, down * deep), pelvis.across, side * (pelvis.width / 2 + 0.24 * unit));

        const barrel = `M${at(rib(0.03, -0.35))} C${at(rib(0.05, -0.95))} ${at(rib(0.3, -1.1))} ${at(rib(0.48, -0.95))} C${at(rib(0.6, -0.85))} ${at(rib(0.65, -0.6))} ${at(rib(0.6, -0.4))} Q${at(rib(0.54, -0.2))} ${at(rib(0.52, 0))} Q${at(rib(0.54, 0.2))} ${at(rib(0.6, 0.4))} C${at(rib(0.65, 0.6))} ${at(rib(0.6, 0.85))} ${at(rib(0.48, 0.95))} C${at(rib(0.3, 1.1))} ${at(rib(0.05, 0.95))} ${at(rib(0.03, 0.35))} Q${at(rib(0.07, 0))} ${at(rib(0.03, -0.35))}Z`;
        const box = `M${at(hip(-1, -1.02))} Q${at(hip(-0.75, 0))} ${at(hip(-1, 1.02))} L${at(hip(0.3, 0.95))} L${at(hip(0.95, 0.25))} L${at(hip(0.95, -0.25))} L${at(hip(0.3, -0.95))}Z`;
        return line([p.neck, between(p.head_top, p.chin, 0.85)], RED, 3)
            + line([p.neck, p.shoulder_a], RED, 3) + line([p.neck, p.shoulder_b], RED, 3)
            + stroke(`M${at(rib(0.52, 0))} L${at(hip(-0.86, 0))}`, RED, 3)
            + stroke(barrel, RED, 4.5, PAPER) + stroke(`M${at(rib(0.05, 0))} L${at(rib(0.52, 0))} M${at(rib(0.3, -0.98))} Q${at(rib(0.37, 0))} ${at(rib(0.3, 0.98))}`, RED, 2.5)
            + stroke(box, RED, 4.5, PAPER) + stroke(`M${at(hip(-0.86, 0))} L${at(hip(0.95, 0))}`, RED, 2.5);
    }

    /** Main en moufle, pied en coin. */
    function hand(p, side, unit) {
        const { length, along, across } = axes(p[`wrist${side}`], p[`hand${side}`]);
        const place = (down, out) => at(add(add(p[`wrist${side}`], along, down * length), across, out * unit * 0.17));
        return stroke(`M${place(0.05, -0.5)} L${place(0.45, -1)} L${place(0.95, -0.7)} L${place(1, 0.45)} L${place(0.5, 1)} L${place(0.05, 0.5)}Z M${place(0.5, -1)} Q${place(0.58, 0)} ${place(0.5, 1)}`, BLUE, 3.5, PAPER);
    }
    function foot(p, side, unit) {
        const ankle = p[`ankle${side}`], toe = p[`toe${side}`];
        const leg = axes(p[`knee${side}`], ankle).along;
        const heel = add(add(ankle, leg, unit * 0.2), axes(ankle, toe).along, -unit * 0.12);
        const wide = axes(ankle, toe).across;
        return stroke(`M${at(add(ankle, wide, unit * 0.1))} L${at(add(toe, wide, unit * 0.12))} L${at(add(toe, wide, -unit * 0.12))} L${at(heel)} L${at(add(ankle, wide, -unit * 0.1))}Z`, BLUE, 3.5, PAPER);
    }

    /** Taille de référence du corps. Plus petite que la tête quand le corps se penche vers nous ou s'éloigne. */
    function bodyUnit(p, unit) {
        const shoulders = distance(p.shoulder_a, p.shoulder_b) / 1.7;
        const spine = distance(p.neck, between(p.hip_a, p.hip_b)) / 2.6;
        return Math.min(unit * 1.15, Math.max(shoulders, spine, unit * 0.45));
    }

    // ── Étapes ─────────────────────────────────────────────────────────────────
    function gesture(p) {
        const hips = between(p.hip_a, p.hip_b);
        // La ligne d'action finit sur la jambe qui porte le corps : la plus basse.
        const side = p.ankle_a[1] > p.ankle_b[1] ? "_a" : "_b";
        const path = [p.head_top, p.neck, hips, p[`knee${side}`], p[`ankle${side}`]];
        let d = `M${at(path[0])}`;
        for (let i = 1; i < path.length - 1; i++) d += ` Q${at(path[i])} ${at(i === path.length - 2 ? path[i + 1] : between(path[i], path[i + 1]))}`;
        return stroke(d, RED, 9) + line([p.shoulder_a, p.shoulder_b], BLUE, 6) + line([p.hip_a, p.hip_b], BLUE, 6);
    }

    function skeleton(p, unit) {
        const hips = between(p.hip_a, p.hip_b);
        return line([p.head_top, p.chin, p.neck, hips], RED, 5) + line([p.shoulder_a, p.neck, p.shoulder_b], RED, 5) + line([p.hip_a, p.hip_b], RED, 5)
            + `<ellipse cx="0" cy="0" rx="${unit * 0.36}" ry="${unit / 2}" fill="none" stroke="${RED}" stroke-width="3.5" transform="translate(${at(between(p.head_top, p.chin))}) rotate(${Math.atan2(p.chin[1] - p.head_top[1], p.chin[0] - p.head_top[0]) * 180 / Math.PI - 90})"/>`
            + SIDES.map(side => LIMBS.map(([from, to]) => line([p[from + side], p[to + side]], BLUE, 5)).join("")).join("");
    }

    function blocks(p, headUnit) {
        const unit = bodyUnit(p, headUnit);
        const limbs = SIDES.map(side => LIMBS.filter(([from]) => WIDTHS[from]).map(([from, to]) => tube(p[from + side], p[to + side], WIDTHS[from].map(w => w * unit), BLUE)).join("")
            + hand(p, side, unit) + foot(p, side, unit)
            + Object.entries(JOINTS).map(([name, r]) => circle(p[name + side], r * unit, BLUE, PAPER)).join("")).join("");
        return torso(p, unit) + limbs + head(p, headUnit);
    }

    /** Longueurs en têtes, et une règle si le corps est debout. */
    function heads(p, unit, width) {
        const label = (point, value) => `<text x="${point[0].toFixed(1)}" y="${point[1].toFixed(1)}" font-family="system-ui, sans-serif" font-size="26" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="${DARK}" stroke="#fff" stroke-width="7" paint-order="stroke">${value}</text>`;
        const measured = SIDES.flatMap(side => LIMBS.filter(([from]) => WIDTHS[from]).map(([from, to]) => [p[from + side], p[to + side]]));
        const hips = between(p.hip_a, p.hip_b);
        const sole = Math.max(p.ankle_a[1], p.ankle_b[1]) + unit * 0.35;
        const upright = [[p.head_top, p.chin, 0], [p.neck, hips, 1.8], [p.hip_a, p.ankle_a, 3], [p.hip_b, p.ankle_b, 3]].every(([from, to, least]) => axes(from, to).along[1] > 0.9 && distance(from, to) > least * unit);
        let ruler = "";
        if (upright) {
            const x = Math.max(34, Math.min(...Object.values(p).map(point => point[0])) - unit * 0.6);
            const count = (sole - p.head_top[1]) / unit;
            for (let i = 0; i <= Math.round(count); i++) {
                const y = p.head_top[1] + i * unit;
                ruler += `<path d="M${x - 14} ${y} H${width - 20}" stroke="${DARK}" stroke-width="1.5" stroke-dasharray="6 9" opacity="0.5"/>`;
                if (i < Math.round(count)) ruler += `<ellipse cx="${x}" cy="${y + unit / 2}" rx="${Math.min(unit * 0.36, 30)}" ry="${unit / 2}" fill="none" stroke="${DARK}" stroke-width="2" opacity="0.6"/>` + label([x, y + unit / 2], i + 1);
            }
        }
        return ruler + measured.map(([from, to]) => label(between(from, to), (distance(from, to) / unit).toFixed(1))).join("") + label(between(p.neck, hips), (distance(p.neck, hips) / unit).toFixed(1));
    }

    /** Contenu du dessin. options : { step, heads } */
    function layers(joints, ratio, { step, heads: measure }) {
        const width = HEIGHT * ratio;
        const p = Object.fromEntries(POINTS.map(name => [name, [joints[name][0] * width, joints[name][1] * HEIGHT]]));
        const unit = Math.max(distance(p.head_top, p.chin), 20);
        // Le filtre fait trembler les traits très légèrement, comme à main levée.
        return `<filter id="hand-drawn" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="7"/></filter>`
            + `<g filter="url(#hand-drawn)" stroke-linecap="round" stroke-linejoin="round">${{ gesture, skeleton, blocks }[step](p, unit)}</g>${measure ? heads(p, unit, width) : ""}`;
    }

    /**
     * Silhouette grise du corps, à donner à FLUX pour qu'il suive la pose. Un squelette en bâtons ne suffit pas :
     * dès qu'il y a une planche de style, FLUX l'ignore. Un corps plein, lui, est suivi.
     * @param {{joints: object, ratio: number, hidden?: string[]}} study hidden : coudes et poignets cachés, à dessiner derrière le corps
     */
    async function toGuide({ joints, ratio, hidden = [] }) {
        const width = HEIGHT * ratio;
        const p = Object.fromEntries(POINTS.map(name => [name, [joints[name][0] * width, joints[name][1] * HEIGHT]]));
        const headUnit = Math.max(distance(p.head_top, p.chin), 20);
        const unit = bodyUnit(p, headUnit);
        // Chaque partie est cernée d'un trait, puis remplie : ses morceaux se fondent, mais un bras reste visible devant le torse.
        const part = shapes => `<g stroke="#4a4a4a" stroke-width="9">${shapes}</g><g stroke="none">${shapes}</g>`;
        const thick = (from, to, [start, end]) => {
            const { across } = axes(from, to);
            const edge = (point, size, side) => at(add(point, across, side * size / 2));
            const ball = (point, size) => `<circle cx="${point[0].toFixed(1)}" cy="${point[1].toFixed(1)}" r="${(size / 2).toFixed(1)}"/>`;
            return `<path d="M${edge(from, start, -1)} L${edge(to, end, -1)} L${edge(to, end, 1)} L${edge(from, start, 1)}Z"/>${ball(from, start)}${ball(to, end)}`;
        };
        const limb = names => part(names.map(([from, to, widths]) => thick(p[from], p[to], widths.map(w => w * unit))).join(""));
        const legs = SIDES.map(side => limb([[`hip${side}`, `knee${side}`, WIDTHS.hip], [`knee${side}`, `ankle${side}`, WIDTHS.knee], [`ankle${side}`, `toe${side}`, [0.26, 0.3]]]));
        const arms = { front: "", back: "" };
        for (const side of SIDES) {
            const upper = [`shoulder${side}`, `elbow${side}`, WIDTHS.shoulder];
            const lower = [[`elbow${side}`, `wrist${side}`, WIDTHS.elbow], [`wrist${side}`, `hand${side}`, [0.22, 0.3]]];
            if (hidden.includes(`elbow${side}`)) arms.back += limb([upper, ...lower]);
            else if (hidden.includes(`wrist${side}`)) { arms.back += limb(lower); arms.front += limb([upper]); }
            else arms.front += limb([upper, ...lower]);
        }
        const hips = between(p.hip_a, p.hip_b);
        const waist = side => add(between(p.neck, hips, 0.68), [p[`hip${side}`][0] - hips[0], p[`hip${side}`][1] - hips[1]], 1.15);
        const trunk = part(`<path stroke-linejoin="round" d="M${at(p.shoulder_a)} L${at(waist("_a"))} L${at(p.hip_a)} L${at(p.hip_b)} L${at(waist("_b"))} L${at(p.shoulder_b)}Z M${at(p.shoulder_a)} L${at(p.neck)} L${at(p.shoulder_b)}Z"/>`
            + thick(p.shoulder_a, p.shoulder_b, [0.42 * unit, 0.42 * unit]) + thick(p.hip_a, p.hip_b, [0.66 * unit, 0.66 * unit]));
        const neck = part(thick(between(p.head_top, p.chin, 0.7), p.neck, [0.4 * unit, 0.42 * unit]));
        const face = `<g fill="#c9c9c9" stroke="#4a4a4a">${head(p, headUnit).replaceAll(RED, "#4a4a4a").replaceAll(PAPER, "#c9c9c9")}</g>`;
        return svgToJpeg(`<rect width="${width}" height="${HEIGHT}" fill="#fff"/><g fill="#b4b4b4">${arms.back}${legs.join("")}${neck}${trunk}${arms.front}</g>${face}`, width, 511);
    }

    // ── Affichage ──────────────────────────────────────────────────────────────
    const node = (name, attributes) => {
        const created = document.createElementNS(SVG, name);
        for (const [key, value] of Object.entries(attributes)) created.setAttribute(key, value);
        return created;
    };

    /**
     * Dessin affiché par-dessus le croquis, avec ses articulations à déplacer.
     * @param {{joints: object, ratio: number, image?: string, step: string, heads: boolean, faded: boolean}} study
     *   image : le croquis étudié. faded : le montrer en transparence. joints est modifié quand on déplace un point.
     */
    function view(study) {
        const width = HEIGHT * study.ratio;
        const svg = node("svg", { viewBox: `0 0 ${width} ${HEIGHT}`, class: "anatomy", role: "img", "aria-label": "How this body is built" });
        if (study.image && study.faded) svg.append(node("image", { href: study.image, width, height: HEIGHT, opacity: 0.3 }));
        const drawing = node("g", {});
        const redraw = () => { drawing.innerHTML = layers(study.joints, study.ratio, study); };
        redraw();
        svg.append(drawing);

        for (const name of POINTS) {
            const handle = node("circle", { class: "anatomy-point", r: 13 });
            const place = () => { handle.setAttribute("cx", study.joints[name][0] * width); handle.setAttribute("cy", study.joints[name][1] * HEIGHT); };
            place();
            handle.append(node("title", {}));
            handle.firstChild.textContent = name.replace(/_[ab]$/, "").replace("_", " ");
            handle.addEventListener("pointerdown", event => { event.preventDefault(); handle.setPointerCapture(event.pointerId); });
            handle.addEventListener("pointermove", event => {
                if (!handle.hasPointerCapture(event.pointerId)) return;
                const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
                study.joints[name] = [Math.min(1, Math.max(0, x / width)), Math.min(1, Math.max(0, y / HEIGHT))];
                place();
                redraw();
            });
            svg.append(handle);
        }
        return svg;
    }

    /** Le même dessin en image, sans les points à déplacer. */
    async function toJpeg(study, maxSide) {
        const width = HEIGHT * study.ratio;
        const picture = study.image && study.faded ? `<image href="${study.image}" width="${width}" height="${HEIGHT}" opacity="0.3"/>` : "";
        return svgToJpeg(picture + layers(study.joints, study.ratio, study), width, maxSide);
    }

    async function svgToJpeg(content, width, maxSide) {
        const svg = `<svg xmlns="${SVG}" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">${content}</svg>`;
        const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        try { return await window.Aya.images.toJpeg(url, maxSide); } finally { URL.revokeObjectURL(url); }
    }

    window.Aya.anatomy = { view, toJpeg, toGuide, MODEL, POINTS, STEPS, HEADS, FOLLOW };
})();
