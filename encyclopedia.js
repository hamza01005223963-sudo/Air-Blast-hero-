/* In-game reference. Text is deliberately separate from gameplay state:
   opening or browsing this view never changes the current game state. */
(function () {
  "use strict";
  const I18N = window.ABH_I18N;
  const FACTS = [
    { id: "overview", label: ["نظرة عامة", "Overview", "Resumen", "Vue d’ensemble", "Panoramica"], text: [
      ["Air Blast Adventure هي لعبة أكشن ومنصات ثنائية الأبعاد. لا يوجد زر قفز: الحركة والاندفاع الهوائي هما أساس التنقل.", "النسخة الظاهرة في شاشة المعلومات تعرض 22.3؛ تقرير Phase 1 يصف نسخة العمل v88."],
      ["Air Blast Adventure is a 2D action-platform game. There is no jump button: movement and Air Blast are the core traversal tools.", "The existing info screen displays version 22.3; the Phase 1 audit identifies the working copy as v88."],
      ["Air Blast Adventure es un juego de acción y plataformas 2D. No hay botón de salto: el movimiento y Air Blast son las herramientas principales.", "La pantalla de información existente muestra la versión 22.3; la auditoría de la fase 1 identifica la copia de trabajo como v88."],
      ["Air Blast Adventure est un jeu d’action-platforme en 2D. Il n’y a pas de bouton de saut : le déplacement et Air Blast sont les outils principaux.", "L’écran d’information affiche la version 22.3 ; l’audit de la phase 1 indique que la copie de travail est v88."],
      ["Air Blast Adventure è un gioco d’azione e piattaforme 2D. Non c’è un pulsante salto: movimento e Air Blast sono gli strumenti principali.", "La schermata informazioni mostra la versione 22.3; l’audit della fase 1 identifica la copia di lavoro come v88."]
    ]},
    { id: "controls", label: ["التحكم", "Controls", "Controles", "Commandes", "Comandi"], text: [
      ["لوحة المفاتيح: الحركة بالأسهم أو WASD؛ Air Blast بالمسافة أو J؛ إطلاق السلاح بـ F أو K أو Ctrl؛ داش بـ Shift أو E أو X؛ اختيار الأسلحة 1–4؛ Q لتبديل السلاح؛ T لوضع المخطط؛ I للشنطة؛ Esc للإيقاف/الاستئناف.", "على اللمس: عصا الحركة وأزرار الفعل على الشاشة. ظهورها يتبع اكتشاف اللمس أو إعداد أزرار اللمس."],
      ["Keyboard: move with arrows or WASD; Air Blast with Space or J; fire with F, K or Ctrl; dash with Shift, E or X; select weapons with 1–4; Q cycles weapons; T toggles planner view; I opens the bag; Esc pauses/resumes.", "Touch: use the on-screen movement stick and action buttons. Their visibility follows touch detection or the touch-controls setting."],
      ["Teclado: muévete con flechas o WASD; Air Blast con Espacio o J; dispara con F, K o Ctrl; dash con Shift, E o X; elige armas con 1–4; Q cambia de arma; T activa el mapa; I abre la mochila; Esc pausa/reanuda.", "Pantalla táctil: joystick y botones de acción en pantalla. Su visibilidad depende de la detección táctil o del ajuste correspondiente."],
      ["Clavier : déplacement avec les flèches ou WASD ; Air Blast avec Espace ou J ; tir avec F, K ou Ctrl ; dash avec Maj, E ou X ; armes avec 1–4 ; Q change d’arme ; T ouvre le plan ; I ouvre le sac ; Échap met en pause/reprend.", "Écran tactile : joystick et boutons d’action à l’écran. Leur affichage dépend de la détection tactile ou du réglage."],
      ["Tastiera: movimento con frecce o WASD; Air Blast con Spazio o J; spara con F, K o Ctrl; dash con Maiusc, E o X; armi con 1–4; Q cambia arma; T apre la mappa; I apre lo zaino; Esc mette in pausa/riprende.", "Touch: joystick e pulsanti azione sullo schermo. La loro visibilità dipende dal rilevamento touch o dall’impostazione."]
    ]},
    { id: "vitals", label: ["الصحة والطاقة والضرر والشفاء", "Health, energy, damage & healing", "Salud, energía, daño y curación", "Santé, énergie, dégâts et soins", "Salute, energia, danni e cure"], text: [
      ["الصحة الأساسية 100 والطاقة الأساسية 100. الطاقة تتجدد بمعدل 22 في الثانية؛ Energy Pulse تستهلك 5 وتسبب 25 ضررًا أساسيًا. لمس العدو يسبب 15 ضررًا، والسقوط 25. بعد تلقي الضرر توجد حصانة 0.9 ثانية. معزز Heal يعيد الصحة إلى الحد الأقصى فورًا." , "ترقية الصحة والطاقة تضيف 15 لكل مستوى (حتى 4 مستويات). ترقية الضرر تضيف 4 لضرر النبضة لكل مستوى."],
      ["Base health and energy are 100 each. Energy regenerates at 22 per second; Energy Pulse costs 5 and deals 25 base damage. Enemy contact deals 15 damage and falling deals 25. Taking damage grants 0.9 seconds of invulnerability. Heal instantly restores health to maximum.", "Health and energy upgrades add 15 per level (up to 4 levels); damage upgrades add 4 Pulse damage per level."],
      ["La salud y energía base son 100. La energía se regenera a 22 por segundo; Energy Pulse cuesta 5 e inflige 25 de daño base. El contacto enemigo causa 15 de daño y caer causa 25. Tras recibir daño hay 0,9 s de invulnerabilidad. Heal restaura la salud al máximo al instante.", "Las mejoras de salud y energía añaden 15 por nivel (máximo 4); la mejora de daño añade 4 al daño de Pulse por nivel."],
      ["Santé et énergie de base : 100 chacune. L’énergie se régénère à 22 par seconde ; Energy Pulse coûte 5 et inflige 25 dégâts de base. Le contact ennemi inflige 15 dégâts et une chute 25. Les dégâts reçus donnent 0,9 s d’invulnérabilité. Heal restaure instantanément la santé au maximum.", "Les améliorations de santé et d’énergie ajoutent 15 par niveau (maximum 4) ; celle des dégâts ajoute 4 aux dégâts de Pulse par niveau."],
      ["Salute ed energia base sono 100. L’energia si rigenera a 22 al secondo; Energy Pulse costa 5 e infligge 25 danni base. Il contatto nemico infligge 15 danni e una caduta 25. Dopo il danno hai 0,9 s di invulnerabilità. Heal ripristina subito la salute al massimo.", "I potenziamenti di salute ed energia aggiungono 15 per livello (massimo 4); quello ai danni aggiunge 4 al danno di Pulse per livello."]
    ]},
    { id: "weapons", label: ["الأسلحة", "Weapons", "Armas", "Armes", "Armi"], text: [
      ["الأسلحة المتاحة في اللعب الفردي:"],
      ["Weapons available in solo play:"],
      ["Armas disponibles en solitario:"],
      ["Armes disponibles en solo :"],
      ["Armi disponibili in modalità singola:"]
    ]},
    { id: "powerups", label: ["معززات القوة الحالية", "Current power-ups", "Power-ups actuales", "Power-ups actuels", "Power-up attuali"], text: [
      ["الأسعار والمدة وحدود الحيازة أدناه مأخوذة مباشرة من سجل اللعبة. بعض العناصر مقصورة على اللعب الفردي."],
      ["Prices, duration and bag limits below come directly from the game registry. Some items are solo-only."],
      ["Los precios, duración y límites de mochila vienen directamente del registro del juego. Algunos objetos son solo para un jugador."],
      ["Prix, durée et limites du sac proviennent directement du registre du jeu. Certains objets sont réservés au solo."],
      ["Prezzi, durata e limiti dello zaino provengono direttamente dal registro di gioco. Alcuni oggetti sono solo in modalità singola."]
    ]},
    { id: "legendary", label: ["المعزز الأسطوري وحدوده", "Legendary power-up & limits", "Power-up legendario y límites", "Power-up légendaire et limites", "Power-up leggendario e limiti"], text: [
      ["Legendary يملأ الصحة والطاقة فورًا، ثم يمنح لمدة 15 ثانية صحة وطاقة لا نهائيتين وسرعة حركة ×2؛ يقتل الأعداء العاديين باللمس. الحد 3 في الشنطة، والسعر 220 عملة.", "لا يحمي من منطقة الخطر العلوية. لا يقتل Elite أو Boss باللمس؛ لمس الزعيم يفعّل Legendary Merge لمدة 3 ثوانٍ، بسرعة حركة وهجوم 5% مع الاحتفاظ بالصحة والمراحل وتلقي الضرر الطبيعي، ثم فترة انتظار 4 ثوانٍ. للعب الفردي فقط."],
      ["Legendary instantly refills health and energy, then grants infinite health and energy and ×2 movement speed for 15 seconds; normal enemies die on touch. Bag limit: 3; price: 220 coins.", "It does not protect from the top danger zone. Touch does not kill Elites or bosses: a touched boss enters Legendary Merge for 3 seconds, moving and attacking at 5% speed while retaining health/phases and taking normal damage, followed by a 4-second cooldown. Solo only."],
      ["Legendary restaura salud y energía al instante y luego da salud y energía infinitas y velocidad ×2 durante 15 s; los enemigos normales mueren al tocarlos. Límite: 3; precio: 220 monedas.", "No protege de la zona de peligro superior. El contacto no mata a élites ni jefes: el jefe entra en Legendary Merge durante 3 s, se mueve y ataca al 5%, conserva salud/fases y recibe daño normal; después espera 4 s. Solo."],
      ["Legendary restaure immédiatement santé et énergie, puis donne santé et énergie infinies et vitesse ×2 pendant 15 s ; les ennemis normaux meurent au contact. Limite : 3 ; prix : 220 pièces.", "Ne protège pas de la zone de danger supérieure. Le contact ne tue ni les élites ni les boss : un boss entre en Legendary Merge pendant 3 s, bouge et attaque à 5 %, garde santé/phases et subit des dégâts normaux, puis attend 4 s. Solo uniquement."],
      ["Legendary ripristina subito salute ed energia, poi dà salute ed energia infinite e velocità ×2 per 15 s; i nemici normali muoiono al contatto. Limite: 3; prezzo: 220 monete.", "Non protegge dalla zona di pericolo superiore. Il contatto non uccide Elite o boss: il boss entra in Legendary Merge per 3 s, si muove e attacca al 5%, conserva salute/fasi e subisce danni normali, poi attende 4 s. Solo."]
    ]},
    { id: "enemies", label: ["الأعداء العاديون", "Normal enemies", "Enemigos normales", "Ennemis normaux", "Nemici normali"], text: [
      [
        "أنواع الأعداء وقدراتهم كما ينفذها الكود:",
        "Walker: يتجول بين حدود دوريته.",
        "Fast: يتحرك بسرعة ويعكس اتجاهه دوريًا أو عند حد الدورية.",
        "Chaser: يطارد اللاعب عندما يدخل نطاق الاستفزاز.",
        "Flyer: يتمايل طيرانًا لأعلى وأسفل، ويغوص أحيانًا نحو اللاعب.",
        "Shooter: يطلق مقذوفًا مصوبًا عندما يكون اللاعب ضمن مداه.",
        "Shield: درعه يصد الرشاش حتى يُكسر بضربة Air Blast أو طلقة Shotgun.",
        "Vacuum: عدو ثابت يجذب اللاعب ضمن نطاقه.",
        "Bomber: يسلح ويفجر نفسه عند الاقتراب؛ إذا ابتعد اللاعب حتى يتجاوز مدى إبطال الفتيل، يتوقف العد.",
        "Cloner: إصابة الرشاش تقسمه إلى نسختين أضعف؛ ضربة Air Blast مباشرة وقريبة تقتله.",
        "Trapper: يبتعد عن اللاعب ويلقي أفخاخًا متفجرة؛ لا يهاجم مباشرة.",
        "Thief: يترصد ثم يندفع؛ الاصطدام أثناء الاندفاع يسرق Air Blast.",
        "Mirror: يكرر حركة اللاعب يمينًا ويسارًا بتأخير، ويعرض أثرًا تجميليًا لاندفاعه.",
        "Elite: يلوح بهجومه ثم يندفع نحو اللاعب.",
        "Elite نوع عادي منفصل عن الزعماء، ولا يُقتل باللمس تحت تأثير Legendary."
      ],
      [
        "Enemy types and abilities implemented in code:",
        "Walker: patrols between its bounds.",
        "Fast: moves quickly and periodically reverses or turns at its patrol bounds.",
        "Chaser: pursues the player within its aggro range.",
        "Flyer: oscillates up and down and occasionally dives toward the player.",
        "Shooter: fires an aimed projectile when the player is within range.",
        "Shield: its shield blocks the machine gun until broken by Air Blast or a shotgun pellet.",
        "Vacuum: stays still and pulls the player within its range.",
        "Bomber: arms and detonates near the player; moving beyond its disarm range cancels the fuse.",
        "Cloner: a machine-gun hit splits it into two weaker copies; a direct close-range Air Blast kills it.",
        "Trapper: backs away and drops explosive traps; it does not attack directly.",
        "Thief: stalks, then dashes; contact during the dash steals Air Blast.",
        "Mirror: replays the player's left/right movement with a delay and shows a cosmetic echo of Air Blast.",
        "Elite: telegraphs, then charges toward the player.",
        "Elite is a normal-enemy type distinct from bosses and is not killed by Legendary touch."
      ],
      [
        "Tipos de enemigo y habilidades implementadas:",
        "Walker: patrulla entre los límites asignados.",
        "Fast: se mueve rápido y cambia de dirección periódicamente o al llegar al límite.",
        "Chaser: persigue al jugador dentro de su radio de alerta.",
        "Flyer: oscila arriba y abajo y a veces se lanza hacia el jugador.",
        "Shooter: dispara un proyectil apuntado cuando el jugador está a su alcance.",
        "Shield: su escudo bloquea la ametralladora hasta romperse con Air Blast o un perdigón de escopeta.",
        "Vacuum: permanece quieto y atrae al jugador dentro de su alcance.",
        "Bomber: se activa y explota al acercarse; si el jugador supera el alcance de desactivación, la mecha se cancela.",
        "Cloner: un impacto de ametralladora lo divide en dos copias más débiles; un Air Blast directo y cercano lo mata.",
        "Trapper: se aleja y deja trampas explosivas; no ataca directamente.",
        "Thief: acecha y luego se lanza; el contacto durante la embestida roba Air Blast.",
        "Mirror: repite con retraso el movimiento izquierda/derecha del jugador y muestra un eco cosmético de Air Blast.",
        "Elite: anuncia su ataque y luego carga hacia el jugador.",
        "Elite es un enemigo normal distinto de los jefes y Legendary no lo mata al tocarlo."
      ],
      [
        "Types d’ennemis et capacités implémentés :",
        "Walker : patrouille entre les limites prévues.",
        "Fast : se déplace vite et change périodiquement de direction ou aux limites de sa patrouille.",
        "Chaser : poursuit le joueur dans son rayon d’alerte.",
        "Flyer : oscille verticalement et plonge parfois vers le joueur.",
        "Shooter : tire un projectile dirigé vers le joueur lorsqu’il est à portée.",
        "Shield : son bouclier bloque la mitraillette jusqu’à être brisé par Air Blast ou un plomb de fusil à pompe.",
        "Vacuum : reste immobile et attire le joueur dans sa portée.",
        "Bomber : s’arme et explose à proximité ; si le joueur dépasse sa portée de désamorçage, la mèche est annulée.",
        "Cloner : un tir de mitraillette le divise en deux copies plus faibles ; un Air Blast direct à courte portée le tue.",
        "Trapper : recule et pose des pièges explosifs ; il n’attaque pas directement.",
        "Thief : traque puis fonce ; le contact pendant sa charge vole Air Blast.",
        "Mirror : reproduit avec retard les déplacements gauche/droite du joueur et affiche un écho cosmétique d’Air Blast.",
        "Elite : annonce son attaque puis charge vers le joueur.",
        "Elite est un ennemi normal distinct des boss ; Legendary ne le tue pas au contact."
      ],
      [
        "Tipi di nemici e abilità implementate:",
        "Walker: pattuglia entro i limiti assegnati.",
        "Fast: si muove rapidamente e inverte periodicamente la direzione o ai limiti della pattuglia.",
        "Chaser: insegue il giocatore entro il raggio di attivazione.",
        "Flyer: oscilla in verticale e a volte si tuffa verso il giocatore.",
        "Shooter: spara un proiettile mirato quando il giocatore è a portata.",
        "Shield: lo scudo blocca la mitragliatrice finché non viene rotto da Air Blast o da un pallino del fucile a pompa.",
        "Vacuum: resta fermo e attira il giocatore entro il proprio raggio.",
        "Bomber: si arma ed esplode quando il giocatore è vicino; se il giocatore supera la distanza di disinnesco, la miccia si annulla.",
        "Cloner: un colpo di mitragliatrice lo divide in due copie più deboli; un Air Blast diretto e ravvicinato lo uccide.",
        "Trapper: si allontana e lascia trappole esplosive; non attacca direttamente.",
        "Thief: pedina e poi scatta; il contatto durante lo scatto ruba Air Blast.",
        "Mirror: ripete con ritardo i movimenti sinistra/destra del giocatore e mostra un’eco cosmetica di Air Blast.",
        "Elite: segnala l’attacco e poi carica verso il giocatore.",
        "Elite è un nemico normale distinto dai boss; Legendary non lo uccide al contatto."
      ]
    ]},
    { id: "bosses", label: ["الزعماء ومراحلهم وهجماتهم", "Bosses, phases & attacks", "Jefes, fases y ataques", "Boss, phases et attaques", "Boss, fasi e attacchi"], text: [
      [
        "زعماء المراحل الخاصة: 5 الوحش الغاضب (Brute) يندفع ثم يضرب الأرض مولدًا موجتي صدمة؛ 10 المدفعجي (Gunner) يطلق رشقات متفرقة؛ 15 المحطّم (Slammer) يقفز نحو اللاعب، وكل هبوط يرسل موجتي صدمة؛ 20 المستدعي (Summoner) يبتعد ويستدعي حتى اثنين من الأتباع السريعين في كل استدعاء، ويطلق مقذوفات بين الاستدعاءات؛ 25 الشبح (Phantom) ينتقل قرب اللاعب ثم يطلق حلقة من المقذوفات (8، أو 12 عند الغضب).",
        "زعيم المرحلة 30 له خمس مراحل تُحددها الصحة. المرحلة 1: burst؛ المرحلة 2 تضيف charge؛ المرحلة 3 تضيف slam؛ المرحلة 4 تضيف spiral من 12 مقذوفًا؛ المرحلة 5 تضيف barrage متعدد الزوايا وrecoil slam. كل مرحلة توسع مجموعة الأنماط الممكنة؛ يختار الزعيم منها ولا ينفذ تسلسلًا ثابتًا واحدًا.",
        "الأسرار القتالية: السقوط أو الموت في المرحلة 13 ينقل إلى THE HELL: 40–60 زعيمًا من نوع Elite موزعين على خمس موجات، إضافة إلى 50 عدوًا عاديًا من Walker. لكل زعيم 5 إصابات ثابتة وللعدو العادي إصابتان ثابتتان.",
        "السقوط في المرحلة 26 يفتح سر Army of Bosses: 300 زعيم ثابت الضربات على خمس موجات (60 في كل موجة)، إضافة إلى 150 عدوًا عاديًا من Walker/Fast/Chaser/Flyer/Shield. الزعماء يحتاجون 10 إصابات ثابتة، والأعداء العاديون 5."
      ],
      [
        "Milestone bosses: Level 5 The Brute charges, then slams the ground to send two shockwaves; level 10 The Gunner fires spread volleys; level 15 The Slammer leaps toward the player and every landing sends two shockwaves; level 20 The Summoner keeps back, summons up to two fast minions per summon and fires projectiles between summons; level 25 The Phantom blinks near the player and fires a ring of bolts (8, or 12 when enraged).",
        "The level-30 final boss has five health-based phases. Phase 1: burst; phase 2 adds charge; phase 3 adds slam; phase 4 adds a 12-projectile spiral; phase 5 adds a multi-angle barrage and recoil slam. Each phase expands the available pattern pool; the boss chooses among its unlocked patterns rather than following one fixed sequence.",
        "Special gauntlets: falling or dying in level 13 enters THE HELL: 40–60 Elite-type bosses across five waves, plus 50 regular Walker mobs. Each boss takes 5 fixed hits and each regular mob takes 2 fixed hits.",
        "Falling in level 26 opens the Army of Bosses secret: 300 fixed-hit bosses across five waves (60 each), plus 150 regular mobs from Walker/Fast/Chaser/Flyer/Shield. Bosses take 10 fixed hits; regular mobs take 5."
      ],
      [
        "Jefes de hitos: nivel 5 El Bruto carga y golpea el suelo, creando dos ondas de choque; nivel 10 El Artillero dispara ráfagas en abanico; nivel 15 El Aplastador salta hacia el jugador y cada aterrizaje envía dos ondas; nivel 20 El Invocador se mantiene atrás, invoca hasta dos esbirros rápidos por invocación y dispara proyectiles entre invocaciones; nivel 25 El Fantasma aparece junto al jugador y dispara un anillo de proyectiles (8, o 12 enfurecido).",
        "El jefe final del nivel 30 tiene cinco fases según su salud. Fase 1: burst; fase 2 añade charge; fase 3 añade slam; fase 4 añade un spiral de 12 proyectiles; fase 5 añade barrage multiángulo y recoil slam. Cada fase amplía el conjunto de patrones disponibles; el jefe elige entre ellos, no sigue una única secuencia fija.",
        "Desafíos especiales: caer o morir en el nivel 13 lleva a THE HELL: 40–60 jefes tipo Elite en cinco oleadas, más 50 enemigos Walker normales. Cada jefe requiere 5 impactos fijos y cada enemigo normal 2.",
        "Caer en el nivel 26 abre el secreto Army of Bosses: 300 jefes de impactos fijos en cinco oleadas (60 cada una), más 150 enemigos normales Walker/Fast/Chaser/Flyer/Shield. Los jefes requieren 10 impactos fijos y los enemigos normales 5."
      ],
      [
        "Boss des niveaux jalons : niveau 5, Le Brute charge puis frappe le sol, créant deux ondes de choc ; niveau 10, Le Mitrailleur tire des volées en éventail ; niveau 15, Le Fracasseur bondit vers le joueur et chaque atterrissage envoie deux ondes ; niveau 20, L’Invocateur reste à distance, invoque jusqu’à deux sbires rapides par invocation et tire des projectiles entre les invocations ; niveau 25, Le Fantôme apparaît près du joueur et tire un anneau de projectiles (8, ou 12 enragé).",
        "Le boss final du niveau 30 a cinq phases déterminées par sa santé. Phase 1 : burst ; phase 2 ajoute charge ; phase 3 ajoute slam ; phase 4 ajoute un spiral de 12 projectiles ; phase 5 ajoute barrage multi-angle et recoil slam. Chaque phase élargit les motifs disponibles ; le boss choisit parmi eux au lieu de suivre une séquence unique fixe.",
        "Défis spéciaux : tomber ou mourir au niveau 13 déclenche THE HELL : 40–60 boss de type Elite répartis en cinq vagues, plus 50 ennemis Walker normaux. Chaque boss demande 5 coups fixes et chaque ennemi normal 2.",
        "Tomber au niveau 26 ouvre le secret Army of Bosses : 300 boss à coups fixes en cinq vagues (60 par vague), plus 150 ennemis normaux Walker/Fast/Chaser/Flyer/Shield. Les boss demandent 10 coups fixes ; les ennemis normaux, 5."
      ],
      [
        "Boss delle tappe: livello 5 Il Bruto carica e poi colpisce il terreno generando due onde d’urto; livello 10 Il Cannoniere spara raffiche a ventaglio; livello 15 Lo Schiacciatore salta verso il giocatore e ogni atterraggio invia due onde d’urto; livello 20 L’Evocatore resta a distanza, evoca fino a due servitori veloci per evocazione e spara proiettili tra un’evocazione e l’altra; livello 25 Il Fantasma appare vicino al giocatore e spara un anello di proiettili (8, o 12 quando è infuriato).",
        "Il boss finale del livello 30 ha cinque fasi basate sulla salute. Fase 1: burst; fase 2 aggiunge charge; fase 3 aggiunge slam; fase 4 aggiunge spiral da 12 proiettili; fase 5 aggiunge barrage multi-angolo e recoil slam. Ogni fase amplia i pattern disponibili; il boss sceglie tra quelli sbloccati, non segue una sola sequenza fissa.",
        "Sfide speciali: cadere o morire al livello 13 attiva THE HELL: 40–60 boss di tipo Elite in cinque ondate, più 50 nemici Walker normali. Ogni boss richiede 5 colpi fissi e ogni nemico normale 2.",
        "Cadere al livello 26 apre il segreto Army of Bosses: 300 boss a colpi fissi in cinque ondate (60 per ondata), più 150 nemici normali Walker/Fast/Chaser/Flyer/Shield. I boss richiedono 10 colpi fissi; i nemici normali 5."
      ]
    ]},
    { id: "shop", label: ["المتجر والعملات والأسعار", "Shop, currencies & prices", "Tienda, monedas y precios", "Boutique, monnaies et prix", "Negozio, valute e prezzi"], text: [
      ["العملة هي Coins وتُكتسب في اللعب الفردي من الجواهر والأعداء وإنهاء المراحل؛ لا تُكتسب في Practice أو اللعب الجماعي. حد الرصيد 999,999. أسعار المعززات الدقيقة موجودة في قسم المعززات؛ أسعار الأشكال: Wolf 250، Robot 250، Alien 300، Skeleton 200، Dragon 400، Phoenix 450. الشكل الافتراضي مجاني."],
      ["The currency is Coins. Solo play awards them from gems, enemies and level clears; Practice and multiplayer do not award coins. Balance cap: 999,999. Power-up prices are listed in the power-up section. Form prices: Wolf 250, Robot 250, Alien 300, Skeleton 200, Dragon 400, Phoenix 450. Classic is free."],
      ["La moneda son Coins. En solitario se obtienen con gemas, enemigos y al completar niveles; Práctica y multijugador no dan monedas. Tope: 999.999. Los precios de power-ups aparecen en su sección. Formas: Lobo 250, Robot 250, Alien 300, Esqueleto 200, Dragón 400, Fénix 450. Clásico es gratis."],
      ["La monnaie est le Coin. En solo, on en gagne avec les gemmes, ennemis et niveaux terminés ; pas en Entraînement ni en multijoueur. Plafond : 999 999. Prix des power-ups dans leur section. Formes : Loup 250, Robot 250, Alien 300, Squelette 200, Dragon 400, Phénix 450. Classique est gratuit."],
      ["La valuta è Coins. In modalità singola si ottiene da gemme, nemici e livelli completati; Allenamento e multiplayer non assegnano monete. Limite: 999.999. Prezzi dei power-up nella sezione dedicata. Forme: Lupo 250, Robot 250, Alieno 300, Scheletro 200, Drago 400, Fenice 450. Classico è gratis."]
    ]},
    { id: "inventory", label: ["الشنطة", "Inventory bag", "Mochila", "Sac", "Zaino"], text: [
      ["تخزن الشنطة المعززات المشتراة، ويُعرض لكل عنصر حد حيازة. أثناء اللعب افتحها بـ I أو زر الشنطة. لا يمكن استخدامها أثناء الإيقاف أو في أوضاع اللعب الجماعي. لا يُخصم العنصر عند فشل التفعيل؛ لا يمكن إعادة تفعيل تأثير مستمر وهو نشط، ولا استخدام Heal والصحة ممتلئة."],
      ["The bag stores purchased power-ups and each item has a carry limit. Open it during play with I or the bag button. Items cannot be used while paused or in multiplayer. Failed activations do not consume an item; an active timed effect cannot be reused, and Heal cannot be used at full health."],
      ["La mochila guarda los power-ups comprados y cada objeto tiene un límite. Ábrela durante la partida con I o el botón de mochila. No se pueden usar objetos en pausa ni en multijugador. Los fallos no consumen objetos; no se repite un efecto activo y Heal no se usa con salud completa."],
      ["Le sac stocke les power-ups achetés, chacun avec une limite. Ouvre-le en jeu avec I ou le bouton du sac. Les objets sont inutilisables en pause et en multijoueur. Un échec ne consomme rien ; un effet actif ne peut pas être réutilisé et Heal est inutilisable si la santé est pleine."],
      ["Lo zaino conserva i power-up acquistati, ciascuno con un limite. Aprilo in partita con I o con il pulsante zaino. Non si usano oggetti in pausa o multiplayer. Un’attivazione fallita non consuma l’oggetto; gli effetti attivi non si riusano e Heal non funziona a salute piena."]
    ]},
    { id: "modes", label: ["أوضاع اللعب", "Game modes", "Modos de juego", "Modes de jeu", "Modalità"], text: [
      ["الأوضاع الظاهرة في القائمة: لعب فردي/قصة، غنيها يا معلم (توليد موجات على إيقاع ملف صوتي محلي)، استكمال، اختيار مرحلة، تحدي الوقت، البقاء، التمرين، الحياة الواحدة، تحدي النقاط، مواجهة محلية 1×1، غرف لاعبين (حتى 20). تتضمن الغرف خيارات تنافس/تعاون وأنماط غرف إضافية."],
      ["Menu modes: Solo/Story, Sing Mode (enemy waves generated to a local audio file), Continue, Level Select, Time Attack, Survival, Practice, One Life, Score Attack, local 1v1 Duel and Player Rooms (up to 20). Rooms provide competitive/co-op choices and additional room match types."],
      ["Modos del menú: Historia individual, Sing Mode (oleadas generadas al ritmo de un archivo de audio local), Continuar, Selección de nivel, Contrarreloj, Supervivencia, Práctica, Una vida, Ataque de puntos, duelo local 1v1 y salas (hasta 20). Las salas ofrecen opciones competitivas/cooperativas y más tipos de partida."],
      ["Modes du menu : Solo/Histoire, Sing Mode (vagues générées au rythme d’un fichier audio local), Continuer, choix du niveau, Contre-la-montre, Survie, Entraînement, Une vie, Défi de score, duel local 1v1 et salons (jusqu’à 20). Les salons proposent des choix compétitifs/co-op et d’autres types de match."],
      ["Modalità menu: Storia singola, Sing Mode (ondate generate sul ritmo di un file audio locale), Continua, selezione livello, Sfida a tempo, Sopravvivenza, Allenamento, Una vita, Sfida punti, duello locale 1v1 e stanze (fino a 20). Le stanze offrono opzioni competitive/co-op e altri tipi di partita."]
    ]},
    { id: "progression", label: ["المراحل والتقدم والفتح", "Levels, progression & unlocks", "Niveles, progreso y desbloqueos", "Niveaux, progression et déblocages", "Livelli, progressi e sblocchi"], text: [
      ["الحملة تضم 30 مرحلة؛ تُفتح المرحلة التالية عند التقدم، ويمكن اختيار المراحل المفتوحة. تظهر زعماء في 5/10/15/20/25 والزعيم النهائي في 30. تحدي الوقت يُفتح بعد إنهاء القصة. بوابات بعض المراحل تتطلب مفتاحًا من المرحلة نفسها."],
      ["The campaign has 30 levels. Progress unlocks the next level; unlocked levels can be selected. Bosses appear at 5/10/15/20/25 and the final boss at 30. Time Attack unlocks after completing the story. Some level gates require a key found in that level."],
      ["La campaña tiene 30 niveles. El progreso desbloquea el siguiente y se pueden elegir niveles desbloqueados. Hay jefes en 5/10/15/20/25 y el final en 30. Contrarreloj se desbloquea al completar la historia. Algunas puertas requieren una llave del mismo nivel."],
      ["La campagne compte 30 niveaux. La progression débloque le suivant ; les niveaux débloqués sont sélectionnables. Boss aux niveaux 5/10/15/20/25 et boss final au 30. Le Contre-la-montre se débloque en terminant l’histoire. Certaines portes demandent une clé trouvée dans le niveau."],
      ["La campagna ha 30 livelli. Il progresso sblocca il successivo e i livelli sbloccati sono selezionabili. Boss ai livelli 5/10/15/20/25 e boss finale al 30. Sfida a tempo si sblocca completando la storia. Alcuni cancelli richiedono una chiave trovata nel livello."]
    ]},
    { id: "records", label: ["الحفظ والترقيات والأشكال والسجلات", "Saves, upgrades, skins & records", "Guardado, mejoras, aspectos y récords", "Sauvegardes, améliorations, apparences et records", "Salvataggi, potenziamenti, skin e record"], text: [
      ["الحفظ محلي على الجهاز. الترقيات الدائمة: طاقة وصحة (+15 لكل مستوى) وضرر نبضة (+4)، حتى المستوى 4؛ تكلفة المستوى تبدأ 3/3/4 نقاط ترقية وتزيد بمقدار 2 كل مرة. السجلات تشمل النقاط، الميداليات، الجري المثالي، أرقام أوضاع خاصة. الذهب في كل المراحل يفتح Gold Skin؛ رتبة S في كل المراحل تفتح Legendary Skin."],
      ["Saves are local to the device. Permanent upgrades: energy and health (+15 per level), Pulse damage (+4), up to level 4. Costs start at 3/3/4 upgrade points and rise by 2 per purchase. Records include score, medals, perfect runs, special-mode bests. Gold in every level unlocks Gold Skin; S rank in every level unlocks Legendary Skin."],
      ["El guardado es local. Mejoras permanentes: energía y salud (+15 por nivel), daño de Pulse (+4), hasta nivel 4. Costes iniciales 3/3/4 puntos y aumentan 2 por compra. Hay récords de puntuación, medallas, partidas perfectas y modos especiales. Oro en todos los niveles desbloquea Gold Skin; rango S en todos desbloquea Legendary Skin."],
      ["La sauvegarde est locale. Améliorations permanentes : énergie et santé (+15 par niveau), dégâts de Pulse (+4), jusqu’au niveau 4. Coûts initiaux 3/3/4 points, +2 à chaque achat. Records : score, médailles, parcours parfaits, meilleurs scores de modes. L’or à tous les niveaux débloque Gold Skin ; le rang S partout débloque Legendary Skin."],
      ["Il salvataggio è locale. Potenziamenti permanenti: energia e salute (+15 per livello), danno Pulse (+4), fino al livello 4. Costi iniziali 3/3/4 punti, +2 a ogni acquisto. Record: punteggio, medaglie, run perfette, migliori risultati modalità. Oro in tutti i livelli sblocca Gold Skin; grado S in tutti sblocca Legendary Skin."]
    ]},
    { id: "multiplayer", label: ["اللعب الجماعي الموجود", "Existing multiplayer", "Multijugador existente", "Multijoueur existant", "Multiplayer esistente"], text: [
      ["الموجود في الكود: مواجهة مباشرة 1×1، تعاون ضد الموجات، وغرف حتى 20 لاعبًا مع أنواع مباريات مثل FFA وTeam وRace وBoss Rush وHunted. اتصال 1×1 يستخدم تبادل offer/answer يدويًا؛ غرف اللاعبين تستخدم نظام غرف شبكي. عناصر الشنطة للعرض فقط ولا تُستخدم في الجماعي. بعض المعززات تظهر كالتقاطات متزامنة."],
      ["Implemented multiplayer includes direct 1v1, co-op against waves and rooms up to 20 players, with room match types such as FFA, Team, Race, Boss Rush and Hunted. Direct 1v1 uses manual offer/answer exchange; rooms use the room network system. Bag items are view-only in multiplayer; some power-ups spawn as synced pickups."],
      ["El multijugador incluye 1v1 directo, cooperativo contra oleadas y salas de hasta 20 con modos como FFA, Team, Race, Boss Rush y Hunted. El 1v1 usa intercambio manual offer/answer; las salas usan su sistema de red. Los objetos de mochila son solo consulta; algunos power-ups aparecen como recogidas sincronizadas."],
      ["Le multijoueur comprend le 1v1 direct, la coopération contre des vagues et des salons jusqu’à 20 joueurs, avec FFA, Team, Race, Boss Rush et Hunted. Le 1v1 utilise un échange offer/answer manuel ; les salons ont leur système réseau. Les objets du sac sont consultatifs ; certains power-ups apparaissent comme objets synchronisés."],
      ["Il multiplayer include 1v1 diretto, co-op contro ondate e stanze fino a 20 giocatori, con modalità come FFA, Team, Race, Boss Rush e Hunted. Il 1v1 usa scambio manuale offer/answer; le stanze usano il sistema di rete dedicato. Gli oggetti dello zaino sono solo consultabili; alcuni power-up compaiono come pickup sincronizzati."]
    ]},
    { id: "secrets", label: ["الأسرار والأنظمة الخاصة المؤكدة", "Verified secrets & special systems", "Secretos y sistemas especiales verificados", "Secrets et systèmes spéciaux vérifiés", "Segreti e sistemi speciali verificati"], text: [
      ["الموثق في الكود: السقوط أو الموت في المرحلة 13 يطلق THE HELL: خمس موجات تضم 40–60 زعيمًا من نوع Elite (5 إصابات ثابتة لكل واحد) و50 Walker عاديًا (إصابتان ثابتتان لكل واحد). السقوط في المرحلة 26 يطلق Army of Bosses: خمس موجات، 300 زعيم (10 إصابات ثابتة لكل واحد) و150 عدوًا عاديًا من Walker/Fast/Chaser/Flyer/Shield (5 إصابات ثابتة لكل واحد). الجواهر السرية لا تُسحب بواسطة Magnet. أنظمة مؤكدة أخرى: الكومبو، نقاط الحفظ، ووضع المخطط. لا نذكر شفرات أو تفاصيل أسرار غير معروفة."],
      ["Verified in code: falling or dying in level 13 triggers THE HELL: five waves with 40–60 Elite-type bosses (5 fixed hits each) and 50 regular Walkers (2 fixed hits each). Falling in level 26 triggers Army of Bosses: five waves, 300 bosses (10 fixed hits each) and 150 regular Walker/Fast/Chaser/Flyer/Shield enemies (5 fixed hits each). Magnet does not pull secret gems. Other confirmed systems: combos, checkpoints and planner view. No undocumented codes or unknown secret details are claimed."],
      ["Verificado en el código: caer o morir en el nivel 13 activa THE HELL: cinco oleadas con 40–60 jefes tipo Elite (5 impactos fijos cada uno) y 50 Walker normales (2 impactos fijos cada uno). Caer en el nivel 26 activa Army of Bosses: cinco oleadas, 300 jefes (10 impactos fijos cada uno) y 150 enemigos normales Walker/Fast/Chaser/Flyer/Shield (5 impactos fijos cada uno). Magnet no atrae gemas secretas. Otros sistemas confirmados: combos, puntos de control y mapa. No se afirman trucos ni detalles secretos desconocidos."],
      ["Vérifié dans le code : tomber ou mourir au niveau 13 déclenche THE HELL : cinq vagues avec 40–60 boss de type Elite (5 coups fixes chacun) et 50 Walker normaux (2 coups fixes chacun). Tomber au niveau 26 déclenche Army of Bosses : cinq vagues, 300 boss (10 coups fixes chacun) et 150 ennemis normaux Walker/Fast/Chaser/Flyer/Shield (5 coups fixes chacun). Magnet n’attire pas les gemmes secrètes. Autres systèmes confirmés : combos, points de contrôle et vue plan. Aucun code ni détail secret inconnu n’est affirmé."],
      ["Verificato nel codice: cadere o morire al livello 13 attiva THE HELL: cinque ondate con 40–60 boss di tipo Elite (5 colpi fissi ciascuno) e 50 Walker normali (2 colpi fissi ciascuno). Cadere al livello 26 attiva Army of Bosses: cinque ondate, 300 boss (10 colpi fissi ciascuno) e 150 nemici normali Walker/Fast/Chaser/Flyer/Shield (5 colpi fissi ciascuno). Magnet non attira le gemme segrete. Altri sistemi confermati: combo, checkpoint e mappa. Non si dichiarano trucchi o dettagli segreti sconosciuti."]
    ]}
  ];
  const root = document.getElementById("encyclopedia");
  const nav = document.getElementById("encyclopediaNav");
  const article = document.getElementById("encyclopediaArticle");
  const title = document.getElementById("encyclopediaTitle");
  const guideBtn = document.getElementById("openEncyclopediaBtn");
  const backBtn = document.getElementById("encyclopediaBackBtn");
  const infoClose = document.getElementById("closeInfoBtn");
  if (!root || !I18N) return;
  let selected = "overview";
  const langIndex = () => ({ ar: 0, en: 1, es: 2, fr: 3, it: 4 }[I18N.getLang()] || 0);
  const current = (row) => row[langIndex()];
  const make = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function addP(parent, text, cls) { parent.appendChild(make("p", text, cls)); }
  function localizedRegistryLines() {
    const data = window.ABH_ENCYCLOPEDIA;
    if (!data) return [];
    const idx = langIndex();
    const labels = {
      weapon: [["Damage", "دقة الضرر غير معروضة هنا"], ["Damage values are defined in gameplay; active weapon names follow the game language."], ["El daño se define en el juego; los nombres siguen el idioma."], ["Les dégâts sont définis en jeu ; les noms suivent la langue."], ["I danni sono definiti nel gioco; i nomi seguono la lingua."]],
      price: ["السعر", "Price", "Precio", "Prix", "Prezzo"],
      duration: ["المدة", "Duration", "Duración", "Durée", "Durata"],
      stack: ["الحد", "Bag limit", "Límite", "Limite", "Limite"],
      seconds: ["ث", "s", "s", "s", "s"],
      weaponDetails: [
        ["الرشاش: ذخيرة غير محدودة ودون مهلة. الشوتجن: 7 طلقات مخروطية، مدى 300، مهلة 0.55 ث، كل طلقة 0.6× من ضرر النبضة؛ يكسر الدروع ويدفع اللاعب للخلف. الليزر: شعاع نافذ بمدى 640، ضرره 1.6×، دون مهلة ويستهلك 32 طاقة/ث؛ لا يقسم Cloner. السيف: مدى 96 وضرره 3×، يكسر الدروع ويصد المقذوفات نحو اتجاه التصويب."],
        ["Machine gun: unlimited ammunition, no cooldown. Shotgun: 7-pellet cone, 300 range, 0.55 s cooldown, each pellet deals 0.6× Pulse damage; breaks shields and recoils the player. Laser: piercing beam, 640 range, 1.6× damage, no cooldown, drains 32 energy/s; it does not split a Cloner. Sword: 96 range, 3× damage, breaks shields and deflects projectiles along your aim."],
        ["Ametralladora: munición ilimitada y sin espera. Escopeta: cono de 7 perdigones, alcance 300, espera de 0,55 s, cada perdigón causa 0,6× el daño de Pulse; rompe escudos y empuja al jugador. Láser: rayo perforante, alcance 640, daño ×1,6, sin espera, consume 32 de energía/s; no divide a Cloner. Espada: alcance 96, daño ×3, rompe escudos y desvía proyectiles según la puntería."],
        ["Mitraillette : munitions illimitées, sans délai. Fusil à pompe : cône de 7 plombs, portée 300, délai 0,55 s, chaque plomb inflige 0,6× les dégâts de Pulse ; brise les boucliers et repousse le joueur. Laser : rayon perforant, portée 640, dégâts ×1,6, sans délai, consomme 32 énergie/s ; ne divise pas Cloner. Épée : portée 96, dégâts ×3, brise les boucliers et renvoie les projectiles dans la direction visée."],
        ["Mitragliatrice: munizioni illimitate, senza attesa. Fucile a pompa: cono di 7 pallini, portata 300, attesa 0,55 s, ogni pallino infligge 0,6× il danno Pulse; rompe gli scudi e spinge indietro. Laser: raggio perforante, portata 640, danno ×1,6, senza attesa, consuma 32 energia/s; non divide Cloner. Spada: portata 96, danno ×3, rompe gli scudi e devia i proiettili nella direzione di mira."]
      ]
    };
    return { data, idx, labels, make, current, weaponDetails: labels.weaponDetails[idx] };
  }
  function render() {
    const idx = langIndex();
    const data = window.ABH_ENCYCLOPEDIA;
    const labels = [
      ["دليل اللعبة", "Game encyclopedia", "Enciclopedia del juego", "Encyclopédie du jeu", "Enciclopedia di gioco"],
      ["رجوع إلى معلومات اللعبة", "Back to game info", "Volver a información", "Retour aux informations", "Torna alle informazioni"],
      ["أقسام الموسوعة", "Encyclopedia categories", "Categorías de la enciclopedia", "Catégories de l’encyclopédie", "Categorie dell’enciclopedia"]
    ];
    title.textContent = labels[0][idx];
    guideBtn.textContent = labels[0][idx];
    backBtn.textContent = labels[1][idx];
    root.setAttribute("aria-label", labels[0][idx]);
    nav.setAttribute("aria-label", labels[2][idx]);
    nav.replaceChildren();
    FACTS.forEach((fact) => {
      const button = make("button", current(fact.label));
      button.type = "button";
      button.dataset.id = fact.id;
      button.setAttribute("aria-current", String(fact.id === selected));
      button.addEventListener("click", () => { selected = fact.id; render(); article.focus(); });
      nav.appendChild(button);
    });
    const fact = FACTS.find((item) => item.id === selected) || FACTS[0];
    article.replaceChildren();
    article.appendChild(make("h4", current(fact.label)));
    current(fact.text).forEach((line) => addP(article, line));
    if (!data) return;
    if (fact.id === "weapons") {
      const list = make("ul");
      data.weapons.forEach((weapon) => {
        const li = make("li", weapon.name);
        list.appendChild(li);
      });
      article.appendChild(list);
      localizedRegistryLines().weaponDetails.forEach((line) => addP(article, line));
    }
    if (fact.id === "powerups") {
      const list = make("ul");
      data.powerups.forEach((p) => {
        let line = p.name + " — " + current(["السعر", "Price", "Precio", "Prix", "Prezzo"]) + ": " + p.price;
        line += " · " + current(["الندرة", "Rarity", "Rareza", "Rareté", "Rarità"]) + ": " + p.rarity;
        line += " · " + current(["المدة", "Duration", "Duración", "Durée", "Durata"]) + ": " + (p.duration ? p.duration + current(["ث", "s", "s", "s", "s"]) : current(["فوري", "Instant", "Instantáneo", "Instantané", "Istantaneo"]));
        line += " · " + current(["الحد", "Bag limit", "Límite", "Limite", "Limite"]) + ": " + p.stackLimit;
        const li = make("li", line);
        li.appendChild(make("p", p.desc));
        if (p.restrict) li.appendChild(make("p", p.restrict, "encyclopediaNote"));
        li.appendChild(make("p", p.multiplayer));
        list.appendChild(li);
      });
      article.appendChild(list);
    }
    if (fact.id === "shop") {
      const forms = make("ul");
      data.forms.forEach((form) => forms.appendChild(make("li", form.name + " — " + current(["السعر", "Price", "Precio", "Prix", "Prezzo"]) + ": " + form.price)));
      article.appendChild(forms);
    }
  }
  function open() {
    root.classList.remove("hidden");
    guideBtn.setAttribute("aria-expanded", "true");
    render();
    const first = nav.querySelector("button");
    if (first) first.focus();
  }
  function close() {
    root.classList.add("hidden");
    guideBtn.setAttribute("aria-expanded", "false");
    guideBtn.focus();
  }
  guideBtn.setAttribute("aria-expanded", "false");
  guideBtn.addEventListener("click", open);
  backBtn.addEventListener("click", close);
  nav.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(nav.querySelectorAll("button"));
    const at = buttons.indexOf(document.activeElement);
    let next = at;
    if (event.key === "ArrowDown") next = (at + 1) % buttons.length;
    if (event.key === "ArrowUp") next = (at - 1 + buttons.length) % buttons.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = buttons.length - 1;
    event.preventDefault();
    buttons[next].focus();
  });
  I18N.applyStatic(document);
  render();
  window.addEventListener("abh-langchange", render);
  // The existing info close button still returns to the main menu unchanged.
  if (infoClose) infoClose.addEventListener("click", () => root.classList.add("hidden"));
})();
