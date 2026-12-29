# Aya

IA de chat de Personality Arts, avec compte, historique et mode artiste (croquis et conseils de dessin).

## Démarrer sur ton ordinateur

1. Installer une seule fois : `npm install`
2. Copier `.env.example` en `.env`, puis y mettre tes clés Gemini et Cloudflare.
3. Lancer : `npm start`
4. Ouvrir <http://localhost:3000> (ne pas double-cliquer sur `index.html`).

Vérifier le code du serveur : `npm test`

La musique n'est pas dans le dépôt : sans le fichier `Html code/img/videoplayback (1) - Trim.mp4`, la page marche sans son.

## Activer les comptes (Supabase)

1. Dans Supabase, ouvrir **SQL Editor**, coller tout `supabase/schema.sql`, puis **Run** (une seule fois).
2. Dans **Authentication > URL Configuration**, mettre `http://localhost:3000` dans **Site URL**
   et ajouter `http://localhost:3000/**` dans **Redirect URLs**. Ajouter aussi l'adresse du site une fois en ligne.

Sans compte, l'historique reste dans le navigateur. Avec un compte, il est gardé dans Supabase, et chaque
personne ne voit que ses conversations.

## Activer le mode artiste

1. Dans Supabase, **SQL Editor**, exécuter ces deux fichiers une seule fois, dans cet ordre, après `schema.sql` :
   `supabase/art-mode.sql`, puis `supabase/studio-history.sql`.
2. Vérifier que les deux lignes `CLOUDFLARE_...` sont remplies dans `.env`.

On écrit à Aya comme dans le chat. Gemini lit la conversation, répond, et décide s'il faut dessiner ;
FLUX.2 klein (Cloudflare) dessine alors ses descriptions.

| Ce qu'on demande | Ce qu'Aya fait | Images |
|---|---|---|
| Discuter, demander un avis ou des idées | Elle répond, en regardant le croquis affiché ou le dessin joint | 0 |
| Un croquis : personnage, mains, têtes, décor, objet | 3 propositions (ou moins si on le précise) | 1 à 3 |
| Redessiner une photo ou un croquis dans un autre rendu | Même pose, même cadrage | 1 |
| Comprendre comment un corps est construit | Squelette, volumes et proportions par-dessus le croquis ou la photo | 0 |
| Suivre la pose ou le contour d'une image | 3 propositions dans cette pose, avec un autre personnage | 1 à 3 |
| Modifier un croquis | Une nouvelle version. Le visage d'origine est recollé s'il ne doit pas changer | 1 |

Trois rendus, à choisir sous le message ou à demander en parlant : **Clean** (trait net), **Rough** (crayonné
de construction) et **Mannequin** (base de pose sans visage). Tous sont sans couleurs.

On peut glisser une image depuis l'explorateur de fichiers, ou la coller avec Ctrl+V : dans le chat, dans le studio
et dans My style.

### Modifications proposées et versions

Quand on choisit un croquis, Aya le regarde et propose 2 ou 3 changements en boutons. Un clic dessine le changement
(1 image) ; les propositions sont gratuites. On peut aussi répondre en parlant, ou cliquer sur « It's good ».
Chaque retouche s'ajoute à la bande de versions, sous le croquis : on revient à n'importe laquelle et on repart de là.

### Construction du corps

« How it's built », ou une demande comme « montre-moi son squelette », affiche trois étapes : **Gesture** (ligne
d'action), **Skeleton** (articulations) et **Blocks** (volumes). **Heads** compte les longueurs en têtes. Gemini
situe les articulations et donne 3 conseils ; la page dessine le reste. Un point mal placé se corrige en le glissant.
**Mannequin** redessine ces volumes au propre (1 image). Sans croquis, Aya montre un corps debout de 8 têtes.

### Pose et contour à suivre

Sous une image jointe, trois choix : **Show Aya** (en parler), **Follow pose** ou **Follow outline**. L'aperçu montre
ce qu'Aya va suivre ; il est gratuit. On écrit ensuite qui dessiner, et les propositions gardent la pose.

- **Pose** : les points se déplacent à la souris. MediaPipe les trouve dans le navigateur (environ 20 Mo à charger la
  première fois) ; il ne reconnaît que les photos, donc pour un dessin c'est Gemini qui les cherche, de façon plus
  approximative. FLUX reçoit un mannequin gris dans cette pose : il ignore un squelette en bâtons.
- **Contour** : plus fidèle, silhouette et cadrage compris. **More detail** garde aussi les plis et les motifs. FLUX
  reçoit les traits sur un fond gris flou, qui lui montre ce qui est devant.

Dans « How it's built », **Use this pose** reprend la pose affichée, même corrigée à la main. Sous les propositions,
**Use again** garde le même guide pour un autre personnage, tant que la page reste ouverte.

### My style : la bibliothèque de références

Dans le menu, **My style** garde jusqu'à 40 dessins dont Aya reprend le trait. À l'ajout, Gemini propose des tags
et décrit la façon de dessiner ; les tags se modifient avec le crayon. Pour dessiner, on choisit jusqu'à 4 références
avec « Use this reference », sinon Aya prend celles qui vont le mieux avec la demande. Elles sont réunies sur une
seule planche : FLUX en garde le trait sans recopier les personnages, et un croquis compte toujours une seule image.
Si les références ont un trait en couleurs (crayon rouge ou bleu), le croquis le garde. Une photo est adoucie avant
d'être envoyée, sinon son rendu l'emporte sur le style ; un gros plan du visage part avec elle, pour la ressemblance.
Les dessins doivent être ceux de l'artiste, ou utilisés avec l'accord de leur auteur
quand Aya sera publique.

Au survol d'une proposition, le cœur la garde dans **Sketches** et la corbeille la supprime. Le menu contient
les conversations du studio (épingler, renommer, supprimer) et les croquis gardés. Supprimer une conversation
supprime aussi ses croquis, sauf ceux qui sont gardés.

C'est gratuit jusqu'à environ 90 images par jour ; le compteur repart à minuit (UTC).
Limites : 30 images par personne et 90 au total par jour. Elles se changent dans la fonction `take_art_credit`
de Supabase. Une image refusée par le filtre de Cloudflare est retentée une fois. Une image ratée compte quand même
dans la limite.

## Organisation

| Fichier | Rôle |
|---|---|
| `lib/aya.js` | Chat : personnalité et mémoire |
| `lib/studio.js` | Mode artiste : Aya répond, décide quoi dessiner, propose des changements et décrit les références |
| `lib/anatomy.js` | Articulations d'un personnage et conseils de construction |
| `lib/art.js` | Croquis : les 3 rendus, consignes de lisibilité, limites |
| `lib/services.js` | Appels à Gemini et Cloudflare, modèles, codes d'erreur |
| `server.js` | Serveur local : page et adresses `/api/...` |
| `netlify/functions/aya.js` | Le même chat, une fois en ligne |
| `supabase/schema.sql` | Conversations, images et règles d'accès |
| `supabase/art-mode.sql` | Galerie de croquis et limites par jour |
| `supabase/studio-history.sql` | Conversations du studio, croquis gardés et bibliothèque de style |
| `Html code/js/config.js` | Adresse et clé publique Supabase |
| `Html code/js/api.js` | Envoi des messages et textes d'erreur |
| `Html code/js/store.js` | Historique : navigateur ou compte |
| `Html code/js/auth.js` | Fenêtre de connexion |
| `Html code/js/images.js` | Réduction des images, planche de style, photo adoucie, contour, gros plan du visage |
| `Html code/js/interactions.js` | Interface du chat |
| `Html code/js/studio.js` | Interface du mode artiste |
| `Html code/js/anatomy.js` | Dessin du squelette, des volumes et des proportions |
| `Html code/js/pose.js` | Pose d'une photo, trouvée dans le navigateur |
| `Html code/js/drop.js` | Glisser ou coller une image |
| `Html code/js/studio-library.js` | Bibliothèque « My style » |
| `Html code/js/studio-store.js` | Conversations, croquis et références dans le compte |
| `Html code/js/dom.js` | Boutons et icônes communs au studio |
| `Html code/js/glitch.js` | Transition entre les deux modes |

## Clés

- **Gemini et Cloudflare** : secrètes. Uniquement dans `.env` ou dans les variables d'environnement Netlify.
- **Supabase publishable** : publique, elle peut rester dans le code.
- **Supabase secret / service_role** : ne jamais l'utiliser dans ce projet.

## Avant la mise en ligne

`/.netlify/functions/aya` n'a pas encore de limite d'usage : n'importe qui pourrait épuiser le quota
Gemini. Il faut ajouter une limite par personne avant de publier le site.

Le mode artiste n'a pas encore de fonction Netlify : il ne marche que sur ton ordinateur.

Au niveau gratuit, Google peut utiliser les messages et images envoyés à Gemini pour améliorer ses produits :
ne pas y montrer de planches inédites, et prévenir les visiteurs avant d'ouvrir le site.
