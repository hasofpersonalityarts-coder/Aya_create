// Réglages publics d'Aya. La clé Supabase "publishable" est faite pour être visible dans le
// navigateur : ce sont les règles de supabase/schema.sql qui protègent les données.
// Ne jamais mettre ici une clé secrète (Gemini, Cloudflare, Supabase "secret" ou "service_role").
window.Aya = {
    config: {
        supabaseUrl: "https://kwojxrayoitsmqigjwiv.supabase.co",
        supabaseKey: "sb_publishable_vmq5mrcHJ3mCyGtK-04fxg_Ly0LA92M"
    }
};

// null si la bibliothèque n'a pas pu se charger : le chat marche alors sans compte.
window.Aya.supabase = window.supabase
    ? window.supabase.createClient(window.Aya.config.supabaseUrl, window.Aya.config.supabaseKey)
    : null;
