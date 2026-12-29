// Glisser une image depuis l'explorateur de fichiers, ou la coller avec Ctrl+V.
// Les fichiers sont confiés au bouton "+" de l'écran affiché : le reste de la page n'y voit aucune différence.
(function () {
    const { element } = window.Aya.dom;
    const $ = id => document.getElementById(id);

    const veil = element("div", "drop-veil");
    const label = element("p");
    veil.append(label);
    veil.hidden = true;
    document.body.append(veil);

    /** Champ de fichiers de l'écran affiché, et ce que l'image va y devenir. */
    function target() {
        if (document.querySelector("dialog[open]")) return null;
        if ($("studio").hidden) return { input: $("file-image"), text: "Drop it here to show Aya" };
        if (document.querySelector(".studio-canvas--library")) return { input: $("studio-library-file"), text: "Drop your drawings into My style" };
        return { input: $("studio-file"), text: "Drop a picture to show Aya" };
    }

    function give(files) {
        const chosen = target();
        if (!chosen || !files.length) return;
        const list = new DataTransfer();
        for (const file of chosen.input.multiple ? files : [...files].slice(0, 1)) list.items.add(file);
        chosen.input.files = list.files;
        chosen.input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    const hasFiles = event => event.dataTransfer?.types.includes("Files");
    const hide = () => { veil.hidden = true; };

    document.addEventListener("dragover", event => {
        if (!hasFiles(event)) return;
        event.preventDefault(); // sinon le navigateur ouvre l'image à la place de la page
        const chosen = target();
        event.dataTransfer.dropEffect = chosen ? "copy" : "none";
        if (!chosen) return;
        label.textContent = chosen.text;
        veil.hidden = false;
    });
    document.addEventListener("dragleave", event => { if (!event.relatedTarget) hide(); }); // sortie de la fenêtre
    document.addEventListener("drop", event => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        hide();
        give(event.dataTransfer.files);
    });
    document.addEventListener("paste", event => {
        const files = event.clipboardData?.files;
        if (!files?.length) return; // du texte : la page s'en occupe
        event.preventDefault();
        give(files);
    });
})();
