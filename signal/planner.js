// One task for everything Signal does on its own: the animation, the page's shader, the token ledger and
// the Go limits. Each job says how long it can wait until its next turn, and the task sleeps as long as
// the most hurried one allows, so a window with nothing of Signal in it wakes four times a second and
// not once per job.

const M = {};

// The longest sleep. Rune does not always announce the way back to one of Signal's screens
// (App.RouteChanged), so nothing here may wait only for an event.
M.NAP = 0.25;
const SHORTEST = 1 / 240;
// A job that rests this long or more may take its turn early, up to half its rest, when the task is awake
// anyway: the resting jobs fall into step and share one wake.
const LONG = 0.1;

M.create = function () {
	let jobs = [];
	let going = false;
	let disposed = false;

	function turn(job) {
		try {
			return job.step();
		} catch (e) {
			return job.fail(e);
		}
	}

	async function run() {
		while (!disposed && jobs.length > 0) {
			let sleep = M.NAP;
			for (const job of jobs) {
				sleep = Math.min(sleep, job.left);
			}
			sleep = Math.max(sleep, SHORTEST);
			const passed = await task.wait(sleep);
			const slept = typeof passed === "number" && passed > sleep ? passed : sleep;
			for (const job of jobs.slice()) {
				if (disposed) {
					break;
				}
				job.left -= slept;
				if (job.left > (job.rest >= LONG ? job.rest / 2 : 0.001)) {
					continue;
				}
				const next = turn(job);
				if (typeof next === "number") {
					job.left = next;
					job.rest = next;
				} else {
					jobs = jobs.filter((other) => other !== job);
				}
			}
		}
		going = false;
	}

	return {
		// step() returns the seconds until its next turn, or null when it is done. fail(error) answers the
		// same way for a step that threw: one job's mistake never stops the others.
		add: (step, wait, fail) => {
			jobs.push({ step: step, left: wait, rest: 0, fail: fail });
			if (!going && !disposed) {
				going = true;
				task.spawn(run);
			}
		},
		dispose: () => {
			disposed = true;
			jobs = [];
		},
	};
};

module.exports = M;