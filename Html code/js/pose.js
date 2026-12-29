// Pose d'une photo, trouvée dans le navigateur par MediaPipe (gratuit, la photo ne quitte pas l'ordinateur).
// Chargé seulement quand on s'en sert : environ 20 Mo la première fois, gardés ensuite par le navigateur.
// MediaPipe ne reconnaît que les photos : pour un dessin, le studio demande à Aya (lib/anatomy.js).
(function () {
    const LIBRARY = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0";
    const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
    const LOAD_MS = 40000;

    let loading = null;
    function load() {
        loading ??= (async () => {
            const { FilesetResolver, PoseLandmarker } = await import(`${LIBRARY}/vision_bundle.mjs`);
            const files = await FilesetResolver.forVisionTasks(`${LIBRARY}/wasm`);
            return PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL }, runningMode: "IMAGE", numPoses: 1 });
        })().catch(error => { loading = null; throw error; });
        const tooLong = new Promise((_, reject) => setTimeout(() => reject(new Error("MediaPipe trop long à charger")), LOAD_MS));
        return Promise.race([loading, tooLong]);
    }

    // Numéros des points de MediaPipe pour chaque côté du personnage.
    const SIDES = [{ shoulder: 11, elbow: 13, wrist: 15, hand: 19, hip: 23, knee: 25, ankle: 27, toe: 31 }, { shoulder: 12, elbow: 14, wrist: 16, hand: 20, hip: 24, knee: 26, ankle: 28, toe: 32 }];

    /** Les deux côtés, celui de gauche dans l'image d'abord : "_a", puis "_b". */
    const sidesOf = marks => marks[11].x <= marks[12].x ? SIDES : [...SIDES].reverse();

    /** Points de MediaPipe → articulations de js/anatomy.js. */
    function toJoints(marks) {
        const at = i => [marks[i].x, marks[i].y];
        const middle = (i, j) => [(marks[i].x + marks[j].x) / 2, (marks[i].y + marks[j].y) / 2];
        const along = (from, to, t) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
        const eyes = middle(2, 5), mouth = middle(9, 10);
        const joints = {
            head_top: along(mouth, eyes, 2.7), // les yeux sont au milieu de la tête
            nose: at(0),
            chin: along(eyes, mouth, 1.6),
            neck: along(middle(11, 12), middle(23, 24), 0.04)
        };
        const [left, right] = sidesOf(marks);
        for (const [name, side] of [["_a", left], ["_b", right]]) {
            for (const [joint, i] of Object.entries(side)) joints[joint + name] = at(i);
        }
        return joints;
    }

    /** Morceaux de bras cachés, par exemple une main dans le dos : MediaPipe devine leur place mais ne les voit pas. */
    function hiddenOf(marks) {
        const [left, right] = sidesOf(marks);
        return [["_a", left], ["_b", right]].flatMap(([name, side]) => ["elbow", "wrist"].filter(joint => marks[side[joint]].visibility < 0.3).map(joint => joint + name));
    }

    /** @returns {Promise<{joints: object, hidden: string[]}|null>} null si aucun corps n'est reconnu avec certitude */
    async function findPose(source) {
        const image = new Image();
        image.src = source;
        const [finder] = await Promise.all([load(), image.decode()]);
        const [marks] = finder.detect(image).landmarks;
        const sure = marks && [11, 12, 23, 24].every(i => marks[i].visibility > 0.7);
        return sure ? { joints: toJoints(marks), hidden: hiddenOf(marks) } : null;
    }

    window.Aya.findPose = findPose;
})();
