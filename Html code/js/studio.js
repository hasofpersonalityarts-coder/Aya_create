// Mode artiste : on discute avec Aya, et elle dessine quand on le lui demande.
// À gauche, le plan de travail ; à droite, la conversation ; dans le menu, l'historique,
// les croquis gardés et la bibliothèque de style (js/studio-library.js).
// La construction d'un corps est dessinée par js/anatomy.js.
(function () {
    const { glitch, sendArt, sendStudio, suggestChanges, studyBody, findPose, images, anatomy, createStudioStore } = window.Aya;
    const { newId } = window.Aya.store;
    const { element, button, iconButton, picture } = window.Aya.dom;
    const $ = id => document.getElementById(id);

    const studio = $("studio");
    const canvas = $("studio-canvas");
    const caption = $("studio-caption");
    const actions = $("studio-actions");
    const feed = $("studio-feed");
    const form = $("studio-form");
    const text = $("studio-text");
    const hint = $("studio-hint");
    const file = $("studio-file");
    const attachment = $("studio-attachment");
    const followBar = $("studio-follow");
    const sendButton = $("studio-send");
    const styles = form.elements["studio-style"];
    const guideBanner = $("studio-guides");
    const libraryFile = $("studio-library-file");
    const versions = $("studio-versions");
    const menu = $("studio-menu");
    const chatList = $("studio-chats");

    const WELCOME = "Hey, welcome to my studio! Chat with me, ask for a sketch, or show me a drawing: drop it here, or use the + button.";
    const IDEAS = ["A runner seen from below", "A sheet of hand poses", "A street in two-point perspective"];
    const TOOL_OF = { new: "sketch", reference: "sketch", convert: "photo", edit: "adjust" }; // noms gardés dans la base
    const MAX_HISTORY = 24; // messages relus par Aya, comme dans lib/studio.js

    let user = null;
    let store = null;      // null sans compte, ou si la base n'est pas prête : rien n'est enregistré
    let chats = [];        // conversations du menu, la plus récente d'abord
    let kept = [];         // croquis gardés, le plus récent d'abord
    let chat = newChat();  // conversation affichée
    let page = "canvas";   // "canvas", "sketches" ou "library"
    let group = null;      // propositions d'un même message : croquis, "loading" ou "failed"
    let current = null;    // croquis affiché seul
    let study = null;      // construction affichée : { source, joints, ratio, image, step, heads, faded } (voir js/anatomy.js)
    let attached = null;   // image jointe (data:)
    // Guide du prochain dessin : { kind: "pose", study } ou { kind: "outline", image, ratio, detailed, shown }. photo : l'image d'où il vient.
    let follow = null;
    let work = null;       // { chat, label } pendant qu'Aya réfléchit ou dessine
    let renaming = null;   // conversation dont on modifie le nom
    let notice = "";

    function newChat() {
        return { id: newId(), title: "", pinned: false, messages: [], loaded: true, saved: false };
    }

    const isSketch = item => typeof item === "object";
    const imageOf = sketch => sketch.data || sketch.url;
    const nameOf = sketch => sketch.prompt || "Sketch";
    const readSketch = sketch => sketch.data || store.read(sketch);
    /** Dernier message de l'artiste : Aya répond dans sa langue, même quand il clique sur un bouton. */
    const lastWords = () => chat.messages.findLast(message => message.sender === "user" && message.text)?.text || "";

    const library = window.Aya.createLibrary({
        save, note,
        read: readSketch, // une référence se lit comme un croquis
        changed: () => render(),
        useStyle: () => { styles.value = "mine"; },
        canAdd: () => user ? "" : "Log in first, so I can keep your references. The button is at the top right."
    });

    // ── Plan de travail ────────────────────────────────────────────────────────
    /** Un croquis cliquable, avec ses icônes en bas à droite. */
    function sketchCard(sketch, label, onPick, icons) {
        const card = element("div", "studio-paper");
        const pick = button("studio-pick", "", onPick);
        pick.setAttribute("aria-label", label);
        pick.append(picture(imageOf(sketch), ""));
        const tools = element("div", "studio-card-tools");
        tools.append(...icons);
        card.append(pick, tools);
        return card;
    }

    const deleteIcon = sketch => iconButton("trash", "Delete", () => removeSketch(sketch));
    const keepIcon = sketch => iconButton("keep", sketch.kept ? "Kept in Sketches" : "Keep in Sketches", () => toggleKept(sketch), sketch.kept);

    function renderProposals() {
        canvas.replaceChildren(...group.map((item, i) => isSketch(item)
            ? sketchCard(item, `Choose sketch ${i + 1}`, () => { select(item, group); suggest(item); }, [deleteIcon(item), keepIcon(item)])
            : element("div", `studio-paper studio-paper--${item}`, item === "loading" ? "Drawing..." : "This one didn't work out.")));
    }

    function renderGallery() {
        if (kept.length === 0) {
            const empty = element("div", "studio-empty");
            empty.append(element("p", "", "No sketches here yet. Point at a sketch and press the heart to keep it."));
            return canvas.replaceChildren(empty);
        }
        canvas.replaceChildren(...kept.map(sketch => sketchCard(sketch, `Open sketch: ${nameOf(sketch)}`, () => select(sketch), [deleteIcon(sketch)])));
    }

    function renderEmpty() {
        const empty = element("div", "studio-empty");
        empty.append(element("p", "", user ? "Ask me for a pose, hands, heads or a whole place. I'll draw it here." : "We can chat right away. Log in when you want me to draw: your sketches are saved in your account."));
        const ideas = element("div", "studio-ideas");
        if (user) ideas.append(...IDEAS.map(idea => button("studio-button", idea, () => { text.value = idea; text.focus(); })));
        else ideas.append(button("studio-button", "Log in", () => $("account-chip").click()));
        empty.append(ideas);
        canvas.replaceChildren(empty);
    }

    function renderCanvas() {
        const view = page !== "canvas" ? page : study ? "study" : follow?.shown ? "outline" : current ? "single" : group ? "choice" : "empty";
        canvas.className = `studio-canvas studio-canvas--${view}`;
        if (view === "sketches") renderGallery();
        if (view === "library") library.render(canvas, () => libraryFile.click());
        if (view === "choice") renderProposals();
        if (view === "empty") renderEmpty();
        if (view === "study") {
            const paper = element("div", "studio-paper");
            paper.append(anatomy.view(study));
            canvas.replaceChildren(paper);
        }
        if (view === "outline") {
            const paper = element("div", "studio-paper");
            paper.append(picture(follow.image, "Outline that Aya will follow"));
            canvas.replaceChildren(paper);
        }
        if (view === "single") {
            const paper = element("div", "studio-paper");
            paper.append(picture(imageOf(current), nameOf(current)));
            canvas.replaceChildren(paper);
        }

        caption.textContent = view === "sketches" ? `Sketches (${kept.length})`
            : view === "library" ? `My style (${library.size})`
            : view === "outline" ? "I'll follow these lines. Tell me who or what to draw."
            : view === "study" ? (study === follow?.study ? anatomy.FOLLOW : study.heads ? anatomy.HEADS : anatomy.STEPS[study.step])
            : view === "single" ? nameOf(current)
            : view === "choice" ? (group.includes("loading") ? "Drawing..." : "Pick one, or tell me what to change.") : "";
        actions.replaceChildren();
        if (page !== "canvas") actions.append(button("studio-button", "Back to drawing", () => showPage("canvas")));
        if (view === "single") {
            if (group?.length > 1) actions.append(button("studio-button", `See all ${group.length}`, () => { current = null; render(); }));
            const keep = button("studio-button", current.kept ? "Kept" : "Keep", () => toggleKept(current));
            keep.setAttribute("aria-pressed", Boolean(current.kept));
            if (!current.ideas || current.ideas.closed) actions.append(button("studio-button", "Ideas", () => suggest(current, true)));
            actions.append(button("studio-button", "How it's built", () => openStudy(current)), keep, button("studio-button", "Download", download), button("studio-button", "Delete", () => removeSketch(current)));
        }
        if (view === "study") renderStudyActions();
        if (view === "outline") {
            const more = button("studio-button", "More detail", () => followOutline(!follow.detailed));
            more.setAttribute("aria-pressed", follow.detailed);
            actions.append(more, button("studio-button", "Close", () => { follow.shown = false; render(); }));
        }
        renderVersions(view === "single" ? family(current) : []);
    }

    // ── Versions d'un croquis ──────────────────────────────────────────────────
    /** Le croquis de départ et toutes ses retouches, dans l'ordre. */
    function family(sketch) {
        const all = [...new Set([...chat.messages.flatMap(message => message.sketches || []).filter(isSketch), ...kept, sketch])];
        const rootOf = item => {
            const parent = item.parentId && all.find(other => other.id === item.parentId);
            return parent ? rootOf(parent) : item.parentId || item.id; // un croquis supprimé réunit encore ses retouches
        };
        const root = rootOf(sketch);
        return all.filter(item => rootOf(item) === root);
    }

    function renderVersions(list) {
        versions.hidden = list.length < 2;
        versions.replaceChildren(...(versions.hidden ? [] : list.map((sketch, i) => {
            const thumb = button("studio-version", "", () => select(sketch, group));
            thumb.setAttribute("aria-label", `Version ${i + 1}: ${nameOf(sketch)}`);
            if (sketch === current) thumb.setAttribute("aria-current", "true");
            thumb.append(picture(imageOf(sketch), ""), element("b", "", String(i + 1)));
            return thumb;
        })));
        versions.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    // ── Construction du corps ──────────────────────────────────────────────────
    function renderStudyActions() {
        const toggle = (label, on, change) => {
            const node = button("studio-button", label, () => { Object.assign(study, change); renderCanvas(); });
            node.setAttribute("aria-pressed", on);
            return node;
        };
        const close = button("studio-button", "Close", () => { study = null; render(); });
        if (study === follow?.study) { // aperçu de la pose à suivre
            actions.append(toggle("Skeleton", study.step === "skeleton", { step: "skeleton" }), toggle("Blocks", study.step === "blocks", { step: "blocks" }));
            if (study.image) actions.append(toggle("Photo", study.faded, { faded: !study.faded }));
            return actions.append(close);
        }
        actions.append(
            ...[["gesture", "Gesture"], ["skeleton", "Skeleton"], ["blocks", "Blocks"]].map(([step, label]) => toggle(label, study.step === step, { step })),
            toggle("Heads", study.heads, { heads: !study.heads })
        );
        if (study.image) actions.append(toggle("Sketch", study.faded, { faded: !study.faded }));
        actions.append(button("studio-button", "Use this pose", () => { attached = null; followPose(study); }));
        if (user) actions.append(button("studio-button", "Mannequin", drawMannequin));
        actions.append(button("studio-button", "Download", download), close);
    }

    // ── Suivre une pose ou un contour ──────────────────────────────────────────
    function followPose(shown) {
        study = { ...shown, step: "skeleton", heads: false };
        follow = { kind: "pose", study, photo: attached };
        page = "canvas";
        render();
        if (matchMedia("(hover: hover)").matches) text.focus();
    }

    /** Cherche la pose de l'image jointe : dans le navigateur pour une photo, sinon en demandant à Aya. */
    async function findFollowedPose() {
        const image = attached;
        await working("Aya is looking for the pose...", async target => {
            const found = await findPose(image).catch(error => { console.error("MediaPipe :", error); return null; })
                || await studyBody({ image: await images.toJpeg(image, 768) });
            const { ratio } = await images.sizeOf(image);
            if (chat === target && attached === image) followPose({ joints: found.joints, hidden: found.hidden, ratio, image, faded: true });
        });
    }

    async function followOutline(detailed = false) {
        const photo = attached || follow.photo;
        await working("Aya is tracing the outline...", async target => {
            const outline = await images.outline(photo, detailed);
            if (chat !== target || (attached && attached !== photo)) return;
            study = null;
            page = "canvas";
            follow = { kind: "outline", ...outline, detailed, photo, shown: true };
        });
    }

    function stopFollowing() {
        if (study === follow?.study) study = null;
        follow = null;
    }

    /** Revient au dessin. Un guide choisi reste prêt pour le prochain message. */
    function closePreview() {
        study = null;
        if (follow) follow.shown = false;
    }

    /** Montre à nouveau le guide choisi. */
    function showFollow() {
        page = "canvas";
        if (follow.kind === "pose") study = follow.study;
        else { study = null; follow.shown = true; }
        render();
    }

    /** Image que FLUX suivra, et celle qui montre à l'artiste ce qui a été suivi. */
    async function guideOf({ kind, study: posed, image, ratio }) {
        if (kind === "outline") return { image, ratio, preview: image };
        const guide = await anatomy.toGuide(posed);
        const preview = posed.image ? await anatomy.toJpeg({ ...posed, step: "skeleton", heads: false, faded: true }, 768) : guide;
        return { image: guide, ratio: Math.min(2.5, Math.max(0.4, posed.ratio)), preview }; // limites de lib/art.js
    }

    /** Trouve la construction d'un croquis ou d'une image. Sans image, montre un corps debout. Aucune image n'est décomptée. */
    async function buildStudy(source) {
        if (!source) return { study: { ...structuredClone(anatomy.MODEL), step: "blocks", heads: true, faded: false }, tips: [] };
        const image = await readSketch(source);
        if (!source.anatomy) { // gardé avec le croquis, points déplacés compris
            const { joints, tips } = await studyBody({ image: await images.toJpeg(image, 768), text: lastWords() });
            const { ratio } = await images.sizeOf(image);
            source.anatomy = { joints, tips, ratio };
        }
        const { joints, tips, ratio } = source.anatomy;
        return { study: { source, joints, ratio, image, step: "blocks", heads: false, faded: true }, tips };
    }

    /** Conseils d'Aya sur la construction, un par ligne. */
    const tipLines = tips => tips.map((tip, i) => `${i + 1}. ${tip}`).join("\n");

    async function openStudy(sketch) {
        if (work) return note("One second, I'm still busy. Try again when I'm done.");
        const known = Boolean(sketch.anatomy);
        await working("Aya is looking for the joints...", async target => {
            const built = await buildStudy(sketch);
            if (chat !== target || current !== sketch) return;
            study = built.study;
            if (!known && built.tips.length) note(tipLines(built.tips));
        });
    }

    /** Redessine la construction affichée en mannequin propre : 1 image. */
    function drawMannequin() {
        const shown = study;
        ask({ text: "Mannequin", ready: async () => ({
            plan: { action: "convert", reply: "", prompts: ["A mannequin."], style: "mannequin", subject: "figure", format: "portrait", faces: false },
            from: { sketch: shown.source, study: shown }
        }) });
    }

    /** Volumes seuls, d'où FLUX tire un mannequin. null si l'image ne montre aucun corps. */
    async function blocksOf({ sketch, image, study: shown }) {
        try {
            const { joints, ratio } = shown || (await buildStudy(image ? { data: image } : sketch)).study;
            return await anatomy.toJpeg({ joints, ratio, step: "blocks", heads: false, faded: false });
        } catch (error) {
            console.error("Mannequin dessiné sans construction :", error);
            return null;
        }
    }

    // ── Changements proposés ───────────────────────────────────────────────────
    /** Demande à Aya 2 ou 3 changements pour ce croquis. asked : l'artiste a cliqué, on lui explique donc une panne. */
    async function suggest(sketch, asked = false) {
        if (sketch.ideas) { // déjà proposés : on les remontre seulement si l'artiste le demande
            if (asked) { sketch.ideas.closed = false; render(); }
            return;
        }
        if (!user) return;
        const target = chat;
        const ideas = sketch.ideas = { changes: [] };
        renderFeed();
        try {
            const image = await images.toJpeg(await readSketch(sketch), 768);
            Object.assign(ideas, await suggestChanges({ image, text: lastWords(), prompt: sketch.prompt }));
        } catch (error) {
            console.error("Propositions impossibles :", error);
            sketch.ideas = null;
            if (asked && chat === target) note(error.friendly ? error.message : "I couldn't look at this sketch. Please try again.", target);
        }
        if (chat === target) render();
    }

    /** Bulle avec les changements proposés pour le croquis affiché. */
    function ideasBubble(sketch) {
        const { reply, changes } = sketch.ideas;
        if (!reply) return element("div", "studio-message studio-message--aya studio-message--busy", "Aya is looking at it...");
        const bubble = element("div", "studio-message studio-message--aya");
        bubble.append(element("p", "", reply));
        const row = element("div", "studio-changes");
        row.append(...changes.map(change => button("studio-change", change.label, () => ask({ text: change.label, ready: async () => ({
            plan: { action: "edit", reply: change.reply, prompts: [change.prompt], face: change.face, subject: "figure", format: "portrait", faces: false },
            from: { sketch }
        }) }))));
        row.append(button("studio-change studio-change--no", "It's good", () => { sketch.ideas.closed = true; render(); }));
        bubble.append(row);
        return bubble;
    }

    function showPage(name) {
        page = name;
        showMenu(false);
        render();
    }

    /** Affiche un croquis seul. siblings : les propositions dont il fait partie. */
    function select(sketch, siblings = null) {
        current = sketch;
        group = siblings;
        closePreview();
        showPage("canvas");
        if (matchMedia("(hover: hover)").matches) text.focus(); // sur téléphone, le clavier cacherait le croquis
    }

    /** Remet sur le plan de travail le dernier dessin de la conversation. */
    function showLastDrawing() {
        const last = chat.messages.findLast(message => message.sketches?.some(isSketch));
        group = last?.sketches || null;
        closePreview();
        current = group?.length === 1 ? group[0] : null;
    }

    // ── Conversation ───────────────────────────────────────────────────────────
    function messageBubble(message) {
        const bubble = element("div", `studio-message studio-message--${message.sender}`);
        if (message.image) bubble.append(picture(message.image, "Attached picture"));
        if (message.text) {
            const p = element("p");
            p.innerHTML = window.Aya.formatMessage(message.text); // neutralise le HTML
            bubble.append(p);
        }
        const drawn = message.sketches?.filter(isSketch) || [];
        if (drawn.length) {
            const row = element("div", "studio-thumbs");
            row.append(...drawn.map(sketch => {
                const thumb = button("studio-thumb", "", () => select(sketch, message.sketches));
                thumb.setAttribute("aria-label", `Open sketch: ${nameOf(sketch)}`);
                if (sketch === current) thumb.setAttribute("aria-current", "true");
                thumb.append(picture(imageOf(sketch), ""));
                return thumb;
            }));
            bubble.append(row);
            const guides = library.find(drawn[0].refIds || []);
            if (guides.length) {
                const guided = element("div", "studio-guided", "Guided by");
                guided.append(...guides.map(ref => picture(imageOf(ref), ref.tags.join(", "))));
                bubble.append(guided);
            }
            if (message.follow) {
                const reuse = element("div", "studio-guided", `Following ${message.follow.kind === "pose" ? "your pose" : "your outline"}`);
                reuse.append(button("studio-reuse", "Use again", () => { attached = message.follow.photo || null; follow = message.follow; showFollow(); }));
                bubble.append(reuse);
            }
        }
        return bubble;
    }

    function renderFeed() {
        const shown = !chat.loaded ? [{ sender: "aya", text: chat.failed ? "I couldn't open this conversation. Select it again in the menu to retry." : "Loading..." }]
            : chat.messages.length ? chat.messages : [{ sender: "aya", text: WELCOME }];
        const visible = shown.filter(m => m.text || m.image || m.sketches?.some(isSketch));
        const bubbles = visible.map(messageBubble);
        if (page === "canvas" && !study && !work && current?.ideas && !current.ideas.closed) {
            // Avant les notes les plus récentes : l'explication d'une panne reste en bas, bien visible.
            bubbles.splice(visible.findLastIndex(message => !message.note) + 1, 0, ideasBubble(current));
        }
        feed.replaceChildren(...bubbles);
        if (work?.chat === chat) feed.append(element("div", "studio-message studio-message--aya studio-message--busy", work.label));
        feed.scrollTop = feed.scrollHeight;
    }

    function renderForm() {
        sendButton.disabled = Boolean(work) || !chat.loaded;
        hint.textContent = work && work.chat !== chat ? "I'm busy in another conversation." : "";
        guideBanner.hidden = styles.value !== "mine";
        library.renderGuides(guideBanner);
        attachment.hidden = !attached && !follow;
        attachment.querySelector("img")?.remove();
        if (attached) attachment.prepend(picture(attached, "Attached picture"));
        renderFollow();
    }

    /** Ce que devient l'image jointe : montrée à Aya, ou suivie pour sa pose ou son contour. */
    function renderFollow() {
        const choice = (label, on, choose) => {
            const node = button("studio-follow-choice", label, choose);
            node.setAttribute("aria-pressed", on);
            node.disabled = Boolean(work);
            return node;
        };
        followBar.replaceChildren();
        if (attached) followBar.append(
            choice("Show Aya", !follow, () => { stopFollowing(); render(); }),
            choice("Follow pose", follow?.kind === "pose", () => follow?.kind === "pose" ? showFollow() : findFollowedPose()),
            choice("Follow outline", follow?.kind === "outline", () => follow?.kind === "outline" ? showFollow() : followOutline())
        );
        else if (follow) followBar.append(choice("Following this pose", true, showFollow));
    }

    /** Message d'Aya sur le fonctionnement du studio : ni enregistré, ni relu par elle. */
    function note(message, target = chat) {
        target.messages.push({ sender: "aya", text: message, note: true });
        render();
    }

    function render() { renderCanvas(); renderForm(); renderFeed(); renderMenu(); }

    // ── Enregistrement ─────────────────────────────────────────────────────────
    // Un enregistrement après l'autre, pour garder l'ordre et ne jamais supprimer avant d'avoir créé.
    let queue = Promise.resolve();
    function save(task, problem) {
        const owner = store;
        if (!owner) return;
        queue = queue.then(() => owner === store && task(owner)).catch(error => {
            console.error("Enregistrement du studio impossible :", error);
            if (owner === store) note(problem);
        });
    }

    /** Montre qu'Aya est occupée pendant une tâche, et explique une panne. */
    async function working(label, task) {
        const target = chat;
        const job = work = { chat: target, label };
        render();
        try {
            await task(target);
        } catch (error) {
            console.error("Mode artiste :", error);
            if (work === job) note(error.friendly ? error.message : "That didn't work. Please try again.", target);
        } finally {
            if (work === job) { work = null; render(); }
        }
    }

    // ── Demander à Aya ─────────────────────────────────────────────────────────
    function historyOf(target) {
        const turns = target.messages.filter(message => !message.note).slice(-MAX_HISTORY).map(message => {
            const prompts = (message.sketches || []).filter(isSketch).map(sketch => sketch.prompt);
            const text = message.text || (message.image ? "(picture attached)" : "");
            return {
                role: message.sender === "aya" ? "assistant" : "user",
                text: prompts.length ? `${text}\n[Sketches drawn: ${prompts.join(" | ")}]` : text
            };
        });
        // Pour comprendre "oui, la première" : ce qu'Aya vient de proposer, juste avant la réponse de l'artiste.
        const ideas = current?.ideas;
        if (ideas?.reply) turns.splice(-1, 0, { role: "assistant", text: `${ideas.reply}\n[Changes you suggested for the sketch on the canvas: ${ideas.changes.map(change => change.label).join(" | ")}]` });
        return turns;
    }

    /** Dessine une image et la prépare pour la galerie. */
    async function drawOne(request, { source, face, colors, parentId, style, refIds = [] }) {
        const { image, remaining } = await sendArt(request);
        let data = await images.toJpeg(image, undefined, !colors);
        if (face) {
            try { data = await images.restoreFace(source, data, face); } catch (error) { console.error("Visage non recollé :", error); }
        }
        return { remaining, sketch: { id: newId(), tool: TOOL_OF[request.kind], style, prompt: request.prompt, kept: false, parentId, refIds, data } };
    }

    /** Dessine ce qu'Aya a décidé. Chaque croquis s'affiche dès qu'il est prêt. */
    async function drawPlan(plan, target, answer, from, seenRefs) {
        const { action: kind, prompts, subject, format, faces } = plan;
        const style = plan.style || from.sketch?.style || "clean";
        const base = { kind, style, subject, format, faces };
        if (from.guide) Object.assign(base, { control: from.guide.kind, image: from.guide.image, ratio: from.guide.ratio });
        const options = { style: kind === "edit" ? from.sketch?.style : style, parentId: from.sketch?.id || null };
        if (kind !== "new") {
            // Un mannequin part des volumes : devant le croquis, FLUX garderait les vêtements et les cheveux.
            const blocks = kind === "convert" && style === "mannequin" ? await blocksOf(from) : null;
            options.source = blocks || from.image || await readSketch(from.sketch);
            Object.assign(base, await images.toReference(options.source));
            if (blocks) base.blocks = true;
            // Une retouche garde les couleurs de son départ.
            options.colors = kind === "edit" && (Boolean(from.image) || await images.isColored(options.source));
            if (plan.face && style !== "mannequin") {
                base.face = await images.cropFace(options.source, plan.face, kind === "convert");
                if (kind === "edit") options.face = plan.face; // recollé après la retouche
            }
        }

        if (style === "mine" && kind !== "edit") { // une retouche garde déjà le trait du croquis
            const { refIds, ...guide } = await library.guide(library.chosen(seenRefs, plan.refs));
            options.refIds = refIds;
            options.colors = guide.colors;
            Object.assign(base, guide);
            if (base.image && !from.guide) base.image = await images.soften(base.image); // sinon le trait de la photo l'emporte sur la planche
        }

        const batch = answer.sketches = prompts.map(() => "loading");
        target.messages.push(answer);
        if (chat === target) { page = "canvas"; group = batch; current = null; closePreview(); }
        work.label = "Aya is drawing...";
        render();

        const owner = user;
        let remaining = Infinity;
        let failure = null;
        await Promise.all(prompts.map(async (prompt, i) => {
            try {
                const drawn = await drawOne({ ...base, prompt }, options);
                if (owner !== user) return; // la personne a changé de compte entre-temps
                batch[i] = { ...drawn.sketch, chatId: target.id };
                remaining = Math.min(remaining, drawn.remaining);
                const sketch = batch[i];
                save(s => s.saveSketch(sketch, target), "I couldn't save a sketch. Download it before you leave.");
            } catch (error) {
                batch[i] = "failed";
                failure = error;
            }
            renderCanvas();
        }));
        if (owner !== user) return;
        if (!batch.some(isSketch)) {
            target.messages.splice(target.messages.indexOf(answer), 1);
            if (group === batch) showLastDrawing();
            throw failure;
        }
        if (group === batch && batch.length === 1) { current = batch[0]; suggest(current); }
        if (failure) note(`${batch.filter(isSketch).length} of ${batch.length} worked out. ${failure.message}`, target);
        if (remaining <= 6) note(`You have ${remaining} image(s) left today.`, target);
    }

    function submit() {
        const prompt = text.value.trim();
        if (work || !chat.loaded || (!prompt && !attached)) return;
        if (follow && !prompt) return note(follow.kind === "pose" ? "Tell me who to draw in this pose." : "Tell me who or what to draw on this outline.");
        const image = attached;
        const guide = follow;
        text.value = "";
        attached = null;
        stopFollowing();
        ask({ text: prompt, image, guide });
    }

    /** Montre la construction demandée dans la conversation. */
    async function drawStudy(target, answer, source) {
        work.label = "Aya is looking for the joints...";
        render();
        const built = await buildStudy(source);
        if (built.tips.length) answer.text += `\n${tipLines(built.tips)}`;
        target.messages.push(answer);
        if (chat === target) { study = built.study; page = "canvas"; }
    }

    /**
     * Envoie une demande de l'artiste et fait ce qu'Aya décide.
     * @param {{text: string, image?: string, guide?: object, ready?: () => Promise<{plan: object, from: object}>}} request
     *   guide : pose ou contour à suivre (voir follow).
     *   ready : décision déjà prise (changement proposé, mannequin) ; on dessine alors sans redemander à Aya.
     */
    async function ask({ text: prompt, image = null, guide = null, ready }) {
        if (work) return;

        const target = chat;
        const job = work = { chat: target, label: "Aya is thinking..." };
        const question = { sender: "user", text: prompt, image };
        target.messages.push(question);
        render();

        try {
            const followed = guide && { kind: guide.kind, ...await guideOf(guide) };
            if (followed) { question.image = followed.preview; render(); } // l'historique garde ce qui a été suivi
            // Pendant une étude, Aya voit ce qui est étudié.
            const board = followed ? [] : (study ? [study.source].filter(Boolean) : current ? [current] : group || []).filter(isSketch).slice(0, 3);
            const seenRefs = library.all; // la bibliothèque peut changer pendant la réponse
            const { plan, from } = ready ? await ready() : { plan: await sendStudio({
                messages: historyOf(target),
                attached: image || followed?.image,
                control: followed?.kind,
                canvas: await Promise.all(board.map(async sketch => images.toJpeg(await readSketch(sketch), 768))),
                library: seenRefs.map(({ tags, notes }) => ({ tags, notes })),
                style: styles.value,
                format: form.elements["studio-format"].value
            }) };
            if (work !== job) return; // compte changé pendant la réponse

            target.title ||= plan.title || prompt.slice(0, 40) || "My drawing";
            const answer = { sender: "aya", text: plan.reply };
            if (plan.action === "talk") {
                target.messages.push(answer);
                if (chat === target && current?.ideas) current.ideas.closed = true; // l'artiste a répondu en parlant
            }
            else {
                const subject = from || { image, guide: followed, sketch: image || followed ? null : board[plan.pick - 1] };
                if (guide) answer.follow = guide;
                if (plan.action === "build") await drawStudy(target, answer, image ? { data: image } : subject.sketch);
                else {
                    if (plan.action !== "edit" && !ready) styles.value = plan.style;
                    await drawPlan(plan, target, answer, subject, seenRefs);
                }
                if (work !== job) return;
            }

            // La conversation apparaît dans le menu à son premier échange réussi.
            chats = [target, ...chats.filter(other => other !== target)];
            save(async s => { await s.addMessage(target, question); await s.addMessage(target, answer); },
                "I couldn't save our last messages. They'll be gone if you reload the page.");
        } catch (error) {
            console.error("Mode artiste :", error);
            if (work !== job) return;
            // Rien à retaper après une panne.
            target.messages.splice(target.messages.indexOf(question), 1);
            if (chat === target && !text.value && !ready) text.value = prompt;
            if (chat === target && !attached && !follow) { attached = image; follow = guide; }
            note(error.friendly ? error.message : "That didn't work. Please try again.", target);
        } finally {
            if (work === job) { work = null; render(); }
        }
    }

    // ── Garder, supprimer, télécharger un croquis ──────────────────────────────
    function toggleKept(sketch) {
        // Sans conversation où le retrouver, ne plus le garder revient à le supprimer.
        if (sketch.kept && !sketch.chatId) return removeSketch(sketch);
        sketch.kept = !sketch.kept;
        kept = kept.filter(other => other !== sketch);
        if (sketch.kept) kept.unshift(sketch);
        render();
        save(s => s.keepSketch(sketch), "I couldn't update your sketches. Reload the page and try again.");
    }

    function removeSketch(sketch) {
        if (sketch.kept && !confirm("Delete this sketch for good?")) return;
        kept = kept.filter(other => other !== sketch);
        for (const { sketches } of [chat, ...chats].flatMap(each => each.messages)) {
            const index = sketches ? sketches.indexOf(sketch) : -1;
            if (index >= 0) sketches.splice(index, 1);
        }
        if (current === sketch) current = null;
        if (study?.source === sketch) study = null;
        if (!group?.length) group = null;
        render();
        save(s => s.removeSketch(sketch), "I couldn't delete that sketch. It will be back when you reload the page.");
    }

    async function download() {
        const sketch = study ? null : current;
        try {
            const link = element("a");
            link.href = sketch ? await readSketch(sketch) : await anatomy.toJpeg(study, 1600);
            link.download = sketch ? `aya-sketch-${sketch.id.slice(0, 8)}.jpg` : `aya-construction-${study.step}.jpg`;
            link.click();
        } catch (error) {
            console.error("Téléchargement impossible :", error);
            note("I couldn't download this sketch. Please try again.");
        }
    }

    // ── Menu : conversations et croquis ────────────────────────────────────────
    function showMenu(open) {
        const wasOpen = !menu.hidden;
        menu.hidden = !open;
        $("studio-menu-open").setAttribute("aria-expanded", open);
        renaming = null;
        if (open) { renderMenu(); $("studio-menu-close").focus(); }
        else if (wasOpen) $("studio-menu-open").focus();
    }

    function renameField(target) {
        const input = element("input", "studio-rename");
        input.value = target.title;
        input.maxLength = 60;
        input.setAttribute("aria-label", "Conversation name");
        const finish = accept => {
            if (renaming !== target) return;
            renaming = null;
            const title = input.value.trim();
            if (accept && title && title !== target.title) {
                target.title = title;
                save(s => s.updateChat(target, { title }), "I couldn't rename that conversation. Please try again.");
            }
            renderMenu();
        };
        input.addEventListener("keydown", event => {
            if (event.key === "Enter") finish(true);
            if (event.key === "Escape") { event.stopPropagation(); finish(false); }
        });
        input.addEventListener("blur", () => finish(true));
        return input;
    }

    function chatRow(target) {
        const row = element("li", target.pinned ? "studio-chat studio-chat--pinned" : "studio-chat");
        if (target === renaming) { row.append(renameField(target)); return row; }
        const open = button("studio-chat-open", target.title, () => openChat(target));
        if (target === chat && page === "canvas") open.setAttribute("aria-current", "true");
        const remove = iconButton("trash", "Delete", () => removeChat(target));
        remove.disabled = work?.chat === target;
        row.append(
            open,
            iconButton("pin", target.pinned ? "Unpin" : "Pin", () => togglePin(target), target.pinned),
            iconButton("rename", "Rename", () => { renaming = target; renderMenu(); chatList.querySelector("input").select(); }),
            remove
        );
        return row;
    }

    function renderMenu() {
        $("studio-sketches").textContent = `Sketches (${kept.length})`;
        $("studio-library").textContent = `My style (${library.size})`;
        const message = notice || (user ? "" : "Log in to keep your conversations and sketches.");
        $("studio-notice").textContent = message || (chats.length ? "" : "Your conversations will appear here.");
        if (renaming && chatList.querySelector("input")) return; // ne pas effacer un nom en cours de saisie
        chatList.replaceChildren(...[...chats].sort((a, b) => b.pinned - a.pinned).map(chatRow));
    }

    function startChat() {
        chat = newChat();
        group = current = null;
        closePreview();
        showPage("canvas");
        text.focus();
    }

    async function openChat(target) {
        chat = target;
        chat.failed = false;
        showLastDrawing();
        showPage("canvas");
        if (chat.loaded) return;
        try {
            await (target.loading ??= store.loadMessages(target).finally(() => { target.loading = null; }));
        } catch (error) {
            console.error("Conversation illisible :", error);
            target.failed = true;
        }
        if (chat !== target) return;
        if (!group && !current) showLastDrawing();
        render();
    }

    function togglePin(target) {
        target.pinned = !target.pinned;
        renderMenu();
        save(s => s.updateChat(target, { pinned: target.pinned }), "I couldn't pin that conversation. Please try again.");
    }

    function removeChat(target) {
        if (!confirm(`Delete "${target.title}"? The sketches you kept stay in Sketches.`)) return;
        chats = chats.filter(other => other !== target);
        kept.filter(sketch => sketch.chatId === target.id).forEach(sketch => { sketch.chatId = null; });
        if (chat === target) { chat = newChat(); group = current = null; closePreview(); }
        render();
        save(s => s.removeChat(target), "I couldn't delete that conversation. It will be back when you reload the page.");
    }

    // ── Ouvrir, fermer, compte ─────────────────────────────────────────────────
    function open() {
        document.body.classList.add("app--studio");
        studio.hidden = false;
        render();
        text.focus();
    }

    function close() {
        showMenu(false);
        document.body.classList.remove("app--studio");
        studio.hidden = true;
        $("studio-open").focus();
    }

    let moving = false;
    async function move(label, swap) {
        if (moving) return;
        moving = true;
        try { await glitch(label, swap); } finally { moving = false; }
    }

    async function changeUser(next) {
        // Rien d'un compte ne doit rester affiché pour la personne suivante.
        if (user) { text.value = ""; attached = follow = null; }
        user = next;
        const owner = store = next ? createStudioStore(window.Aya.supabase, next.id) : null;
        chats = []; kept = []; chat = newChat(); group = current = study = work = null; page = "canvas"; renaming = null; notice = "";
        library.reset();
        if (styles.value === "mine") styles.value = "rough";
        render();
        if (!owner) return;
        try {
            const [loadedChats, loadedKept, loadedRefs] = await Promise.all([owner.loadChats(), owner.loadKept(), owner.loadReferences()]);
            if (owner !== store) return;
            // La personne a pu déjà commencer à dessiner pendant le chargement.
            chats = [...chats, ...loadedChats.filter(loaded => !chats.some(other => other.id === loaded.id))];
            kept = [...kept, ...loadedKept.filter(sketch => !kept.includes(sketch))];
            library.load(loadedRefs);
            if (library.size) styles.value = "mine"; // une bibliothèque remplie est faite pour servir
        } catch (error) {
            console.error("Studio illisible :", error);
            if (owner !== store) return;
            if (["PGRST205", "PGRST204", "42P01", "42703"].includes(error.code)) { // table ou colonne absente
                store = null;
                notice = "Nothing is saved yet: run supabase/studio-history.sql in Supabase, then reload the page.";
                note(notice);
            } else notice = "I couldn't load your conversations. Reload the page to retry.";
        }
        render();
    }

    $("studio-open").addEventListener("click", () => move("ARTIST MODE", open));
    $("studio-exit").addEventListener("click", () => move("CHAT MODE", close));
    $("studio-menu-open").addEventListener("click", () => showMenu(menu.hidden));
    $("studio-menu-close").addEventListener("click", () => showMenu(false));
    $("studio-new").addEventListener("click", startChat);
    $("studio-sketches").addEventListener("click", () => showPage("sketches"));
    $("studio-library").addEventListener("click", () => showPage("library"));
    libraryFile.addEventListener("change", () => {
        const files = [...libraryFile.files];
        libraryFile.value = "";
        library.add(files);
    });
    form.addEventListener("change", event => {
        if (event.target.name !== "studio-style") return;
        if (styles.value === "mine" && library.size === 0) { // rien à suivre : on invite d'abord à la remplir
            styles.value = "rough";
            showPage("library");
        } else renderForm();
    });
    studio.addEventListener("keydown", event => { if (event.key === "Escape" && !menu.hidden) showMenu(false); });
    $("studio-attach").addEventListener("click", () => file.click());
    $("studio-detach").addEventListener("click", () => { attached = null; stopFollowing(); render(); });
    file.addEventListener("change", async () => {
        const [chosen] = file.files;
        file.value = "";
        if (!chosen) return;
        try {
            const image = await images.fileToJpeg(chosen);
            stopFollowing();
            attached = image;
        } catch (error) {
            console.error("Image illisible :", error);
            note("I can't open this image. Try a JPG or PNG.");
        }
        render();
        text.focus();
    });
    form.addEventListener("submit", event => { event.preventDefault(); submit(); });
    text.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); }
    });

    window.Aya.onUserChange(changeUser);
})();
