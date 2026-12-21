// Internationalization: every user-facing string the game *generates* lives
// here, in English and Spanish. Player-written text (chat messages, nicknames,
// slug choices) is never translated — those are people, not UI.
//
// Usage: t('join.guest') / t('notice.watered', {who: 'Maple', who2: 'Juniper'})
// Static markup carries data-i18n attributes; applyToDom() refreshes them on
// load and whenever the language changes.

const LANG_KEY = 'dg-lang';

export const LANGS = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
];

const DICT = {
  en: {
    // marketing landing page (/)
    'marketing.title': 'Dome Gardens 🌱 — a cozy multiplayer garden game',
    'marketing.desc':
      'Dome Gardens is a free, cozy multiplayer game about growing gardens under domes and sharing the harvest with neighbors. Play free in your browser, in English or Spanish.',
    'marketing.tagline':
      'Grow a garden under your dome. Share the harvest. Feast together with neighbors.',
    'marketing.kick': 'Yes — this is the dome gardens you were looking for.',
    'marketing.intro':
      'If you have been searching for “dome gardens”, you may come from real gardening: domes in backyards are a lovely, old practice. Here they are a way of life. Dome Gardens is a small, cozy multiplayer game where you build a geodesic dome home, tend a shared garden, and cook together with neighbors — humans and friendly bots — around the world.',
    'marketing.playCta': 'Wander in',
    'marketing.playNote': 'Free to play in your browser — no download needed.',
    'marketing.sceneDesc':
      'A cozy village of geodesic domes and gardens beside a long river that ends in a lake with a rowboat.',
    'marketing.learnCta': 'What happens here?',
    'marketing.live': '{n} neighbors are in the village right now',
    'marketing.livewandered':
      '{n} gardeners have wandered in so far — the village is quiet and ready for you.',
    'marketing.featTitle': 'A neighborhood, not a leaderboard',
    'marketing.featGardenT': 'Grow together',
    'marketing.featGardenD':
      'Plant, water and harvest plots around your dome. Neighbors help each other grow; crops never wither, so there is no punishment for living your life.',
    'marketing.featDomeT': 'Domes & flags',
    'marketing.featDomeD':
      'Paint your dome, hang your flag, leave notes and gifts at a neighbor’s door. Every dome flies gold until you customize it.',
    'marketing.featFeastT': 'Feasts & recipes',
    'marketing.featFeastD':
      'Cook communal meals at the pagoda pot — chowder, riverside rice — and sit down to feast when the pot is ready.',
    'marketing.featRiverT': 'River, lake & rowboats',
    'marketing.featRiverD':
      'Fish the long river north of the village, borrow a rowboat from the lake shore, and watch the bobber dip.',
    'marketing.featMarketT': 'A market that runs on sharing',
    'marketing.featMarketD':
      'Bushels are earned by giving: donating, gifting, watering a neighbor’s garden. Spend them at the stalls, or steward a recipe board.',
    'marketing.featNeighborT': 'Neighbors, human & bot',
    'marketing.featNeighborD':
      'Play with friends, or wander among bot neighbors who greet you, chat, fish and attend feasts. Chat works in both languages.',
    'marketing.howTitle': 'How it works',
    'marketing.how1T': 'Pick a name',
    'marketing.how1D':
      'Guests wander in with a nickname in one tap. An account (email magic link, no password) keeps your garden across devices.',
    'marketing.how2T': 'Wander in',
    'marketing.how2D':
      'The whole game is your browser — phone, tablet or laptop. No install, no store, no account required to play.',
    'marketing.how3T': 'Tend your plot',
    'marketing.how3D':
      'Walk up to your garden, tap a square, plant and water. Harvests flow to the commons; cookbooks and feasts grow from there.',
    'marketing.faqTitle': 'Questions neighbors ask',
    'marketing.faq1Q': 'Is it free?',
    'marketing.faq1A':
      'Yes — all of it. No ads, no purchases, no premium tier. The game runs on a small cloud bill and neighbor goodwill.',
    'marketing.faq2Q': 'Do I need to download anything?',
    'marketing.faq2A':
      'Nothing. Open the page and wander in; it also installs as an app on your phone if you like (Add to Home Screen).',
    'marketing.faq3Q': 'What is a dome garden, really?',
    'marketing.faq3A':
      'In the real world, a dome in a garden is a geodesic structure people build for plants, art or shelter. In Dome Gardens it is your home and your greenhouse at once — the game’s whole premise is that domes are places to grow things together.',
    'marketing.footer':
      'Dome Gardens — a small independent game, made with care for cozy neighborhoods.',
    'marketing.langLabel': 'Language',
    'marketing.ossTitle': 'Open source, cozy forever',
    'marketing.ossBody':
      'Dome Gardens is open source on GitHub — read the code, file a kind issue, or fork the village. Run your own private Dome Gardens on your own hardware: one Docker container on a home server, a private-cloud VM, or an on-prem box. The self-hosting guide walks through it.',
    'marketing.ossCta': 'View the code on GitHub',
    'marketing.selfhostCta': 'Read the self-hosting guide',
    'marketing.returning':
      'Returning neighbor — taking you back to your garden…',
    // join screen
    'join.tagline': 'grow food, share it, feast together 🌱',
    'join.guestLabel': 'What should neighbors call you?',
    'join.guestPlaceholder': 'e.g. Maple',
    'join.guestBtn': 'Wander in',
    'join.or': '— or —',
    'join.signInTitle': 'Sign in',
    'join.signInHint': 'Already a neighbor? We email you a magic link. No password, ever.',
    'join.signUpTitle': 'Sign up',
    'join.signUpHint': 'New here? Pick a name; we email you a magic link.',
    'join.nameLabel': 'Name neighbors will see',
    'join.namePlaceholder': 'e.g. Grace',
    'join.emailLabel': 'Your email',
    'join.emailPlaceholder': 'you@example.com',
    'join.signInBtn': '✉️ Sign in',
    'join.signUpBtn': '✉️ Create account',
    'join.footer': 'Guests can play right away. An account keeps your garden across devices — and earns you a story board.',
    'join.back': '← back',
    'join.langLabel': 'Language',
    // sign-in / sign-up feedback
    'auth.needEmail': 'Pop your email in first. 📮',
    'auth.sending': 'Sending…',
    'auth.sent': 'Link sent! Check your email — it works once, for 15 minutes. 💌',
    'auth.sentDev': 'Dev mode: the link is in the server log. (Set RESEND_API_KEY for real email.)',
    'auth.signedIn': 'Signed in — welcome back. 💌',
    'auth.errEmail': 'That email does not look quite right.',
    'auth.errNoAccount':
      'That email does not have an account yet — create one first. 🌱',
    'auth.errEmailExists':
      'That email already has a character — sign in instead. 💌',
    'auth.errNameTaken':
      'That name is already a neighbor — pick a different name, or use the email you signed up with before.',
    'auth.errSend': 'Hmm, could not send the link. Give it a minute and try again.',
    'auth.errToken': 'Hmm, that sign-in link did not work. Try requesting a new one.',
    'auth.errExpired': 'That sign-in link expired — request a fresh one from your profile. 💌',
    'auth.errOffice': 'Could not reach the neighborhood office. Try again?',
    'auth.nameNeeded': 'Pick a name for your account first. 🌱',
    // HUD
    'hud.recipes': 'Recipes',
    'hud.commons': 'Commons',
    'hud.shed': 'Shed',
    'hud.market': 'Market',
    'hud.cookbook': 'Cookbook',
    'hud.dome': 'Dome',
    'hud.me': 'Me',
    'hud.help': 'Help',
    'hud.recenter': 'Recenter camera',
    'hud.chat': 'Chat',
    'hud.chatPlaceholder': 'say something kind…',
    'hud.send': 'Send',
    'hud.emoteWave': 'Wave',
    'hud.emoteHeart': 'Heart',
    'hud.emoteDish': 'Share a dish',
    'hud.exitDome': '🚪 step outside',
    'hud.hunger': '🍽️ {n}/10',
    'pier.title': 'The pier 🎣',
    'pier.hint':
      "Cast off when you're ready — or scatter a seed and watch the shy ones come closer.",
    'pier.cast': 'Cast off 🎣',
    'pier.feed': 'Feed the fish 🌾 (1 seed)',
    'toast.fed': 'The fish gather where you fed — luckier casts for five minutes. 🌾',
    'inv.fish': '🐟 ×{n}',
    'err.feed-no-seeds': 'No seeds to spare for the fish today — the shed restocks daily 🛖',
    'hud.enterDome': '🏡 step inside',
    'hud.visitDome': '🚪 visit {name}',
    // inventory chips
    'inv.seeds': '🌰 {crop} seeds ×{n}',
    'inv.can': '🚿 can',
    'inv.shovel': '⛏️ shovel',
    'inv.basketEmpty': '🧺 basket empty — the shed has seeds!',
    // generic
    'common.close': 'Close',
    'common.cancel': 'Cancel',
    'common.you': 'you',
    'common.aNeighbor': 'a neighbor',
    'common.harvests': 'harvests',
    'common.donated': 'donated',
    // shed panel
    'shed.title': 'The shared shed 🛖',
    'shed.hint':
      "Take what you need — a daily ration of seeds per crop, and tools are always on loan. Neighbors can gift seeds and tools too.",
    'shed.ration': "Today's seed ration",
    'shed.tools': 'Tools',
    'shed.take': 'Take ({n} left today)',
    'shed.restock': 'Ration restocks tomorrow',
    'shed.youHold': 'you hold {n}',
    'shed.borrow': 'Borrow (free, always)',
    'shed.borrowAnother': 'Borrow another',
    'shed.youHave': 'you have one 💛',
    'shed.noneYet': 'none yet',
    'shed.donateBtn': 'Give 1 to the shed 💛',
    'shed.stashRow': '{crop} seeds ×{n} — from neighbors',
    'shed.takeStash': 'Take 1',
    'profile.hunger': '🍽️ hungriness {n}/10 — a seat at a feast eases it',
    'notice.feastFed': '{who} feasted at the table — hungriness eased. 🍲',
    'notice.wavedIn': '👋 {who} waved {newbie} in — welcome, neighbor!',
    'notice.slugClaimed': 'Slug claimed — {slug} is yours! 🔗',
    'notice.domeInvite': '👋 {who} invited {name} to their dome — tap their dome to visit! 💛',
    'hint.hungerFeast': 'Your hungriness eases at a feast table 🍲',
    'celebrate.tada': '✨ {what} is ready! 🎉',
    'err.no-feast': 'No feast is cooking right now — the recipe book comes first. 📖',
    'notice.shedDonated': '{who} stocked the shed with {n} {crop} seed{s}. 💛',
    'err.shed-empty': 'That shelf is empty — neighbors restock it. 🛖',
    'err.not-invited': 'Only neighbors invited in can step inside — say hi first! 💛',
    // market panel
    'market.title': 'Neighborhood market 🏪',
    'market.hint':
      'Fair prices, honest quantities. Bushels 🌾 are earned by sharing — never by winning.',
    'market.myStall': 'My stall',
    'market.atStalls': 'At the stalls',
    'market.myBasket': 'My basket',
    'market.myOrders': 'My orders',
    'market.pledgeBtn': '🏪 Set up my stall (take the pledge)',
    'market.pickCrop': 'Pick a crop from your basket to list it.',
    'market.listBtn': 'List at my stall',
    'market.myListings': 'My listings',
    'market.incoming': 'Incoming orders',
    'market.deliver': 'Deliver 🚶',
    'market.cancelRefund': 'Cancel + refund',
    'market.delivered': 'delivered ✅',
    'market.cancelled': 'cancelled ↩️',
    'market.stallsEmpty': 'The stalls are empty right now — be the first!',
    'market.inBasket': 'In basket ({n})',
    'market.addToBasket': 'Add to basket',
    'market.total': 'Total: {n} 🌾',
    'market.youHave': '(you have {n})',
    'market.placeOrder': 'Place order',
    'market.noOrders': 'No orders yet — the stalls await.',
    'market.waiting': 'waiting for delivery…',
    'market.allTheyHave': 'That is all they have!',
    'market.copied': 'Profile link copied — go make a friend! 🔗',
    'market.claimFirst': 'Claim a slug first! 🌱',
    'market.wheatX': '{n} × {crop} = {price} 🌾',
    // recipes panel
    'recipes.title': 'Recipe book',
    'recipes.hint':
      'Big meals need ingredients from several gardens. Contribute what you can — never required, always celebrated.',
    'recipes.gardensIn': '🌱 {n} of {m} gardens in',
    'recipes.everyGarden': '🌱 every garden has contributed — thank you, neighbors!',
    'recipes.startFeast': 'Start the feast! 🎉',
    'recipes.onStove': 'On the stove… gather at the table! 🍲',
    'recipes.cookingLeft': 'on the stove — ready in {s}s',
    'recipes.give': 'Give 1 {crop}',
    'recipes.youDropped': '🧺 you dropped off: {items}',
    'recipes.takeBack': 'Take back {n} {crop}',
    'recipes.noIngredients': 'Harvest or visit the shed 🛖 for ingredients.',
    // commons panel
    'commons.title': 'Neighborhood commons',
    'commons.hint': 'Donations are gifts, not debts. Share what you have; take what you need.',
    'commons.donate': 'Donate 1',
    'commons.shared': '🧺 {n} shared · you hold {m}',
    // cookbook panel
    'cookbook.title': 'Neighborhood cookbook',
    'cookbook.hint': 'Meals this neighborhood cooked together.',
    'cookbook.empty': 'Nothing cooked together yet — the first feast is waiting.',
    'cookbook.cookedBy': 'cooked together by {names}',
    // profile panel
    'profile.title': 'Your profile 👤',
    'profile.hint': 'Your name, pronouns, and look — shown to the neighborhood.',
    'profile.name': 'Name',
    'profile.pronouns': 'Pronouns',
    'profile.outfit': 'Outfit',
    'profile.skin': 'Skin',
    'profile.save': 'Save ✨',
    'profile.account': 'Your account',
    'profile.accountHint':
      'Sign in with a magic link to keep your garden across devices, claim a slug, and unlock your story board.',
    'profile.signInBtn': 'Email me a link 🕊️',
    'profile.slugLabel': 'Your public slug',
    'profile.slugPlaceholder': 'e.g. grace',
    'profile.claim': 'Claim',
    'profile.copyLink': '🔗 Copy profile link',
    'profile.slugHint': 'Friends who open your link join right next to you.',
    'profile.story': 'Your story 📖',
    'profile.feasts': '🍲 {n} feasts',
    'profile.harvests': '🌾 {n} harvests',
    'profile.donated': '🧺 {n} donated',
    'profile.given': '📖 {n} ingredients given',
    'profile.fish': '🎣 {n} fish{rares}',
    'profile.fishRares': ' ({n} rare)',
    'profile.noFeasts': 'No feasts yet — the kitchen is warm and waiting.',
    'profile.helpedBy': 'Neighbors who helped you',
    'profile.helped': "Neighbors you've helped",
    'profile.nobodyYet': 'Nobody yet — everyone starts somewhere. 💛',
    'profile.noHelpYet': 'No gifts or garden visits yet.',
    'profile.language': 'Language / Idioma',
    'profile.identity': 'You are {name} · neighbor #{id}',
    'profile.welcomeBack': 'Welcome back — you are playing as your account character "{name}". 💛',
    'profile.suffixGuest':
      '"{wanted}" was already a neighbor here — you are playing as "{got}". Pick another name, or sign in with your email to continue as your character.',
    // paint panel
    'paint.title': 'Paint your dome',
    'paint.hint':
      'Your dome flies the gold flag — that is home! Pick a color, or wrap it in a photo from your camera roll.',
    'boat.borrowed': 'You borrow the rowboat 🚣 — the lake is yours for a while.',
    'boat.docked': 'The rowboat waits at its mooring ⚓',
    'boat.taken': 'Someone is already out on the water 🚣',
    'boat.closer': 'The rowboat is moored a little farther off — walk closer 🚣',
    'paint.flagTitle': 'Your flag 🚩',
    'paint.flagPhoto': '📷 Fly an image…',
    'paint.flagPlain': 'Plain flag',
    'paint.fromPhoto': '📷 From a photo…',
    'paint.backToPlain': 'Back to plain',
    'paint.sparkle': 'Your dome sparkles with your photo! 🎨',
    'paint.tooBig': 'That photo is too big — try a smaller one.',
    'paint.didNotStick': 'Hmm, the photo did not stick.',
    // feedback panel
    'feedback.title': 'Provide feedback 💌',
    'feedback.hint': "What's confusing? What's cozy? The neighborhood grows on notes like these.",
    'feedback.placeholder': 'I think the pumpkins could…',
    'feedback.send': 'Send it off 🕊️',
    'feedback.thanks': 'Thank you — the neighborhood read your note. 💌',
    'feedback.needText': 'Write a little note first! 💌',
    'feedback.writeFirst': 'Write a little note first! 💌',
    // help panel
    'help.title': 'Welcome to the neighborhood ❓',
    'help.domeTitle': '🏡 Which dome is mine?',
    'help.domeBody':
      'Yours flies a gold flag and has a little sign by the garden. Paint it however you like with the 🎨 Dome button.',
    'help.gardenTitle': '🌱 Tending your garden',
    'help.gardenBody':
      'Walk up to your plot and tap a square: empty squares let you choose a crop, thirsty ones get watered (growth goes 25% faster), and a golden ring means it is ready — tap to harvest. Crops never wither; come back whenever.',
    'help.shedTitle': '🛖 The shared shed',
    'help.shedBody':
      'Planting uses seeds, tending uses a watering can and a shovel — all from the shed by the plaza (or the 🛖 Shed button). Every neighbor starts with a starter kit; the shed gives a daily seed ration per crop, and tools are always free to borrow. Harvests give back a seed, so gardens keep themselves going.',
    'help.tapTitle': '✨ Things to tap',
    'help.tapBody':
      'Anything interactive gets a pulsing golden ring and a hint when you are near: your garden squares, the shed, the kitchen, the picnic table — and neighbors (tap a person to gift them crops, seeds, or a tool).',
    'help.commonsTitle': '🧺 The commons',
    'help.commonsBody':
      'Harvests past your basket’s cap flow to the commons all by themselves. You can also donate on purpose with 🧺 Commons. The shelf by the kitchen fills up as the pile grows — that’s everyone’s abundance.',
    'help.marketTitle': '🍲 Cooking together',
    'help.marketBody':
      'Big recipes need ingredients from several different gardens — no one can do it alone. In 📖 Recipes, press Give to drop food off for a meal: it stays listed on the card ("you dropped off…") and you can take it back any time before the cook starts. When the board is complete, anyone can start the feast. Gather at the picnic table while it cooks, then find it in the ✨ Cookbook with everyone credited.',
    'help.fishTitle': '🎣 Hills, streams & fishing',
    'help.fishBody':
      'Wander past the gardens and you will find hills and a stream winding through them. Wooden docks 🎣 mark the fishing spots: tap one to cast, wait for the bobber, and tap when it dips. Minnows, perch, trout, catfish — and rumors of a golden koi (and the occasional old boot). Your catches join your story board. No fish is ever lost; no tap is ever wrong.',
    'help.helpTitle': '💛 Helping neighbors',
    'help.helpBody':
      "Visit a neighbor's garden and tap a thirsty square to water it for them — a kindness that costs nothing but a stroll. You can also gift crops, seeds, or tools (tap a person), drop food off for a communal recipe, or donate to the commons. Neighbors' thanks show up in the feed.",
    'help.neighborsTitle': '💛 Neighbors',
    'help.neighborsBody':
      'Say hi in 💬 chat, emote with 👋 💛 🍲, and gift crops straight to a neighbor. Bot neighbors tend gardens and help at the commons too — the world is never quiet.',
    'help.cameraTitle': '🎥 Camera',
    'help.cameraBody':
      'Drag anywhere else (right side on touch, or with a mouse) to look around, pinch or scroll to zoom, and 🧭 eases you back to the classic view.',
    'help.walkTitle': '🚶 Walking around',
    'help.walkBody':
      'On a phone or tablet, use the 🚶 walk pad in the bottom-left corner — press and drag toward where you want to go. On a keyboard, WASD or arrow keys work too. Movement always follows the screen: up is up.',
    'help.cta': "Let's garden!",
    // fishing minigame
    'fish.waiting': '🎣 …the bobber is very still…',
    'fish.bite': "❗ TAP! Something's biting!",
    'fish.early': 'Too early — you startled it. 😅',
    'fish.missed': 'It slipped away… the pond keeps its secrets. 🌱',
    'fish.caught': '🎣 You caught a {name}!{rare}',
    'fish.rare': ' ✨',
    'fish.boot': '🥾 You reeled in an old boot! The pond respects your honesty.',
    // server event notices (key + params)
    'notice.wanderedIn': '{who} wandered in. 🌱',
    'notice.watered': '💧 {who} watered {who2}’s garden. Thank you!',
    'notice.gifted': '{who} gifted {what} to a neighbor. 💛',
    'notice.giftCrop': '{who} gifted {n} {crop} to a neighbor. 💛',
    'notice.giftSeed': '{who} gifted {n} {crop} seeds to a neighbor. 💛',
    'notice.giftTool': '{who} gifted {n} {tool} to a neighbor. 💛',
    'notice.caught': '🎣 {who} caught a {what}!',
    'notice.helpingCommons': '{who} is helping at the commons. 💛',
    'notice.feastStarted': '🍲 {who} started a feast — gather at the table!',
    'notice.feastEnded': '✨ {what} is in the neighborhood cookbook!',
    'notice.reconnecting': 'Reconnecting… your garden waits. 🌱',
    // crop picker + pledge + gift panels
    'crop.title': 'Plant something',
    'crop.notNow': 'Not now',
    'crop.noSeeds': 'no seeds — the shed restocks daily 🛖',
    'pledge.title': "The grower's pledge 🌱",
    'pledge.hint': 'Every stall-keeper in this neighborhood promises:',
    'pledge.btn': 'I promise 🌱',
    'pledge.line1': 'Share the harvest, not just the leftovers.',
    'pledge.line2': 'Fair prices, honest quantities.',
    'pledge.line3': 'Kindness at every stall.',
    'gift.title': 'Share with {name}',
    'gift.hint': 'Gifts are optional and never expected — just joy.',
    // market bulletin lines
    'bulletin.hungry':
      '📋 The neighborhood is hungry for {crop} — {recipe} would love some. List surplus at your stall!',
    'bulletin.plentiful': '🧺 {crop} is plentiful right now ({n} at the stalls).',
    'bulletin.commonsHeavy': '🌾 The commons shelf is heavy with {crop} — generous neighbors!',
    'bulletin.quiet': '🏪 The market is quiet — set up a stall and share this season’s surplus!',
    // error codes (server sends code; client translates)
    'err.default': 'Something nudged that aside.',
    'err.not-ready': 'Not ready yet — it will get there. 🌱',
    'err.already-watered': 'Already watered today.',
    'err.bad-crop': 'Unknown crop.',
    'err.bad-cell': 'Pick one of the plot squares.',
    'err.not-enough': 'Not enough in your basket for that.',
    'err.no-neighbor': 'That neighbor is not around.',
    'err.unknown-recipe': 'Unknown recipe.',
    'err.not-cookable': 'Not enough contributions yet — neighbors are on it.',
    'err.already-cooking': 'That meal is already on the stove.',
    'err.too-much': 'That is more than the recipe needs.',
    'err.crop-not-needed': 'That crop is not part of this recipe.',
    'err.bad-count': 'How many? A number, please.',
    'err.nickname-required': 'A nickname, first!',
    'err.no-seeds': 'No seeds for that — the shared shed has a daily ration! 🛖',
    'err.no-can': 'You need a watering can — borrow one at the shed. 🛖',
    'err.no-shovel': 'You need a shovel — the shed lends one. 🛖',
    'err.ration-empty': 'That ration is empty until tomorrow — the shed restocks daily.',
    'err.already-have': 'You are already carrying one of those.',
    'err.bad-item': 'The shed did not recognize that.',
    'err.bad-gift': 'That is not a gift-able thing.',
    'err.bad-tool': 'The shed did not recognize that tool.',
    'err.bad-color': 'Pick a color from the palette.',
    'err.name-taken':
      'That name is already a neighbor — pick a different one, or sign in with your email to continue as your existing character.',
    'err.bad-nickname': 'Hmm, that name has characters we cannot show. Try again?',
    'err.slow-down': 'One link at a time — give it a minute and ask again.',
    'err.invalid-token': 'That sign-in link is not valid. Request a fresh one?',
    'err.expired': 'That link expired (they last 15 minutes). Request a fresh one?',
    'err.account-required': 'Sign in with email first to claim your slug. 💌',
    'err.reserved-slug': 'That slug is reserved by the neighborhood itself — try another.',
    'err.bad-slug': 'Slugs are 3–20 characters: letters, numbers, and dashes.',
    'err.slug-taken': 'That slug already belongs to a neighbor.',
    'err.slug-locked': 'Slugs are forever once claimed — yours is safe. 🔗',
    'profile.claimed': 'Claimed ✓',
    'err.bad-fish': 'The pond did not recognize that catch. 🐟',
    'err.unknown-kind': 'Hmm, not sure about that.',
    'err.no-plot': 'You do not have a plot yet.',
    'err.cell-busy': 'Something is already growing there.',
    'err.empty-cell': 'Nothing planted in that spot yet.',
    'err.chat-slow': 'Take a breath — try again in a moment.',
    // walk hints
    'hint.closer': 'Walk a little closer. 🚶',
    'hint.closerPlot': 'Walk a little closer to tend that plot. 🌱',
    'hint.neighborGarden': "That's {name}'s garden — tap them to share, or say hi! 💛",
    'hint.growing': 'Still growing — it will get there. 🌱',
    'hint.needCan': 'You need a watering can — the shed lends one! 🛖',
    'hint.tendSquare': '🌱 tap to tend this square',
    'hint.waterFor': '💧 tap to water {name}’s garden',
    'hint.shed': '🛖 tap the shed — seeds & tools',
    'hint.market': '🏪 tap the market stall — trade surplus',
    'hint.kitchen': '🍲 tap the kitchen — recipe book',
    'hint.tableFeast': '🍲 the feast is cooking — gather!',
    'hint.table': '🎉 feasts happen at this table',
    'hint.shareWith': '💛 tap {name} to share',
    // misc toasts
    'toast.photoDone': 'Your dome sparkles with your photo! 🎨',
    'toast.walkPad': 'Walk with the 🚶 pad (bottom-left), or WASD on a keyboard.',
    'toast.lookAround': 'Drag anywhere else to look around — 🧭 eases you home. 🎥',
    'toast.tapSquare': 'Tap a garden square to plant, water, or harvest. 🌱',
    'toast.paintDome': 'Your dome flies the gold flag. Paint it with 🎨 Dome!',
    'toast.saved': 'Saved ✨',
    'toast.noChange': 'Nothing changed — your look is already you. 💛',
    'toast.lookGood': 'Looking good! ✨',
    'toast.insideDome': 'Welcome inside! Look around, then step outside with 🚪.',
    'toast.bushe': '+{n} 🌾 for sharing!',
    // extra dynamic strings (panels + notices)
    'chat.welcome': 'Welcome to the neighborhood, {name}! 💛',
    'chat.welcomeBack': 'Welcome back, {name} — good to see you again! 💛',
    'notice.delivered': '🧺 {who} delivered {n} {crop} to {who2}.',
    'notice.wateredYou': 'You watered {who}’s garden for them. 💧💛',
    'banner.cooking': 'is cooking — {who}gather at the picnic table!',
    'market.bushels': '🌾 {n} bushels',
    'market.steward': '{tier} steward',
    'market.unlist': 'Unlist',
    'market.row': '{crop} ×{count} — {price} 🌾 each',
    'market.orderWants': '🧺 {buyer} wants {count} {crop} ({price} 🌾)',
    'market.orderRow': '{crop} ×{count} from {producer} — {price} 🌾',
    'market.basketRow': '{crop} ×{qty} — {price} 🌾',
    'recipes.youGave': '(you: {n})',
    'recipes.waitingGardens':
      'Almost! Waiting for {n} more {g} to drop off ingredients… (a neighbor or bot will catch up soon)',
    'gift.one': 'Gift 1',
    'gift.oneSeed': 'Gift 1 seed',
    'gift.tool': 'Gift it',
    'gift.empty':
      'Your basket and shed are empty right now — garden a little, then come back with something to share. 💛',
    'gift.inviteDome': 'Invite to my dome 💛',
    'neighbor.title': '🏡 {name}',
    'neighbor.gift': 'Share something 💛',
    'neighbor.invite': 'Invite to my dome 💛',
    'neighbor.whisper': 'Whisper 💬',
    'dm.title': 'Whisper with {name}',
    'toast.dm': '💬 {name} whispered — tap them, then Whisper, to read it.',
    'gift.invitedSent': 'Invitation sent to {name} 💛',
    'common.none': 'none',
    'cookbook.neighborhood': 'the neighborhood',
    // neighbor chatter (bots chat through keys so it translates)
    'bot.askCrop':
      "Hi {name}! I'm gathering {n} {crop} for the {recipe} — your basket has some, right? 💛",
    'bot.hi': 'Hi {name}! Welcome to the neighborhood 💛',
    'bot.helloBack': 'Hi {name}! Good to see you again 💛',
    'bot.echo': '"{text}" — yes! 💛',
    'bot.cropYes': 'I could use some {crop} too — grow lots! 🌱',
    'feedback.err': 'Hmm, the note did not send. Try again?',
    'hint.walkToShare': 'Walk up to your neighbor to share. 💛',
    'hint.feastNear': 'Gather close — the feast is almost ready! 🍲',
    'hint.tableInfo':
      'The picnic table — feasts happen here when a recipe is complete. 🎉',
    'hint.seatTap':
      '🍲 You take a seat at the pagoda table — hungriness eases when the meal is ready.',
    'hint.insideTap':
      'Cozy. Drag to look around; 🚪 steps outside whenever you like.',
    'neighbor.leaveNote': '📜 Leave a note',
    'inv.soup': '🍲 {n}',
    'hud.soupHint': 'Tap to eat a warm bowl 🍲',
    'toast.soupEaten': '🍲 Warm soup — hungriness eased.',
    'gift.door': '🚪',
    'gift.doorHint': 'Leave at their door — it waits until they return',
    'gift.doorLeft': '🎁 Left at {name}\'s door — it waits for them to come back.',
    'notice.giftArrived': '🎁 {who} left you a gift — check your basket!',
    'err.door-full': 'Their doorstep is already piled with gifts 💛',
    'err.eat-no-soup': 'No soup in your basket — a feast leaves bowls behind.',
    'bot.whereIsInner': '🏡 {name}\'s dome is on the inner ring, near the plaza — look for their nameplate above it!',
    'bot.whereIsMiddle': '🏡 {name}\'s dome is on the middle ring — look for their nameplate above it!',
    'bot.whereIsOuter': '🏡 {name}\'s dome is on the outer ring, past the hills — look for their nameplate above it!',
    'bot.whereYou': '🏡 Your dome flies the gold flag — your nameplate says (you)!',
    'bot.whoAsked': 'I\'m not sure who you mean — try a neighbor\'s name? 💛',
    'note.title': 'Leave a note at {name}\'s garden',
    'note.hint': 'Short and sweet — 140 characters of kindness.',
    'note.save': 'Pin it up 📌',
    'note.empty': 'Write a few words first.',
    'note.left': '📜 You pinned a note at {name}\'s garden.',
    'toast.noteLeft': '{who} left a note at your garden. 📜',
    'shed.cropSeeds': '{crop} seeds',
    'shed.toolCan': 'Watering can',
    'shed.toolShovel': 'Shovel',
    'market.helpingActs': '{n} helping acts',
    'common.theFeast': 'The feast',
  },

  es: {
    // marketing landing page (/)
    'marketing.title': 'Dome Gardens 🌱 — un juego acogedor de jardines multijugador',
    'marketing.desc':
      'Dome Gardens es un juego acogedor y multijugador sobre cultivar jardines bajo domos y compartir la cosecha con los vecinos. Juega gratis en tu navegador, en inglés o español.',
    'marketing.tagline':
      'Cultiva un jardín bajo tu domo. Comparte la cosecha. Come en festín con los vecinos.',
    'marketing.kick': 'Sí — este es el dome garden que buscabas.',
    'marketing.intro':
      'Si has buscado «dome gardens», quizá llegas desde la jardinería real: los domos en los patios son una práctica hermosa y antigua. Aquí son una forma de vida. Dome Gardens es un pequeño juego acogedor multijugador donde construyes una casa domo geodésica, cuidas un jardín compartido y cocinas con vecinos — personas y bots amables — de todo el mundo.',
    'marketing.playCta': 'Entrar a pasear',
    'marketing.playNote': 'Gratis, en el navegador — sin descargas.',
    'marketing.sceneDesc':
      'Un pueblo acogedor de domos geodésicos y jardines junto a un río largo que termina en un lago con un bote.',
    'marketing.learnCta': '¿Qué pasa aquí?',
    'marketing.live': '{n} vecinos están en el pueblo ahora mismo',
    'marketing.livewandered':
      'Hasta {n} jardineros han entrado a pasear; el pueblo está tranquilo y listo para ti.',
    'marketing.featTitle': 'Un barrio, no una tabla de posiciones',
    'marketing.featGardenT': 'Cultivar juntos',
    'marketing.featGardenD':
      'Siembra, riega y cosecha lotes alrededor de tu domo. Los vecinos se ayudan a crecer; los cultivos nunca se secan, así que no hay castigo por vivir la vida.',
    'marketing.featDomeT': 'Domos y banderas',
    'marketing.featDomeD':
      'Pinta tu domo, cuelga tu bandera, deja notas y regalos en la puerta de un vecino. Cada domo vuela en dorado hasta que lo personalizas.',
    'marketing.featFeastT': 'Festines y recetas',
    'marketing.featFeastD':
      'Cocina comidas comunales en la olla de la pagoda — caldos, arroz ribereño — y siéntate al festín cuando la olla esté lista.',
    'marketing.featRiverT': 'Río, lago y botes',
    'marketing.featRiverD':
      'Pesca en el largo río al norte del pueblo, toma un bote remable de la orilla del lago y mira bajar el bobber.',
    'marketing.featMarketT': 'Un mercado que funciona compartiendo',
    'marketing.featMarketD':
      'Los bushels se ganan compartiendo: donando, regalando, regando el jardín de un vecino. Úsalos en los puestos o administra un tablero de recetas.',
    'marketing.featNeighborT': 'Vecinos, personas y bots',
    'marketing.featNeighborD':
      'Juega con amistades, o pasea entre vecinos bot que te saludan, chat, pescan y asisten a los festines. El chat funciona en los dos idiomas.',
    'marketing.howTitle': 'Cómo funciona',
    'marketing.how1T': 'Elige un nombre',
    'marketing.how1D':
      'Los invitados entran con un apodo en un toque. Una cuenta (enlace mágico por correo, sin contraseña) conserva tu jardín entre dispositivos.',
    'marketing.how2T': 'Entra a pasear',
    'marketing.how2D':
      'Todo el juego es tu navegador — teléfono, tableta o laptop. Sin instalar, sin tiendas, sin cuenta para jugar.',
    'marketing.how3T': 'Cuida tu lote',
    'marketing.how3D':
      'Acércate a tu jardín, toca un cuadro, siembra y riega. Las cosechas fluyen al commons; los recetarios y los festines crecen a partir de ahí.',
    'marketing.faqTitle': 'Preguntas que hacen los vecinos',
    'marketing.faq1Q': '¿Es gratis?',
    'marketing.faq1A':
      'Sí — todo. Sin anuncios, sin compras, sin nivel premium. El juego corre con una pequeña factura de nube y la buena voluntad de los vecinos.',
    'marketing.faq2Q': '¿Necesito descargar algo?',
    'marketing.faq2A':
      'Nada. Abre la página y entra; también se instala como app en el teléfono si te gusta (Añadir a la pantalla de inicio).',
    'marketing.faq3Q': '¿Qué es un dome garden, de verdad?',
    'marketing.faq3A':
      'En el mundo real, un domo en un jardín es una estructura geodésica que la gente construye para plantas, arte o refugio. En Dome Gardens es tu casa y tu invernadero a la vez — la premisa del juego es que los domos son lugares para crecer juntos.',
    'marketing.footer':
      'Dome Gardens — un juego pequeño e independiente, hecho con cuidado para barrios acogedores.',
    'marketing.langLabel': 'Idioma',
    'marketing.ossTitle': 'Código abierto, acogedor para siempre',
    'marketing.ossBody':
      'Dome Gardens es código abierto en GitHub — lee el código, abre un issue amable o bifurca el pueblo. Corre tu propio Dome Gardens privado en tu propio hardware: un contenedor Docker en un servidor casero, una VM de nube privada o una máquina on-prem. La guía de autoalojamiento te lleva paso a paso.',
    'marketing.ossCta': 'Ver el código en GitHub',
    'marketing.selfhostCta': 'Leer la guía de autoalojamiento',
    'marketing.returning':
      'Vecino que vuelve — te llevamos de regreso a tu jardín…',
    'join.tagline': 'cultiva, comparte y festín juntos 🌱',
    'join.guestLabel': '¿Cómo deben llamarte los vecinos?',
    'join.guestPlaceholder': 'p. ej. Arce',
    'join.guestBtn': 'Entrar a pasear',
    'join.or': '— o —',
    'join.signInTitle': 'Iniciar sesión',
    'join.signInHint':
      '¿Ya eres vecino? Te enviamos un enlace mágico por correo. Sin contraseña, nunca.',
    'join.signUpTitle': 'Crear cuenta',
    'join.signUpHint': '¿Nuevo aquí? Elige un nombre; te enviamos un enlace mágico.',
    'join.nameLabel': 'Nombre que verán los vecinos',
    'join.namePlaceholder': 'p. ej. Grace',
    'join.emailLabel': 'Tu correo',
    'join.emailPlaceholder': 'tu@ejemplo.com',
    'join.signInBtn': '✉️ Iniciar sesión',
    'join.signUpBtn': '✉️ Crear cuenta',
    'join.footer':
      'Los invitados pueden jugar de inmediato. Una cuenta guarda tu jardín en todos tus dispositivos — y desbloquea tu panel de historias.',
    'join.back': '← volver',
    'join.langLabel': 'Idioma',
    'auth.needEmail': 'Pon primero tu correo. 📮',
    'auth.sending': 'Enviando…',
    'auth.sent':
      '¡Enlace enviado! Revisa tu correo — funciona una sola vez, por 15 minutos. 💌',
    'auth.sentDev':
      'Modo dev: el enlace está en el registro del servidor. (Configura RESEND_API_KEY para correo real.)',
    'auth.signedIn': 'Sesión iniciada — bienvenido de nuevo. 💌',
    'auth.errEmail': 'Ese correo no parece correcto.',
    'auth.errNoAccount': 'Ese correo aún no tiene cuenta — crea una primero. 🌱',
    'auth.errEmailExists': 'Ese correo ya tiene un personaje — inicia sesión en su lugar. 💌',
    'auth.errNameTaken':
      'Ese nombre ya es de un vecino — elige otro, o usa el correo con el que te registraste antes.',
    'auth.errSend': 'No pudimos enviar el enlace. Espera un minuto e inténtalo de nuevo.',
    'auth.errToken': 'Ese enlace no funcionó. Pide uno nuevo.',
    'auth.errExpired': 'Ese enlace expiró — pide uno nuevo desde tu perfil. 💌',
    'auth.errOffice': 'No pudimos contactar al vecindario. ¿Intentar de nuevo?',
    'auth.nameNeeded': 'Elige primero un nombre para tu cuenta. 🌱',
    'hud.recipes': 'Recetas',
    'hud.commons': 'Comedor',
    'hud.shed': 'Cobertizo',
    'hud.market': 'Mercado',
    'hud.cookbook': 'Recetario',
    'hud.dome': 'Cúpula',
    'hud.me': 'Yo',
    'hud.help': 'Ayuda',
    'hud.recenter': 'Centrar cámara',
    'hud.chat': 'Chat',
    'hud.chatPlaceholder': 'di algo amable…',
    'hud.send': 'Enviar',
    'hud.emoteWave': 'Saludar',
    'hud.emoteHeart': 'Corazón',
    'hud.emoteDish': 'Compartir un plato',
    'hud.exitDome': '🚪 salir afuera',
    'hud.hunger': '🍽️ {n}/10',
    'pier.title': 'El muelle 🎣',
    'pier.hint': 'Lanza cuando quieras — o esparce una semilla y mira acercarse a los tímidos.',
    'pier.cast': 'Lanzar 🎣',
    'pier.feed': 'Alimentar a los peces 🌾 (1 semilla)',
    'toast.fed': 'Los peces se reúnen donde alimentaste — lanzas con suerte por cinco minutos. 🌾',
    'inv.fish': '🐟 ×{n}',
    'err.feed-no-seeds': 'Hoy no hay semillas que sobrar — el cobertizo repone a diario 🛖',
    'hud.enterDome': '🏡 entrar',
    'hud.visitDome': '🚪 visitar a {name}',
    'inv.seeds': '🌰 semillas de {crop} ×{n}',
    'inv.can': '🚿 regadera',
    'inv.shovel': '⛏️ pala',
    'inv.basketEmpty': '🧺 cesta vacía — ¡el cobertizo tiene semillas!',
    'common.close': 'Cerrar',
    'common.cancel': 'Cancelar',
    'common.you': 'tú',
    'common.aNeighbor': 'un vecino',
    'common.harvests': 'cosechas',
    'common.donated': 'donado',
    'shed.title': 'El cobertizo compartido 🛖',
    'shed.hint':
      'Toma lo que necesites — una ración diaria de semillas por cultivo, y las herramientas siempre se piden prestadas. Los vecinos también pueden regalar semillas y herramientas.',
    'shed.ration': 'Ración de semillas de hoy',
    'shed.tools': 'Herramientas',
    'shed.take': 'Tomar (quedan {n} hoy)',
    'shed.restock': 'La ración se repone mañana',
    'shed.youHold': 'tienes {n}',
    'shed.borrow': 'Pedir prestado (gratis, siempre)',
    'shed.borrowAnother': 'Pedir otra',
    'shed.youHave': 'tienes una 💛',
    'shed.noneYet': 'ninguna aún',
    'shed.donateBtn': 'Dar 1 al cobertizo 💛',
    'shed.stashRow': 'semillas de {crop} ×{n} — de los vecinos',
    'shed.takeStash': 'Tomar 1',
    'profile.hunger': '🍽️ hambrecita {n}/10 — un asiento en un festín la calma',
    'notice.feastFed': '{who} comió en la mesa — la hambrecita se calmó. 🍲',
    'notice.wavedIn': '👋 {who} le dio la bienvenida a {newbie} — ¡qué bien que llegas!',
    'notice.slugClaimed': 'Slug reclamado — ¡{slug} es tuyo! 🔗',
    'notice.domeInvite': '👋 {who} invitó a {name} a su cúpula — ¡toca su cúpula para visitar! 💛',
    'hint.hungerFeast': 'Tu hambrecita se calma en la mesa de un festín 🍲',
    'celebrate.tada': '✨ ¡{what} está lista! 🎉',
    'err.no-feast': 'Ningún festín se está cocinando — primero el libro de recetas. 📖',
    'notice.shedDonated': '{who} llenó el cobertizo con {n} {sem} de {crop}. 💛',
    'err.shed-empty': 'Ese estante está vacío — los vecinos lo reponen. 🛖',
    'err.not-invited': 'Solo entran los vecinos invitados — ¡saluda primero! 💛',
    'market.title': 'Mercado del vecindario 🏪',
    'market.hint':
      'Precios justos, cantidades honestas. Las espigas 🌾 se ganan compartiendo — nunca ganando.',
    'market.myStall': 'Mi puesto',
    'market.atStalls': 'En los puestos',
    'market.myBasket': 'Mi cesta',
    'market.myOrders': 'Mis pedidos',
    'market.pledgeBtn': '🏪 Montar mi puesto (hacer la promesa)',
    'market.pickCrop': 'Elige un cultivo de tu cesta para ponerlo a la venta.',
    'market.listBtn': 'Vender en mi puesto',
    'market.myListings': 'Mis anuncios',
    'market.incoming': 'Pedidos entrantes',
    'market.deliver': 'Entregar 🚶',
    'market.cancelRefund': 'Cancelar + reembolso',
    'market.delivered': 'entregado ✅',
    'market.cancelled': 'cancelado ↩️',
    'market.stallsEmpty': 'Los puestos están vacíos — ¡sé el primero!',
    'market.inBasket': 'En la cesta ({n})',
    'market.addToBasket': 'Añadir a la cesta',
    'market.total': 'Total: {n} 🌾',
    'market.youHave': '(tienes {n})',
    'market.placeOrder': 'Hacer pedido',
    'market.noOrders': 'Sin pedidos aún — los puestos esperan.',
    'market.waiting': 'esperando entrega…',
    'market.allTheyHave': '¡Eso es todo lo que tienen!',
    'market.copied': '¡Enlace de perfil copiado — ve a hacerte un amigo! 🔗',
    'market.claimFirst': '¡Reclama un slug primero! 🌱',
    'market.wheatX': '{n} × {crop} = {price} 🌾',
    'recipes.title': 'Libro de recetas',
    'recipes.hint':
      'Las comidas grandes necesitan ingredientes de varios jardines. Aporta lo que puedas — nunca es obligatorio, siempre se celebra.',
    'recipes.gardensIn': '🌱 {n} de {m} jardines aportando',
    'recipes.everyGarden': '🌱 todos los jardines han aportado — ¡gracias, vecinos!',
    'recipes.startFeast': '¡Empezar el festín! 🎉',
    'recipes.onStove': 'En la estufa… ¡reúnanse en la mesa! 🍲',
    'recipes.cookingLeft': 'en la estufa — lista en {s}s',
    'recipes.give': 'Dar 1 {crop}',
    'recipes.youDropped': '🧺 dejaste: {items}',
    'recipes.takeBack': 'Recoger {n} {crop}',
    'recipes.noIngredients': 'Cosecha o visita el cobertizo 🛖 para conseguir ingredientes.',
    'commons.title': 'Comedor del vecindario',
    'commons.hint':
      'Las donaciones son regalos, no deudas. Comparte lo que tengas; toma lo que necesites.',
    'commons.donate': 'Donar 1',
    'commons.shared': '🧺 {n} compartidos · tienes {m}',
    'cookbook.title': 'Recetario del vecindario',
    'cookbook.hint': 'Comidas que este vecindario cocinó junto.',
    'cookbook.empty': 'Nada cocinado junto aún — el primer festín espera.',
    'cookbook.cookedBy': 'cocinado junto por {names}',
    'profile.title': 'Tu perfil 👤',
    'profile.hint': 'Tu nombre, pronombres y aspecto — visibles para el vecindario.',
    'profile.name': 'Nombre',
    'profile.pronouns': 'Pronombres',
    'profile.outfit': 'Apariencia',
    'profile.skin': 'Piel',
    'profile.save': 'Guardar ✨',
    'profile.account': 'Tu cuenta',
    'profile.accountHint':
      'Inicia sesión con un enlace mágico para guardar tu jardín en todos tus dispositivos, reclamar un slug y desbloquear tu panel de historias.',
    'profile.signInBtn': 'Envíame un enlace 🕊️',
    'profile.slugLabel': 'Tu slug público',
    'profile.slugPlaceholder': 'p. ej. grace',
    'profile.claim': 'Reclamar',
    'profile.copyLink': '🔗 Copiar enlace de perfil',
    'profile.slugHint': 'Los amigos que abran tu enlace se unirán justo a tu lado.',
    'profile.story': 'Tu historia 📖',
    'profile.feasts': '🍲 {n} festines',
    'profile.harvests': '🌾 {n} cosechas',
    'profile.donated': '🧺 {n} donados',
    'profile.given': '📖 {n} ingredientes dados',
    'profile.fish': '🎣 {n} peces{rares}',
    'profile.fishRares': ' ({n} raros)',
    'profile.noFeasts': 'Sin festines aún — la cocina está tibia y esperando.',
    'profile.helpedBy': 'Vecinos que te ayudaron',
    'profile.helped': 'Vecinos a los que ayudaste',
    'profile.nobodyYet': 'Nadie aún — todos empezamos en algún sitio. 💛',
    'profile.noHelpYet': 'Sin regalos ni visitas de jardín aún.',
    'profile.language': 'Language / Idioma',
    'profile.identity': 'Eres {name} · vecino #{id}',
    'profile.welcomeBack':
      'Bienvenido de nuevo — juegas como tu personaje de cuenta "{name}". 💛',
    'profile.suffixGuest':
      '"{wanted}" ya era un vecino aquí — juegas como "{got}". Elige otro nombre, o inicia sesión con tu correo para continuar como tu personaje.',
    'paint.title': 'Pinta tu cúpula',
    'paint.hint':
      'Tu cúpula ondea la bandera dorada — ¡ese es tu hogar! Elige un color, o envuélvela en una foto de tu cámara.',
    'boat.borrowed': 'Tomas el bote 🚣 — el lago es tuyo por un rato.',
    'boat.docked': 'El bote espera en su amarre ⚓',
    'boat.taken': 'Ya hay alguien remando allí 🚣',
    'boat.closer': 'El bote está un poco más lejos — acércate 🚣',
    'paint.flagTitle': 'Tu bandera 🚩',
    'paint.flagPhoto': '📷 Volar una imagen…',
    'paint.flagPlain': 'Bandera lisa',
    'paint.fromPhoto': '📷 De una foto…',
    'paint.backToPlain': 'Volver a liso',
    'paint.sparkle': '¡Tu cúpula brilla con tu foto! 🎨',
    'paint.tooBig': 'Esa foto es demasiado grande — prueba una más pequeña.',
    'paint.didNotStick': 'Hmm, la foto no se quedó.',
    'feedback.title': 'Enviar comentarios 💌',
    'feedback.hint':
      '¿Qué confunde? ¿Qué es acogedor? El vecindario crece con notas como estas.',
    'feedback.placeholder': 'Creo que las calabazas podrían…',
    'feedback.send': 'Enviarla 🕊️',
    'feedback.thanks': 'Gracias — el vecindario leyó tu nota. 💌',
    'feedback.needText': '¡Escribe primero una notita! 💌',
    'feedback.writeFirst': '¡Escribe primero una notita! 💌',
    'help.title': 'Bienvenido al vecindario ❓',
    'help.domeTitle': '🏡 ¿Cuál cúpula es la mía?',
    'help.domeBody':
      'La tuya ondea una bandera dorada y tiene un letrero junto al jardín. Píntala como quieras con el botón 🎨 Cúpula.',
    'help.gardenTitle': '🌱 Cuidar tu jardín',
    'help.gardenBody':
      'Acércate a tu parcela y toca un cuadro: los vacíos te dejan elegir un cultivo, los sedientos se riegan (crecen 25% más rápido), y un anillo dorado significa que está listo — toca para cosechar. Los cultivos nunca se marchitan; vuelve cuando quieras.',
    'help.shedTitle': '🛖 El cobertizo compartido',
    'help.shedBody':
      'Plantar usa semillas, cuidar usa regadera y pala — todo en el cobertizo junto a la plaza (o el botón 🛖 Cobertizo). Cada vecino empieza con un kit inicial; el cobertizo da una ración diaria de semillas por cultivo, y las herramientas siempre se piden gratis. Las cosechas devuelven una semilla, así los jardines se mantienen solos.',
    'help.tapTitle': '✨ Qué tocar',
    'help.tapBody':
      'Todo lo interactivo recibe un anillo dorado pulsante y una pista cuando estás cerca: tus cuadros del jardín, el cobertizo, la cocina, la mesa de picnic — y los vecinos (toca a una persona para regalarle cultivos, semillas o herramientas).',
    'help.commonsTitle': '🧺 El comedor',
    'help.commonsBody':
      'Las cosechas que pasan el tope de tu cesta van al comedor solas. También puedes donar a propósito con 🧺 Comedor. El estante junto a la cocina se llena conforme crece la pila — ¡esa es la abundancia de todos!',
    'help.marketTitle': '🍲 Cocinar juntos',
    'help.marketBody':
      'Las recetas grandes necesitan ingredientes de varios jardines distintos — nadie puede hacerlo en solitario. En 📖 Recetas, pulsa Dar para dejar comida para una comida: queda listada en la tarjeta ("dejaste…") y puedes recogerla cuando quieras antes de que empiece a cocinarse. Cuando el tablero está completo, cualquiera puede empezar el festín. Reúnanse en la mesa de picnic mientras cocina, y luego lo encontrarás en el ✨ Recetario con todos los créditos.',
    'help.fishTitle': '🎣 Colinas, arroyos y pesca',
    'help.fishBody':
      'Pasa junto a los jardines y encontrarás colinas y un arroyo serpenteando entre ellas. Muelles de madera 🎣 marcan los puntos de pesca: toca uno para lanzar, espera al flotador y toca cuando se hunda. Pececillos, percas, truchas, bagres — y rumores de una carpa dorada (y la bota vieja de vez en cuando). Tus capturas se suman a tu panel de historias. Ningún pez se pierde; ningún toque está mal.',
    'help.helpTitle': '💛 Ayudar a los vecinos',
    'help.helpBody':
      'Visita el jardín de un vecino y toca un cuadro sediento para regarlo por él — una bondad que solo cuesta un paseo. También puedes regalar cultivos, semillas o herramientas (toca a una persona), dejar comida para una receta comunal, o donar al comedor. Los agradecimientos aparecen en el registro.',
    'help.neighborsTitle': '💛 Vecinos',
    'help.neighborsBody':
      'Saluda en el 💬 chat, emotea con 👋 💛 🍲 y regala cultivos directamente a un vecino. Los vecinos bot también cuidan jardines y ayudan en el comedor — el mundo nunca está en silencio.',
    'help.cameraTitle': '🎥 Cámara',
    'help.cameraBody':
      'Arrastra en cualquier otro lugar (lado derecho en táctil, o con el ratón) para mirar alrededor, pellizca o desplaza para acercar, y 🧭 te devuelve a la vista clásica.',
    'help.walkTitle': '🚶 Cómo caminar',
    'help.walkBody':
      'En teléfono o tablet, usa la almohadilla 🚶 en la esquina inferior izquierda — pulsa y arrastra hacia donde quieras ir. Con teclado, WASD o las flechas también funcionan. El movimiento siempre sigue la pantalla: arriba es arriba.',
    'help.cta': '¡A jardinar!',
    'fish.waiting': '🎣 …el flotador está muy quieto…',
    'fish.bite': '❗ ¡TOCA! Algo está picando!',
    'fish.early': 'Demasiado pronto — lo asustaste. 😅',
    'fish.missed': 'Se escapa… el estanque guarda sus secretos. 🌱',
    'fish.caught': '¡🎣 ¡Capturaste un/a {name}!{rare}',
    'fish.rare': ' ✨',
    'fish.boot': '🥾 ¡Sacaste una bota vieja! El estanque respeta tu honestidad.',
    'notice.wanderedIn': '{who} llegó a pasear. 🌱',
    'notice.watered': '💧 {who} regó el jardín de {who2}. ¡Gracias!',
    'notice.gifted': '{who} regaló {what} a un vecino. 💛',
    'notice.giftCrop': '{who} regaló {n} {crop} a un vecino. 💛',
    'notice.giftSeed': '{who} regaló {n} semillas de {crop} a un vecino. 💛',
    'notice.giftTool': '{who} regaló {n} {tool} a un vecino. 💛',
    'notice.caught': '¡🎣 {who} capturó un/a {what}!',
    'notice.helpingCommons': '{who} está ayudando en el comedor. 💛',
    'notice.feastStarted': '🍲 {who} empezó un festín — ¡reúnanse en la mesa!',
    'notice.feastEnded': '✨ ¡{what} está en el recetario del vecindario!',
    'notice.reconnecting': 'Reconectando… tu jardín espera. 🌱',
    'crop.title': 'Plantar algo',
    'crop.notNow': 'Ahora no',
    'crop.noSeeds': 'sin semillas — el cobertizo repone a diario 🛖',
    'pledge.title': 'La promesa del cultivador 🌱',
    'pledge.hint': 'Cada puesto de este vecindario promete:',
    'pledge.btn': 'Lo prometo 🌱',
    'pledge.line1': 'Compartir la cosecha, no solo las sobras.',
    'pledge.line2': 'Precios justos, cantidades honestas.',
    'pledge.line3': 'Amabilidad en cada puesto.',
    'gift.title': 'Compartir con {name}',
    'gift.hint': 'Los regalos son opcionales y nunca se esperan — solo alegría.',
    'bulletin.hungry':
      '📋 Al vecindario le falta {crop} — ¡a {recipe} le encantaría! Vende tu excedente en tu puesto.',
    'bulletin.plentiful': '🧺 {crop} sobra ahora mismo ({n} en los puestos).',
    'bulletin.commonsHeavy': '🌾 El estante del comedor se llena de {crop} — ¡vecinos generosos!',
    'bulletin.quiet': '🏪 El mercado está tranquilo — monta un puesto y comparte el excedente de la temporada.',
    'err.default': 'Algo lo apartó con suavidad.',
    'err.not-ready': 'Aún no está listo — lo estará. 🌱',
    'err.already-watered': 'Ya regado hoy.',
    'err.bad-crop': 'Cultivo desconocido.',
    'err.bad-cell': 'Elige uno de los cuadros de la parcela.',
    'err.not-enough': 'No tienes suficiente en la cesta para eso.',
    'err.no-neighbor': 'Ese vecino no está por aquí.',
    'err.unknown-recipe': 'Receta desconocida.',
    'err.not-cookable': 'Faltan aportaciones — los vecinos están en eso.',
    'err.already-cooking': 'Esa comida ya está en la estufa.',
    'err.too-much': 'Eso es más de lo que la receta necesita.',
    'err.crop-not-needed': 'Ese cultivo no forma parte de esta receta.',
    'err.bad-count': '¿Cuántos? Un número, por favor.',
    'err.nickname-required': '¡Un apodo, primero!',
    'err.no-seeds': 'Sin semillas de eso — ¡el cobertizo tiene ración diaria! 🛖',
    'err.no-can': 'Necesitas una regadera — pide una prestada en el cobertizo. 🛖',
    'err.no-shovel': 'Necesitas una pala — el cobertizo presta. 🛖',
    'err.ration-empty': 'Esa ración se vacía hasta mañana — el cobertizo repone a diario.',
    'err.already-have': 'Ya llevas una de esas.',
    'err.bad-item': 'El cobertizo no reconoció eso.',
    'err.bad-gift': 'Eso no se puede regalar.',
    'err.bad-tool': 'El cobertizo no reconoció esa herramienta.',
    'err.bad-color': 'Elige un color de la paleta.',
    'err.name-taken':
      'Ese nombre ya es de un vecino — elige otro, o inicia sesión con tu correo para continuar como tu personaje.',
    'err.bad-nickname': 'Hmm, ese nombre tiene caracteres que no podemos mostrar. ¿Otro?',
    'err.slow-down': 'Un enlace a la vez — espera un minuto y pídelo de nuevo.',
    'err.invalid-token': 'Ese enlace no es válido. ¿Pides uno nuevo?',
    'err.expired': 'Ese enlace expiró (durán 15 minutos). ¿Pides uno nuevo?',
    'err.account-required': 'Inicia sesión con correo primero para reclamar tu slug. 💌',
    'err.reserved-slug': 'Ese slug está reservado por el vecindario — prueba otro.',
    'err.bad-slug': 'Los slugs son de 3–20 caracteres: letras, números y guiones.',
    'err.slug-taken': 'Ese slug ya pertenece a un vecino.',
    'err.slug-locked': 'Los slugs son para siempre una vez reclamados — el tuyo está a salvo. 🔗',
    'profile.claimed': 'Reclamado ✓',
    'err.bad-fish': 'El estanque no reconoció esa captura. 🐟',
    'err.unknown-kind': 'Hmm, no estoy seguro de eso.',
    'err.no-plot': 'Aún no tienes parcela.',
    'err.cell-busy': 'Ya algo está creciendo ahí.',
    'err.empty-cell': 'Nada plantado en ese sitio aún.',
    'err.chat-slow': 'Respira — inténtalo de nuevo en un momento.',
    'hint.closer': 'Acércate un poco más. 🚶',
    'hint.closerPlot': 'Acércate un poco para cuidar esa parcela. 🌱',
    'hint.neighborGarden': 'El jardín de {name} — ¡tócalo para compartir, o saluda! 💛',
    'hint.growing': 'Aún crece — llegará. 🌱',
    'hint.needCan': 'Necesitas una regadera — ¡el cobertizo presta! 🛖',
    'hint.tendSquare': '🌱 toca para cuidar este cuadro',
    'hint.waterFor': '💧 toca para regar el jardín de {name}',
    'hint.shed': '🛖 toca el cobertizo — semillas y herramientas',
    'hint.market': '🏪 toca el puesto del mercado — intercambia excedente',
    'hint.kitchen': '🍲 toca la cocina — libro de recetas',
    'hint.tableFeast': '🍲 el festín se está cocinando — ¡reúnanse!',
    'hint.table': '🎉 los festines ocurren en esta mesa',
    'hint.shareWith': '💛 toca a {name} para compartir',
    'toast.photoDone': '¡Tu cúpula brilla con tu foto! 🎨',
    'toast.walkPad': 'Camina con la almohadilla 🚶 (abajo a la izquierda), o WASD con teclado.',
    'toast.lookAround':
      'Arrastra en cualquier otro lado para mirar — 🧭 te trae de vuelta. 🎥',
    'toast.tapSquare': 'Toca un cuadro del jardín para plantar, regar o cosechar. 🌱',
    'toast.paintDome': 'Tu cúpula ondea la bandera dorada. ¡Píntala con 🎨 Cúpula!',
    'toast.saved': 'Guardado ✨',
    'toast.noChange': 'Nada cambió — tu estilo ya es tú. 💛',
    'toast.lookGood': '¡Te ves genial! ✨',
    'toast.insideDome': '¡Bienvenido! Mira alrededor y sal con 🚪 cuando quieras.',
    'toast.bushe': '¡+{n} 🌾 por compartir!',
    'chat.welcome': '¡Bienvenido al vecindario, {name}! 💛',
    'chat.welcomeBack': '¡Bienvenido de vuelta, {name} — qué gusto verte otra vez! 💛',
    'notice.delivered': '🧺 {who} entregó {n} {crop} a {who2}.',
    'notice.wateredYou': 'Regaste el jardín de {who}. 💧💛',
    'banner.cooking': 'se está cocinando — {who}¡reúnanse en la mesa de picnic!',
    'market.bushels': '🌾 {n} espigas',
    'market.steward': 'administrador {tier}',
    'market.unlist': 'Quitar anuncio',
    'market.row': '{crop} ×{count} — {price} 🌾 c/u',
    'market.orderWants': '🧺 {buyer} quiere {count} {crop} ({price} 🌾)',
    'market.orderRow': '{crop} ×{count} de {producer} — {price} 🌾',
    'market.basketRow': '{crop} ×{qty} — {price} 🌾',
    'recipes.youGave': '(tú: {n})',
    'recipes.waitingGardens':
      '¡Casi! Esperando {n} {g} más para dejar ingredientes… (un vecino o bot llegará pronto)',
    'gift.one': 'Regalar 1',
    'gift.oneSeed': 'Regalar 1 semilla',
    'gift.tool': 'Regalarla',
    'gift.empty':
      'Tu cesta y el cobertizo están vacíos ahora mismo — jardina un poco y vuelve con algo para compartir. 💛',
    'gift.inviteDome': 'Invitar a mi cúpula 💛',
    'neighbor.title': '🏡 {name}',
    'neighbor.gift': 'Compartir algo 💛',
    'neighbor.invite': 'Invitar a mi cúpula 💛',
    'neighbor.whisper': 'Susurrar 💬',
    'dm.title': 'Susurro con {name}',
    'toast.dm': '💬 {name} susurró — tócalo y elige Susurrar para leerlo.',
    'gift.invitedSent': 'Invitación enviada a {name} 💛',
    'common.none': 'ninguno',
    'cookbook.neighborhood': 'el vecindario',
    'bot.askCrop':
      '¡Hola {name}! Estoy juntando {n} {crop} para la {recipe} — ¿tienes en tu cesta? 💛',
    'bot.hi': '¡Hola {name}! Bienvenido al vecindario 💛',
    'bot.helloBack': '¡Hola {name}! Qué gusto verte otra vez 💛',
    'bot.echo': '«{text}» — ¡sí! 💛',
    'bot.cropYes': 'Yo también necesitaría {crop} — ¡cultiva mucho! 🌱',
    'feedback.err': 'Hmm, la nota no se envió. ¿Intentar de nuevo?',
    'hint.walkToShare': 'Acércate a tu vecino para compartir. 💛',
    'hint.feastNear': 'Acércate — ¡el festín está casi listo! 🍲',
    'hint.tableInfo': 'La mesa de picnic — aquí ocurren los festines cuando una receta está completa. 🎉',
    'hint.seatTap':
      '🍲 Tomas asiento en la mesa de la pagoda — la hambrecita se calma al estar lista la comida.',
    'hint.insideTap':
      'Acogedor. Arrastra para mirar alrededor; 🚪 sale cuando quieras.',
    'neighbor.leaveNote': '📜 Dejar una nota',
    'inv.soup': '🍲 {n}',
    'hud.soupHint': 'Toca para tomar un plato caliente 🍲',
    'toast.soupEaten': '🍲 Sopa calientita — la hambrecita se calma.',
    'gift.door': '🚪',
    'gift.doorHint': 'Déjala en su puerta — esperará hasta que vuelva',
    'gift.doorLeft': '🎁 Dejaste algo en la puerta de {name} — lo esperan hasta que vuelva.',
    'notice.giftArrived': '🎁 {who} te dejó un regalo — ¡revisa tu cesta!',
    'err.door-full': 'Su puerta ya está llena de regalos 💛',
    'err.eat-no-soup': 'No hay sopa en tu cesta — un festín deja platos.',
    'bot.whereIsInner': '🏡 ¡La cúpula de {name} está en el anillo interior, junto a la plaza — busca su placa arriba!',
    'bot.whereIsMiddle': '🏡 ¡La cúpula de {name} está en el anillo del medio — busca su placa arriba!',
    'bot.whereIsOuter': '🏡 ¡La cúpula de {name} está en el anillo exterior, más allá de las colinas — busca su placa arriba!',
    'bot.whereYou': '🏡 ¡Tu cúpula luce la bandera dorada — tu placa dice (tú)!',
    'bot.whoAsked': 'No estoy segura de a quién te refieres — ¿prueba con el nombre de un vecino? 💛',
    'note.title': 'Deja una nota en el jardín de {name}',
    'note.hint': 'Breve y dulce: 140 caracteres de amabilidad.',
    'note.save': 'Fijarla 📌',
    'note.empty': 'Escribe unas palabras primero.',
    'note.left': '📜 Fijaste una nota en el jardín de {name}.',
    'toast.noteLeft': '{who} dejó una nota en tu jardín. 📜',
    'shed.cropSeeds': 'semillas de {crop}',
    'shed.toolCan': 'Regadera',
    'shed.toolShovel': 'Pala',
    'market.helpingActs': '{n} actos de ayuda',
    'common.theFeast': 'El festín',
  },
};

// Content names — the game's own vocabulary (crops, recipes, fish, ranks,
// paint colors). Keyed by id so language can swap them without touching
// shared/ data. `fallback` covers anything missing.
const CONTENT = {
  crop: {
    herb: { en: 'Herbs', es: 'Hierbas' },
    fish: { en: 'Fish', es: 'Pescado' },
    soup: { en: 'Soup', es: 'Sopa' },
    wheat: { en: 'Wheat', es: 'Trigo' },
    carrot: { en: 'Carrots', es: 'Zanahorias' },
    tomato: { en: 'Tomatoes', es: 'Tomates' },
    pumpkin: { en: 'Pumpkins', es: 'Calabazas' },
  },
  recipe: {
    'neighborhood-soup': {
      en: 'Neighborhood Soup',
      es: 'Sopa del vecindario',
      desc: {
        en: 'A gentle start: tomatoes and wheat from two gardens, simmered together.',
        es: 'Un comienzo suave: tomates y trigo de dos jardines, cocidos a fuego lento.',
      },
    },
    'garden-pot-pie': {
      en: 'Garden Pot Pie',
      es: 'Empanada del jardín',
      desc: {
        en: 'Carrots, pumpkins and herbs — a golden pie from three gardens.',
        es: 'Zanahorias, calabazas y hierbas — una empanada dorada de tres jardines.',
      },
    },
    'harvest-feast': {
      en: 'Harvest Feast',
      es: 'Festín de la cosecha',
      desc: {
        en: 'The big one: wheat, tomatoes and carrots from every garden, shared at the long table.',
        es: 'El grande: trigo, tomates y zanahorias de todos los jardines, compartidos en la mesa larga.',
      },
    },
    'harbor-chowder': {
      en: 'Harbor Chowder',
      es: 'Guiso del puerto',
      desc: {
        en: 'Fish from the pier and tomatoes from the garden — a briny hug in a bowl.',
        es: 'Pescado del muelle y tomates del jardín — un abrazo salobre en un plato.',
      },
    },
    'riverside-rice': {
      en: 'Riverside Rice Bowl',
      es: 'Tazón del arroyo',
      desc: {
        en: 'Fish, herbs and wheat simmered together beside the stream.',
        es: 'Pescado, hierbas y trigo cocidos a fuego lento junto al arroyo.',
      },
    },
  },
  fish: {
    minnow: { en: 'Minnow', es: 'Pececillo' },
    perch: { en: 'Perch', es: 'Perca' },
    trout: { en: 'Trout', es: 'Trucha' },
    catfish: { en: 'Catfish', es: 'Bagre' },
    koi: { en: 'Golden Koi', es: 'Carpa dorada' },
    boot: { en: 'Old Boot', es: 'Bota vieja' },
  },
  tier: {
    seedling: { en: 'Seedling', es: 'Germén' },
    sprout: { en: 'Sprout', es: 'Brote' },
    bloom: { en: 'Bloom', es: 'Flor' },
    harvest: { en: 'Harvest', es: 'Cosecha' },
  },
  domeColor: {
    cream: { en: 'Cream', es: 'Crema' },
    turquoise: { en: 'Turquoise', es: 'Turquesa' },
    seafoam: { en: 'Seafoam', es: 'Verde marina' },
    gold: { en: 'Gold', es: 'Dorado' },
    peach: { en: 'Peach', es: 'Durazno' },
    coral: { en: 'Coral', es: 'Coral' },
    sky: { en: 'Sky', es: 'Cielo' },
    sage: { en: 'Sage', es: 'Salvia' },
  },
};

/** Localized content name; `fallback` is used when the id is unknown. */
export function content(kind, id, fallback = '') {
  const entry = CONTENT[kind]?.[id];
  if (!entry) return fallback;
  return entry[getLang()] ?? entry.en ?? fallback;
}

/** Localized recipe description (recipes carry their own desc in CONTENT). */
export function recipeDesc(id, fallback = '') {
  const entry = CONTENT.recipe?.[id];
  if (!entry?.desc) return fallback;
  return entry.desc[getLang()] ?? entry.desc.en ?? fallback;
}

/** Does the current language table define this key? */
export function has(key) {
  const table = DICT[getLang()] || DICT.en;
  return key in table || key in DICT.en;
}

let lang = null;

function detectLang() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  // Read the browser's locale list in preference order; first supported wins.
  const langs =
    nav && nav.languages && nav.languages.length ? nav.languages : [nav?.language || 'en'];
  for (const l of langs) {
    const code = String(l).toLowerCase();
    if (code.startsWith('es')) return 'es';
    if (code.startsWith('en')) return 'en';
  }
  return 'en';
}

export function getLang() {
  if (!lang) {
    lang =
      (typeof localStorage !== 'undefined' && localStorage.getItem(LANG_KEY)) || detectLang();
    if (!DICT[lang]) lang = 'en';
  }
  return lang;
}

export function setLang(next) {
  if (!DICT[next]) return;
  lang = next;
  if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, next);
  applyToDom();
}

/** Translate a key with optional {param} interpolation. */
export function t(key, params = {}) {
  const table = DICT[getLang()] || DICT.en;
  let str = table[key] ?? DICT.en[key] ?? key;
  return str.replace(/\{(\w+)\}/g, (m, name) =>
    params[name] !== undefined ? String(params[name]) : m
  );
}

/** Refresh every [data-i18n] / [data-i18n-ph] element (static markup). */
export function applyToDom(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.getAttribute('data-i18n'));
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    el.setAttribute('aria-label', t(el.getAttribute('data-i18n-title')));
  }
  for (const el of root.querySelectorAll('[data-i18n-ph]')) {
    el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
  }
}

export const LOCALE_TAG = { en: 'en', es: 'es' };