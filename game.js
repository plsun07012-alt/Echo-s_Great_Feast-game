// ===== PLAYBACK: a bat hunts in the dark =====
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
canvas.width = 960;
canvas.height = 740;
const W = canvas.width;
const H = canvas.height;

// ---------- Tuning numbers: change these to adjust the game ----------
const BAT_SPEED = 3;
const ENERGY_DRAIN = 0.1;     // lost per frame (60 frames = 1 second)
const EAT_GAIN = 15;           // energy from one moth
const NIGHT_LENGTH = 100 * 60;  // frames until dawn (100 seconds)
const PING_COOLDOWN = 45;      // frames between pings
const WAVE_SPEED = 6;
const WAVE_MAX = 420;          // how far an echo travels
const OWL_SPEED = 2.4;
const FREEZE_DIST = 110;       // owl this close = bat freezes
const CATCH_DIST = 24;
const HIDE_TO_ESCAPE = 60;     // frames hidden before the owl gives up
const PREY_COUNT = 5;
const DIM = 0.5;              // how visible the forest is in the dark
const ANIM_FRAMES = 8;       // frames each sprite shows before swapping (lower = faster flap)
const BAT_ART_FACES = 1;     // 1 if your bat art faces RIGHT, -1 if it faces LEFT
const OWL_ART_FACES = 1;     // same for the owl art
const imgTitle = loadImg("title.png");   // or title.jpg
const imgDeath = loadImg("death.png");   // or death.jpg
const imgTutorial = loadImg("tutorial.png");
const JUMPSCARE_FRAMES = 20;   // how long it shows (90 frames = 1.5 seconds)
const imgJumpscare = loadImg("jumpscare.png");   
const sndHoot = new Audio("owl.mp3");   // plays while the owl is on screen
const music = new Audio("music.wav");    // background music
const IDLE_DRAIN = 0.5;   // energy drain multiplier when the bat isn't moving (0.4 = 40% as fast)
const imgWin = loadImg("win.png");   // your dawn / victory card
const DIM_END = 0.85;       // forest brightness at dawn (DIM is the starting brightness)
const SUN_TINT_MAX = 0.35;  // strongest orange overlay at dawn (0 to 1)

sndHoot.loop = true;
music.loop = true;
music.preload = "auto";   // load the whole file up front
music.volume = 0.5;
sndHoot.volume = 0.8;

function playSound(a) {
    try { a.currentTime = 0; a.play().catch(function () { }); } catch (e) { }
}

function updateAudio() {
    const owlInFrame = state === "play" && owl &&
        owl.x > 0 && owl.x < W && owl.y > 0 && owl.y < H;
    const wantMusic = state === "play" && !owlInFrame;

    // restart slightly early so the browser's slower "ended, then loop" step never happens
    if (!music.paused && music.duration && music.currentTime > music.duration - 0.3) {
        music.currentTime = 0;
    }

    if (wantMusic && music.paused) music.play().catch(function () { });
    if (!wantMusic && !music.paused) music.pause();

    if (owlInFrame && sndHoot.paused) sndHoot.play().catch(function () { });
    if (!owlInFrame && !sndHoot.paused) {
        sndHoot.pause();
        sndHoot.currentTime = 0;
    }
}

//the title and death screens
const startBtn = { x: W / 2 - 110, y: H - 130, w: 220, h: 56, label: "Start Game" };
const goBtn = { x: W / 2 - 110, y: 550, w: 220, h: 56, label: "Start!" };

function inBtn(b, e) {
    const scale = canvas.width / canvas.clientWidth;
    const mx = e.offsetX * scale, my = e.offsetY * scale;
    return mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h;
}

function drawButton(b) {
    ctx.fillStyle = "rgba(30,10,60,0.85)";
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = "#b388ff";
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    drawText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 10, 28, "#ffffff");
}

// Hiding spots under the leaves (x, y, width, height). Press H in the game to see them.
const hideZones = [
    { x: 200, y: 270, w: 200, h: 120 },
    { x: 620, y: 260, w: 210, h: 120 },
    { x: 10, y: 420, w: 180, h: 100 },
    { x: 800, y: 570, w: 160, h: 100 },
];

// ---------- Optional art (put these files next to game.js) ----------
function loadImg(src) { const img = new Image(); img.src = src; return img; }
function ready(img) { return img.complete && img.naturalWidth > 0; }
const imgBg = loadImg("forest.jpg");
const imgBat = loadImg("bat.png");
const imgBat2 = loadImg("bat2.png");
const imgOwl2 = loadImg("owl2.png");
const imgOwl = loadImg("owl.png");
const imgLeaves = loadImg("leaves.png");

// ---------- Sound ----------
let audioCtx = null;
function beep(freq, dur, type = "sine", vol = 0.12) {
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(vol, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + dur);
    } catch (e) { }
}

// ---------- Game state ----------
let state = "title";   // "title", "tutorial", "play", "over", "won"
let bat, owl, prey, waves;
let energy, nightTimer, ate, pings, owlEvery;
let pingCooldown, hideTimer, hideLock, frozen, flap, endDelay = 0;
let reason = "";
let showZones = false;
let batFacing = 1, batAnim = 0;
let jumpscare = 0;

function newPrey() {
    return {
        x: 40 + Math.random() * (W - 80),
        y: 40 + Math.random() * (H - 80),
        vx: (Math.random() - 0.5) * 0.8,
        vy: (Math.random() - 0.5) * 0.8,
        seen: 0,
    };
}

function resetGame() {
    bat = { x: W / 2, y: H / 2 };
    owl = null;
    waves = [];
    prey = [];
    for (let i = 0; i < PREY_COUNT; i++) prey.push(newPrey());
    energy = 100;
    nightTimer = NIGHT_LENGTH;
    ate = 0;
    pings = 0;
    owlEvery = 2 + Math.floor(Math.random() * 2);   // owl comes after 2 or 3 pings
    pingCooldown = 0;
    hideTimer = 0;
    hideLock = 0;
    batFacing = 1;
    batAnim = 0;
    frozen = false;
    flap = 0;
    jumpscare = 0;
    sndHoot.pause();
    sndHoot.currentTime = 0;
    music.currentTime = 0;
}
resetGame();

// ---------- Input ----------
const keys = {};
window.addEventListener("keydown", function (e) {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (e.key === " ") e.preventDefault();
    if (e.key === " " && !e.repeat) action();
});
window.addEventListener("keyup", function (e) { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener("click", action);

function action(e) {
    if (state === "play") { ping(); return; }
    if (endDelay > 0) return;

    if (state === "title") {
        if (e && e.type === "click" && !inBtn(startBtn, e)) return;   // must click the button
        state = "tutorial";
        beep(440, 0.1);
        return;
    }
    if (state === "tutorial") {
        if (e && e.type === "click" && !inBtn(goBtn, e)) return;
        resetGame();
        state = "play";
        beep(660, 0.1);
        return;
    }
    // over / won: play again, skipping the tutorial
    resetGame();
    state = "play";
    beep(440, 0.1);
}

function ping() {
    if (pingCooldown > 0 || frozen) return;
    pingCooldown = PING_COOLDOWN;
    waves.push({ x: bat.x, y: bat.y, r: 0 });
    beep(1800, 0.08, "square", 0.06);
    hideLock = 60;      // pinging makes noise: can't hide for a second
    pings++;
    if (!owl && pings >= owlEvery) {
        spawnOwl();
        pings = 0;
        owlEvery = 2 + Math.floor(Math.random() * 2);
    }
}

function spawnOwl() {
    const side = Math.floor(Math.random() * 4);
    let x, y;
    if (side === 0) { x = -40; y = Math.random() * H; }
    else if (side === 1) { x = W + 40; y = Math.random() * H; }
    else if (side === 2) { x = Math.random() * W; y = -40; }
    else { x = Math.random() * W; y = H + 40; }
    owl = { x: x, y: y, leaving: false, facing: 1, anim: 0 };
    hideTimer = 0;
}

function isHidden() {
    if (hideLock > 0) return false;
    for (const z of hideZones) {
        if (bat.x > z.x && bat.x < z.x + z.w && bat.y > z.y && bat.y < z.y + z.h) return true;
    }
    return false;
}

function finish(newState, text, scare) {
    state = newState;
    reason = text;
    jumpscare = scare ? JUMPSCARE_FRAMES : 0;
    endDelay = 60 + jumpscare;
    if (newState === "over") {
        if (scare) {
            beep(70, 0.7, "sawtooth", 0.3);
            beep(1400, 0.5, "square", 0.2);
            setTimeout(function () { beep(90, 0.5, "sawtooth", 0.25); }, 200);
        } else {
            beep(100, 0.7, "sawtooth", 0.18);
        }
    } else {
        beep(660, 0.15);
        setTimeout(function () { beep(880, 0.3); }, 150);
    }
}

// ---------- Update (runs 60 times a second) ----------
function update() {
    if (endDelay > 0) endDelay--;
    if (jumpscare > 0) jumpscare--;
    updateAudio();                       // <-- new line
    if (state !== "play") return;
    
    nightTimer--;
    if (pingCooldown > 0) pingCooldown--;
    if (hideLock > 0) hideLock--;
    flap += 0.3;

    // move the bat
    let moving = false;
    if (!frozen) {
        let dx = 0, dy = 0;
        if (keys["arrowleft"] || keys["a"]) dx -= 1;
        if (keys["arrowright"] || keys["d"]) dx += 1;
        if (keys["arrowup"] || keys["w"]) dy -= 1;
        if (keys["arrowdown"] || keys["s"]) dy += 1;
        if (dx !== 0 && dy !== 0) { dx *= 0.7071; dy *= 0.7071; }
        if (dx !== 0 || dy !== 0) { batAnim++; moving = true; }
        if (dx !== 0) batFacing = dx > 0 ? 1 : -1;
        bat.x += dx * BAT_SPEED;
        bat.y += dy * BAT_SPEED;
        bat.x = Math.max(20, Math.min(W - 20, bat.x));
        bat.y = Math.max(20, Math.min(H - 20, bat.y));
    }
    energy -= moving ? ENERGY_DRAIN : ENERGY_DRAIN * IDLE_DRAIN;
    // echo waves grow outward
    for (let i = waves.length - 1; i >= 0; i--) {
        waves[i].r += WAVE_SPEED;
        if (waves[i].r > WAVE_MAX) waves.splice(i, 1);
    }

    // prey: drift, get revealed by waves, get eaten
    for (let i = 0; i < prey.length; i++) {
        const p = prey[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 20 || p.x > W - 20) p.vx *= -1;
        if (p.y < 20 || p.y > H - 20) p.vy *= -1;
        if (p.seen > 0) p.seen--;

        for (const w of waves) {
            const d = Math.hypot(p.x - w.x, p.y - w.y);
            if (Math.abs(d - w.r) < WAVE_SPEED + 4) p.seen = 105;
        }

        if (Math.hypot(p.x - bat.x, p.y - bat.y) < 24) {
            energy = Math.min(100, energy + EAT_GAIN);
            ate++;
            beep(880, 0.12);
            prey[i] = newPrey();
        }
    }

    // the owl
    if (owl) {
        const hidden = isHidden();
        if (hidden) hideTimer++; else hideTimer = 0;
        if (hideTimer > HIDE_TO_ESCAPE) owl.leaving = true;

        owl.anim++;   // the owl is always moving, so always flap

        if (owl.leaving) {
            frozen = false;
            const away = Math.atan2(owl.y - bat.y, owl.x - bat.x);
            const vx = Math.cos(away);
            owl.x += vx * OWL_SPEED * 1.5;
            owl.y += Math.sin(away) * OWL_SPEED * 1.5;
            if (Math.abs(vx) > 0.2) owl.facing = vx > 0 ? 1 : -1;
            if (owl.x < -100 || owl.x > W + 100 || owl.y < -100 || owl.y > H + 100) {
                owl = null;
                hideTimer = 0;
            }
        } else {
            const toBat = Math.atan2(bat.y - owl.y, bat.x - owl.x);
            const vx = Math.cos(toBat);
            owl.x += vx * OWL_SPEED;
            owl.y += Math.sin(toBat) * OWL_SPEED;
            if (Math.abs(vx) > 0.2) owl.facing = vx > 0 ? 1 : -1;
            const dist = Math.hypot(bat.x - owl.x, bat.y - owl.y);
            if (dist < FREEZE_DIST && !hidden) frozen = true;
            if (frozen && dist < CATCH_DIST) finish("over", "The owl caught you.", true);
        }
    }

    if (energy <= 0) finish("over", "You ran out of energy.");
    else if (nightTimer <= 0) finish("won", "You made it to dawn!");
}

// ---------- Drawing ----------
function drawTutorialText() {
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.fillRect(80, 90, W - 160, 540);
    ctx.strokeStyle = "#b388ff";
    ctx.lineWidth = 3;
    ctx.strokeRect(80, 90, W - 160, 540);

    drawText("HOW TO PLAY", W / 2, 165, 48, "#b388ff");
    drawText("1) Survive the owl's hunt by hiding", W / 2, 245, 26, "#ff8a80");
    drawText("under the leaves.", W / 2, 278, 26, "#ff8a80");
    drawText("2) Restore energy by eating moths.", W / 2, 345, 26, "#ffd54f");
    drawText("Click or press Space to send an echo and find them.", W / 2, 378, 26, "#ffd54f");
    drawText("3) Make it until dawn!", W / 2, 445, 26, "#ffffff");
    drawText("Move: WASD or arrow keys", W / 2, 500, 20, "#cccccc");
    drawText("Careful: every few echoes call the owl.", W / 2, 530, 20, "#cccccc");

    drawButton(goBtn);
}

function drawTutorial() {
    if (ready(imgTutorial)) {
        ctx.drawImage(imgTutorial, 0, 0, W, H);
        drawButton(goBtn);
    } else {
        drawTutorialText();   // fallback until your tutorial art exists
    }
}

function drawFallbackForest() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1b2a8a");
    g.addColorStop(1, "#0b1450");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#cfd8ff";
    ctx.beginPath();
    ctx.arc(W * 0.75, 90, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0a0c3a";
    for (let i = 0; i < 6; i++) {
        const tx = 60 + i * 170;
        ctx.fillRect(tx, 0, 18, H);
        for (let j = 0; j < 5; j++) {
            ctx.beginPath();
            ctx.ellipse(tx + 9, 100 + j * 130, 70, 22, 0, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawWorld() {
    if (ready(imgBg)) ctx.drawImage(imgBg, 0, 0, W, H);
    else drawFallbackForest();
}

function drawBat() {
    ctx.save();
    let ox = 0, oy = 0;
    if (frozen) { ox = (Math.random() - 0.5) * 4; oy = (Math.random() - 0.5) * 4; }
    ctx.translate(bat.x + ox, bat.y + oy);
    ctx.scale(batFacing * BAT_ART_FACES, 1);

    let img = (Math.floor(batAnim / ANIM_FRAMES) % 2 === 0) ? imgBat : imgBat2;
    if (!ready(img)) img = imgBat;
    if (ready(img)) {
        const w = 100;
        const h = w * img.naturalHeight / img.naturalWidth;
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
        const wing = Math.sin(flap) * 10;
        ctx.fillStyle = "#b388ff";
        ctx.shadowColor = "#b388ff";
        ctx.shadowBlur = 15;
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-8, 0); ctx.lineTo(-36, -12 + wing); ctx.lineTo(-24, 10);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(8, 0); ctx.lineTo(36, -12 + wing); ctx.lineTo(24, 10);
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();
}

function drawOwl() {
    let img = (Math.floor(owl.anim / ANIM_FRAMES) % 2 === 0) ? imgOwl : imgOwl2;
    if (!ready(img)) img = imgOwl;
    if (ready(img)) {
        const w = 120;
        const h = w * img.naturalHeight / img.naturalWidth;
        ctx.save();
        ctx.translate(owl.x, owl.y);
        ctx.scale(owl.facing * OWL_ART_FACES, 1);
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.restore();
        return;
    }
    ctx.save();
    const wing = 10 + Math.sin(flap) * 6;
    ctx.fillStyle = "#3a1020";
    ctx.beginPath(); ctx.arc(owl.x, owl.y, 28, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(owl.x - 42, owl.y, 30, wing, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(owl.x + 42, owl.y, 30, wing, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ff3030";
    ctx.shadowColor = "#ff3030";
    ctx.shadowBlur = 15;
    ctx.beginPath(); ctx.arc(owl.x - 10, owl.y - 5, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(owl.x + 10, owl.y - 5, 5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}

function drawLeaves() {
    ctx.save();
    ctx.globalAlpha = 0.85;
    if (ready(imgLeaves)) {
        ctx.drawImage(imgLeaves, 0, 0, W, H);
    } else {
        ctx.fillStyle = "#1f6b3a";
        for (const z of hideZones) {
            for (let i = 0; i < 6; i++) {
                ctx.beginPath();
                ctx.ellipse(z.x + (i % 3) * z.w / 3 + z.w / 6, z.y + Math.floor(i / 3) * z.h / 2 + z.h / 4,
                    z.w / 4, z.h / 3, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }
    ctx.restore();
    if (showZones) {
        ctx.strokeStyle = "yellow";
        ctx.lineWidth = 1;
        for (const z of hideZones) ctx.strokeRect(z.x, z.y, z.w, z.h);
    }
}

function drawText(str, x, y, size, color) {
    ctx.font = "bold " + size + "px sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
}

function drawBar(x, y, w, h, fraction, color) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, fraction)), h);
}

function draw() {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);

    // dim forest in the dark
    const dawn = Math.max(0, Math.min(1, 1 - nightTimer / NIGHT_LENGTH));   // 0 at dusk, 1 at dawn
    ctx.globalAlpha = DIM + (DIM_END - DIM) * dawn;
    drawWorld();
    ctx.globalAlpha = 1;

    // echo waves reveal the forest as they travel
    for (const w of waves) {
        const life = 1 - w.r / WAVE_MAX;
        ctx.save();
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = 0.8 * life;
        drawWorld();
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = "#b388ff";
        ctx.shadowColor = "#b388ff";
        ctx.shadowBlur = 20;
        ctx.lineWidth = 3;
        ctx.globalAlpha = life;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    // prey, only visible right after an echo hits them
    for (const p of prey) {
        if (p.seen > 0) {
            ctx.save();
            ctx.globalAlpha = p.seen / 90;
            ctx.fillStyle = "#ffd54f";
            ctx.shadowColor = "#ffd54f";
            ctx.shadowBlur = 20;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    drawBat();
    drawLeaves();          // leaves are drawn after the bat, so it hides under them
    if (owl) drawOwl();

    // sunrise tint: orange glow rising from the bottom, stronger as dawn nears
    if (dawn > 0) {
        const a = SUN_TINT_MAX * dawn * dawn;   // dawn * dawn = barely visible early, strong late
        const g = ctx.createLinearGradient(0, H, 0, 0);
        g.addColorStop(0, "rgba(255,150,50," + a + ")");
        g.addColorStop(1, "rgba(255,190,110," + (a * 0.35) + ")");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    }

    // red warning glow while the owl hunts
    if (owl && !owl.leaving && state === "play") {
        const pulse = 0.15 + 0.1 * Math.sin(Date.now() / 150);
        const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
        g.addColorStop(0, "rgba(255,0,0,0)");
        g.addColorStop(1, "rgba(255,0,0," + pulse + ")");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    }

    if (state === "play" || state === "over" || state === "won") {
        // energy and dawn bars
        const col = energy > 50 ? "#4caf50" : energy > 25 ? "#ff9800" : "#f44336";
        drawBar(20, 20, 240, 18, energy / 100, col);
        drawBar(W - 260, 20, 240, 18, 1 - nightTimer / NIGHT_LENGTH, "#ffd54f");
        ctx.font = "14px sans-serif";
        ctx.textAlign = "left";
        ctx.fillStyle = "#fff";
        ctx.fillText("Energy", 20, 56);
        ctx.textAlign = "right";
        ctx.fillText("Dawn", W - 20, 56);
        ctx.textAlign = "center";
        ctx.fillText("Moths eaten: " + ate, W / 2, 34);
        if (state === "play") {
            if (frozen) drawText("FROZEN!", W / 2, H - 40, 36, "#ff5252");
            else if (owl && !owl.leaving && isHidden()) drawText("Hidden... stay still", W / 2, H - 40, 24, "#a5d6a7");
            else if (owl && !owl.leaving) drawText("OWL! Hide under the leaves!", W / 2, H - 40, 28, "#ff5252");
        }
    }

    if (state === "title") {
        if (ready(imgTitle)) {
            ctx.drawImage(imgTitle, 0, 0, W, H);
        } else {
            drawText("PLAYBACK", W / 2, H / 2 - 60, 72, "#b388ff");
        }
        drawButton(startBtn);
    } else if (state === "tutorial") {
        drawTutorial();
    } else if (state === "over" || state === "won") {
        const card = state === "won" ? imgWin : imgDeath;
        if (ready(card)) {
            ctx.drawImage(card, 0, 0, W, H);
            drawText(reason, W / 2, H - 100, 26, "#ffffff");
            drawText("Moths eaten: " + ate, W / 2, H - 65, 26, "#ffffff");
            if (endDelay === 0) drawText("Click to play again", W / 2, H - 25, 26, "#b388ff");
        } else {
            ctx.fillStyle = "rgba(0,0,0,0.6)";
            ctx.fillRect(0, 0, W, H);
            if (state === "over") drawText("WASTED", W / 2, H / 2 - 30, 80, "#ff5252");
            else drawText("DAWN!", W / 2, H / 2 - 30, 80, "#ffd54f");
            if (endDelay === 0) drawText("Click to play again", W / 2, H / 2 + 120, 26, "#b388ff");
        }
    }
    // jumpscare covers everything for a moment, then the death screen shows
    if (jumpscare > 0) {
        const t = 1 - jumpscare / JUMPSCARE_FRAMES;       // 0 to 1
        const zoom = 1 + t * 0.2;                         // slowly zooms in
        const sx = (Math.random() - 0.5) * 24;            // shake
        const sy = (Math.random() - 0.5) * 24;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, H);
        if (ready(imgJumpscare)) {
            ctx.save();
            ctx.translate(W / 2 + sx, H / 2 + sy);
            ctx.scale(zoom, zoom);
            ctx.drawImage(imgJumpscare, -W / 2, -H / 2, W, H);
            ctx.restore();
        }
        if (jumpscare % 10 < 2) {                         // quick white flashes
            ctx.fillStyle = "rgba(255,255,255,0.35)";
            ctx.fillRect(0, 0, W, H);
        }
    }
}
// ---------- Main loop (fixed 60 updates/sec, even on fast screens) ----------
let last = performance.now();
let acc = 0;
function frame(now) {
    acc += Math.min(now - last, 100);
    last = now;
    while (acc >= 1000 / 60) {
        update();
        acc -= 1000 / 60;
    }
    draw();
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

sound