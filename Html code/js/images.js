// Préparation des images : plus rapides à envoyer, moins lourdes à garder, et lisibles par tous les modèles.
(function () {
    const MAX_SIDE = 1280; // assez pour voir les détails d'un dessin
    const QUALITY = 0.85;
    const FLUX_SIDE = 511; // FLUX refuse les images de départ de 512 px et plus

    async function open(source) {
        const image = new Image();
        image.src = source;
        await image.decode();
        return image;
    }

    function newCanvas(width, height) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(height));
        return canvas;
    }

    /** Convertit une image (URL data: ou blob:) en JPEG sur fond blanc, sans couleurs si gray est vrai. */
    async function toJpeg(source, maxSide = MAX_SIDE, gray = false) {
        const image = await open(source);

        // Un SVG sans dimensions annonce une taille de 0.
        const width = image.naturalWidth || MAX_SIDE;
        const height = image.naturalHeight || MAX_SIDE;
        const scale = Math.min(1, maxSide / Math.max(width, height));

        const canvas = newCanvas(width * scale, height * scale);
        const context = canvas.getContext("2d");
        context.fillStyle = "#fff"; // sinon les zones transparentes deviennent noires
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        if (gray) {
            context.globalCompositeOperation = "saturation"; // le blanc n'a aucune saturation : les couleurs s'éteignent
            context.fillRect(0, 0, canvas.width, canvas.height);
        }
        return canvas.toDataURL("image/jpeg", QUALITY);
    }

    /** @returns {Promise<{ratio: number}>} largeur / hauteur */
    async function sizeOf(source) {
        const image = await open(source);
        return { ratio: image.naturalWidth / image.naturalHeight };
    }

    async function fileToJpeg(file) {
        const url = URL.createObjectURL(file);
        try {
            return await toJpeg(url);
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    /**
     * Prépare une image de départ pour le dessin.
     * @returns {Promise<{image: string, ratio: number}>} ratio = largeur / hauteur
     */
    async function toReference(source) {
        const image = await open(await toJpeg(source, FLUX_SIDE));
        const ratio = Math.min(2.5, Math.max(0.4, image.naturalWidth / image.naturalHeight));
        return { image: image.src, ratio };
    }

    /** Lavis pâle et un peu flou d'une image : FLUX en garde la pose et prend le trait de la planche, pas celui de la photo. */
    async function soften(source) {
        const image = await open(source);
        const { naturalWidth: width, naturalHeight: height } = image;
        const small = newCanvas(width / 2, height / 2); // réduire puis agrandir rend flou, dans tous les navigateurs
        small.getContext("2d").drawImage(image, 0, 0, small.width, small.height);
        const canvas = newCanvas(width, height);
        const context = canvas.getContext("2d");
        context.drawImage(small, 0, 0, width, height);
        context.fillStyle = "#fff";
        context.globalCompositeOperation = "saturation";
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = "source-over";
        context.globalAlpha = 0.43;
        context.fillRect(0, 0, width, height);
        return canvas.toDataURL("image/jpeg", 0.92);
    }

    /**
     * Contour d'une image sur un fond gris très flou : FLUX suit les traits, et le fond lui donne la profondeur
     * (qui est devant, qui se penche). Avec les traits seuls, il redresse les poses.
     * @param {boolean} detailed garder les petits détails : traits du visage, plis, motifs
     * @returns {Promise<{image: string, ratio: number}>}
     */
    async function outline(source, detailed = false) {
        const { image: small, ratio } = await toReference(source);
        const image = await open(small);
        const { naturalWidth: width, naturalHeight: height } = image;
        const canvas = newCanvas(width, height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        const page = context.getImageData(0, 0, width, height);
        const channels = [0, 1, 2].map(c => Float32Array.from({ length: width * height }, (_, i) => page.data[i * 4 + c]));

        // Un bord est là où une couleur change vite, une fois l'image adoucie.
        const smooth = channels.map(channel => blur(channel, width, height, detailed ? 1 : 2));
        const strength = new Float32Array(width * height);
        const slope = new Uint8Array(width * height); // direction du changement : 0 →, 1 ↘, 2 ↓, 3 ↙
        for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
            const i = y * width + x;
            for (const c of smooth) {
                const dx = c[i + 1] - c[i - 1], dy = c[i + width] - c[i - width];
                const size = Math.hypot(dx, dy);
                if (size > strength[i]) { strength[i] = size; slope[i] = Math.round(Math.atan2(dy, dx) / (Math.PI / 4) + 4) % 4; }
            }
        }
        // On ne garde que la crête de chaque bord, puis les traits faibles reliés à un trait fort.
        const steps = [1, width + 1, width, width - 1];
        const [weak, strong] = detailed ? [5, 14] : [7, 22];
        const kept = new Uint8Array(width * height);
        const queue = [];
        for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
            const i = y * width + x, step = steps[slope[i]];
            if (strength[i] < weak || strength[i] < strength[i - step] || strength[i] <= strength[i + step]) continue;
            kept[i] = 1;
            if (strength[i] >= strong) { kept[i] = 2; queue.push(i); }
        }
        const lines = [];
        const least = detailed ? 12 : 35; // plus court : du bruit
        while (queue.length) {
            const line = [queue.pop()];
            if (kept[line[0]] === 3) continue;
            kept[line[0]] = 3;
            for (let n = 0; n < line.length; n++) for (const j of [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]) {
                const i = line[n] + j;
                if (kept[i] === 1 || kept[i] === 2) { kept[i] = 3; line.push(i); }
            }
            if (line.length >= least) lines.push(...line);
        }

        const gray = Float32Array.from({ length: width * height }, (_, i) => (channels[0][i] + channels[1][i] + channels[2][i]) / 3);
        blur(gray, width, height, 6).forEach((value, i) => { page.data.fill(165 + value * 0.35, i * 4, i * 4 + 3); });
        context.putImageData(page, 0, 0);
        context.fillStyle = "#000";
        for (const i of lines) context.fillRect(i % width - 0.5, Math.floor(i / width) - 0.5, 2, 2);
        return { image: canvas.toDataURL("image/jpeg", 0.95), ratio };
    }

    /** Flou simple : moyenne des voisins, passée deux fois dans chaque sens. */
    function blur(values, width, height, radius) {
        let from = values;
        for (const [step, count, across, lines] of [[1, width, width, height], [width, height, 1, width], [1, width, width, height], [width, height, 1, width]]) {
            const to = new Float32Array(from.length);
            for (let line = 0; line < lines; line++) for (let n = 0; n < count; n++) {
                let sum = 0;
                for (let k = -radius; k <= radius; k++) sum += from[line * across + Math.min(count - 1, Math.max(0, n + k)) * step];
                to[line * across + n * step] = sum / (radius * 2 + 1);
            }
            from = to;
        }
        return from;
    }

    /** Vrai pour un dessin au trait en couleurs sur papier clair ; faux pour du noir et blanc, une photo ou une illustration peinte. */
    function hasColoredLines(image) {
        const canvas = newCanvas(120, 120);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.fillStyle = "#fff";
        context.fillRect(0, 0, 120, 120);
        context.drawImage(image, 0, 0, 120, 120);
        const { data } = context.getImageData(0, 0, 120, 120);
        let paper = 0, colored = 0;
        for (let i = 0; i < data.length; i += 4) {
            const high = Math.max(data[i], data[i + 1], data[i + 2]), low = Math.min(data[i], data[i + 1], data[i + 2]);
            if (low > 200) paper++;
            else if (high - low > 45) colored++;
        }
        const total = data.length / 4;
        return paper / total > 0.55 && colored / (total - paper || 1) > 0.35 && colored / total > 0.01;
    }

    const isColored = async source => hasColoredLines(await open(source));

    // ── Style ──────────────────────────────────────────────────────────────────
    const BOARD_CELL = 245; // 4 cases et leurs marges dans 511 px
    const MAX_CELLS = 4;

    /**
     * Réunit 1 à 4 références sur une planche. Devant une référence seule, FLUX recopie le personnage ;
     * devant plusieurs petits dessins, il n'en garde que le trait. Les cases libres reçoivent donc des morceaux
     * retournés des mêmes références. Un trait en couleurs les garde ; le reste passe en noir et blanc.
     * @returns {Promise<{board: string, colors: boolean}>}
     */
    async function styleBoard(sources) {
        const drawings = await Promise.all(sources.slice(0, MAX_CELLS).map(open));
        const whole = { x: 0, y: 0, w: 1, h: 1 };
        const extras = [{ ...whole, mirror: true }, { x: 0, y: 0.25, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5, mirror: true }];
        const colored = new Map(drawings.map(image => [image, hasColoredLines(image)]));
        const cells = drawings.map(image => ({ image, ...whole }));
        for (let i = 0; cells.length < MAX_CELLS; i++) {
            cells.push({ image: drawings[i % drawings.length], ...extras[Math.floor(i / drawings.length)] });
        }

        const canvas = newCanvas(FLUX_SIDE, FLUX_SIDE);
        const context = canvas.getContext("2d");
        context.imageSmoothingQuality = "high";
        context.fillStyle = "#fff";
        context.fillRect(0, 0, FLUX_SIDE, FLUX_SIDE);
        cells.forEach(({ image, x, y, w, h, mirror }, i) => {
            const from = { x: x * image.naturalWidth, y: y * image.naturalHeight, w: w * image.naturalWidth, h: h * image.naturalHeight };
            const scale = BOARD_CELL / Math.max(from.w, from.h);
            context.save();
            context.translate(5 + (i % 2) * 255 + BOARD_CELL / 2, 5 + Math.floor(i / 2) * 255 + BOARD_CELL / 2);
            if (mirror) context.scale(-1, 1);
            context.drawImage(image, from.x, from.y, from.w, from.h, -from.w * scale / 2, -from.h * scale / 2, from.w * scale, from.h * scale);
            context.restore();
            if (colored.get(image)) return;
            context.globalCompositeOperation = "saturation";
            context.fillRect((i % 2) * 255, Math.floor(i / 2) * 255, 256, 256);
            context.globalCompositeOperation = "source-over";
        });
        return { board: canvas.toDataURL("image/jpeg", 0.92), colors: [...colored.values()].includes(true) };
    }

    // ── Visage ─────────────────────────────────────────────────────────────────
    // Une retouche redessine toute l'image, et le visage change toujours un peu. On montre donc le visage
    // de près à FLUX, puis on recolle l'original par-dessus, là où le nouveau dessin l'a placé.

    /** Zone du visage en pixels, à partir de [haut, gauche, bas, droite] sur 1000. */
    function faceArea(image, [top, left, bottom, right]) {
        const { naturalWidth: w, naturalHeight: h } = image;
        return { x: left * w / 1000, y: top * h / 1000, w: (right - left) * w / 1000, h: (bottom - top) * h / 1000 };
    }

    /**
     * Gros plan du visage, à montrer à FLUX en plus de l'image entière.
     * fromPhoto : un peu plus large, et sans couleurs pour ne pas en ajouter au croquis.
     */
    async function cropFace(source, [top, left, bottom, right], fromPhoto = false) {
        const image = await open(source);
        const extra = fromPhoto ? 0.08 : 0;
        const grow = (from, to) => [Math.max(0, from - (to - from) * extra), Math.min(1000, to + (to - from) * extra)];
        const [[y1, y2], [x1, x2]] = [grow(top, bottom), grow(left, right)];
        const area = faceArea(image, [y1, x1, y2, x2]);
        const scale = FLUX_SIDE / Math.max(area.w, area.h);
        const canvas = newCanvas(area.w * scale, area.h * scale);
        canvas.getContext("2d").drawImage(image, area.x, area.y, area.w, area.h, 0, 0, canvas.width, canvas.height);
        const close = canvas.toDataURL("image/jpeg", QUALITY);
        return fromPhoto ? toJpeg(close, FLUX_SIDE, true) : close;
    }

    /** Niveaux de gris d'une zone, ramenée à width × height et adoucie pour comparer des traits fins. */
    function pixels(image, area, width, height) {
        const canvas = newCanvas(width, height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.imageSmoothingQuality = "high";
        context.drawImage(image, area.x, area.y, area.w, area.h, 0, 0, canvas.width, canvas.height);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const raw = Float32Array.from({ length: canvas.width * canvas.height }, (_, i) => data[i * 4 + 1]);
        const soft = new Float32Array(raw.length);
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
            let sum = 0, count = 0;
            for (let j = Math.max(0, y - 1); j <= Math.min(canvas.height - 1, y + 1); j++) {
                for (let i = Math.max(0, x - 1); i <= Math.min(canvas.width - 1, x + 1); i++) { sum += raw[j * canvas.width + i]; count++; }
            }
            soft[y * canvas.width + x] = sum / count;
        }
        return { data: soft, width: canvas.width, height: canvas.height };
    }

    /** Ressemblance (-1 à 1) entre part et la zone de whole qui commence en (x, y). */
    function similarity(whole, part, x, y) {
        if (x < 0 || y < 0 || x + part.width > whole.width || y + part.height > whole.height) return -1;
        let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
        for (let j = 0; j < part.height; j++) {
            for (let i = 0, p = j * part.width, q = (y + j) * whole.width + x; i < part.width; i++, p++, q++) {
                const u = part.data[p], v = whole.data[q];
                a += u; b += v; aa += u * u; bb += v * v; ab += u * v;
            }
        }
        const n = part.data.length;
        return (ab - a * b / n) / (Math.sqrt((aa - a * a / n) * (bb - b * b / n)) || Infinity);
    }

    /**
     * Remet le visage de l'original sur l'image retouchée.
     * Si les deux têtes ne se superposent pas bien, l'image retouchée est renvoyée telle quelle.
     */
    async function restoreFace(original, edited, box) {
        const [before, after] = await Promise.all([open(original), open(edited)]);
        const { naturalWidth: width, naturalHeight: height } = after;
        const face = faceArea(before, box);
        const toAfter = width / before.naturalWidth;
        const whole = { x: 0, y: 0, w: width, h: height };

        // On cherche d'abord vite sur de petites images, puis on affine autour du meilleur résultat.
        let best = { score: -1, x: face.x * toAfter, y: face.y * toAfter, sx: 1, sy: 1 };
        function search(shrink, reach, scales) {
            const start = { ...best };
            const page = pixels(after, whole, width / shrink, height / shrink);
            best.score = -1;
            for (const kx of scales) for (const ky of scales) {
                if (Math.abs(kx - ky) > 0.021) continue; // la tête garde à peu près ses proportions
                const sx = start.sx + kx, sy = start.sy + ky;
                const part = pixels(before, face, face.w * toAfter * sx / shrink, face.h * toAfter * sy / shrink);
                for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
                    const x = Math.round(start.x / shrink) + dx, y = Math.round(start.y / shrink) + dy;
                    const score = similarity(page, part, x, y);
                    if (score > best.score) best = { score, x: x * shrink, y: y * shrink, sx, sy };
                }
            }
        }
        const coarse = Math.max(2, Math.round(Math.min(face.w, face.h) * toAfter / 40));
        search(coarse, Math.ceil(width * 0.05 / coarse), [-0.08, -0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06, 0.08]);
        search(Math.max(1, coarse / 2), 3, [-0.01, 0, 0.01]);
        if (best.score < 0.85) return edited;

        const w = face.w * toAfter * best.sx, h = face.h * toAfter * best.sy;
        const patch = newCanvas(w, h);
        const brush = patch.getContext("2d");
        brush.drawImage(before, face.x, face.y, face.w, face.h, 0, 0, patch.width, patch.height);
        // Ovale aux bords fondus, pour que le raccord ne se voie pas.
        brush.globalCompositeOperation = "destination-in";
        brush.setTransform(patch.width / 2, 0, 0, patch.height / 2, patch.width / 2, patch.height / 2);
        const fade = brush.createRadialGradient(0, 0, 0.7, 0, 0, 0.95);
        fade.addColorStop(0, "#000");
        fade.addColorStop(1, "transparent");
        brush.fillStyle = fade;
        brush.fillRect(-1, -1, 2, 2);

        const canvas = newCanvas(width, height);
        const context = canvas.getContext("2d");
        context.drawImage(after, 0, 0);
        context.drawImage(patch, best.x, best.y);
        return canvas.toDataURL("image/jpeg", 0.92);
    }

    window.Aya.images = { toJpeg, sizeOf, fileToJpeg, toReference, soften, outline, isColored, styleBoard, cropFace, restoreFace };
})();
