// Conversations, croquis et références de style de la personne connectée, gardés dans Supabase.
// Le reste du studio marche aussi sans compte : rien n'est alors enregistré.
//
// Conversation : { id, title, pinned, messages, loaded, saved }
// Message      : { sender: "user"|"aya", text, image?, sketches?, note? } — une note n'est ni enregistrée ni envoyée à Aya
// Croquis      : { id, tool, style, prompt, kept, parentId, chatId, refIds, path?, url?, data? } — data est l'image complète, chargée au besoin
(function () {
    const BUCKET = "aya-files";
    const LINK_SECONDS = 6 * 60 * 60; // durée des liens privés vers les images
    const COLUMNS = "id, tool, style, prompt, kept, parent_id, chat_id, ref_ids, file_path";

    function check({ data, error }) {
        if (error) throw error;
        return data;
    }

    function createStudioStore(client, userId) {
        const files = () => client.storage.from(BUCKET);
        const known = new Map(); // un même croquis est le même objet dans le fil, le plan de travail et la galerie

        async function upload(path, image) {
            const blob = await (await fetch(image)).blob();
            check(await files().upload(path, blob, { contentType: "image/jpeg", upsert: false }));
        }

        /** Liens privés, dans l'ordre des chemins donnés. Vide pour une image introuvable. */
        async function links(paths) {
            if (paths.length === 0) return [];
            return check(await files().createSignedUrls(paths, LINK_SECONDS)).map(link => link.signedUrl || "");
        }

        async function toSketches(rows) {
            const fresh = rows.filter(row => !known.has(row.id));
            const urls = await links(fresh.map(row => row.file_path));
            fresh.forEach((row, i) => known.set(row.id, {
                id: row.id, tool: row.tool, style: row.style, prompt: row.prompt, kept: row.kept,
                parentId: row.parent_id, chatId: row.chat_id, refIds: row.ref_ids, path: row.file_path, url: urls[i]
            }));
            return rows.map(row => known.get(row.id)).filter(sketch => sketch.data || sketch.url);
        }

        // Une conversation n'est créée dans le compte qu'à son premier croquis ou message.
        async function createIfNew(chat) {
            if (chat.saved) return;
            check(await client.from("art_chats").insert({ id: chat.id, title: chat.title, pinned: chat.pinned }));
            chat.saved = true;
        }

        return {
            /** Toutes les conversations, la plus récente d'abord. */
            async loadChats() {
                const rows = check(await client.from("art_chats")
                    .select("id, title, pinned").order("updated_at", { ascending: false }).limit(300));
                return rows.map(row => ({ ...row, messages: [], loaded: false, saved: true }));
            },

            /** Les croquis gardés, le plus récent d'abord. */
            async loadKept() {
                return toSketches(check(await client.from("sketches").select(COLUMNS)
                    .eq("kept", true).order("created_at", { ascending: false }).limit(200)));
            },

            async loadMessages(chat) {
                if (chat.loaded) return;
                const [messages, sketchRows] = (await Promise.all([
                    client.from("art_messages").select("sender, body, image_path, sketch_ids")
                        .eq("chat_id", chat.id).order("id", { ascending: false }).limit(200),
                    client.from("sketches").select(COLUMNS).eq("chat_id", chat.id).order("created_at").limit(400)
                ])).map(check);
                const rows = messages.reverse();
                const sketches = new Map((await toSketches(sketchRows)).map(sketch => [sketch.id, sketch]));
                const withImage = rows.filter(row => row.image_path);
                const urls = await links(withImage.map(row => row.image_path));

                chat.messages = rows.map(row => ({
                    sender: row.sender, text: row.body, image: urls[withImage.indexOf(row)],
                    sketches: row.sketch_ids.map(id => sketches.get(id)).filter(Boolean)
                }));
                // Page fermée pendant un dessin : le croquis existe, mais aucun message ne le montre.
                const shown = new Set(rows.flatMap(row => row.sketch_ids));
                const lost = [...sketches.values()].filter(sketch => !shown.has(sketch.id));
                if (rows.length < 200) while (lost.length) chat.messages.push({ sender: "aya", text: "", sketches: lost.splice(0, 3) });
                chat.loaded = true;
            },

            async addMessage(chat, message) {
                await createIfNew(chat);
                let imagePath = null;
                if (message.image) {
                    imagePath = `${userId}/${chat.id}/${window.Aya.store.newId()}.jpg`;
                    await upload(imagePath, message.image);
                }
                check(await client.from("art_messages").insert({
                    chat_id: chat.id, sender: message.sender, body: message.text || "", image_path: imagePath,
                    sketch_ids: (message.sketches || []).filter(sketch => sketch.path).map(sketch => sketch.id)
                }));
            },

            /** @param {{title?: string, pinned?: boolean}} changes */
            async updateChat(chat, changes) {
                if (chat.saved) check(await client.from("art_chats").update(changes).eq("id", chat.id));
            },

            /** Supprime une conversation, ses images jointes et ses croquis non gardés. */
            async removeChat(chat) {
                if (!chat.saved) return;
                const [images, sketches] = (await Promise.all([
                    client.from("art_messages").select("image_path").eq("chat_id", chat.id).not("image_path", "is", null),
                    client.from("sketches").select("file_path").eq("chat_id", chat.id).eq("kept", false)
                ])).map(check);
                const paths = [...images.map(row => row.image_path), ...sketches.map(row => row.file_path)];
                if (paths.length) check(await files().remove(paths));
                check(await client.from("sketches").delete().eq("chat_id", chat.id).eq("kept", false));
                check(await client.from("art_chats").delete().eq("id", chat.id));
            },

            async saveSketch(sketch, chat) {
                await createIfNew(chat);
                const path = `${userId}/sketches/${sketch.id}.jpg`;
                await upload(path, sketch.data);
                check(await client.from("sketches").insert({
                    id: sketch.id, tool: sketch.tool, style: sketch.style, prompt: sketch.prompt, kept: sketch.kept,
                    parent_id: known.has(sketch.parentId) ? sketch.parentId : null, chat_id: chat.id, ref_ids: sketch.refIds, file_path: path
                }));
                sketch.path = path;
                known.set(sketch.id, sketch);
            },

            async keepSketch(sketch) {
                if (sketch.path) check(await client.from("sketches").update({ kept: sketch.kept }).eq("id", sketch.id));
            },

            async removeSketch(sketch) {
                if (!sketch.path) return; // jamais enregistré
                check(await files().remove([sketch.path]));
                check(await client.from("sketches").delete().eq("id", sketch.id));
                known.delete(sketch.id);
                sketch.path = null;
            },

            // ── Bibliothèque "My style" ───────────────────────────────────────
            /** Les références, la plus récente d'abord. */
            async loadReferences() {
                const rows = check(await client.from("style_refs")
                    .select("id, tags, notes, file_path").order("created_at", { ascending: false }).limit(40));
                const urls = await links(rows.map(row => row.file_path));
                return rows.map((row, i) => ({ id: row.id, tags: row.tags, notes: row.notes, path: row.file_path, url: urls[i] })).filter(ref => ref.url);
            },

            async addReference(ref) {
                const path = `${userId}/style/${ref.id}.jpg`;
                await upload(path, ref.data);
                check(await client.from("style_refs").insert({ id: ref.id, tags: ref.tags, notes: ref.notes, file_path: path }));
                ref.path = path;
            },

            async updateReference(ref) {
                if (ref.path) check(await client.from("style_refs").update({ tags: ref.tags }).eq("id", ref.id));
            },

            async removeReference(ref) {
                if (!ref.path) return;
                check(await files().remove([ref.path]));
                check(await client.from("style_refs").delete().eq("id", ref.id));
            },

            /** Image complète, pour la retoucher, la montrer à Aya ou la télécharger. */
            async read(sketch) {
                if (!sketch.data) {
                    const url = URL.createObjectURL(check(await files().download(sketch.path)));
                    try { sketch.data = await window.Aya.images.toJpeg(url); } finally { URL.revokeObjectURL(url); }
                }
                return sketch.data;
            }
        };
    }

    window.Aya.createStudioStore = createStudioStore;
})();
