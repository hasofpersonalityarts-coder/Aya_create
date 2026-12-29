// Fenêtre de connexion : se connecter, créer un compte, mot de passe oublié, se déconnecter.
(function () {
    const client = window.Aya.supabase;
    const chip = document.getElementById("account-chip");
    const dialog = document.getElementById("account-dialog");
    const form = document.getElementById("account-form");
    const title = document.getElementById("account-title");
    const intro = document.getElementById("account-intro");
    const emailField = document.getElementById("account-email-field");
    const email = document.getElementById("account-email");
    const passwordField = document.getElementById("account-password-field");
    const password = document.getElementById("account-password");
    const message = document.getElementById("account-message");
    const submit = document.getElementById("account-submit");
    const links = document.getElementById("account-links");

    const MIN_PASSWORD = 8;
    const NO_SERVICE = "Accounts are unavailable right now. You can still chat with Aya.";

    // Chaque écran : titre, champs visibles, bouton, liens vers les autres écrans.
    const SCREENS = {
        login: {
            title: "Log in", intro: "Find your chats on any device.", submit: "Log in",
            email: true, password: "current-password", links: { signup: "Create an account", forgot: "Forgot password?" },
            run: async () => {
                check(await client.auth.signInWithPassword({ email: email.value.trim(), password: password.value }));
                dialog.close();
            }
        },
        signup: {
            title: "Create account", intro: `Choose a password of at least ${MIN_PASSWORD} characters.`, submit: "Create account",
            email: true, password: "new-password", links: { login: "I already have an account" },
            run: async () => {
                const { session } = check(await client.auth.signUp({
                    email: email.value.trim(), password: password.value, options: { emailRedirectTo: pageUrl() }
                }));
                if (session) dialog.close();
                else {
                    show("login");
                    say("Almost there! Click the link we emailed you, then log in. No email? You may already have an account.");
                }
            }
        },
        forgot: {
            title: "Forgot password", intro: "We'll email you a link to choose a new one.", submit: "Send link",
            email: true, links: { login: "Back to log in" },
            run: async () => {
                check(await client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: pageUrl() }));
                say("If this email has an account, the link is on its way.");
            }
        },
        reset: {
            title: "New password", intro: `Choose a password of at least ${MIN_PASSWORD} characters.`, submit: "Save password",
            password: "new-password", links: {},
            run: async () => {
                check(await client.auth.updateUser({ password: password.value }));
                show("account");
                say("Your new password is saved.");
            }
        },
        account: {
            title: "Your account", intro: "", submit: "Log out", links: {},
            run: async () => {
                check(await client.auth.signOut({ scope: "local" }));
                dialog.close();
            }
        }
    };

    const ERRORS = {
        invalid_credentials: "Wrong email or password.",
        email_not_confirmed: "Click the link in the email we sent you first, then log in.",
        user_already_exists: "This email already has an account. Log in instead.",
        weak_password: "This password is too easy to guess. Try a longer one.",
        same_password: "Choose a password different from the old one.",
        email_address_invalid: "This email address doesn't look right.",
        over_email_send_rate_limit: "Too many emails sent. Wait a little, then try again.",
        over_request_rate_limit: "Too many tries. Wait a few minutes, then try again."
    };

    let user = null;
    let screen = "login";

    function check({ data, error }) {
        if (error) throw error;
        return data;
    }

    function pageUrl() { return location.origin + location.pathname; }

    function say(text, isError = false) {
        message.textContent = text;
        message.classList.toggle("account-message--error", isError);
    }

    function show(name) {
        screen = name;
        const current = SCREENS[name];
        title.textContent = current.title;
        intro.textContent = name === "account" ? `Logged in as ${user?.email}` : current.intro;
        submit.textContent = current.submit;

        // Un champ désactivé n'est ni vérifié ni proposé par le navigateur.
        emailField.hidden = email.disabled = !current.email;
        passwordField.hidden = password.disabled = !current.password;
        password.value = "";
        password.autocomplete = current.password || "off";
        password.minLength = current.password === "new-password" ? MIN_PASSWORD : 1;

        links.replaceChildren(...Object.entries(current.links).map(([target, label]) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.addEventListener("click", () => show(target));
            return button;
        }));
        say("");
    }

    function open(name) {
        show(name);
        if (!dialog.open) dialog.showModal();
        if (!client) {
            submit.disabled = true;
            say(NO_SERVICE, true);
        }
    }

    chip.addEventListener("click", () => open(user ? "account" : "login"));
    document.getElementById("account-close").addEventListener("click", () => dialog.close());

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        say("One moment...");
        try {
            await SCREENS[screen].run();
        } catch (error) {
            console.error("Compte :", error);
            say(ERRORS[error.code] || "That didn't work. Check your connection and try again.", true);
        } finally {
            submit.disabled = false;
        }
    });

    // ── Suivi de la personne connectée ─────────────────────────────────────────
    const listeners = [];
    let known = !client; // sait-on déjà si quelqu'un est connecté ?

    client?.auth.onAuthStateChange((event, session) => {
        const next = session?.user || null;
        const changed = !known || next?.id !== user?.id;
        known = true;
        user = next;
        chip.textContent = user ? "ACCOUNT" : "LOG IN";
        // Supabase bloque si on l'appelle directement dans cette fonction : on sort d'abord.
        setTimeout(() => {
            if (event === "PASSWORD_RECOVERY") open("reset");
            if (changed) listeners.forEach(listener => listener(next));
        }, 0);
    });

    /** Appelle listener(user | null) dès que possible, puis à chaque connexion ou déconnexion. */
    function onUserChange(listener) {
        listeners.push(listener);
        if (known) listener(user);
    }

    window.Aya.onUserChange = onUserChange;
})();
