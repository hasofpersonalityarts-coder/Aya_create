// Demandes à Aya (messages, décisions du studio et croquis), via le serveur local ou la fonction Netlify.
(function () {
    const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
    const CHAT_URL = isLocal ? "http://localhost:3000/api/aya" : "/.netlify/functions/aya";
    // Le mode artiste n'est pas encore ouvert en ligne.
    const STUDIO_URL = isLocal ? "http://localhost:3000/api/studio" : null;
    const REFERENCE_URL = isLocal ? "http://localhost:3000/api/reference" : null;
    const SUGGEST_URL = isLocal ? "http://localhost:3000/api/suggest" : null;
    const ANATOMY_URL = isLocal ? "http://localhost:3000/api/anatomy" : null;
    const ART_URL = isLocal ? "http://localhost:3000/api/art" : null;

    const ERRORS = {
        missing_key: "My Gemini key is missing. Add AYA_API_KEY to the .env file, then restart me.",
        invalid_key: "Google refused my Gemini key. Check AYA_API_KEY in .env, then restart me.",
        missing_art_key: "My drawing keys are missing. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the .env file, then restart me.",
        invalid_art_key: "Cloudflare refused my drawing keys. Check them in .env, then restart me.",
        rate_limited: "Too many requests for now. Wait a minute and try again. If it keeps happening, today's free limit is used up.",
        busy: "Google's free AI is packed right now. Give it a minute and try again.",
        timeout: "I took too long to think. Please try again.",
        too_large: "Those images are too heavy for me. Try sending fewer.",
        bad_request: "I couldn't read that message. Try a new chat.",
        refused: "I couldn't draw this one. Try describing it differently.",
        no_body: "I can't find a body in this picture. Show me one with a person or a character.",
        login_required: "Log in first, so I can save your sketches. The button is at the top right.",
        setup_needed: "Artist mode isn't set up yet: run supabase/art-mode.sql, then studio-history.sql in Supabase.",
        user_limit: "You've used all your images for today. Come back tomorrow, or ask me for feedback: that's free.",
        global_limit: "Everyone's images are used up for today. Come back tomorrow, or ask me for feedback: that's free."
    };

    function offlineMessage() {
        if (location.protocol === "file:") return "Open me at http://localhost:3000 instead of double-clicking the file (run npm start first).";
        if (isLocal) return "My server is off. Run npm start in the aya folder, then try again.";
        return "I can't reach my server. Check your connection and try again.";
    }

    // Le message de cette erreur est écrit pour être affiché tel quel.
    function friendlyError(message) {
        return Object.assign(new Error(message), { friendly: true });
    }

    async function post(url, body, headers = {}) {
        let response;
        try {
            response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...headers },
                body: JSON.stringify(body)
            });
        } catch (error) {
            console.error("Serveur d'Aya injoignable :", error);
            throw friendlyError(offlineMessage());
        }

        const data = await response.json().catch(() => null);
        if (response.ok && data) return data;

        console.error("Erreur du serveur d'Aya :", response.status, data);
        throw friendlyError(ERRORS[data?.error?.code] || "My AI service isn't answering. Please try again in a moment.");
    }

    /** @returns {Promise<string>} la réponse d'Aya */
    async function sendChat(messages) {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return (await post(CHAT_URL, { messages, timeZone })).text;
    }

    /** @returns {Promise<object>} ce qu'Aya répond et décide de dessiner (voir plan dans lib/studio.js) */
    async function sendStudio(request) {
        if (!STUDIO_URL) throw friendlyError("Artist mode isn't open online yet.");
        return post(STUDIO_URL, request);
    }

    /** @returns {Promise<{tags: string[], notes: string}>} les tags proposés et le trait d'une référence, décrit en anglais */
    async function describeReference(image) {
        if (!REFERENCE_URL) throw friendlyError("Artist mode isn't open online yet.");
        return post(REFERENCE_URL, { image });
    }

    /** @returns {Promise<{reply: string, changes: object[]}>} les changements proposés sur un croquis (voir suggest dans lib/studio.js) */
    async function suggestChanges(request) {
        if (!SUGGEST_URL) throw friendlyError("Artist mode isn't open online yet.");
        return post(SUGGEST_URL, request);
    }

    /** @returns {Promise<{joints: object, tips: string[]}>} les articulations du personnage et 3 conseils (voir lib/anatomy.js) */
    async function studyBody(request) {
        if (!ANATOMY_URL) throw friendlyError("Artist mode isn't open online yet.");
        return post(ANATOMY_URL, request);
    }

    /** @returns {Promise<{image: string, remaining: number}>} un croquis, et les images restantes aujourd'hui */
    async function sendArt(request) {
        if (!ART_URL) throw friendlyError("Artist mode isn't open online yet.");
        const { data } = await window.Aya.supabase.auth.getSession();
        if (!data.session) throw friendlyError(ERRORS.login_required);
        return post(ART_URL, request, { Authorization: `Bearer ${data.session.access_token}` });
    }

    window.Aya.sendChat = sendChat;
    window.Aya.sendStudio = sendStudio;
    window.Aya.describeReference = describeReference;
    window.Aya.suggestChanges = suggestChanges;
    window.Aya.studyBody = studyBody;
    window.Aya.sendArt = sendArt;
})();
