(function () {
    const body             = document.body;
    const input            = document.getElementById("message-input");
    const btnSend          = document.getElementById("btn-send");
    const btnAttach        = document.getElementById("btn-attach");
    const fileInput        = document.getElementById("file-image");
    const thread           = document.getElementById("thread");
    const chatHeader       = document.getElementById("chat-header");
    const homeChip         = document.getElementById("aya-home-chip");
    const chatsChip        = document.getElementById("chats-chip");
    const chatsSidebar     = document.getElementById("chats-sidebar");
    const chatsList        = document.getElementById("chats-list");
    const newChatBtn       = document.getElementById("new-chat-btn");
    const closeSidebarBtn  = document.getElementById("close-sidebar-btn");
    const imagePreview     = document.getElementById("image-preview");
    const previewContainer = document.getElementById("preview-container");
    const btnRemoveImage   = document.getElementById("btn-remove-image");
    const bgMusic          = document.getElementById("bg-music");
    const muteBtn          = document.getElementById("mute-btn");
    const accountChip      = document.getElementById("account-chip");
    const chatsNotice      = document.getElementById("chats-notice");
    const importBtn        = document.getElementById("import-btn");

    if (!input || !btnSend || !btnAttach || !fileInput || !thread || !homeChip || !chatsChip || !chatsSidebar) {
        console.error("Erreur: Un élément HTML est introuvable !");
        return;
    }

    // ── Musique ────────────────────────────────────────────────────────────────
    let musicStarted = false;
    bgMusic.volume = 1;

    function playMusic() {
        if (!musicStarted && bgMusic) {
            bgMusic.play().catch(e => console.log("L'audio nécessite une interaction", e));
            musicStarted = true;
        }
    }

    document.addEventListener("click", playMusic, { once: true });
    input.addEventListener("keydown", playMusic, { once: true });

    if (muteBtn) {
        muteBtn.addEventListener("click", () => {
            if (bgMusic.paused) {
                bgMusic.play();
                muteBtn.textContent = "🔊";
            } else {
                bgMusic.pause();
                muteBtn.textContent = "🔇";
            }
        });
    }

    // ── État ───────────────────────────────────────────────────────────────────
    const { newChat, localStore, createCloudStore } = window.Aya.store;
    const { fileToJpeg } = window.Aya.images;
    const MAX_IMAGES_SENT = 5; // images récentes qu'Aya revoit à chaque message

    // Où l'historique est gardé (navigateur ou compte) et ses conversations.
    // Les deux changent ensemble à la connexion et à la déconnexion.
    let history = { store: localStore, chats: [] };
    let currentChatId = null;
    let selectedFilesData = [];
    let isSending = false;

    // Anciens messages d'erreur, enregistrés autrefois comme de vraies réponses d'Aya.
    const OLD_ERROR = /^(Sorry, I'm a bit disconnected|Sorry, API error|Désolée, mon cerveau|Désolée, l'API)/;
    const isRealMessage = m => !m.failed && !(m.sender === "aya" && OLD_ERROR.test(m.text));

    function escapeHtml(text) {
        return String(text).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    }

    function formatAyaMessage(text) {
     if (!text) return "";
     // 0. Neutraliser le HTML : un message ne doit jamais pouvoir exécuter du code dans la page
     let formatted = escapeHtml(text);

     // 1. Transformer le gras (**texte** devient <strong>texte</strong>)
     formatted = formatted.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");

     // 2. Transformer les liens markdown [texte](url) et les URLs brutes en liens cliquables
     formatted = formatted.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+)/g, (match, label, url, rawUrl) =>
         `<a href="${url || rawUrl}" target="_blank" rel="noopener noreferrer" class="chat-link">${label || rawUrl}</a>`);

     // 3. Gérer les sauts de ligne (\n devient <br>)
     formatted = formatted.replace(/\n/g, "<br>");

     // 4. Agrandir les emojis en les entourant d'une balise <span>
     formatted = formatted.replace(/([\u{1F300}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F000}-\u{1FAFF}])/gu, '<span class="big-emoji">$1</span>');

     return formatted;
    }
    window.Aya.formatMessage = formatAyaMessage; // aussi utilisé par le mode artiste

    // ── Persistance ────────────────────────────────────────────────────────────
    function findChat(id) { return history.chats.find(c => c.id === id); }

    function showNotice(text, isError = false) {
        chatsNotice.textContent = text;
        chatsNotice.hidden = !text;
        chatsNotice.classList.toggle("chats-notice--error", isError);
    }

    // Les enregistrements se font l'un après l'autre, pour garder l'ordre des messages.
    // En cas d'échec, les messages restent dans chat.unsaved et repartent au prochain envoi.
    let saveQueue = Promise.resolve();
    function saveMessages({ store, chats }, chat, messages) {
        chat.unsaved = [...(chat.unsaved || []), ...messages];
        saveQueue = saveQueue.then(async () => {
            const batch = chat.unsaved;
            if (batch.length === 0 || !chats.includes(chat)) return; // déjà enregistré ou supprimé
            await store.addMessages(chat, batch, chats);
            chat.unsaved = chat.unsaved.filter(m => !batch.includes(m));
            showNotice("");
        }).catch(error => {
            console.error("Enregistrement impossible :", error);
            showNotice(store.isCloud ? "Your last messages aren't saved yet. I'll retry with your next message." : error.message, true);
        });
    }

    function createChat(title = `Discussion ${history.chats.length + 1}`) {
        const chat = newChat(title);
        history.chats.unshift(chat);
        currentChatId = chat.id;
        renderChatsList(); renderMessages();
        return chat;
    }

    async function deleteChat(id) {
        const { store, chats } = history;
        const chat = findChat(id);
        if (!chat) return;
        const index = chats.indexOf(chat);
        chats.splice(index, 1);
        if (currentChatId === id) currentChatId = chats[0]?.id || null;
        renderChatsList();
        if (!currentChatId) { renderMessages(); setChatMode(false); }
        else if (body.classList.contains("app--chat")) openChat(currentChatId);
        try {
            await saveQueue; // laisse finir un enregistrement en cours
            await store.deleteChat(chat, chats);
        } catch (error) {
            console.error("Suppression impossible :", error);
            chats.splice(index, 0, chat); // toujours dans le compte : on la réaffiche
            renderChatsList();
            showNotice("I couldn't delete this chat. Please try again.", true);
        }
    }

    function loadChat(chat) {
        if (chat.loaded) return Promise.resolve();
        chat.loading ??= history.store.loadMessages(chat).finally(() => { chat.loading = null; });
        return chat.loading;
    }

    async function openChat(id) {
        currentChatId = id;
        const chat = findChat(id);
        chat.loadFailed = false;
        const loading = loadChat(chat);
        renderChatsList(); renderMessages(); setChatMode(true);
        try {
            await loading;
        } catch (error) {
            console.error("Conversation illisible :", error);
            chat.loadFailed = true;
        }
        if (currentChatId === id) { renderChatsList(); renderMessages(); }
    }

    // ── UI ─────────────────────────────────────────────────────────────────────
    function setChatMode(active) {
        if (active) {
            body.classList.add("app--chat");
            homeChip.hidden = false;
            thread.hidden = false;
            if (chatHeader) chatHeader.hidden = false;
        } else {
            body.classList.remove("app--chat");
            homeChip.hidden = true;
            thread.hidden = true;
            if (chatHeader) chatHeader.hidden = true;
        }
    }

    function showSidebar(open) {
        chatsSidebar.classList.toggle("hidden", !open);
        if (open) {
            chatsChip.style.display = "none";
            homeChip.style.display = "none";
            accountChip.style.display = "none";
        } else {
            chatsChip.style.display = "block";
            homeChip.style.display = body.classList.contains("app--chat") ? "block" : "none";
            accountChip.style.display = "";
        }
    }

    function renderChatsList() {
        chatsList.innerHTML = "";
        if (history.chats.length === 0) {
            chatsList.innerHTML = `<li style="opacity:0.6">Aucun chat</li>`;
            return;
        }
        history.chats.forEach(chat => {
            const lastMessage = chat.messages[chat.messages.length - 1];
            let summary = lastMessage ? (lastMessage.text || "Fichier joint").substring(0, 20) + "..." : "Aucun message";
            if (!chat.loaded) summary = new Date(chat.updatedAt).toLocaleDateString();
            const li = document.createElement("li");
            li.className = chat.id === currentChatId ? "active" : "";
            li.innerHTML = `
                <div><strong>${escapeHtml(chat.title)}</strong><br><small>${escapeHtml(summary)}</small></div>
                <button type="button">×</button>
            `;
            li.addEventListener("click", () => { openChat(chat.id); showSidebar(false); });
            li.querySelector("button").addEventListener("click", e => { e.stopPropagation(); deleteChat(chat.id); });
            chatsList.appendChild(li);
        });
    }

    function addAyaNote(html, className = "") {
        const wrap = document.createElement("div");
        wrap.className = "msg msg--aya";
        wrap.innerHTML = `<div class="msg__bubble ${className}">${html}</div><div class="sender-name">Aya</div>`;
        thread.appendChild(wrap);
    }

    function renderMessages() {
        thread.innerHTML = "";
        const chat = findChat(currentChatId);
        if (!chat) return;
        if (!chat.loaded) {
            const note = chat.loadFailed ? "I couldn't open this chat. Check your connection, then select it again." : "Loading...";
            addAyaNote(`<p class="msg__text">${note}</p>`);
            return;
        }

        chat.messages.forEach(message => {
            const wrap = document.createElement("div");
            wrap.className = `msg ${message.sender === "aya" ? "msg--aya" : "msg--user"}${message.failed ? " msg--failed" : ""}`;

            const bubble = document.createElement("div");
            bubble.className = "msg__bubble";

            if (message.text) {
                const p = document.createElement("p");
                p.className = "msg__text";
                // Au lieu de textContent, utilise innerHTML + formatAyaMessage
                p.innerHTML = formatAyaMessage(message.text);
                bubble.appendChild(p);
            }

            if (message.fileData) {
                if (message.fileType === "image") {
                    const img = document.createElement("img");
                    img.src = message.fileData;
                    bubble.appendChild(img);
                } else if (message.fileType === "pdf") {
                    const pdfBox = document.createElement("div");
                    pdfBox.className = "pdf-attachment";
                    pdfBox.textContent = `📄 PDF : ${message.fileName}`;
                    bubble.appendChild(pdfBox);
                }
            }

            wrap.appendChild(bubble);

            if (message.sender === "aya") {
                const name = document.createElement("div");
                name.className = "sender-name";
                name.textContent = "Aya";
                wrap.appendChild(name);
            }

            thread.appendChild(wrap);
        });

        if (chat.typing) {
            addAyaNote('Aya writting<span class="dot">.</span><span class="dot">.</span><span class="dot">.</span>', "typing-indicator");
        }

        thread.scrollTop = thread.scrollHeight;
    }

    // ── Conversation envoyée à Aya ─────────────────────────────────────────────
    // Le modèle n'a pas de mémoire : on lui renvoie les derniers messages à chaque fois.
    function buildRequest(chat) {
        let imagesLeft = MAX_IMAGES_SENT;
        return chat.messages.filter(isRealMessage).slice(-30).reverse().map(message => {
            const entry = { role: message.sender === "aya" ? "assistant" : "user", text: message.text || "" };
            if (message.fileType === "pdf") entry.text = `[PDF attached: ${message.fileName}]`;
            if (message.fileType === "image") {
                const readable = /^data:image\/(png|jpeg|webp|gif);base64,/.test(message.fileData || "");
                if (readable && imagesLeft > 0) { entry.image = message.fileData; imagesLeft--; }
                else entry.text = "[Older image, no longer visible]";
            }
            return entry;
        }).reverse();
    }

    // ── Aperçu fichiers ────────────────────────────────────────────────────────
    function clearImagePreview() {
        selectedFilesData = [];
        imagePreview.classList.add("hidden");
        previewContainer.innerHTML = "";
        fileInput.value = "";
    }

    async function handleFileSelection(files) {
        if (!files || files.length === 0) return;
        const all = Array.from(files);
        const images = all.filter(f => f.type.startsWith("image/")).slice(0, 5);
        const pdfs = all.filter(f => f.type === "application/pdf").slice(0, 3);
        clearImagePreview();

        const prepared = await Promise.all(images.map(async file => {
            try {
                return { type: "image", data: await fileToJpeg(file), name: file.name };
            } catch (error) {
                console.error("Image illisible :", file.name, error);
                return null;
            }
        }));
        const readable = prepared.filter(Boolean);
        selectedFilesData = [...readable, ...pdfs.map(file => ({ type: "pdf", data: null, name: file.name }))];

        previewContainer.innerHTML = "";
        selectedFilesData.forEach(file => {
            if (file.type === "image") {
                const img = document.createElement("img");
                img.src = file.data;
                previewContainer.appendChild(img);
            } else {
                const pdfPreview = document.createElement("div");
                pdfPreview.className = "pdf-preview";
                pdfPreview.textContent = `PDF: ${file.name.substring(0, 10)}...`;
                previewContainer.appendChild(pdfPreview);
            }
        });
        imagePreview.classList.toggle("hidden", selectedFilesData.length === 0);

        if (readable.length < images.length) alert("Une image n'a pas pu être lue. Essaie en JPG ou PNG.");
        if (all.length > images.length + pdfs.length) alert("Limite atteinte : 5 images et 3 PDF maximum.");
    }

    // ── Envoi ──────────────────────────────────────────────────────────────────
    async function sendMessage() {
        const text = input.value.trim();
        if (isSending || (!text && selectedFilesData.length === 0)) return;

        isSending = true;
        btnSend.disabled = true;
        const target = history; // reste le même si la personne se connecte pendant la réponse
        const chat = findChat(currentChatId) || createChat();

        try {
            if (!chat.loaded) {
                await openChat(chat.id);
                if (!chat.loaded) return; // l'erreur est affichée, le texte reste dans le champ
            }

            const messages = selectedFilesData.map(f => ({ sender: "user", text: "", fileData: f.data, fileType: f.type, fileName: f.name }));
            if (text) messages.push({ sender: "user", text });
            input.value = "";
            clearImagePreview();

            chat.messages = [...chat.messages.filter(m => !m.failed), ...messages];
            chat.typing = true;
            saveMessages(target, chat, messages);
            renderChatsList();
            renderMessages();
            setChatMode(true);

            try {
                const reply = { sender: "aya", text: await window.Aya.sendChat(buildRequest(chat)) };
                chat.messages.push(reply);
                saveMessages(target, chat, [reply]);
            } catch (error) {
                chat.messages.push({ sender: "aya", text: error.message, failed: true });
            }
        } finally {
            chat.typing = false;
            isSending = false;
            btnSend.disabled = false;
            renderChatsList();
            renderMessages();
        }
    }

    // ── Compte ─────────────────────────────────────────────────────────────────
    async function localChatsToImport() {
        return (await localStore.load()).filter(chat => chat.messages.some(isRealMessage));
    }

    async function useHistory(store) {
        const next = { store, chats: await store.load() };
        const toImport = store.isCloud ? await localChatsToImport() : [];
        history = next;
        importBtn.hidden = toImport.length === 0;
        importBtn.textContent = `Add ${toImport.length} chat(s) from this browser to my account`;
        currentChatId = history.chats[0]?.id || null;
        setChatMode(false);
        if (!currentChatId) createChat("Nouvelle conversation");
        renderChatsList();
        renderMessages();
    }

    let lastUserId = null;
    async function handleUserChange(user) {
        lastUserId = user?.id || null;
        if (!user) {
            // Au premier chargement, l'historique du navigateur est déjà affiché.
            if (history.store.isCloud) { showNotice(""); await useHistory(localStore); }
            return;
        }
        const store = createCloudStore(window.Aya.supabase, user.id);
        const originalLoad = store.load;
        // Ignore une réponse tardive si la personne s'est déconnectée entre-temps.
        store.load = async () => {
            const chats = await originalLoad();
            if (lastUserId !== user.id) throw new Error("Compte changé pendant le chargement");
            return chats;
        };
        try {
            await useHistory(store);
            showNotice("");
        } catch (error) {
            console.error("Historique du compte illisible :", error);
            if (lastUserId === user.id) {
                showNotice("I couldn't load your account's chats. New chats stay in this browser. Reload the page to retry.", true);
            }
        }
    }

    // Copie les conversations du navigateur dans le compte, puis les retire du navigateur une par une.
    async function importLocalChats() {
        const { store } = history;
        importBtn.disabled = true;
        try {
            const remaining = await localStore.load();
            for (const chat of (await localChatsToImport()).reverse()) {
                await store.addMessages(newChat(chat.title), chat.messages.filter(isRealMessage));
                remaining.splice(remaining.findIndex(c => c.id === chat.id), 1);
                await localStore.deleteChat(chat, remaining);
            }
            showNotice("Your chats are now in your account.");
        } catch (error) {
            console.error("Import impossible :", error);
            showNotice("Some chats couldn't be added. They're still in this browser.", true);
        } finally {
            importBtn.disabled = false;
            if (history.store === store) await useHistory(store).catch(console.error);
        }
    }

    // ── Événements ─────────────────────────────────────────────────────────────
    btnSend.addEventListener("click", sendMessage);
    input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
    btnAttach.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => handleFileSelection(fileInput.files));
    btnRemoveImage.addEventListener("click", clearImagePreview);

    homeChip.addEventListener("click", () => setChatMode(false));
    chatsChip.addEventListener("click", () => showSidebar(true));
    closeSidebarBtn.addEventListener("click", () => showSidebar(false));
    newChatBtn.addEventListener("click", () => { createChat(); showSidebar(false); });

    importBtn.addEventListener("click", importLocalChats);

    // ── Init ───────────────────────────────────────────────────────────────────
    useHistory(localStore).then(() => window.Aya.onUserChange(handleUserChange));
})();