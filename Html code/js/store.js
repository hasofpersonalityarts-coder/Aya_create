// Historique des conversations. Deux versions avec les mêmes fonctions :
//  - localStore : dans ce navigateur, pour les visiteurs sans compte ;
//  - createCloudStore : dans Supabase, pour les personnes connectées.
//
// Conversation : { id, title, messages, loaded, saved, updatedAt }
// Message      : { sender: "user"|"aya", text, fileData?, fileType?, fileName?, failed? }
(function () {
    const STORAGE_KEY = "ayaChats";
    const BUCKET = "aya-files";

    function newId() {
        if (crypto.randomUUID) return crypto.randomUUID();
        // randomUUID n'existe pas en http hors localhost.
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
        return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    }

    function newChat(title) {
        return { id: newId(), title, messages: [], loaded: true, saved: false };
    }

    // ── Navigateur ─────────────────────────────────────────────────────────────
    function readLocal() {
        try {
            const chats = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
            return Array.isArray(chats) ? chats.map(chat => ({ ...chat, loaded: true, saved: true })) : [];
        } catch (error) {
            console.error("Historique local illisible :", error);
            return [];
        }
    }

    function writeLocal(chats) {
        const write = withFiles => localStorage.setItem(STORAGE_KEY, JSON.stringify(chats.map(chat => ({
            id: chat.id,
            title: chat.title,
            messages: chat.messages.filter(m => !m.failed).map(m => withFiles ? m : { ...m, fileData: undefined })
        }))));
        try {
            write(true);
        } catch (error) {
            // Le navigateur n'offre qu'environ 5 Mo : on garde au moins les textes.
            console.warn("Stockage local plein, images non gardées :", error);
            write(false);
            throw new Error("This browser is full: texts are saved, but not the images. Log in to keep them.");
        }
    }

    const localStore = {
        isCloud: false,
        load: async () => readLocal(),
        loadMessages: async () => {},
        addMessages: async (chat, messages, allChats) => writeLocal(allChats),
        deleteChat: async (chat, allChats) => writeLocal(allChats)
    };

    // ── Compte Supabase ────────────────────────────────────────────────────────
    function check({ data, error }) {
        if (error) throw error;
        return data;
    }

    function blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    function createCloudStore(client, userId) {
        const files = () => client.storage.from(BUCKET);

        async function uploadImage(chat, message) {
            const path = `${userId}/${chat.id}/${newId()}.jpg`;
            // Les anciennes conversations du navigateur peuvent contenir d'autres formats.
            const isJpeg = message.fileData.startsWith("data:image/jpeg");
            const jpeg = isJpeg ? message.fileData : await window.Aya.images.toJpeg(message.fileData);
            const blob = await (await fetch(jpeg)).blob();
            check(await files().upload(path, blob, { contentType: "image/jpeg" }));
            return path;
        }

        return {
            isCloud: true,

            async load() {
                const rows = check(await client.from("conversations")
                    .select("id, title, updated_at").order("updated_at", { ascending: false }));
                return rows.map(row => ({
                    id: row.id, title: row.title, updatedAt: row.updated_at, messages: [], loaded: false, saved: true
                }));
            },

            async loadMessages(chat) {
                if (chat.loaded) return;
                // Les 200 derniers messages, remis dans l'ordre.
                const rows = check(await client.from("messages")
                    .select("sender, body, file_type, file_name, file_path")
                    .eq("conversation_id", chat.id).order("id", { ascending: false }).limit(200)).reverse();

                chat.messages = await Promise.all(rows.map(async row => {
                    const message = { sender: row.sender, text: row.body };
                    if (row.file_type) Object.assign(message, { fileType: row.file_type, fileName: row.file_name });
                    if (row.file_path) {
                        const { data, error } = await files().download(row.file_path);
                        if (error) console.error("Image introuvable :", row.file_path, error);
                        else message.fileData = await blobToDataUrl(data);
                    }
                    return message;
                }));
                chat.loaded = true;
            },

            async addMessages(chat, messages) {
                // Une conversation vide n'est créée dans le compte qu'à son premier message.
                if (!chat.saved) {
                    check(await client.from("conversations").insert({ id: chat.id, title: chat.title }));
                    chat.saved = true;
                }
                const rows = [];
                for (const message of messages) {
                    rows.push({
                        conversation_id: chat.id,
                        sender: message.sender,
                        body: message.text || "",
                        file_type: message.fileType || null,
                        file_name: message.fileName?.slice(0, 300) || null,
                        file_path: message.fileType === "image" && message.fileData ? await uploadImage(chat, message) : null
                    });
                }
                check(await client.from("messages").insert(rows));
            },

            async deleteChat(chat) {
                if (!chat.saved) return;
                const rows = check(await client.from("messages")
                    .select("file_path").eq("conversation_id", chat.id).not("file_path", "is", null));
                if (rows.length) check(await files().remove(rows.map(row => row.file_path)));
                check(await client.from("conversations").delete().eq("id", chat.id));
            }
        };
    }

    window.Aya.store = { newId, newChat, localStore, createCloudStore };
})();
