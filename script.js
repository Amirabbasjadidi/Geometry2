// Canvas colours come from CSS custom properties, so drawings follow the light/dark theme.
const C = {};

// Animation frames queued by a proof the user has already left are dropped.
let gen = 0;
const nativeRAF = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = cb => { const g = gen; return nativeRAF(t => g === gen && cb(t)); };

// Hash routes: #l2 = lesson 2 menu, #l2/4 = 5th topic of lesson 2. Gives working back button and shareable links.
function route() {
    gen++;
    const cs = getComputedStyle(document.documentElement);
    for (const k of ['bg', 'fg', 'accent']) C[k] = cs.getPropertyValue('--canvas-' + k).trim();

    const [, l, t] = location.hash.match(/^#l([1-3])(?:\/(\d+))?$/) || [];
    const menu = l && document.getElementById('menu-' + l);
    const topics = menu ? [...menu.querySelectorAll('[data-fn]')] : [];
    const topic = topics[t];
    const view = document.getElementById(topic ? 'proof-view' : menu ? menu.id : 'main-menu');
    document.querySelectorAll('.view').forEach(v => v.hidden = v !== view);
    const crumbs = [['#', 'خانه']];
    if (menu) crumbs.push(['#l' + l, menu.querySelector('h2').textContent]);
    if (topic) {
        crumbs.push([null, topic.textContent]);
        document.getElementById('proof-title').textContent = topic.textContent;
        document.getElementById('proof-count').textContent = `${+t + 1} از ${topics.length}`;
        const prev = document.getElementById('prev'), next = document.getElementById('next');
        prev.hidden = t == 0;
        next.hidden = t == topics.length - 1;
        prev.href = `#l${l}/${+t - 1}`;
        next.href = `#l${l}/${+t + 1}`;
        document.getElementById('back').href = '#l' + l;
        window[topic.dataset.fn]();
    }
    document.getElementById('crumbs').innerHTML = crumbs.map(([h, s], i) =>
        h && i < crumbs.length - 1 ? `<a href="${h}">${s}</a>` : `<span aria-current="page">${s}</span>`).join('<span aria-hidden="true">›</span>');
    document.title = (topic ? topic.textContent : menu ? menu.querySelector('h2').textContent : 'فصل اول: دایره') + ' | هندسه ۲';
    window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', route);

// Types text one character at a time; a newer call on the same element cancels the older one.
function typeText(el, text, speed = 40) {
    const tok = el.dataset.tok = (+el.dataset.tok || 0) + 1;
    const chars = [...text];
    let i = 0;
    el.textContent = '';
    (function type() {
        if (tok != el.dataset.tok || i >= chars.length) return;
        el.textContent += chars[i++];
        setTimeout(type, speed);
    })();
}

// ---------- Geometry helpers. Angles are in degrees, counter-clockwise, like in the textbook. ----------
const P = (x, y) => ({ x, y });
const polar = (o, r, deg) => P(o.x + r * Math.cos(deg * Math.PI / 180), o.y - r * Math.sin(deg * Math.PI / 180));
const mid = (a, b) => P((a.x + b.x) / 2, (a.y + b.y) / 2);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ang = (o, p) => (Math.atan2(o.y - p.y, p.x - o.x) * 180 / Math.PI + 360) % 360;
function foot(p, a, b) { // foot of the perpendicular from p to line ab
    const dx = b.x - a.x, dy = b.y - a.y, t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    return P(a.x + t * dx, a.y + t * dy);
}
function inter(a, b, c, d) { // intersection of lines ab and cd
    const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
    const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
    return P(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y));
}
function hits(f, x, o, r) { // [near, far] points where the line from f through x cuts circle (o, r)
    const dx = x.x - f.x, dy = x.y - f.y, fx = f.x - o.x, fy = f.y - o.y;
    const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r, s = Math.sqrt(b * b - 4 * a * c);
    return [(-b - s) / (2 * a), (-b + s) / (2 * a)].map(t => P(f.x + t * dx, f.y + t * dy));
}
// common tangents of two circles: two [T, T′] pairs (external, or internal when `internal`)
function tangents(o1, r1, o2, r2, internal) {
    const d = dist(o1, o2), k = internal ? -1 : 1, c = (r1 - k * r2) / d, s = Math.sqrt(1 - c * c);
    const ux = (o2.x - o1.x) / d, uy = (o2.y - o1.y) / d;
    return [1, -1].map(g => {
        const nx = ux * c - g * uy * s, ny = uy * c + g * ux * s;
        return [P(o1.x + r1 * nx, o1.y + r1 * ny), P(o2.x + k * r2 * nx, o2.y + k * r2 * ny)];
    });
}
// segment ab grown by `len` px at both ends
function extend(a, b, len) {
    const d = dist(a, b), ux = (b.x - a.x) / d * len, uy = (b.y - a.y) / d * len;
    return [P(a.x - ux, a.y - uy), P(b.x + ux, b.y + uy)];
}
// polygon whose sides touch circle (O, r) at the angles ts (ascending, gaps < 180°)
const tangentPolygon = (O, r, ts) => ts.map((a, i) => {
    const h = ((ts[(i + 1) % ts.length] - a + 360) % 360) / 2;
    return polar(O, r / Math.cos(h * Math.PI / 180), a + h);
});

// ---------- Scene steps ----------
const seg = (a, b, o = {}) => ({ a, b, ...o });
const circ = (o, r, opt = {}) => ({ o, r, ...opt });
const arc = (o, r, from, to) => { // highlighted arc, counter-clockwise from point `from` to point `to`
    const f = ang(o, from), t = ang(o, to);
    return circ(o, r, { from: f, to: t > f ? t : t + 360, c: 'accent', w: 4 });
};
const line = (a, b, len, o) => seg(...extend(a, b, len), o);
const poly = (pts, opt) => pts.map((p, i) => seg(p, pts[(i + 1) % pts.length], opt));
const dots = (...pts) => pts.map(dot => ({ dot }));
const lab = (t, p) => ({ t, p });
// each label sits 18px further from `from` (usually the figure's centre) than its point
const labels = (map, from) => Object.entries(map).map(([t, p]) => {
    const d = dist(p, from) || 1;
    return lab(t, P(p.x + (p.x - from.x) / d * 18, p.y + (p.y - from.y) / d * 18));
});

// Draws the steps one after another, then types the proof.
function scene(steps, text) {
    const ctx = document.getElementById('canvas').getContext('2d');
    steps = steps.flat(2);
    ctx.setLineDash([]);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 400, 400);
    ctx.font = '20px Estedad';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let i = 0;
    (function next() {
        const s = steps[i++];
        // LRM keeps a leading ∠ / ∿ / √ attached to the formula it starts when the line is Persian
        if (!s) return typeText(document.getElementById('proof'), text.replace(/[∠∿√](?=[A-Za-z(])/g, '‎$&'));
        ctx.strokeStyle = ctx.fillStyle = C[s.c || (s.t || s.dot ? 'accent' : 'fg')];
        ctx.setLineDash(s.dash ? [5, 5] : []);
        ctx.lineWidth = s.w || 2;
        if (s.t) {
            ctx.fillText(s.t, s.p.x, s.p.y);
            return next();
        }
        if (s.dot) {
            ctx.beginPath();
            ctx.arc(s.dot.x, s.dot.y, 4, 0, Math.PI * 2);
            ctx.fill();
            return next();
        }
        const a0 = -(s.from || 0) * Math.PI / 180, a1 = -(s.to ?? 360) * Math.PI / 180;
        let p = 0;
        (function tick() {
            p = Math.min(p + (s.r ? 0.03 : 0.08), 1);
            ctx.beginPath();
            if (s.r) ctx.arc(s.o.x, s.o.y, s.r, a0, a0 + p * (a1 - a0), true);
            else { ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.a.x + p * (s.b.x - s.a.x), s.a.y + p * (s.b.y - s.a.y)); }
            ctx.stroke();
            p < 1 ? requestAnimationFrame(tick) : next();
        })();
    })();
}

const O = P(200, 200);
const center = (o = O, name = 'O') => [dots(o), lab(name, P(o.x, o.y + 22))];

// ---------- Lesson 1 ----------
function showCentralAngle() {
    const R = 140, A = polar(O, R, 20), B = polar(O, R, 120);
    scene([
        circ(O, R), seg(O, A), seg(O, B), arc(O, R, A, B),
        center(), labels({ A, B }, O),
    ], '∠AOB = ∿AB\nاندازه زاویه مرکزی با کمان روبه‌رویش برابر است.');
}

function showInscribedAngle() {
    const R = 140, M = polar(O, R, 250), A = polar(O, R, 30), B = polar(O, R, 150);
    scene([
        circ(O, R), seg(M, A), seg(M, B), arc(O, R, A, B),
        center(), labels({ M, A, B }, O),
    ], '∠M = ∿AB / 2\nاندازه زاویه محاطی نصف کمان روبه‌رویش است.');
}

function showTangentAngle() {
    const R = 140, N = polar(O, R, 270), A = polar(O, R, 40);
    scene([
        circ(O, R), line(P(N.x - 1, N.y), P(N.x + 1, N.y), 150), seg(N, A), arc(O, R, N, A),
        center(), labels({ N, A }, O),
    ], '∠N = ∿AN / 2\nاندازه زاویه ظلی نصف کمان روبه‌رویش است.');
}

function showInternalAngle() {
    const R = 140, [A, B, Cc, D] = [150, 60, 300, 220].map(a => polar(O, R, a)), M = inter(A, Cc, B, D);
    scene([
        circ(O, R), seg(A, Cc), seg(B, D), arc(O, R, B, A), arc(O, R, D, Cc),
        dots(M), lab('P', P(M.x, M.y - 20)), center(), labels({ A, B, C: Cc, D }, O),
    ], '∠APB = (∿AB + ∿CD) / 2\n∠BPC = (∿BC + ∿AD) / 2\nزاویه داخلی برابر نصف مجموع دو کمان روبه‌رویش است.');
}

function showExternalAngle() {
    const o = P(200, 235), R = 125, F = P(200, 30);
    const [Cc, A] = hits(F, P(300, 330), o, R), [D, B] = hits(F, P(100, 330), o, R);
    scene([
        circ(o, R), seg(F, A), seg(F, B), arc(o, R, B, A), arc(o, R, Cc, D),
        dots(F), lab('F', P(F.x + 18, F.y)), center(o), labels({ A, B, C: Cc, D }, o),
    ], '∠F = (∿AB − ∿CD) / 2\nزاویه خارجی برابر نصف تفاضل دو کمان روبه‌رویش است.');
}

function chordScene(text, a, b) {
    const R = 140, A = polar(O, R, a), B = polar(O, R, b), H = mid(A, B), m = (a + b) / 2, Cc = polar(O, R, m);
    scene([
        circ(O, R), seg(A, B), seg(O, A, { dash: 1 }), seg(O, B, { dash: 1 }), seg(polar(O, R, m + 180), Cc, { c: 'accent' }),
        dots(H), center(), labels({ A, B, C: Cc }, O), lab('H', P(H.x + 16, H.y - 14)),
    ], text);
}

function showDiameterPerpendicularToChord() {
    chordScene('فرض: OC ⊥ AB (∠H₁ = ∠H₂ = 90°)\nحکم: AH = BH , ∿AC = ∿BC\nاثبات: OA = OB = r , OH = OH ⇒ ΔOAH ≅ ΔOBH (وتر و یک ضلع)\n⇒ AH = BH\nاز طرفی ∠O₁ = ∠O₂ ⇒ ∿AC = ∿BC', 210, 330);
}

function showDiameterBisectingChord() {
    chordScene('فرض: AH = BH\nحکم: ∠H₁ = ∠H₂ = 90°\nاثبات: OA = OB = r , AH = BH , OH = OH\n⇒ ΔOAH ≅ ΔOBH (ض ض ض) ⇒ ∠H₁ = ∠H₂\nاز طرفی ∠H₁ + ∠H₂ = 180° ⇒ ∠H₁ = ∠H₂ = 90°\nاز طرفی ∠O₁ = ∠O₂ ⇒ ∿AC = ∿BC', 160, 60);
}

function showDiameterInequalityProof() {
    const R = 140, [A, B, Cc, D] = [150, 30, 250, 310].map(a => polar(O, R, a)), H = mid(A, B), H2 = mid(Cc, D);
    scene([
        circ(O, R), seg(A, B), seg(Cc, D), seg(O, H, { dash: 1, c: 'accent' }), seg(O, H2, { dash: 1, c: 'accent' }), seg(O, A, { dash: 1 }), seg(O, Cc, { dash: 1 }),
        dots(H, H2), center(), labels({ A, B, C: Cc, D }, O), lab('H', P(H.x, H.y - 18)), lab('H′', P(H2.x, H2.y + 18)),
    ], 'فرض: AB > CD\nحکم: OH < OH′\nAB > CD ⇒ AB / 2 > CD / 2 ⇒ AH > CH′\n⇒ AH² > CH′² ⇒ r² − OH² > r² − OH′²\n⇒ OH² < OH′² ⇒ OH < OH′\nبرای عکس قضیه، همین مراحل را از پایین به بالا طی می‌کنیم.');
}

function showParallelChordsProof() {
    const R = 140, [A, Cc, B, D] = [140, 40, 220, 320].map(a => polar(O, R, a));
    scene([
        circ(O, R), seg(A, Cc), seg(B, D), seg(A, D, { dash: 1 }), arc(O, R, A, B), arc(O, R, D, Cc),
        center(), labels({ A, B, C: Cc, D }, O),
    ], 'فرض: AC ‖ BD\nحکم: ∿AB = ∿CD\nمورب AD را رسم می‌کنیم.\nطبق قضیه خطوط موازی و مورب: ∠CAD = ∠ADB\nهر دو زاویه محاطی‌اند ⇒ ∿CD / 2 = ∿AB / 2\n⇒ ∿AB = ∿CD');
}

function showSpecialCaseProof() {
    const R = 140, A = polar(O, R, 150), B = polar(O, R, 30), Cc = polar(O, R, 270);
    scene([
        circ(O, R), seg(A, B), line(P(Cc.x - 1, Cc.y), P(Cc.x + 1, Cc.y), 150), seg(A, Cc, { dash: 1 }),
        arc(O, R, A, Cc), arc(O, R, Cc, B),
        center(), labels({ A, B, C: Cc }, O), lab('d', P(Cc.x + 140, Cc.y - 16)),
    ], 'فرض: d ‖ AB و d در C بر دایره مماس است\nحکم: ∿AC = ∿BC\nمورب AC را رسم می‌کنیم.\nطبق قضیه خطوط موازی و مورب، زاویه محاطی A با زاویه ظلی C برابر است\n⇒ ∿BC / 2 = ∿AC / 2\n⇒ ∿AC = ∿BC');
}

// ---------- Lesson 2 ----------
function showlengthRelation1() {
    const o = P(240, 220), R = 120, A = P(40, 80), d = dist(o, A), t = ang(o, A) - Math.acos(R / d) * 180 / Math.PI;
    const B = polar(o, R, t), [D, Cc] = hits(A, P(250, 250), o, R);
    scene([
        circ(o, R), seg(A, B), seg(A, Cc), seg(B, D, { dash: 1, c: 'accent' }), seg(B, Cc, { dash: 1, c: 'accent' }),
        dots(A), center(o), labels({ A, B, C: Cc, D }, o),
    ], 'AB مماس و ACD قاطع است.\n∠A = ∠A , ∠ABD = ∿BD / 2 = ∠ACB\n⇒ ΔABD ∼ ΔACB\n⇒ BD / CB = AD / AB = AB / AC\n⇒ AB² = AD × AC');
}

function lengthRelation2() {
    const R = 140, [A, B, Cc, D] = [150, 75, 340, 235].map(a => polar(O, R, a)), M = inter(A, Cc, B, D);
    scene([
        circ(O, R), seg(A, Cc), seg(B, D), seg(A, D, { dash: 1, c: 'accent' }), seg(B, Cc, { dash: 1, c: 'accent' }),
        dots(M), lab('M', P(M.x, M.y - 20)), center(), labels({ A, B, C: Cc, D }, O),
    ], '∠M₁ = ∠M₂ (متقابل به رأس)\n∠D = ∿AB / 2 = ∠C\n⇒ ΔAMD ∼ ΔBMC\n⇒ AD / BC = AM / BM = MD / MC\n⇒ AM × MC = BM × MD');
}

function showlengthRelation3() {
    const o = P(240, 210), R = 120, A = P(30, 70);
    const [B, Cc] = hits(A, P(240, 150), o, R), [E, D] = hits(A, P(230, 280), o, R);
    scene([
        circ(o, R), seg(A, Cc), seg(A, D), seg(Cc, E, { dash: 1, c: 'accent' }), seg(B, D, { dash: 1, c: 'accent' }),
        dots(A), center(o), labels({ A, B, C: Cc, D, E }, o),
    ], '∠A = ∠A , ∠C = ∿BE / 2 = ∠D\n⇒ ΔACE ∼ ΔADB\n⇒ CE / DB = AE / AB = AC / AD\n⇒ AB × AC = AE × AD');
}

function twoCircles(o1, r1, o2, r2, ext, int, text, extra = []) {
    scene([
        circ(o1, r1), circ(o2, r2), seg(o1, o2, { dash: 1 }),
        ext ? tangents(o1, r1, o2, r2).map(([a, b]) => line(a, b, 60, { c: 'accent' })) : [],
        int ? tangents(o1, r1, o2, r2, true).map(([a, b]) => line(a, b, 50, { c: 'accent', dash: 1 })) : [],
        extra, center(o1), center(o2, 'O′'),
    ], text);
}

function showTwodisjointcircles() {
    twoCircles(P(115, 200), 75, P(300, 200), 45, true, true, 'دو دایره متخارج\nOO′ > r + r′\nدو مماس مشترک خارجی\nدو مماس مشترک داخلی');
}

function showTwoexternallytangentcircles() {
    twoCircles(P(150, 200), 90, P(290, 200), 50, true, false, 'دو دایره مماس بیرون\nOO′ = r + r′\nدو مماس مشترک خارجی\nیک مماس مشترک داخلی',
        line(P(240, 199), P(240, 201), 130, { c: 'accent', dash: 1 }));
}

function showTwointersectingcircles() {
    twoCircles(P(160, 200), 100, P(275, 200), 70, true, false, 'دو دایره متقاطع\nr − r′ < OO′ < r + r′\nدو مماس مشترک خارجی\nبدون مماس مشترک داخلی');
}

function showTwointernallytangentcircles() {
    twoCircles(P(200, 200), 130, P(270, 200), 60, false, false, 'دو دایره مماس درون\nOO′ = r − r′\nیک مماس مشترک خارجی\nبدون مماس مشترک داخلی',
        line(P(330, 199), P(330, 201), 150, { c: 'accent' }));
}

function showTwoconcentriccircles() {
    const R = 140, r = 70;
    scene([
        circ(O, R), circ(O, r), seg(O, polar(O, R, 30), { dash: 1, c: 'accent' }), seg(O, polar(O, r, 150), { dash: 1, c: 'accent' }),
        center(), lab('r', polar(O, 95, 42)), lab('r′', polar(O, 45, 168)),
    ], 'دو دایره هم‌مرکز\nOO′ = 0\nبدون مماس مشترک');
}

function commonTangentScene(internal, text) {
    const o1 = P(130, 210), r1 = 85, o2 = P(305, 210), r2 = 50;
    const [T, T2] = tangents(o1, r1, o2, r2, internal).sort((p, q) => p[0].y - q[0].y)[0];
    const A = polar(o1, internal ? r1 + r2 : r1 - r2, ang(o1, T));
    scene([
        circ(o1, r1), circ(o2, r2), seg(o1, o2), line(T, T2, 30, { c: 'accent' }),
        seg(o1, internal ? A : T), seg(o2, T2), seg(o2, A, { dash: 1, c: 'accent' }),
        dots(T, T2, A), center(o1), center(o2, 'O′'),
        labels({ T, 'T′': T2 }, mid(o1, o2)), lab('A', P(A.x - 18, A.y + (internal ? -6 : 10))),
    ], text);
}

function showLengthofexternalcommontangent() {
    commonTangentScene(false, 'AT ⊥ TT′ , O′T′ ⊥ TT′ ⇒ AT ‖ O′T′\nروی OT نقطه A را طوری می‌گیریم که AT = O′T′ = r′\nپس TT′O′A مستطیل است ⇒ O′A = TT′ , OA = r − r′\nΔOAO′: OO′² = OA² + AO′² ⇒ d² = (r − r′)² + TT′²\n⇒ TT′ = √(d² − (r − r′)²)');
}

function showLengthofthecommoninternaltangent() {
    commonTangentScene(true, 'O′T′ ⊥ TT′ , AT ⊥ TT′ ⇒ AT ‖ O′T′\nامتداد OT را به اندازه r′ ادامه می‌دهیم تا نقطه A ⇒ AT = O′T′ = r′\nپس TT′O′A مستطیل است ⇒ O′A = TT′ , OA = r + r′\nΔOAO′: OO′² = OA² + AO′² ⇒ d² = (r + r′)² + TT′²\n⇒ TT′ = √(d² − (r + r′)²)');
}

// ---------- Lesson 3 ----------
function showInscribedPolygon() {
    const R = 140, [A, B, Cc, D] = [30, 120, 225, 324].map(a => polar(O, R, a)), M = inter(A, Cc, B, D);
    scene([
        circ(O, R), poly([A, B, Cc, D]), seg(A, Cc, { dash: 1 }), seg(B, D, { dash: 1 }),
        dots(M), lab('M', P(M.x + 18, M.y - 10)), center(), labels({ A, B, C: Cc, D }, O),
    ], 'چهارضلعی محاطی ABCD:\n∠A + ∠C = ∠B + ∠D = 180°\nMA × MC = MB × MD');
}

function showCircumscribedPolygon() {
    const O = P(200, 200), r = 110, ts = [80, 150, 220, 290, 350];
    const V = tangentPolygon(O, r, ts), H = ts.map(a => polar(O, r, a));
    scene([
        circ(O, r), poly(V),
        H.map(h => seg(O, h, { dash: 1 })), V.map(v => seg(O, v, { dash: 1, c: 'accent' })),
        dots(O, ...H), labels({ A: V[0], B: V[1], C: V[2], D: V[3], E: V[4] }, O), lab('O', P(200, 222)),
    ], 'دایره بر همه اضلاع مماس است، پس فاصله O از همه اضلاع برابر r است.\nهر نقطه روی نیمساز یک زاویه، از دو ضلع آن به یک فاصله است.\nپس O روی نیمساز همه زاویه‌ها قرار دارد.\nنتیجه: چندضلعی محیطی است ⇔ نیمسازهای زاویه‌هایش همرس باشند.');
}

function showTriangleCircles() {
    const O = P(200, 200), R = 150;
    const A = polar(O, R, 100), B = polar(O, R, 215), Cc = polar(O, R, 330);
    const a = dist(B, Cc), b = dist(Cc, A), c = dist(A, B), s = a + b + c;
    const I = P((a * A.x + b * B.x + c * Cc.x) / s, (a * A.y + b * B.y + c * Cc.y) / s), r = dist(I, foot(I, B, Cc));
    scene([
        poly([A, B, Cc]),
        [mid(A, B), mid(B, Cc), mid(Cc, A)].map(m => seg(O, m, { dash: 1 })), circ(O, R),
        [A, B, Cc].map(v => seg(v, I, { dash: 1, c: 'accent' })), circ(I, r, { c: 'accent' }),
        dots(O, I), labels({ A, B, C: Cc }, O), lab('O', P(O.x + 18, O.y + 4)), lab('I', P(I.x - 16, I.y + 10)),
    ], 'نقطه O محل همرسی عمودمنصف‌هاست:\nOA = OB = OC = R\nپس دایره به مرکز O و شعاع R از سه رأس می‌گذرد و مثلث محاطی است.\nنقطه I محل همرسی نیمسازهاست، پس فاصله I از سه ضلع برابر r است.\nپس دایره به مرکز I و شعاع r بر سه ضلع مماس است و مثلث محیطی است.');
}

function showCyclicQuad() {
    const O = P(200, 200), R = 140;
    const [A, B, Cc, D] = [110, 200, 290, 20].map(a => polar(O, R, a));
    scene([
        circ(O, R), poly([A, B, Cc, D]), seg(B, D, { dash: 1 }),
        dots(O), labels({ A, B, C: Cc, D }, O), lab('O', P(200, 222)),
    ], 'طبق قضیه زاویه محاطی:\n∠A = ∿BCD / 2 , ∠C = ∿BAD / 2\n∠A + ∠C = (∿BCD + ∿BAD) / 2 = 360° / 2 = 180°\nبه همین ترتیب: ∠B + ∠D = 180°\nعکس: اگر زاویه‌های مقابل مکمل باشند، چهارضلعی محاطی است.');
}

function showTangentialQuad() {
    const O = P(200, 200), r = 90, ts = [60, 150, 235, 310];
    const [A, B, Cc, D] = tangentPolygon(O, r, ts), [Q, M, N, Pt] = ts.map(a => polar(O, r, a));
    scene([
        circ(O, r), poly([A, B, Cc, D]), [M, N, Pt, Q].map(t => seg(O, t, { dash: 1 })),
        dots(O, M, N, Pt, Q), labels({ A, B, C: Cc, D, M, N, P: Pt, Q }, O), lab('O', P(200, 222)),
    ], 'مماس‌های رسم‌شده از یک نقطه برابرند:\nAM = AQ , BM = BN , CN = CP , DP = DQ\nAB + CD = AM + BM + CP + DP\nAD + BC = AQ + DQ + BN + CN\n⇒ AB + CD = AD + BC');
}

function showRegularPolygon() {
    const O = P(200, 205), R = 150, V = [0, 1, 2, 3, 4].map(k => polar(O, R, 90 + 72 * k));
    scene([
        poly(V), circ(O, R), V.map(v => seg(O, v, { dash: 1 })),
        circ(O, R * Math.cos(Math.PI / 5), { c: 'accent' }), seg(O, mid(V[0], V[1]), { dash: 1, c: 'accent' }),
        dots(O), labels({ A: V[0], B: V[1], C: V[2], D: V[3], E: V[4] }, O), lab('O', P(200, 228)),
    ], 'نیمسازهای ∠A و ∠B در O همرس‌اند:\n∠OAB = ∠OBA ⇒ OA = OB\nطبق حالت (ض ز ض): ΔOAB ≅ ΔOBC ⇒ OB = OC\nبه همین ترتیب O از همه رأس‌ها به یک فاصله است، پس مرکز دایره محیطی است.\nاضلاع برابرند و وترهای برابر از مرکز به یک فاصله‌اند، پس O مرکز دایره محاطی هم هست.\nنتیجه: هر چندضلعی منتظم هم محاطی و هم محیطی است.');
}

function showBicentricTrapezoid() {
    const a = 240, b = 120, h = Math.sqrt(a * b), yt = 200 - h / 2, yb = 200 + h / 2;
    const A = P(200 - b / 2, yt), B = P(200 + b / 2, yt), Cc = P(200 + a / 2, yb), D = P(200 - a / 2, yb), H = P(A.x, yb);
    const y0 = ((a / 2) ** 2 - (b / 2) ** 2 + yb * yb - yt * yt) / (2 * (yb - yt)), Oc = P(200, y0);
    scene([
        poly([A, B, Cc, D]), circ(P(200, 200), h / 2, { c: 'accent' }), circ(Oc, dist(Oc, A)), seg(A, H, { dash: 1 }),
        dots(H), labels({ A, B, C: Cc, D }, P(200, 200)), lab('H', P(H.x, H.y + 18)),
    ], 'فرض: AB = b , CD = a , AD = BC\nAB ‖ CD ⇒ ∠A + ∠D = 180°\nساق‌ها برابرند ⇒ ∠C = ∠D ⇒ ∠A + ∠C = 180°\nپس ذوزنقه محاطی است.\nچون محیطی است: AB + CD = AD + BC ⇒ AD = (a + b) / 2\nDH = (a − b) / 2 ⇒ AH² = AD² − DH² = ab\n⇒ h = √ab , r = h / 2 = √ab / 2');
}

function showExcircle() {
    const A = P(200, 30), B = P(145, 140), Cc = P(255, 140);
    const a = dist(B, Cc), b = dist(Cc, A), c = dist(A, B), s = -a + b + c;
    const I = P((-a * A.x + b * B.x + c * Cc.x) / s, (-a * A.y + b * B.y + c * Cc.y) / s);
    const M = foot(I, B, Cc), T = foot(I, A, B), T2 = foot(I, A, Cc);
    scene([
        poly([A, B, Cc]), seg(B, T), seg(Cc, T2), circ(I, dist(I, M), { c: 'accent' }),
        seg(A, I, { dash: 1, c: 'accent' }), [M, T, T2].map(t => seg(I, t, { dash: 1 })),
        dots(I, M, T, T2), labels({ A, B, C: Cc, T, 'T′': T2 }, P(200, 120)), lab('M', P(M.x + 14, M.y - 12)), lab('Iₐ', P(I.x + 22, I.y)),
    ], 'مماس‌های رسم‌شده از یک نقطه برابرند:\nAT = AT′ , BT = BM , CT′ = CM\nAT + AT′ = AB + BM + AC + CM = AB + BC + AC = 2p\n⇒ AT = AT′ = p\nمرکز Iₐ محل همرسی نیمساز داخلی A و نیمسازهای خارجی B و C است.');
}

function showOctagonFromSquare() {
    const lo = 60, hi = 340, x = (hi - lo) / (2 + Math.SQRT2);
    const sq = [P(lo, lo), P(hi, lo), P(hi, hi), P(lo, hi)];
    const oct = [P(lo + x, lo), P(hi - x, lo), P(hi, lo + x), P(hi, hi - x), P(hi - x, hi), P(lo + x, hi), P(lo, hi - x), P(lo, lo + x)];
    scene([
        poly(sq, { dash: 1 }), poly(oct, { c: 'accent' }),
        lab('x', P(lo + x / 2, lo - 16)), lab('x', P(lo - 16, lo + x / 2)), lab('x√2', P(lo + x / 2 + 22, lo + x / 2 + 22)), lab('a', P(200, hi + 22)),
    ], 'از هر گوشه مربع، مثلث قائم‌الزاویه متساوی‌الساقین با ساق x جدا می‌کنیم.\nضلع مورب هشت‌ضلعی، وتر این مثلث است: x√2\nضلع هشت‌ضلعی روی ضلع مربع: a − 2x\na − 2x = x√2 ⇒ x = a / (2 + √2)\nپس ضلع هشت‌ضلعی منتظم برابر a(√2 − 1) است.');
}

function showHexagonTriangle() {
    const O = P(200, 200), R = 150, V = [180, 120, 60, 0, 300, 240].map(a => polar(O, R, a));
    const [A, B, Cc, D, E, F] = V;
    scene([
        circ(O, R), poly(V), seg(O, A), seg(O, B), seg(A, D, { dash: 1 }), poly([A, Cc, E], { c: 'accent' }),
        dots(O), labels({ A, B, C: Cc, D, E, F }, O), lab('O', P(200, 222)),
    ], '∠AOB = 360° / 6 = 60° , OA = OB = R\nپس مثلث OAB متساوی‌الاضلاع است: AB = R\nچون AD قطر است: ∠ACD = 90°\nAC² = AD² − CD² = 4R² − R² = 3R²\nپس ضلع مثلث متساوی‌الاضلاع ACE برابر R√3 است.');
}

route();
