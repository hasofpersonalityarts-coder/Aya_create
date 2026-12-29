// Bibliothèque "My style" : les dessins dont Aya reprend le trait quand elle dessine.
// L'artiste choisit ses références ; sinon, Aya prend celles qui vont le mieux avec la demande.
(function () {
    const { element, button, iconButton, picture } = window.Aya.dom;
    const { images, describeReference } = window.Aya;
    const { newId } = window.Aya.store;

    const MAX_REFS = 40;   // comme dans lib/studio.js
    const MAX_GUIDES = 4;  // cases de la planche de style
    // Mêmes tags que dans lib/studio.js.
    const STYLE_TAGS = ["sketch", "line art", "manga", "webtoon", "chibi", "semi-realistic", "realistic"];
    const TYPE_TAGS = ["character", "pose", "hands", "heads", "scene", "object"];

    /**
     * @param {object} studio ce que le studio prête à la bibliothèque :
     *   save(tâche, message d'échec), read(référence), note(message), changed() à chaque modification,
     *   useStyle() quand une référence est choisie, canAdd() → "" ou la raison de ne pas pouvoir ajouter.
     */
    function createLibrary({ save, read, note, changed, useStyle, canAdd }) {
        let refs = [];        // Référence : { id, tags, notes, path?, url?, data?, reading? }, la plus récente d'abord
        let guides = [];      // références choisies par l'artiste ; vide : Aya choisit
        let editing = null;   // référence dont on modifie les tags
        let session = 0;      // change avec le compte : ce qui était en cours est alors abandonné

        const imageOf = ref => ref.data || ref.url;
        const nameOf = ref => ref.tags.join(", ") || "Reference";

        // ── Ajouter ────────────────────────────────────────────────────────────
        async function add(files) {
            const reason = canAdd();
            if (reason) return note(reason);
            const free = MAX_REFS - refs.length;
            if (files.length > free) note(`My style holds ${MAX_REFS} references. I'm adding the first ${Math.max(0, free)}.`);

            const owner = session;
            const added = [];
            let unreadable = 0;
            for (const file of files.slice(0, Math.max(0, free))) {
                try {
                    added.push({ id: newId(), tags: [], notes: "", data: await images.fileToJpeg(file), reading: true });
                } catch (error) {
                    console.error("Référence illisible :", file.name, error);
                    unreadable++;
                }
            }
            if (owner !== session) return;
            if (unreadable) note(`I couldn't open ${unreadable} image(s). Try JPG or PNG.`);
            if (added.length === 0) return;
            refs = [...added, ...refs];
            useStyle();
            changed();

            // L'une après l'autre : Gemini gratuit refuse vite trop de demandes à la fois.
            let undescribed = 0;
            for (const ref of added) {
                try {
                    const { tags, notes } = await describeReference(await images.toJpeg(ref.data, 768));
                    if (ref.tags.length === 0) ref.tags = tags; // l'artiste a pu en mettre entre-temps
                    ref.notes = notes;
                } catch (error) {
                    console.error("Référence non décrite :", error);
                    undescribed++;
                }
                if (owner !== session) return;
                ref.reading = false;
                changed();
                if (refs.includes(ref)) save(store => store.addReference(ref), "I couldn't save a reference. It will be gone if you reload the page.");
            }
            if (undescribed) note(`I couldn't describe ${undescribed} reference(s), but I can still draw from them. You can add the tags yourself.`);
        }

        function remove(ref) {
            if (!confirm("Remove this reference from My style?")) return;
            refs = refs.filter(other => other !== ref);
            guides = guides.filter(other => other !== ref);
            changed();
            save(store => store.removeReference(ref), "I couldn't delete that reference. It will be back when you reload the page.");
        }

        // ── Choisir ────────────────────────────────────────────────────────────
        function toggleGuide(ref) {
            if (guides.includes(ref)) guides = guides.filter(other => other !== ref);
            else {
                if (guides.length === MAX_GUIDES) return note(`I can follow ${MAX_GUIDES} references at once. Remove one first.`);
                guides = [...guides, ref];
                useStyle();
            }
            changed();
        }

        // ── Tags ───────────────────────────────────────────────────────────────
        function setTags(ref, tags) {
            ref.tags = tags.slice(0, 12);
            changed();
            if (!ref.reading) save(store => store.updateReference(ref), "I couldn't save those tags. Please try again.");
        }

        function tagEditor(ref) {
            const editor = element("div", "library-tags");
            const own = ref.tags.filter(tag => !STYLE_TAGS.includes(tag) && !TYPE_TAGS.includes(tag));
            for (const tag of [...STYLE_TAGS, ...TYPE_TAGS, ...own]) {
                const on = ref.tags.includes(tag);
                const chip = button("library-tag", tag, () => setTags(ref, on ? ref.tags.filter(other => other !== tag) : [...ref.tags, tag]));
                chip.setAttribute("aria-pressed", on);
                editor.append(chip);
            }
            const input = element("input", "library-new-tag");
            input.placeholder = "Your own tag";
            input.maxLength = 30;
            input.setAttribute("aria-label", "Add your own tag");
            input.addEventListener("keydown", event => {
                if (event.key !== "Enter") return;
                const tag = input.value.trim().toLowerCase();
                input.value = "";
                if (tag && !ref.tags.includes(tag)) setTags(ref, [...ref.tags, tag]);
            });
            editor.append(input, button("library-done", "Done", () => { editing = null; changed(); }));
            return editor;
        }

        // ── Affichage ──────────────────────────────────────────────────────────
        function card(ref) {
            const node = element("article", "library-card");
            const frame = element("div", "library-picture");
            frame.append(picture(imageOf(ref), nameOf(ref)));
            node.append(frame);
            if (ref === editing) { node.append(tagEditor(ref)); return node; }

            const tags = element("p", "library-names", ref.reading ? "Aya is looking at it..." : ref.tags.join(" · ") || "No tags yet");
            const used = guides.includes(ref);
            const use = button("library-use", used ? "In use" : "Use this reference", () => toggleGuide(ref));
            use.setAttribute("aria-pressed", used);
            const tools = element("div", "library-tools");
            tools.append(use, iconButton("rename", "Edit tags", () => { editing = ref; changed(); }), iconButton("trash", "Remove", () => remove(ref)));
            node.append(tags, tools);
            return node;
        }

        /** Remplit la page "My style". addButton ouvre le choix des fichiers. */
        function render(page, openFiles) {
            // Ne pas effacer un tag en cours de saisie.
            if (document.activeElement?.matches(".library-new-tag") && document.activeElement.value) return;
            const scroll = page.scrollTop;
            const intro = element("div", "library-intro");
            intro.append(
                element("p", "", refs.length ? "I draw in the style of these references. Choose up to 4, or let me pick." : "Add drawings in the style you want, yours if you can. I'll copy the way they're drawn, not what they show."),
                button("studio-button", "+ Add drawings", openFiles)
            );
            page.replaceChildren(intro, ...refs.map(card));
            page.scrollTop = scroll;
        }

        /** Références qui guident le prochain dessin, au-dessus des rendus. */
        function renderGuides(banner) {
            banner.replaceChildren(element("span", "", guides.length ? "Guided by" : `Guided by My style: I'll pick from ${refs.length} reference(s).`));
            banner.append(...guides.map(ref => {
                const chosen = button("library-guide", "", () => toggleGuide(ref));
                chosen.setAttribute("aria-label", `Stop using this reference: ${nameOf(ref)}`);
                chosen.title = "Stop using this reference";
                chosen.append(picture(imageOf(ref), ""), element("b", "", "×"));
                return chosen;
            }));
        }

        // ── Dessiner ───────────────────────────────────────────────────────────
        /** Prépare la planche de style à partir des références retenues. */
        async function guide(chosen) {
            const sources = [];
            for (const ref of chosen) {
                try { sources.push({ ref, image: await read(ref) }); } catch (error) { console.error("Référence introuvable :", error); }
            }
            if (sources.length === 0) throw Object.assign(new Error("I couldn't open your references. Reload the page and try again."), { friendly: true });
            return {
                refIds: sources.map(({ ref }) => ref.id),
                ...await images.styleBoard(sources.map(({ image }) => image)), // board et colors
                notes: sources.map(({ ref }) => ref.notes).filter(Boolean).slice(0, 2).join(" ") // au-delà, les descriptions se contredisent
            };
        }

        return {
            add, render, renderGuides, guide,
            get size() { return refs.length; },
            get all() { return refs; },
            /** Références choisies à la main, sinon celles d'Aya, sinon les plus récentes. all : la liste qu'Aya a vue. */
            chosen: (all, numbers) => {
                const picked = guides.length ? guides : numbers.map(n => all[n - 1]).filter(ref => refs.includes(ref));
                return picked.length ? picked : refs.slice(0, MAX_GUIDES);
            },
            find: ids => ids.map(id => refs.find(ref => ref.id === id)).filter(Boolean),
            load(loaded) { refs = [...refs, ...loaded.filter(ref => !refs.some(other => other.id === ref.id))]; },
            reset() { session++; refs = []; guides = []; editing = null; }
        };
    }

    window.Aya.createLibrary = createLibrary;
})();
