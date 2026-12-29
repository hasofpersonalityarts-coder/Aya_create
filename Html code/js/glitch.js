// Transition glitchée entre le chat et le mode artiste.
(function () {
    const COVERED_MS = 420; // l'écran est entièrement couvert : c'est là qu'on change de mode
    const TOTAL_MS = 900;   // même durée que les animations de styles/studio.css
    const STRIPS = 14;

    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    /** Joue la transition et appelle swap() au moment où l'écran est caché. */
    async function glitch(label, swap) {
        // Respecte le réglage "réduire les animations" de l'appareil.
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return swap();

        const overlay = document.createElement("div");
        overlay.className = "glitch";
        overlay.setAttribute("aria-hidden", "true");
        for (let i = 0; i < STRIPS; i++) overlay.append(document.createElement("i"));
        const text = document.createElement("b");
        text.textContent = label;
        overlay.append(text);
        document.body.append(overlay);

        try {
            await wait(COVERED_MS);
            swap();
            await wait(TOTAL_MS - COVERED_MS);
        } finally {
            overlay.remove();
        }
    }

    window.Aya.glitch = glitch;
})();
