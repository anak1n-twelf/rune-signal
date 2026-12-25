// Signal's theme behind the page, all of it or around Signal's block, painted by Signal itself: a window shader of its own on the
// content area. It needs no other plugin. When Minimal Pond is painting the window, Signal hands it the
// same light instead (backdrop.js) and this one steps aside, so the two never paint at once.
//
// How it tells the page from what lies on it: the bare page has the theme's background colour, exactly;
// a drop shadow is that colour, darker; Signal's cards come in one flat colour of their own (CARD);
// and its moving dots come in a key colour (pure green) that is taken out exactly. Any other flat
// surface (the composer, a menu) is an object in front of the light and stays as drawn, unless it is as
// small as a letter of the logo, which the light goes through.
// A composer picker (model, effort, agent, project) is painted in the page's very colour, so no pixel
// tells them apart: the light goes out while one is open, or a dialog (Composer.Picker, Dialog.AnyOpen).
// Text takes the light of whatever it stands on. Dark themes only: a light is not seen on white.

const Light = require("./light");
const Planner = require("./planner");

const M = {};

M.KEY = "#00FF00";
const HAZE = 24; // points: how blurred the light is behind a card
const WAIT_SECONDS = 1.5; // Minimal Pond may be starting too: compiling twice at launch is for nothing
const RISE_SECONDS = 0.9;
const GONE_MS = 700; // the last frame of a screen stays up a little after it closes
const DUCK_SECONDS = 0.12; // the light goes out, or comes back, around an open picker
const OFF_SECONDS = 0.15; // Signal goes back to its own colours before the shader stops
const COMPILE_SECONDS = 120;
const FRAME = 1 / 60;
const ART_TRIES = 3; // then not again until the window comes back
const ART_WAIT_MS = 2000; // after the first failure, four times as long after the next
const ART_SIZES = [1024, 128]; // the picture and the tiny copy that is blurred behind cards

M.WGSL = `
var<private> mp_cover: f32 = 0.0;
var<private> mp_haze: f32 = 0.0;
fn mp_unpack(v: f32) -> vec3<f32> {
    let r = floor(v / 65536.0);
    let g = floor((v - r * 65536.0) / 256.0);
    return vec3<f32>(r, g, v - r * 65536.0 - g * 256.0) / 255.0;
}
fn mp_grain(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453) - 0.5;
}
${Light.WGSL}
fn sg_base() -> vec3<f32> { return mp_unpack(rune_param(1u)); }
fn sg_card() -> vec3<f32> { return mp_unpack(rune_param(2u)); }
fn sg_far(a: vec3<f32>, b: vec3<f32>) -> f32 {
    let d = abs(a - b);
    return max(d.r, max(d.g, d.b));
}
// How much of the key colour a pixel holds: page, cards and text are greys, for which green sits midway.
fn sg_key_part(c: vec3<f32>) -> f32 {
    let base = sg_base();
    let d = c - base;
    let e = d.g - 0.5 * (d.r + d.b);
    if (e < 0.001) { return 0.0; }
    let key = vec3<f32>(0.0, 1.0, 0.0) - base;
    let a = min(e / (key.g - 0.5 * (key.r + key.b)), 1.0);
    return a * (1.0 - smoothstep(0.018, 0.036, abs(d.r - d.b - a * (key.r - key.b))));
}
fn sg_flat(s: vec4<f32>) -> vec3<f32> { return s.rgb * s.a + sg_base() * (1.0 - s.a); }
fn sg_still(s: vec4<f32>) -> vec3<f32> {
    let c = sg_flat(s);
    return c - (vec3<f32>(0.0, 1.0, 0.0) - sg_base()) * sg_key_part(c);
}
// How lit a surface t is when it shows as c: 1 bare, less under a shadow or a dialog's scrim, 0 not t.
fn sg_lit(c: vec3<f32>, t: vec3<f32>) -> f32 {
    let s = dot(c, t) / max(dot(t, t), 0.000001);
    if (s < 0.5 || s > 1.03 || sg_far(c, t * s) > 0.0045) { return 0.0; }
    return min(s, 1.0);
}
@fragment
fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> {
    let uv = in.uv;
    if (rune_param(0u) < 0.5) { return rune_sample(uv); }
    let raw = rune_sample_srgb(uv);
    // Where the content area is empty the title bar shows through from behind it.
    if (raw.a < 0.5) { return rune_sample(uv); }
    let dots = sg_key_part(sg_flat(raw));
    let c = sg_still(raw);
    let pt = u_rune.scale / u_rune.pixel_size;
    let lo = vec2<f32>(0.5, 0.5) / u_rune.pixel_size;
    let hi = vec2<f32>(1.0, 1.0) - lo;
    var page = sg_lit(c, sg_base());
    var card = 0.0;
    if (sg_far(c, sg_card()) < 0.0025) { page = 1.0; card = 1.0; }
    if (page <= 0.0) {
        // Something drawn on a surface, or an object of its own.
        var same = 0.0;
        var on = 0.0;
        var cards = 0.0;
        for (var i: i32 = 0; i < 24; i = i + 1) {
            let n = i / 8;
            let a = f32(i) * 0.78539816 + f32(n) * 0.39;
            let r = select(select(9.0, 3.5, n == 1), 1.5, n == 0);
            let q = sg_still(rune_sample_srgb(clamp(uv + vec2<f32>(cos(a), sin(a)) * r * pt, lo, hi)));
            if (n == 0 && sg_far(q, c) < 0.003) { same += 1.0; }
            if (sg_far(q, sg_card()) < 0.0025) { cards += 1.0; on += 1.0; } else if (sg_lit(q, sg_base()) > 0.0) { on += 1.0; }
        }
        page = select(min(on / 10.0, 1.0), 0.0, same > 6.5);
        if (page < 1.0) {
            // Page close by on both sides of this row: a block of the logo, or a seam between two.
            var left = 0.0;
            var right = 0.0;
            for (var i: i32 = 1; i < 11; i = i + 1) {
                let way = select(-1.0, 1.0, i > 5);
                let far = f32(i - select(0, 5, i > 5)) * 12.0;
                let lit = step(0.01, sg_lit(sg_still(rune_sample_srgb(clamp(uv + vec2<f32>(way * far * pt.x, 0.0), lo, hi))), sg_base()));
                if (i > 5) { right = max(right, lit); } else { left = max(left, lit); }
            }
            page = max(page, left * right);
        }
        card = step(on * 0.5, cards) * step(0.5, cards);
    }
    // The open right panel is not the page.
    page = page * step(uv.x, 1.0 - rune_param(7u) * pt.x);
    if (page <= 0.0) { return rune_sample(uv); }
    mp_haze = card * rune_param(3u);
    let light = mp_light(uv) * page;
    let one = vec3<f32>(1.0, 1.0, 1.0);
    // Blood and the ship hide the page itself, not the text on it.
    let under = c * (1.0 - mp_cover * page * (1.0 - smoothstep(0.02, 0.10, sg_far(c, sg_base()))));
    let out3 = clamp(under + (one - under) * light, vec3<f32>(0.0, 0.0, 0.0), one);
    return rune_from_srgb(vec4<f32>(mix(out3, mp_unpack(rune_param(60u)), dots), 1.0));
}
`;

// The same few colours are asked for on every frame.
let packed = new Map();
function pack(hex) {
	let v = packed.get(hex);
	if (v === undefined) {
		const m = /^#?([0-9a-f]{6})/i.exec(String(hex));
		v = m === null ? 0 : parseInt(m[1], 16);
		if (packed.size > 64) {
			packed = new Map();
		}
		packed.set(hex, v);
	}
	return v;
}
// The card's flat colour: a step above the page and never equal to it. One point more of blue keeps it
// apart from every grey of the theme.
M.card = function (base) {
	const v = pack(base);
	const up = (c, by) => Math.min(c + by, 255);
	const rgb = [up(Math.floor(v / 65536), 13), up(Math.floor(v / 256) % 256, 13), up(v % 256, 15)];
	return "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join("");
};

// The clocks add up small steps instead of reading the time of day, so a change of speed (a session
// starts working) bends the movement and never makes it jump.
M.clocks = function () {
	return { time: 40, mist: 40, speed: 1, rise: 0 };
};
M.advance = function (c, light, seconds) {
	const dt = Math.min(Math.max(seconds, 0), 0.1);
	c.rise = Math.min(c.rise + dt / RISE_SECONDS, 1);
	if (light.still) {
		return c;
	}
	c.speed += ((light.busy ? 2.2 : 1) - c.speed) * Math.min(dt * 1.5, 1);
	c.time += dt * 0.4 * (0.6 + 0.4 * c.speed);
	c.mist += dt * 0.6 * c.speed;
	return c;
};

// The 64 numbers of the shader. 0 on, 1 page colour, 2 card colour, 3 blur behind cards; the others
// are the ones light.js reads.
M.values = function (c, light, on, base, side, art, duck = 1) {
	const out = new Array(64).fill(0);
	const eased = c.rise * c.rise * (3 - 2 * c.rise);
	out[0] = on ? 1 : 0;
	out[1] = pack(base);
	out[2] = pack(M.card(base));
	out[3] = HAZE;
	out[7] = side;
	if (light !== null) {
		light.palette.slice(0, 5).forEach((hex, i) => (out[31 + i] = pack(hex)));
		out[55] = light.kind;
		out[56] = Math.min(light.strength, 1) * eased * duck;
		out[57] = light.still && light.rest !== null ? light.rest : c.time;
		out[58] = c.mist;
		out[59] = Math.min(light.mist, 1) * eased * duck;
		out[60] = pack(light.ink);
		out[61] = art ? 1 : 0;
		(light.area ?? []).forEach((v, i) => (out[15 + i * 4] = v));
	}
	out[62] = 1; // no sidebar in the content area: its middle is the page's
	return out;
};

// host: { taken() another plugin paints the window, shown() one of Signal's screens is up }
// picture: the ship as a data: URL, or a function that gives it. planner: whose task does the work.
M.create = function (ctx, host, picture, planner) {
	const service = (name) => {
		try {
			return ctx.GetService(name) || null;
		} catch (_e) {
			return null;
		}
	};
	const shaders = service("Shaders");
	const images = service("Images");
	const theme = service("Theme");
	const layout = service("Layout");
	const app = service("App");
	const composer = service("Composer");
	const dialog = service("Dialog");
	const clocks = M.clocks();
	const s = { id: null, block: null, handle: null, ready: false, failed: false, light: null, art: [], artBusy: false, artTries: 0, artAt: 0, flip: 0, visible: true, disposed: false, stopAt: 0, since: 0, sent: null, duck: 1 };

	function wanted() {
		return !s.disposed && !s.failed && s.light !== null && (s.light.kind > 0 || s.light.mist > 0) && theme !== null && theme.IsDark() && !host.taken();
	}
	function base() {
		return String(theme.Resolve("bg-base") || "#171717");
	}
	// A picker or a dialog lies on the page: an older host that cannot say leaves the light on.
	function covered() {
		const ask = (call) => {
			try {
				return Boolean(call());
			} catch (_e) {
				return false;
			}
		};
		return ask(() => composer.Picker()) || ask(() => dialog.AnyOpen());
	}
	function side() {
		try {
			return layout.RegionOpen() ? layout.SideWidth() : 0;
		} catch (_e) {
			return 0;
		}
	}
	function drop(call, id) {
		try {
			if (id !== null && id !== undefined) {
				call(id);
			}
		} catch (_e) {
			// the host has already dropped it
		}
	}
	function push(on) {
		if (s.block === null) {
			return;
		}
		const next = M.values(clocks, s.light, on, base(), side(), s.art.length > 0, s.duck);
		// A light that stands still sends nothing, so the window is not drawn again for it.
		if (s.sent === null || next.some((v, i) => v !== s.sent[i])) {
			s.sent = next;
			shaders.SetUniforms(s.block, next);
		}
	}
	function withdraw() {
		drop((h) => h.Withdraw(), s.handle);
		s.handle = null;
	}
	// The host reads the pictures when the shader is attached, so a new one means attaching it again.
	function attach() {
		const [art, small] = s.art;
		withdraw();
		s.handle = shaders.SetWindowShader("content", {
			shader: s.id,
			uniformId: s.block,
			textures: art ? [art, art, art, small].map((image) => ({ image: image, fit: "stretch" })) : [],
			clock: false,
			pending: "unshaded",
			order: 0,
		}) || null;
		if (s.handle === null) {
			s.failed = true;
		}
	}
	// again: a window that was covered comes back without the picture, only a new copy shows.
	function loadArt(again) {
		if (s.artBusy || (s.art.length > 0 && !again) || s.light === null || !s.light.art || images === null) {
			return;
		}
		if (s.artTries >= ART_TRIES || Date.now() < s.artAt) {
			return;
		}
		s.artBusy = true;
		s.flip = 1 - s.flip;
		task.spawn(async () => {
			const ids = [];
			let loaded = false;
			try {
				const source = typeof picture === "function" ? picture() : picture;
				ART_SIZES.forEach((size) => ids.push(images.Load(source, { maxSize: size - s.flip }) || null));
				const status = (id) => (id === null ? "failed" : String((images.State(id) || {}).status || ""));
				for (let i = 0; i < 100 && !s.disposed && ids.some((id) => status(id) === "loading"); i += 1) {
					await task.wait(0.1);
				}
				loaded = ids.every((id) => status(id) === "loaded");
			} catch (_e) {
				loaded = false;
			}
			s.artBusy = false;
			if (s.disposed || !loaded) {
				ids.forEach((id) => drop(images.Release, id));
				s.artAt = Date.now() + ART_WAIT_MS * Math.pow(4, s.artTries);
				s.artTries += 1;
				return;
			}
			s.artTries = 0;
			const old = s.art;
			s.art = ids;
			if (old.length === 0 && s.light !== null && s.light.from !== null) {
				clocks.time = s.light.from; // the scene waits for its picture
			}
			if (s.handle !== null) {
				attach();
			}
			old.forEach((id) => drop(images.Release, id));
		});
	}
	function start() {
		if (s.id === null) {
			s.id = shaders.Create(M.WGSL, "fs_main") || null;
			s.block = shaders.Uniforms(M.values(clocks, null, false, base(), 0, false)) || null;
			if (s.id === null || s.block === null) {
				s.failed = true;
				return;
			}
		}
		attach();
		s.since = Date.now();
	}
	// The host compiles a shader once it is in use. Until then Signal paints its light in its own block.
	function compiled() {
		if (!s.ready && s.handle !== null) {
			const status = String(shaders.Status(s.id));
			s.ready = status === "ready";
			if (status === "failed" || Date.now() - s.since > COMPILE_SECONDS * 1000) {
				s.failed = true;
			}
		}
		return s.ready;
	}

	let last = Date.now();
	let upAt = 0;
	function step() {
		if (s.disposed || s.failed) {
			withdraw();
			return null;
		}
		const now = Date.now();
		const want = wanted();
		if (want && host.shown()) {
			if (now - upAt > GONE_MS) {
				clocks.rise = 0;
				if (s.light.from !== null) {
					clocks.time = s.light.from;
				}
			}
			upAt = now;
		}
		const up = want && now - upAt < GONE_MS;
		const lit = up && covered() ? 0 : 1;
		const most = Math.min((now - last) / 1000, FRAME * 2) / DUCK_SECONDS;
		s.duck += Math.min(Math.max(lit - s.duck, -most), most);
		if (up) {
			s.stopAt = 0;
			if (s.handle === null) {
				start();
			}
			// A hidden window paints nothing: the picture stays where it was and goes on moving when it is back.
			if (s.visible) {
				loadArt(false);
				if (!s.failed && compiled()) {
					M.advance(clocks, s.light, (now - last) / 1000);
					push(true);
				}
			}
		} else if (s.handle !== null) {
			if (host.taken()) {
				withdraw();
			} else if (s.stopAt === 0) {
				s.stopAt = now + OFF_SECONDS * 1000;
			} else if (now >= s.stopAt) {
				withdraw();
			}
		}
		last = now;
		const moving = up && s.ready && s.visible && (s.duck !== lit || !(s.light.still && clocks.rise >= 1));
		return moving ? FRAME : up || s.handle !== null ? 0.1 : Planner.NAP;
	}

	if (shaders !== null && typeof shaders.SetWindowShader === "function" && typeof task !== "undefined") {
		try {
			app.VisibilityChanged.Connect((visible) => {
				s.visible = visible !== false;
				if (s.visible) {
					s.artTries = 0;
					s.artAt = 0;
					if (s.art.length > 0) {
						loadArt(true);
					}
				}
			});
		} catch (_e) {
			// an older host
		}
		(planner || Planner.create()).add(step, WAIT_SECONDS, (e) => {
			s.failed = true;
			withdraw();
			console.warn("signal: the page light stopped: " + String((e && e.message) || e));
			return null;
		});
	} else {
		s.failed = true;
	}

	return {
		light: (value) => (s.light = value),
		// What Signal must draw differently while this shader paints, or null (see backdrop.js).
		over: () => (s.ready && s.handle !== null && wanted() ? { v: 1, key: M.KEY, card: M.card(base()) } : null),
		dispose: () => {
			s.disposed = true;
			withdraw();
			if (shaders !== null) {
				drop(shaders.ReleaseUniforms, s.block);
				drop(shaders.Release, s.id);
			}
			s.art.forEach((id) => drop(images.Release, id));
			s.art = [];
		},
	};
};

module.exports = M;
