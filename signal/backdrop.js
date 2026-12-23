// The link with Minimal Pond, which paints a wallpaper behind the whole window.
//
// Pond works on the finished picture of the window, so a translucent light painted over the page
// cannot be told apart from the page itself. While Pond paints it says so in the contract
// "minimal-pond.backdrop", and Signal changes how it draws: its light (aurora, lava, ink clouds) is
// described in "signal.light" for Pond to paint together with the wallpaper, its dots and lines are
// drawn in the key colour Pond asks for, and its cards in one flat colour that Pond turns to glass.
// Without Pond nothing is missing: Signal paints the whole page itself (page.js) with the same bargain, key
// colour and flat cards included. Only without shaders does the light go back to images in its own block.

const Page = require("./page");

const M = {};

M.FOLLOWS = "minimal-pond.backdrop";
M.PROVIDES = "signal.light";
// How that light is drawn (light.js) and its picture: the themes are Signal's, Pond only paints them.
M.SCENE = "signal.scene";
// Pond needs a moment to notice a screen that has just opened: the field waits, then comes up.
const WAIT_MS = 600;
const RISE_MS = 900;
const GAP_MS = 1500;

function rgb(hex) {
	const m = /^#([0-9a-f]{6})$/i.exec(String(hex));
	if (m === null) {
		return null;
	}
	const v = parseInt(m[1], 16);
	return [Math.floor(v / 65536), Math.floor(v / 256) % 256, v % 256];
}

M.read = function (value) {
	if (value === null || value === undefined || typeof value !== "object" || value.v !== 1) {
		return null;
	}
	const key = rgb(value.key);
	if (key === null || rgb(value.card) === null) {
		return null;
	}
	const frame = Array.isArray(value.frame) && value.frame.length === 2 && value.frame.every((c) => rgb(c) !== null) ? value.frame.map(String) : null;
	return { key: key, card: String(value.card), frame: frame, fade: 0 };
};

// How far the field has come up, 0..1, for a screen open since `ms` ago.
M.fade = function (ms) {
	const t = Math.min(Math.max((ms - WAIT_MS) / RISE_MS, 0), 1);
	return t * t * (3 - 2 * t);
};

// host: { shown() one of Signal's screens is up }. scene.art() gives the picture, asked for only when a
// light needs it. planner: whose task paints the page.
M.create = function (ctx, scene, host, planner) {
	let contracts = null;
	let live = null;
	let handle = null;
	let sceneHandle = null;
	let sceneArt = false;
	let sent = "";
	let openedAt = 0;
	let drawnAt = 0;
	try {
		contracts = ctx.GetService("Contracts");
		live = contracts.Use(M.FOLLOWS);
	} catch (_e) {
		live = null;
	}
	function provideScene(art) {
		if (!scene || contracts === null) {
			return;
		}
		const old = sceneHandle;
		sceneHandle = null;
		try {
			if (old !== null) {
				old.Withdraw();
			}
			sceneHandle = contracts.Provide(M.SCENE, { v: scene.v, wgsl: scene.wgsl, art: art }) || null;
		} catch (_e) {
			sceneHandle = null;
		}
	}
	provideScene("");

	function pond() {
		try {
			return live !== null ? M.read(live.Get()) : null;
		} catch (_e) {
			return null;
		}
	}
	const page = scene ? Page.create(ctx, { taken: () => pond() !== null, shown: host.shown }, scene.art, planner) : null;

	// The deal with whoever paints the page (Pond, or Signal's own shader), or null. Asked on every frame.
	function active() {
		const over = pond() ?? (page !== null ? M.read(page.over()) : null);
		const now = Date.now();
		if (over === null || now - drawnAt > GAP_MS) {
			openedAt = now;
		}
		drawnAt = now;
		if (over !== null) {
			over.fade = M.fade(now - openedAt);
		}
		return over;
	}

	// The two edge colours that keep the settings preview as Signal draws it, or null.
	function frame() {
		try {
			return live !== null ? (M.read(live.Get())?.frame ?? null) : null;
		} catch (_e) {
			return null;
		}
	}

	// Describes the light. Sent only when something in it changes. False when it could not be sent.
	function offer(light) {
		if (page !== null) {
			page.light(light);
		}
		if (live === null) {
			return true;
		}
		// The picture goes first: Pond looks for it as soon as the light asks for it.
		if (light.art === true && !sceneArt) {
			sceneArt = true;
			provideScene(scene ? scene.art() : "");
		}
		const text = JSON.stringify(light);
		if (text === sent) {
			return true;
		}
		sent = text;
		const old = handle;
		handle = null;
		try {
			if (old !== null) {
				old.Withdraw();
			}
			handle = contracts.Provide(M.PROVIDES, light) || null;
		} catch (_e) {
			sent = "";
			return false;
		}
		return true;
	}

	return {
		active: active,
		offer: offer,
		frame: frame,
		dispose: () => {
			if (page !== null) {
				page.dispose();
			}
			try {
				if (handle !== null) {
					handle.Withdraw();
				}
				if (sceneHandle !== null) {
					sceneHandle.Withdraw();
				}
			} catch (_e) {
				// the host drops it with the plugin
			}
			sceneHandle = null;
			handle = null;
			live = null;
		},
	};
};

module.exports = M;
