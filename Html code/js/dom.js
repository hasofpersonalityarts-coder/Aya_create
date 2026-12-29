// Petits éléments de page communs au studio et à sa bibliothèque.
(function () {
    // Dessins 16 x 16, dans le style pixel de la page.
    const ICONS = {
        keep: "M3 2h3v1h1v1h2V3h1V2h3v1h1v1h1v4h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4v-1H3V9H2V8H1V4h1V3h1z",
        trash: "M6 1h4v2h4v2H2V3h4zM3 6h10v9H3zM5 8v5h2V8zM9 8v5h2V8z",
        pin: "M5 1h6v2h-1v4h2v2H9v6H7V9H4V7h2V3H5z",
        rename: "M10 1h2v1h1v1h1v1h1v2h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H1v-5h1V9h1V8h1V7h1V6h1V5h1V4h1V3h1V2h1z"
    };

    function element(tag, className, content) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content) node.textContent = content;
        return node;
    }

    function button(className, label, onClick) {
        const node = element("button", className, label);
        node.type = "button";
        node.addEventListener("click", onClick);
        return node;
    }

    function iconButton(icon, label, onClick, pressed) {
        const node = button("studio-icon", "", onClick);
        node.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${ICONS[icon]}"/></svg>`;
        node.setAttribute("aria-label", label);
        node.title = label;
        if (pressed !== undefined) node.setAttribute("aria-pressed", pressed);
        return node;
    }

    function picture(source, alt) {
        const img = element("img");
        img.src = source;
        img.alt = alt;
        return img;
    }

    window.Aya.dom = { element, button, iconButton, picture };
})();
