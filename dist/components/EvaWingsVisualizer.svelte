<svelte:options customElement={{ tag: 'eva-wings-visualizer', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		audioSrc?: string;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		audioSrc = '/audio/nerv-pulse.mp3',
		showControls = true,
		externalAnalyser = null,
		externalPlaying = false,
		externalTrackLabel = ''
	}: Props = $props();

	const W = 460;
	const H = 236;
	const CX = W * 0.5;
	const DOME_CY = H * 2.02;
	const DOME_R = H * 1.62;
	const MOON_Y = 20;
	const MOON_R = 13;
	const WING_ROOT_Y = 44;

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let isPlaying = $state(false);
	let trackLabel = $state('NERV-PULSE.MP3');
	const isLive = $derived(isPlaying || (externalPlaying && !!externalAnalyser));
	const activeTrack = $derived(
		!isPlaying && externalPlaying && externalTrackLabel ? externalTrackLabel : trackLabel
	);

	let audioEl: HTMLAudioElement | null = null;
	let audioCtx: AudioContext | null = null;
	let analyser: AnalyserNode | null = null;
	let sourceNode: MediaElementAudioSourceNode | null = null;
	let freqBuf: Uint8Array<ArrayBuffer> | null = null;
	let rafId = 0;
	let objectUrl: string | null = null;

	function prand(seed: number): number {
		const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
		return v - Math.floor(v);
	}

	function domeHorizonY(x: number): number {
		const dx = x - CX;
		const inside = DOME_R * DOME_R - dx * dx;
		return inside > 0 ? DOME_CY - Math.sqrt(inside) : H;
	}

	// Articulated 4-joint wing skeleton [P0, P1(shoulder), P2(elbow), P3(tip)] in local coords relative to (CX, WING_ROOT_Y)
	// Defined at 3 exact End of Evangelion keyframes:
	//   open  (1.0): Full sweeping articulated wings fanning edge-to-edge (Frames 1 & 2)
	//   mid   (0.5): Sharp geometric origami jackknife folding in on itself at every joint (Frame 3)
	//   lotus (0.0): Folded upward-fanning triangular crown petals hugging the Moon (Frame 4)
	type Pt = [number, number];
	interface ArticulatedWing {
		open: [Pt, Pt, Pt, Pt];
		mid: [Pt, Pt, Pt, Pt];
		lotus: [Pt, Pt, Pt, Pt];
		width: number;
		band: number;
		phase: number;
	}

	const WINGS: ArticulatedWing[] = [
		// Pair 1 (topmost, hugs Moon & arches high)
		{
			open: [[4, -2], [38, -28], [92, -32], [142, -16]],
			mid: [[3, -2], [22, -26], [62, -38], [52, -4]],
			lotus: [[2, -2], [12, -24], [24, -40], [18, -12]],
			width: 3.4,
			band: 2,
			phase: 0.0
		},
		// Pair 2 (upper-mid sweeping wing)
		{
			open: [[5, -1], [58, -22], [134, -18], [198, 6]],
			mid: [[4, -1], [48, -22], [108, -22], [74, 16]],
			lotus: [[3, -1], [24, -22], [44, -34], [26, -6]],
			width: 4.0,
			band: 5,
			phase: 0.6
		},
		// Pair 3 (grand outer sweeping wing reaching frame edges)
		{
			open: [[6, 0], [74, -12], [166, 2], [234, 48]],
			mid: [[5, 0], [78, -12], [132, -8], [106, 34]],
			lotus: [[4, 0], [38, -16], [68, -28], [40, -2]],
			width: 4.4,
			band: 9,
			phase: 1.2
		},
		// Pair 4 (mid-lower sweeping wing)
		{
			open: [[6, 1], [68, 0], [152, 18], [212, 64]],
			mid: [[5, 1], [74, 6], [126, 22], [78, 36]],
			lotus: [[4, 1], [46, -10], [82, -18], [46, 4]],
			width: 4.1,
			band: 14,
			phase: 1.8
		},
		// Pair 5 (lower sweeping wing)
		{
			open: [[5, 2], [56, 12], [122, 32], [174, 68]],
			mid: [[4, 2], [56, 18], [98, 36], [48, 30]],
			lotus: [[4, 2], [52, -2], [92, -6], [52, 10]],
			width: 3.6,
			band: 20,
			phase: 2.4
		},
		// Pair 6 (innermost lower wing curving toward horizon)
		{
			open: [[4, 3], [40, 20], [88, 42], [128, 68]],
			mid: [[3, 3], [38, 22], [66, 36], [28, 24]],
			lotus: [[3, 3], [54, 6], [102, 10], [56, 14]],
			width: 3.2,
			band: 26,
			phase: 3.0
		}
	];

	function lerpPt(a: Pt, b: Pt, t: number): Pt {
		return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
	}

	/** Interpolate an articulated wing skeleton across lotus (0) -> mid origami fold (0.5) -> open (1.0) */
	function evalWingSkeleton(
		wing: ArticulatedWing,
		openVal: number,
		bandLvl: number,
		tSec: number
	): [Pt, Pt, Pt, Pt] {
		const clamped = Math.max(0, Math.min(1, openVal));
		const pts: Pt[] = [];
		for (let j = 0; j < 4; j++) {
			let p: Pt;
			if (clamped < 0.5) {
				const u = clamped * 2;
				// Smooth ease through the sharp origami fold
				const e = u * u * (3 - 2 * u);
				p = lerpPt(wing.lotus[j], wing.mid[j], e);
			} else {
				const u = (clamped - 0.5) * 2;
				const e = u * u * (3 - 2 * u);
				p = lerpPt(wing.mid[j], wing.open[j], e);
			}
			// Subtle organic shimmer on outer joints
			if (j >= 1) {
				const sway = Math.sin(tSec * 3.1 + wing.phase + j * 1.1) * (0.9 + bandLvl * 2.4) * (j / 3);
				p = [p[0], p[1] + sway];
			}
			pts.push(p);
		}
		return pts as [Pt, Pt, Pt, Pt];
	}

	/**
	 * Draw one articulated hollow-outline neon fiery Wing of Light (matching EoE Frames 2-4):
	 * sharp mitered origami bends, glowing red-orange double contour, translucent dark ember core.
	 */
	function drawArticulatedWing(
		ctx: CanvasRenderingContext2D,
		side: -1 | 1,
		pts: [Pt, Pt, Pt, Pt],
		width: number,
		alpha: number,
		bandLvl: number
	) {
		const wPts: Pt[] = pts.map(([x, y]) => [CX + side * x, WING_ROOT_Y + y]);
		const wScale = width * (0.78 + bandLvl * 0.35);

		// Build upper & lower contour edges of the tapered hollow blade around the 4-joint polyline
		const upper: Pt[] = [];
		const lower: Pt[] = [];
		const widths = [0.22, 0.95, 0.68, 0.04];

		for (let i = 0; i < 4; i++) {
			const prev = wPts[Math.max(0, i - 1)];
			const next = wPts[Math.min(3, i + 1)];
			const dx = next[0] - prev[0];
			const dy = next[1] - prev[1];
			const len = Math.max(0.001, Math.hypot(dx, dy));
			const px = -dy / len;
			const py = dx / len;
			const half = wScale * widths[i];
			upper.push([wPts[i][0] + px * half, wPts[i][1] + py * half]);
			lower.push([wPts[i][0] - px * half, wPts[i][1] - py * half]);
		}

		ctx.beginPath();
		ctx.moveTo(upper[0][0], upper[0][1]);
		ctx.lineTo(upper[1][0], upper[1][1]);
		ctx.lineTo(upper[2][0], upper[2][1]);
		ctx.lineTo(wPts[3][0], wPts[3][1]);
		ctx.lineTo(lower[2][0], lower[2][1]);
		ctx.lineTo(lower[1][0], lower[1][1]);
		ctx.lineTo(lower[0][0], lower[0][1]);
		ctx.closePath();

		// 1) Translucent dark crimson interior so intersecting origami folds stay super legible
		ctx.fillStyle = `rgba(92, 10, 4, ${(alpha * 0.42).toFixed(3)})`;
		ctx.fill();

		// 2) Wide molten red outer neon bloom
		ctx.lineJoin = 'miter';
		ctx.miterLimit = 3;
		ctx.strokeStyle = `rgba(218, 22, 6, ${(alpha * 0.48).toFixed(3)})`;
		ctx.lineWidth = 4.2 + bandLvl * 1.8;
		ctx.stroke();

		// 3) Vivid fiery vermilion-orange blade outline
		ctx.strokeStyle = `rgba(255, 76, 14, ${(alpha * 0.96).toFixed(3)})`;
		ctx.lineWidth = 1.65 + bandLvl * 0.45;
		ctx.stroke();

		// 4) Razor-sharp incandescent golden-amber inner contour
		ctx.strokeStyle = `rgba(255, 208, 78, ${(alpha * 0.88).toFixed(3)})`;
		ctx.lineWidth = 0.65;
		ctx.stroke();
	}

	/** Draw a slender, sharp-apex white-mint EoE crucifix */
	function drawSlenderCross(
		ctx: CanvasRenderingContext2D,
		x: number,
		y: number,
		h: number,
		w: number,
		alpha: number,
		crossRatio: number,
		armRatio: number,
		tilt: number
	) {
		if (h < 2.8 || alpha < 0.03) return;
		const crossY = -h * crossRatio;
		const armHalf = Math.max(1.5, h * armRatio);
		const armThick = Math.max(0.38, w * 0.5);
		const midHalfW = Math.max(0.42, w * 0.46);
		const botHalfW = Math.max(0.24, w * 0.26);

		ctx.save();
		ctx.translate(x, y);
		if (tilt !== 0) ctx.rotate(tilt);

		// Tight mint-emerald outer bloom
		ctx.fillStyle = `rgba(110, 255, 178, ${(alpha * 0.34).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW * 2.1, 0.5);
		ctx.lineTo(-midHalfW * 2.2, crossY);
		ctx.lineTo(0, -(h + 1.5));
		ctx.lineTo(midHalfW * 2.2, crossY);
		ctx.lineTo(botHalfW * 2.1, 0.5);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-(armHalf + 1.3), crossY);
		ctx.lineTo(0, crossY - armThick * 1.9);
		ctx.lineTo(armHalf + 1.3, crossY);
		ctx.lineTo(0, crossY + armThick * 1.9);
		ctx.closePath();
		ctx.fill();

		// Blazing white-mint solid crucifix with sharp apex & arms
		ctx.fillStyle = `rgba(246, 255, 250, ${(alpha * 0.96).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW, 0);
		ctx.lineTo(-midHalfW, crossY);
		ctx.lineTo(0, -h);
		ctx.lineTo(midHalfW, crossY);
		ctx.lineTo(botHalfW, 0);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-armHalf, crossY);
		ctx.lineTo(0, crossY - armThick);
		ctx.lineTo(armHalf, crossY);
		ctx.lineTo(0, crossY + armThick);
		ctx.closePath();
		ctx.fill();

		ctx.restore();
	}

	/** Pre-render the film-density rose-LCL planetary dome, teal shadow column/halo, central figure, and ambient cross carpet ONCE */
	function bakeDomeBackdrop(ctx: CanvasRenderingContext2D, dpr: number) {
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, W, H);

		ctx.save();
		ctx.beginPath();
		ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
		ctx.clip();

		// 1) Luminous rose-salmon LCL planetary dome (matching Frame 1)
		const domeGrad = ctx.createLinearGradient(0, 92, 0, H);
		domeGrad.addColorStop(0, '#d8767e');
		domeGrad.addColorStop(0.16, '#cc5e6a');
		domeGrad.addColorStop(0.54, '#b04456');
		domeGrad.addColorStop(1, '#7e2436');
		ctx.fillStyle = domeGrad;
		ctx.fillRect(0, 88, W, H - 88);

		// Soft mint-white horizon atmospheric mist
		const rimGrad = ctx.createRadialGradient(CX, DOME_CY, DOME_R - 14, CX, DOME_CY, DOME_R);
		rimGrad.addColorStop(0, 'rgba(210, 242, 234, 0)');
		rimGrad.addColorStop(0.7, 'rgba(210, 242, 234, 0.25)');
		rimGrad.addColorStop(1, 'rgba(234, 252, 246, 0.58)');
		ctx.fillStyle = rimGrad;
		ctx.beginPath();
		ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
		ctx.fill();

		// 2) Giant teal-cyan central shadow column & subtle inner ring (Frame 1)
		const colGrad = ctx.createLinearGradient(CX, 108, CX, H);
		colGrad.addColorStop(0, 'rgba(38, 122, 134, 0.78)');
		colGrad.addColorStop(0.55, 'rgba(42, 134, 144, 0.66)');
		colGrad.addColorStop(1, 'rgba(36, 110, 124, 0.55)');
		ctx.fillStyle = colGrad;
		ctx.beginPath();
		ctx.moveTo(CX - 8, 108);
		ctx.lineTo(CX + 8, 108);
		ctx.lineTo(CX + 22, H);
		ctx.lineTo(CX - 22, H);
		ctx.closePath();
		ctx.fill();

		ctx.strokeStyle = 'rgba(46, 136, 146, 0.44)';
		ctx.lineWidth = 10;
		ctx.beginPath();
		ctx.ellipse(CX, 122, 46, 15, 0, 0, Math.PI * 2);
		ctx.stroke();

		// 3) Film-density ambient carpet of 520 slender white-mint crosses (far horizon -> foreground)
		const ambient: Array<{ x: number; y: number; d: number; i: number }> = [];
		for (let i = 0; i < 520; i++) {
			const x = prand(i * 3.1 + 1) * W;
			const hY = domeHorizonY(x);
			const d = Math.pow(prand(i * 7.3 + 2), 0.92);
			const y = hY + 2 + d * (H - hY + 2);
			ambient.push({ x, y, d, i });
		}
		ambient.sort((a, b) => a.d - b.d);

		for (let k = 0; k < ambient.length; k++) {
			const a = ambient[k];
			const persp = 0.24 + a.d * 0.85;
			const h = (5.5 + prand(a.i * 11.7) * 7.5) * persp;
			const w = (0.55 + prand(a.i * 13.1) * 0.4) * persp;
			const tilt = ((a.x - CX) / (W * 0.5)) * 0.16;
			drawSlenderCross(ctx, a.x, a.y, h, w, 0.34 + a.d * 0.24, 0.74, 0.22, tilt);
		}

		ctx.restore();
	}

	/** Draw the central angelic silhouette standing on the horizon crest */
	function drawCentralFigure(ctx: CanvasRenderingContext2D, glow: number) {
		const fx = CX;
		const fy = 112;
		ctx.save();
		// Soft rose-red aura behind hips/legs
		const aura = ctx.createRadialGradient(fx, fy + 2, 2, fx, fy + 2, 20);
		aura.addColorStop(0, 'rgba(182, 54, 72, 0.72)');
		aura.addColorStop(1, 'rgba(182, 54, 72, 0)');
		ctx.fillStyle = aura;
		ctx.beginPath();
		ctx.ellipse(fx, fy + 2, 20, 10, 0, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = `rgba(232, 198, 194, ${(0.8 + glow * 0.18).toFixed(3)})`;
		ctx.strokeStyle = 'rgba(72, 42, 52, 0.7)';
		ctx.lineWidth = 0.6;

		ctx.beginPath();
		ctx.arc(fx, fy - 22, 2.8, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();

		ctx.beginPath();
		ctx.moveTo(fx - 2.0, fy - 18.5);
		ctx.lineTo(fx - 14.5, fy - 7);
		ctx.lineTo(fx - 13.0, fy - 5.6);
		ctx.lineTo(fx - 3.3, fy - 13.5);
		ctx.lineTo(fx - 3.5, fy - 3.5);
		ctx.lineTo(fx - 4.8, fy + 9.5);
		ctx.lineTo(fx - 1.8, fy + 9.5);
		ctx.lineTo(fx - 0.7, fy + 1);
		ctx.lineTo(fx + 0.7, fy + 1);
		ctx.lineTo(fx + 1.8, fy + 9.5);
		ctx.lineTo(fx + 4.8, fy + 9.5);
		ctx.lineTo(fx + 3.5, fy - 3.5);
		ctx.lineTo(fx + 3.3, fy - 13.5);
		ctx.lineTo(fx + 13.0, fy - 5.6);
		ctx.lineTo(fx + 14.5, fy - 7);
		ctx.lineTo(fx + 2.0, fy - 18.5);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();

		ctx.fillStyle = 'rgba(54, 34, 42, 0.88)';
		ctx.beginPath();
		ctx.arc(fx, fy - 15.2, 1.6, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	// Reverberating elliptical Anti-A.T. Field waves
	interface ReverbWave {
		alive: boolean;
		age: number;
		duration: number;
		strength: number;
		isTeal: boolean;
	}
	const MAX_WAVES = 14;
	const waves: ReverbWave[] = Array.from({ length: MAX_WAVES }, () => ({
		alive: false,
		age: 0,
		duration: 1.8,
		strength: 0,
		isTeal: true
	}));

	// Live popping bright crosses over the ambient carpet
	interface LiveCross {
		alive: boolean;
		x: number;
		y: number;
		depth: number;
		band: number;
		age: number;
		duration: number;
		maxH: number;
		width: number;
		crossRatio: number;
		armRatio: number;
		tilt: number;
	}
	const MAX_LIVE_CROSSES = 240;
	const crossPool: LiveCross[] = Array.from({ length: MAX_LIVE_CROSSES }, () => ({
		alive: false,
		x: 0,
		y: 0,
		depth: 0,
		band: 0,
		age: 0,
		duration: 1,
		maxH: 12,
		width: 0.9,
		crossRatio: 0.76,
		armRatio: 0.24,
		tilt: 0
	}));

	function ensureAudio() {
		if (typeof window === 'undefined') return;
		if (!audioEl) {
			audioEl = new Audio();
			audioEl.crossOrigin = 'anonymous';
			audioEl.loop = true;
			audioEl.src = audioSrc;
			audioEl.addEventListener('ended', () => (isPlaying = false));
		}
		if (!audioCtx) {
			const Ctor =
				window.AudioContext ||
				(window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			audioCtx = new Ctor();
			analyser = audioCtx.createAnalyser();
			analyser.fftSize = 2048;
			analyser.smoothingTimeConstant = 0.74;
			sourceNode = audioCtx.createMediaElementSource(audioEl);
			sourceNode.connect(analyser);
			analyser.connect(audioCtx.destination);
			freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
		}
	}

	async function togglePlay() {
		ensureAudio();
		if (!audioEl || !audioCtx) return;
		if (audioCtx.state === 'suspended') await audioCtx.resume();
		if (isPlaying) {
			audioEl.pause();
			isPlaying = false;
		} else {
			await audioEl.play();
			isPlaying = true;
		}
	}

	function handleFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		ensureAudio();
		if (!audioEl) return;
		if (objectUrl) URL.revokeObjectURL(objectUrl);
		objectUrl = URL.createObjectURL(file);
		audioEl.src = objectUrl;
		trackLabel = file.name.toUpperCase();
		if (audioCtx?.state === 'suspended') audioCtx.resume();
		audioEl.play().then(() => (isPlaying = true));
	}

	onMount(() => {
		let prev = performance.now();
		const domeCanvas = document.createElement('canvas');
		const domeCtx = domeCanvas.getContext('2d');
		let cachedW = 0;
		let cachedH = 0;

		const bandLevels = new Float32Array(32);
		const prevBands = new Float32Array(32);
		const bandCooldown = new Float32Array(32);
		// Per-wing-pair origami open state (0 = folded lotus, 0.5 = mid angular fold, 1 = full wide wings)
		const wingOpen = new Float32Array(WINGS.length).fill(0.08);
		let smoothEnergy = 0;
		let prevBass = 0;
		let waveCooldown = 0;
		let waveCursor = 0;
		let crossCursor = 0;
		let tSec = 0;

		function spawnWave(strength: number, isTeal: boolean) {
			const w = waves[waveCursor];
			waveCursor = (waveCursor + 1) % MAX_WAVES;
			w.alive = true;
			w.age = 0;
			w.duration = 1.65 + (1 - Math.min(1, strength)) * 0.7;
			w.strength = Math.min(1, strength);
			w.isTeal = isTeal;
		}

		function spawnCross(band: number, level: number) {
			let idx = -1;
			for (let k = 0; k < MAX_LIVE_CROSSES; k++) {
				const cand = (crossCursor + k) % MAX_LIVE_CROSSES;
				if (!crossPool[cand].alive) {
					idx = cand;
					break;
				}
			}
			if (idx === -1) idx = crossCursor;
			crossCursor = (idx + 1) % MAX_LIVE_CROSSES;

			const normBand = band / 31;
			const side = Math.random() < 0.5 ? -1 : 1;
			const spreadX = Math.pow(Math.random(), 0.9) * (W * 0.49);
			const x = Math.max(4, Math.min(W - 4, CX + side * spreadX));
			const hY = domeHorizonY(x);
			const depth = Math.max(0.01, Math.min(0.99, Math.pow(Math.random(), 0.75 + normBand * 0.5)));
			const y = hY + 2 + depth * (H - hY);
			const persp = 0.28 + depth * 0.92;

			const c = crossPool[idx];
			c.alive = true;
			c.x = x;
			c.y = y;
			c.depth = depth;
			c.band = band;
			c.age = 0;
			c.duration = 0.55 + (1 - normBand) * 0.5 + Math.random() * 0.45;
			c.maxH = (8 + Math.random() * 14) * persp * (0.75 + level * 0.55);
			c.width = (0.62 + Math.random() * 0.55) * persp;
			c.crossRatio = 0.67 + Math.random() * 0.17;
			c.armRatio = 0.17 + Math.random() * 0.14;
			c.tilt = ((x - CX) / (W * 0.5)) * 0.16;
		}

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;
			tSec += dt;

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			let frameEnergy = 0;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);
				const n = freqBuf.length;

				let eSum = 0;
				for (let b = 0; b < 32; b++) {
					prevBands[b] = bandLevels[b];
					const b0 = Math.max(1, Math.floor(Math.pow(b / 32, 1.75) * 280));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((b + 1) / 32, 1.75) * 280));
					let sum = 0;
					let pk = 0;
					for (let i = b0; i < b1 && i < n; i++) {
						const v = freqBuf[i] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const combined = avg * 0.48 + (pk / 255) * 0.52;
					const gated = combined <= 0.05 ? 0 : (combined - 0.05) / 0.95;
					const target = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.0));
					const rate = target > bandLevels[b] ? 22 : 7.5;
					bandLevels[b] += (target - bandLevels[b]) * Math.min(1, dt * rate);
					eSum += bandLevels[b];

					bandCooldown[b] = Math.max(0, bandCooldown[b] - dt);
					const rise = bandLevels[b] - prevBands[b];
					if (bandCooldown[b] <= 0 && (rise > 0.035 || bandLevels[b] > 0.16)) {
						spawnCross(b, bandLevels[b]);
						if (bandLevels[b] > 0.45) spawnCross(b, bandLevels[b]);
						bandCooldown[b] = Math.max(0.035, 0.17 - bandLevels[b] * 0.14);
					}
				}
				frameEnergy = eSum / 32;
			} else {
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 7);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
			}

			smoothEnergy += (frameEnergy - smoothEnergy) * Math.min(1, dt * 6);

			// Articulated origami wing folding driven by sound:
			// Silence/quiet -> 0.0 (folded lotus crown); Mid -> 0.5 (origami angular fold); Loud -> 1.0 (full wingspan)
			const curBass = (bandLevels[0] + bandLevels[1] + bandLevels[2] + bandLevels[3]) * 0.25;
			for (let w = 0; w < WINGS.length; w++) {
				const bLvl = bandLevels[WINGS[w].band];
				const targetOpen =
					frameEnergy > 0.02
						? Math.min(1, Math.pow(frameEnergy * 1.35 + bLvl * 0.48 + curBass * 0.22, 0.85))
						: 0;
				const rate = targetOpen > wingOpen[w] ? 7.5 : 2.8;
				wingOpen[w] += (targetOpen - wingOpen[w]) * Math.min(1, dt * rate);
			}

			// Reverberating concentric waves across the LCL sea
			const bassFlux = Math.max(0, curBass - prevBass);
			prevBass = curBass;
			waveCooldown = Math.max(0, waveCooldown - dt);
			if (waveCooldown <= 0 && (bassFlux > 0.042 || (frameEnergy > 0.22 && Math.random() < dt * 2.5))) {
				spawnWave(Math.max(curBass, frameEnergy * 1.2), Math.random() < 0.65);
				waveCooldown = 0.24;
			}

			for (let i = 0; i < MAX_WAVES; i++) {
				if (!waves[i].alive) continue;
				waves[i].age += dt;
				if (waves[i].age >= waves[i].duration) waves[i].alive = false;
			}
			for (let i = 0; i < MAX_LIVE_CROSSES; i++) {
				if (!crossPool[i].alive) continue;
				crossPool[i].age += dt;
				if (crossPool[i].age >= crossPool[i].duration) crossPool[i].alive = false;
			}

			if (canvasEl) {
				const dpr = Math.min(2, window.devicePixelRatio || 1);
				const targetW = Math.round(W * dpr);
				const targetH = Math.round(H * dpr);
				if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
					canvasEl.width = targetW;
					canvasEl.height = targetH;
				}
				if (domeCtx && (cachedW !== targetW || cachedH !== targetH)) {
					domeCanvas.width = targetW;
					domeCanvas.height = targetH;
					bakeDomeBackdrop(domeCtx, dpr);
					cachedW = targetW;
					cachedH = targetH;
				}

				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
					ctx.fillStyle = '#000000';
					ctx.fillRect(0, 0, W, H);

					// 1) Horizontal anamorphic lunar glow strip behind the Moon (Frames 2-4)
					const moonGlow = ctx.createLinearGradient(0, MOON_Y, W, MOON_Y);
					const mgA = 0.14 + smoothEnergy * 0.22;
					moonGlow.addColorStop(0, 'rgba(255, 225, 232, 0)');
					moonGlow.addColorStop(0.32, `rgba(255, 212, 224, ${(mgA * 0.45).toFixed(3)})`);
					moonGlow.addColorStop(0.5, `rgba(255, 236, 242, ${(mgA * 1.15).toFixed(3)})`);
					moonGlow.addColorStop(0.68, `rgba(255, 212, 224, ${(mgA * 0.45).toFixed(3)})`);
					moonGlow.addColorStop(1, 'rgba(255, 225, 232, 0)');
					ctx.fillStyle = moonGlow;
					ctx.fillRect(0, MOON_Y - 14, W, 28);

					// 2) Obsidian Black Moon (Egg of Lilith) with crisp eclipse rim
					ctx.save();
					ctx.fillStyle = '#08070a';
					ctx.beginPath();
					ctx.arc(CX, MOON_Y, MOON_R, 0, Math.PI * 2);
					ctx.fill();
					ctx.strokeStyle = `rgba(232, 224, 234, ${(0.42 + smoothEnergy * 0.35).toFixed(3)})`;
					ctx.lineWidth = 1.05;
					ctx.stroke();
					ctx.restore();

					// 3) Pre-baked film-density rose-LCL dome + teal shadow column + 520 ambient crosses
					ctx.drawImage(domeCanvas, 0, 0, W, H);

					// 4) Reverberating elliptical waves clipped to the curved LCL dome
					ctx.save();
					ctx.beginPath();
					ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
					ctx.clip();
					const waveOriginY = 122;
					for (let i = 0; i < MAX_WAVES; i++) {
						const wv = waves[i];
						if (!wv.alive) continue;
						const u = wv.age / wv.duration;
						const ease = 1 - Math.pow(1 - u, 1.8);
						const rx = 24 + ease * 260;
						const ry = rx * 0.3;
						const alpha = (1 - u) * (0.3 + wv.strength * 0.5);

						ctx.strokeStyle = wv.isTeal
							? `rgba(112, 246, 226, ${(alpha * 0.85).toFixed(3)})`
							: `rgba(255, 86, 102, ${alpha.toFixed(3)})`;
						ctx.lineWidth = 1.6 + (1 - u) * 4.2 * wv.strength;
						ctx.beginPath();
						ctx.ellipse(CX, waveOriginY + ease * 22, rx, ry, 0, 0, Math.PI * 2);
						ctx.stroke();
					}
					ctx.restore();

					// 5) Central angelic figure standing on the horizon crest
					drawCentralFigure(ctx, smoothEnergy);

					// 6) Live audio-reactive popping crosses blazing over the ambient cross sea
					const activeCrosses: LiveCross[] = [];
					for (let i = 0; i < MAX_LIVE_CROSSES; i++) {
						if (crossPool[i].alive) activeCrosses.push(crossPool[i]);
					}
					if (activeCrosses.length > 0) {
						activeCrosses.sort((a, b) => a.depth - b.depth);
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < activeCrosses.length; i++) {
							const c = activeCrosses[i];
							const u = c.age / c.duration;
							const env = u < 0.14 ? u / 0.14 : u < 0.62 ? 1 : Math.max(0, 1 - (u - 0.62) / 0.38);
							const liveBoost = 0.85 + bandLevels[c.band] * 0.45;
							drawSlenderCross(
								ctx,
								c.x,
								c.y,
								c.maxH * (0.35 + env * 0.65) * liveBoost,
								c.width,
								Math.min(1, env * (0.9 + bandLevels[c.band] * 0.25)),
								c.crossRatio,
								c.armRatio,
								c.tilt
							);
						}
						ctx.restore();
					}

					// 7) 12 Articulated Fiery Neon Wings folding in on themselves at every joint (Frames 1-4)
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					for (let w = 0; w < WINGS.length; w++) {
						const spec = WINGS[w];
						const lvl = bandLevels[spec.band];
						const pts = evalWingSkeleton(spec, wingOpen[w], lvl, tSec);
						const wAlpha = Math.min(1, 0.62 + wingOpen[w] * 0.28 + lvl * 0.25);
						drawArticulatedWing(ctx, -1, pts, spec.width, wAlpha, lvl);
						drawArticulatedWing(ctx, 1, pts, spec.width, wAlpha, lvl);
					}
					ctx.restore();
				}
			}

			rafId = requestAnimationFrame(tick);
		};

		rafId = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(rafId);
			if (audioEl) {
				audioEl.pause();
				audioEl.src = '';
			}
			if (objectUrl) URL.revokeObjectURL(objectUrl);
			if (audioCtx) audioCtx.close();
		};
	});
</script>

<div class="wg-wrap" class:is-live={isLive}>
	<div class="wg-stage">
		<canvas
			bind:this={canvasEl}
			class="wg-canvas"
			aria-label="Wings of Light Third Impact Audio Visualizer"
		></canvas>
	</div>

	{#if showControls}
		<div class="wg-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn static-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="wg-track">{isLive ? `PLAYING: ${activeTrack}` : `READY: ${activeTrack}`}</span>
		</div>
	{/if}
</div>

<style>
	.wg-wrap {
		background: #000000;
		border: 1.5px solid var(--eva-border-strong);
		outline: 1px solid var(--eva-border);
		outline-offset: 2px;
		border-radius: 5px;
		padding: 0.4rem;
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		min-width: 0;
	}

	.wg-wrap.is-live {
		border-color: #ff6a1a;
		outline-color: rgba(255, 106, 26, 0.55);
		box-shadow: inset 0 0 18px rgba(255, 106, 26, 0.16);
	}

	.wg-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
	}

	.wg-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.wg-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.wg-track {
		font-family: var(--eva-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
