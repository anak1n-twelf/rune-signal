// How Signal's themes look when Minimal Pond paints them across the whole page: one WGSL function,
// mp_light(uv), that Signal hands over in the contract "signal.scene". Pond puts it in its window
// shader as it is and knows nothing about the themes. Without Pond, signal.js draws them itself.
//
// Pond provides: mp_unpack, mp_grain, mp_haze (blur wanted here, in points), mp_cover (how much of
// the wallpaper the light hides, to be set here) and these rune_param floats:
//   7 width of the open right panel   31..35 palette   55 kind (KINDS)   56 amount   57 clock
//   58 mist clock   59 mist amount   60 ink of the mist   61 the picture is bound (t_tex2, tiny copy t_tex3)
//   62 the painted area has no sidebar (0/1)
//   15, 19, 23, 27 the area the light keeps to: where its middle is, as a share of the height (the fraction
//   of 15) plus points (19), and points to the right of the page's middle (the whole part of 15); and half its width (23) and height (27) in points. 0 wide: the whole page
// Try a change in an isolated copy of the app first: a bad shader closes the whole window.

const M = {};

M.KINDS = { aurora: 1, lava: 2, blood: 3, jump: 4, stars: 5, terminator1: 6 };
// The starry sky is a scene with a beginning, in clock units: it starts over when its page opens
// (from) and, with less motion, stands still at a moment when the ship is there (rest). SPAN is one
// round, SECONDS what it lasts; the ship is in view between IN and OUT, and away about ten seconds.
M.SCENE = { from: 39.4, rest: 44, span: 26, seconds: 65, in: 1.5, out: 55.9 };

M.WGSL = `
// Signal's light, painted here with the wallpaper instead of over the page: colour already times
// its strength, to be screened on. Continuous everywhere, in window space, so it passes behind
// cards, text and the logo alike.
//   aurora: three wide washes that drift and lean into each other
//   lava: wax blobs that rise, sink, melt together and part
//   blood: lava's movement as a thick wet liquid. Not a light: it covers the wallpaper (mp_cover)
//   jump: the jump to light speed, calm. The lines stand still; only a glint runs out along each
//   stars: a living night sky. A ship drops out of hyperspace, crosses and leaves (art in t_tex2)
//   terminator1: liquid metal. Blood's drops in chrome, with a pool that a shape rises from and melts into
//   mist: the ink clouds of Signal's plainest look
fn mp_hash(x: f32) -> f32 { return fract(abs(sin(x) * 43758.5453)); }
// Where the lines meet: near the middle of the page, moved over when the right panel is open.
// It must not read the screen to find the page's exact edge: a rune_sample_srgb here sent Windows'
// shader compiler (d3dcompiler_47) into endless recursion, which closes the whole app.
var<private> mp_zoom: f32 = 1.0; // window heights in the height of the light's area
fn mp_page_middle() -> f32 {
    return select(0.55, 0.5, rune_param(62u) > 0.5) - 0.5 * rune_param(7u) * u_rune.scale / u_rune.pixel_size.x;
}
fn mp_jump(uv: vec2<f32>, t: f32, aspect: f32) -> vec3<f32> {
    let d = (uv - vec2<f32>(select(mp_page_middle(), 0.5, mp_zoom > 1.001), 0.42)) * vec2<f32>(aspect, 1.0);
    let r = max(length(d), 0.0001);
    let turn = atan2(d.y, d.x) / 6.2831853 + 0.5;
    let way = log(max(r, 0.02) / 0.07) / 2.96;
    var sum = mp_unpack(rune_param(31u + 2u)) * exp(-r * r * 7.0) * 0.14;
    for (var i: i32 = 0; i < 3; i = i + 1) {
        let f = f32(i);
        let n = 42.0 + 31.0 * f + 7.0 * f * (f - 1.0);
        let cell = floor(turn * n);
        let id = cell + f * 131.7;
        let a = mp_hash(id * 12.9898);
        let b = mp_hash(id * 78.233 + 1.3);
        let c = mp_hash(id * 39.425 + 4.1);
        let off = abs(turn * n - cell - 0.25 - 0.5 * b) / n * 6.2831853 * r;
        let wide = mp_zoom * (0.0008 + 0.0021 * r / mp_zoom) * (1.25 - 0.28 * f);
        let line = exp(-off * off / (wide * wide));
        let behind = fract(a + t * (0.13 + 0.07 * c) - way * (0.8 + 0.5 * b) + 20.0);
        let glint = smoothstep(0.0, 0.05, behind) * exp(-behind * 4.2);
        sum += mp_unpack(rune_param(31u + u32(i))) * line * (0.10 + 0.90 * glint) * (0.35 + 0.65 * c) * step(0.28, b) * smoothstep(0.08, 0.42, r) * (1.0 - 0.25 * f);
    }
    return min(sum, vec3<f32>(1.0, 1.0, 1.0));
}
// Where the ship is at s seconds into its visit: centre (xy), size (z, in window heights), alpha (w).
// It drops out of hyperspace, drifts across and leaves the same way, then comes back after about ten seconds.
fn mp_ship_at(s: f32, aspect: f32) -> vec4<f32> {
    let come = s - 1.5;
    let go = max(s - 55.9, 0.0);
    if (come <= 0.0) { return vec4<f32>(0.0, 0.0, 1.0, 0.0); }
    let near = 1.0 - exp(-come * 3.6);
    let along = come * 0.0022 - 0.55 * (1.0 - near) + go * go * 5.0 + go * 0.2;
    let c = select(vec2<f32>((mp_page_middle() + 0.17) * aspect, 0.70), vec2<f32>(0.70 * aspect, 0.50), mp_zoom > 1.001) + vec2<f32>(-0.87, 0.5) * along;
    return vec4<f32>(c, (select(0.50, 0.78, mp_zoom > 1.001) + 0.0022 * come) * (0.05 + 0.95 * near), min(come * 5.0, 1.0) * max(1.0 - go * 1.8, 0.0));
}
fn mp_stars(uv: vec2<f32>, t: f32, aspect: f32) -> vec3<f32> {
    let p = vec2<f32>(uv.x * aspect, uv.y);
    let ahead = vec2<f32>(-0.87, 0.5);
    let white = mp_unpack(rune_param(31u + 0u));
    let blue = mp_unpack(rune_param(31u + 1u));
    let band = uv.y - 0.72 + 0.22 * (uv.x - 0.5) + 0.03 * sin(uv.x * 7.0 + t * 0.10);
    var sky = mp_unpack(rune_param(31u + 2u)) * (exp(-band * band * 7.0) * 0.12 + 0.02);
    // A blurred star spreads until nothing is left of it.
    let points = 0.58 * exp(-mp_haze * 0.12);
    // Three depths of stars, sliding by as if the page travelled with the ship.
    for (var i: i32 = 0; i < 3; i = i + 1) {
        let f = f32(i);
        let n = (9.0 + 8.0 * f) * select(1.0, 1.5 / mp_zoom, mp_zoom > 1.001);
        let g = (p + ahead * t * 0.016 / (1.0 + 1.5 * f)) * n + vec2<f32>(0.0, f * 7.3);
        let cell = floor(g);
        let q = g - cell;
        let id = (cell.x - floor(cell.x / 97.0) * 97.0) * 12.9898 + (cell.y - floor(cell.y / 89.0) * 89.0) * 78.233 + f * 37.7;
        let a = mp_hash(id);
        let b = mp_hash(id * 1.37 + 2.1);
        let c = mp_hash(id * 0.73 + 5.3);
        let d = (q - 0.2 - 0.6 * vec2<f32>(a, b)) / n;
        let r2 = dot(d, d);
        let size = mp_zoom * (0.0008 + 0.0013 * c * c * c * c * c);
        let beat = sin(t * (1.0 + 2.5 * b) + a * 40.0);
        let lit = 0.70 + 0.30 * beat * abs(beat);
        let lim = smoothstep(0.0, 0.18, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)));
        let e = abs(d) / size;
        let ray = exp(-e.x * 0.2 - e.y * 2.2) + exp(-e.y * 0.2 - e.x * 2.2);
        let s = exp(-r2 / (size * size)) + lim * (0.16 * pow(c, 6.0) * exp(-sqrt(r2) / (size * 4.0)) + 0.22 * smoothstep(0.90, 1.0, c) * ray * lit);
        let tone = mix(mix(white, blue, smoothstep(0.5, 1.0, a)), vec3<f32>(1.0, 0.84, 0.67), step(0.86, b));
        sky += tone * s * step(0.58, c) * (0.20 + 0.80 * c * c) * lit * points;
    }
    // A shooting star now and then.
    let turn = floor(t / 5.2);
    let fly = (t / 5.2 - turn) * 13.0;
    if (fly < 1.0) {
        let from_ = vec2<f32>((0.25 + 0.65 * mp_hash(turn * 3.7 + 1.0)) * aspect, 0.05 + 0.35 * mp_hash(turn * 5.1 + 2.0));
        let on = dot(p - from_, ahead);
        let off = dot(p - from_, vec2<f32>(0.5, 0.87)) / (0.0011 * mp_zoom);
        let tail = fly * 1.5 - on;
        sky += white * exp(-off * off - max(tail, 0.0) / 0.10) * step(0.0, tail) * step(0.0, on) * sin(fly * 3.14159) * 0.8 * exp(-mp_haze * 0.12);
    }
    if (rune_param(61u) < 0.5) { return min(sky, vec3<f32>(1.0, 1.0, 1.0)); }
    let s = fract((t - 39.4) / 26.0) * 65.0;
    let ship = mp_ship_at(s, aspect);
    let at = (p - ship.xy) / ship.z * 988.0 + vec2<f32>(512.0, 339.0);
    var art = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    if (mp_haze > 0.5) {
        // Behind a card: the same Gaussian as the wallpaper's, over a tiny copy of the picture.
        let wide = mp_haze * mp_zoom * u_rune.scale / u_rune.pixel_size.y / ship.z * 988.0;
        var sum = 0.0;
        for (var i: i32 = 0; i < 24; i = i + 1) {
            let r = 2.0 * sqrt((f32(i) + 0.5) / 24.0);
            let a = f32(i) * 2.39996323;
            let g = exp(-0.5 * r * r);
            let c = rune_tex3_srgb((at + vec2<f32>(cos(a), sin(a)) * r * wide) / vec2<f32>(1024.0, 678.0));
            art += vec4<f32>(c.rgb * c.a, c.a) * g;
            sum += g;
        }
        art = vec4<f32>(art.rgb / max(art.a, 0.0001), art.a / sum);
    } else {
        art = rune_tex2_srgb(at / vec2<f32>(1024.0, 678.0));
    }
    let lit = 0.50 + 0.16 * sin((at.x * 1.4 - at.y * 1.1) * 0.003 + t * 0.35);
    let body = clamp(art.a, 0.0, 1.0) * ship.w;
    // The flash where it drops out of hyperspace, and the one it leaves behind.
    let come = max(s - 1.5, 0.0);
    let go = max(s - 55.9, 0.0);
    let q = p - ship.xy;
    let on = dot(q, ahead);
    let w = dot(q, vec2<f32>(0.5, 0.87));
    let flash = exp(-come * 3.0) * (1.0 - exp(-come * 12.0)) + exp(-go * 2.6) * (1.0 - exp(-go * 8.0));
    let beam = exp(-w * w / 0.000025) * exp(-abs(on) / 0.22) * 0.7;
    mp_cover = body * 0.97;
    let scene = mix(sky, art.rgb * lit, body) + white * flash * (beam + 0.32 * exp(-(on * on + w * w) / 0.010));
    return min(scene, vec3<f32>(1.0, 1.0, 1.0));
}
fn mp_scene(uv: vec2<f32>, aspect: f32) -> vec3<f32> {
    let metal = rune_param(55u) > 5.5;
    let jump = rune_param(55u) > 3.5 && !metal;
    // Liquid metal moves like blood, and is told apart only where it is shaded.
    let kind = select(select(rune_param(55u), 0.0, jump), 3.0, metal);
    let amount = rune_param(56u);
    let mist = rune_param(59u);
    let t = rune_param(57u);
    var tint = vec3<f32>(0.0, 0.0, 0.0);
    var sum = 0.0;
    var slope = vec2<f32>(0.0, 0.0);
    var body = 0.0;
    let bend = vec2<f32>(sin(uv.y * 5.1 + t * 0.61), cos(uv.x * 4.3 - t * 0.47)) * 0.035;
    var at = uv + bend;
    // A liquid on glass never has a clean oval outline.
    if (kind > 2.5) {
        at += vec2<f32>(sin(uv.y * 17.0 + t * 0.35 + sin(uv.x * 11.0)), sin(uv.x * 21.0 - t * 0.28 + sin(uv.y * 13.0))) * vec2<f32>(0.010, 0.008);
    }
    for (var i: i32 = 0; i < 5; i = i + 1) {
        let f = f32(i);
        let phase = f * 2.1;
        var w = 0.0;
        if (kind > 1.5) {
            let rise = sin(t * (0.12 + 0.035 * fract(f * 0.618 + 0.3)) + phase * 1.7);
            let pos = vec2<f32>(0.12 + 0.19 * f + 0.05 * sin(t * 0.3 + phase), 0.5 - 0.46 * sign(rise) * pow(abs(rise), 0.7));
            let r = 0.10 + 0.05 * fract(f * 0.618 + 0.5);
            var d = (at - pos) * vec2<f32>(aspect, 1.0);
            // A heavy drop leaves a tail while it travels and rounds off where it rests.
            if (kind > 2.5) {
                let run = 1.0 - abs(rise);
                let way = select(1.0, -1.0, cos(t * (0.12 + 0.035 * fract(f * 0.618 + 0.3)) + phase * 1.7) > 0.0);
                let tail = smoothstep(0.0, 0.30, -d.y * way) * run;
                d = vec2<f32>(d.x * (1.0 + 1.1 * tail), d.y / (1.0 + 0.25 * run + 1.1 * tail));
            }
            w = r * r / (dot(d, d) + 0.0004);
            slope += d * w * w / (r * r);
        } else if (kind > 0.5 && i < 3) {
            let pos = vec2<f32>(0.5 + 0.4 * sin(t * (0.53 + f * 0.11) + phase), 0.5 + 0.34 * cos(t * (0.37 + f * 0.09) + phase * 1.6));
            let d = (at - pos) * vec2<f32>(aspect, 1.0);
            w = exp(-dot(d, d) * 5.0);
        }
        tint += mp_unpack(rune_param(31u + u32(i))) * w;
        sum += w;
    }
    if (metal) {
        // The pool along the bottom.
        let level = select(0.945 + 0.035 * (1.0 - smoothstep(0.08, 0.24, abs(at.x - 0.5))), 0.80, mp_zoom > 1.001) + 0.012 * sin(at.x * aspect * 7.0 + t * 0.9) + 0.008 * sin(at.x * aspect * 17.0 - t * 0.6);
        let above = max(level - at.y, 0.0);
        let pool = 0.0025 / (above * above + 0.0004);
        sum += pool;
        slope += vec2<f32>(0.0, -above) * pool * pool / 0.0025;
        // Now and then a shape stands up out of it, head and shoulders, and melts back.
        let up = pow(max(sin(t * 0.35), 0.0), 0.6);
        if (up > 0.001) {
            let foot = vec2<f32>(select(0.915, 0.76, mp_zoom > 1.001) * aspect, level);
            let p = at * vec2<f32>(aspect, 1.0);
            let h = select(0.47, 0.36, mp_zoom > 1.001) * up;
            for (var j: i32 = 0; j < 4; j = j + 1) {
                var c = foot - vec2<f32>(0.0, h);
                var r = 0.058 * up;
                if (j == 1) { c = foot - vec2<f32>(0.062 * up, h * 0.64); r = 0.042 * up; }
                if (j == 2) { c = foot - vec2<f32>(-0.062 * up, h * 0.64); r = 0.042 * up; }
                var d = p - c;
                // The fourth is the body: a column from the pool to the neck.
                if (j == 3) {
                    d = p - vec2<f32>(foot.x, clamp(p.y, foot.y - h * 0.68, foot.y));
                    r = 0.040 * up;
                }
                let w = r * r / (dot(d, d) + 0.0004);
                sum += w;
                slope += d * w * w / max(r * r, 0.000001);
            }
        }
    }
    var strength = sum;
    if (metal) {
        // Chrome is what it mirrors: a bright sky, a hard dark horizon and a steel floor, bent by
        // the drop's own slope and by slow ripples so a flat pool still flows.
        body = smoothstep(0.985, 1.025, sum);
        let q = at * vec2<f32>(aspect, 1.0);
        let ripple = vec2<f32>(sin(q.x * 9.0 + t * 0.5 + sin(q.y * 7.0 - t * 0.3)), cos(q.y * 11.0 - t * 0.4 + sin(q.x * 6.0))) * 0.30;
        let n = normalize(vec3<f32>(slope / max(sum * sum, 0.0001) * 0.24 + ripple, 1.0));
        let mirror = 2.0 * n.z * n - vec3<f32>(0.0, 0.0, 1.0);
        let e = mirror.y + 0.25 * mirror.x;
        let steel = mp_unpack(rune_param(31u + 0u));
        let silver = mp_unpack(rune_param(31u + 1u));
        let dark = mp_unpack(rune_param(31u + 3u));
        let glint = mp_unpack(rune_param(31u + 4u));
        // Soft gradients give the drop its volume; a few thin hard lines make it polished metal.
        var chrome = mix(steel * 0.70, silver, smoothstep(0.15, -0.75, e));
        chrome = mix(chrome, dark, smoothstep(-0.02, 0.14, e));
        chrome = mix(chrome, steel, smoothstep(0.18, 0.80, e));
        chrome = mix(chrome, glint, 1.0 - smoothstep(0.012, 0.045, abs(e + 0.30)));
        chrome = mix(chrome, dark, 1.0 - smoothstep(0.04, 0.14, abs(mirror.x + 0.45 + 0.2 * e)));
        chrome = mix(chrome, glint, 1.0 - smoothstep(0.012, 0.050, abs(mirror.x - 0.55)));
        chrome += mp_unpack(rune_param(31u + 2u)) * smoothstep(0.10, 0.90, mirror.x) * 0.30;
        // A dark line just inside the edge and a bright lip on it.
        chrome = mix(chrome, dark, (1.0 - smoothstep(1.05, 1.11, sum)) * 0.80);
        chrome = mix(chrome, silver, (1.0 - smoothstep(1.01, 1.04, sum)) * 0.70);
        let shine = pow(max(dot(n, normalize(vec3<f32>(-0.42, -0.60, 1.0))), 0.0), 120.0);
        chrome += glint * smoothstep(0.20, 0.70, shine);
        // Behind a card it steps back, so the words stay readable.
        tint = min(chrome, vec3<f32>(1.0, 1.0, 1.0)) * mix(0.90, 0.32, smoothstep(0.0, 4.0, mp_haze)) * sum;
        strength = body;
        mp_cover = body * min(amount * 1.6, 1.0) * 0.97;
    } else if (kind > 2.5) {
        // A drop's height is a dome (1 - 1/sum), so its slope gives the wet shine: red where it is
        // thin, almost black where it is deep and along its very edge, with one sharp highlight on the
        // side the light comes from.
        body = smoothstep(0.985, 1.025, sum);
        let n = normalize(vec3<f32>(slope / max(sum * sum, 0.0001) * 0.16, 1.0));
        let deep = smoothstep(0.05, 0.70, 1.0 - 1.0 / max(sum, 1.0));
        let shine = smoothstep(0.35, 0.95, pow(max(dot(n, normalize(vec3<f32>(-0.42, -0.60, 1.0))), 0.0), 110.0));
        let sheen = pow(max(dot(n, normalize(vec3<f32>(0.40, 0.55, 1.0))), 0.0), 14.0);
        let red = tint / max(sum, 0.0001) * (mix(0.92, 0.36, deep) * mix(0.45, 1.0, smoothstep(1.0, 1.16, sum)) + 0.16 * sheen);
        tint = (red + vec3<f32>(1.0, 0.80, 0.78) * shine * 0.42) * sum;
        strength = body;
        mp_cover = body * min(amount * 1.6, 1.0) * 0.97;
    } else if (kind > 1.5) {
        let wax = smoothstep(0.75, 1.10, sum);
        strength = wax * 0.85 + min(sum, 1.0) * 0.28;
    }
    var light = tint / max(sum, 0.0001) * min(strength, 1.0) * amount;
    if (jump) {
        if (rune_param(55u) > 4.5) {
            light = mp_stars(uv, t, aspect) * amount;
            mp_cover = mp_cover * min(amount * 1.6, 1.0);
        } else {
            light = mp_jump(uv, t, aspect) * amount * (1.0 - 0.7 * smoothstep(0.0, 30.0, mp_haze));
        }
    }
    if (mist > 0.0001) {
        let m = rune_param(58u);
        var cloud = 0.0;
        for (var i: i32 = 0; i < 4; i = i + 1) {
            let f = f32(i);
            let pos = vec2<f32>(0.5 + 0.38 * sin(m * (0.13 + 0.045 * f) + f * 2.0), 0.5 + 0.30 * sin(m * (0.41 - 0.04 * f) + f * 1.3 + 0.4));
            let d = (at - pos) * vec2<f32>(aspect, 1.0);
            cloud += exp(-dot(d, d) * 8.0) * (1.0 - 0.13 * f);
        }
        light = light + (vec3<f32>(1.0, 1.0, 1.0) - light) * mp_unpack(rune_param(60u)) * min(cloud, 1.0) * mist * (1.0 - body);
    }
    // Half a step of grain: a glow this faint would otherwise show the 256 levels as rings.
    return max(light + mp_grain(uv * u_rune.pixel_size) * step(0.0001, amount + mist) / 255.0, vec3<f32>(0.0, 0.0, 0.0));
}
// The light over the whole page, or kept to an area of it with soft edges.
fn mp_light(uv: vec2<f32>) -> vec3<f32> {
    let half_ = vec2<f32>(rune_param(23u), rune_param(27u)) * u_rune.scale / u_rune.pixel_size;
    if (half_.x <= 0.0) { return mp_scene(uv, u_rune.pixel_size.x / max(u_rune.pixel_size.y, 1.0)); }
    let right = floor(rune_param(15u));
    let mid = vec2<f32>(mp_page_middle() + right * u_rune.scale / u_rune.pixel_size.x, rune_param(15u) - right + rune_param(19u) * u_rune.scale / u_rune.pixel_size.y);
    let q = (uv - mid) / half_;
    let edge = (1.0 - smoothstep(0.72, 1.0, abs(q.x))) * (1.0 - smoothstep(0.62, 1.0, abs(q.y)));
    if (edge <= 0.0) { return vec3<f32>(0.0, 0.0, 0.0); }
    mp_zoom = 0.5 / half_.y;
    let light = mp_scene(q * 0.5 + 0.5, rune_param(23u) / rune_param(27u)) * edge;
    mp_cover = mp_cover * edge;
    return light;
}
`;

module.exports = M;
