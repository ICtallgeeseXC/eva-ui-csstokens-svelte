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
	const DOME_CY = H * 1.98;
	const DOME_R = H * 1.66;
	const MOON_Y = 14;
	const MOON_R = 12;
	const WING_ROOT_Y = 30;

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

	// 6 symmetrical pairs of fiery EoE Wings of Light (matching exact fan angles from the reference)
	// Each wing collapses IN ON ITSELF along its own fixed Bézier curve (t in 0..collapseLen)
	interface WingSpec {
		cp1x: number;
		cp1y: number;
		cp2x: number;
		cp2y: number;
		tipX: number;
		tipY: number;
		width: number;
		band: number;
		phase: number;
		barbs: number[]; // t-positions of sharp plasma barbs peeling off the lower edge
	}

	const WING_PAIRS: WingSpec[] = [
		// Wing 1: topmost pair hugging the Black Moon & arching high
		{ cp1x: 34, cp1y: -26, cp2x: 98, cp2y: -28, tipX: 152, tipY: -6, width: 5.0, band: 2, phase: 0.0, barbs: [0.42, 0.72] },
		// Wing 2: upper sweeping arch
		{ cp1x: 56, cp1y: -18, cp2x: 138, cp2y: -16, tipX: 204, tipY: 22, width: 5.8, band: 5, phase: 0.6, barbs: [0.38, 0.68] },
		// Wing 3: grand outer sweeping wing reaching all the way to the left/right edges
		{ cp1x: 72, cp1y: -8, cp2x: 168, cp2y: 12, tipX: 238, tipY: 74, width: 6.4, band: 9, phase: 1.2, barbs: [0.34, 0.62, 0.82] },
		// Wing 4: wide mid-outer wing
		{ cp1x: 68, cp1y: 2, cp2x: 152, cp2y: 22, tipX: 212, tipY: 72, width: 5.8, band: 14, phase: 1.8, barbs: [0.4, 0.7] },
		// Wing 5: lower mid wing
		{ cp1x: 54, cp1y: 10, cp2x: 112, cp2y: 26, tipX: 158, tipY: 54, width: 5.0, band: 20, phase: 2.4, barbs: [0.45, 0.74] },
		// Wing 6: innermost lower wing curving down toward the horizon
		{ cp1x: 38, cp1y: 16, cp2x: 76, cp2y: 30, tipX: 106, tipY: 48, width: 4.4, band: 26, phase: 3.0, barbs: [0.5] }
	];

	// Reverberating elliptical Anti-A.T. Field waves across the curved LCL sea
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

	// High-density perspective field of sharp-apex white-mint EoE crosses
	interface FieldCross {
		alive: boolean;
		x: number;
		y: number;
		depth: number; // 0 = far horizon, 1 = foreground
		band: number;
		age: number;
		duration: number;
		maxH: number;
		width: number;
		crossRatio: number;
		armRatio: number;
		tilt: number;
	}
	const MAX_CROSSES = 340;
	const crossPool: FieldCross[] = Array.from({ length: MAX_CROSSES }, () => ({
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

	/** Evaluate a point on a WingSpec's fixed-angle cubic Bézier curve at parameter t in [0..1] */
	function evalWingCurve(
		side: -1 | 1,
		spec: WingSpec,
		t: number,
		waveAmp: number,
		tSec: number
	): [number, number] {
		const mt = 1 - t;
		const mt2 = mt * mt;
		const t2 = t * t;
		const x0 = CX + side * 2.5;
		const y0 = WING_ROOT_Y;
		const cp1x = CX + side * spec.cp1x;
		const cp1y = WING_ROOT_Y + spec.cp1y;
		const cp2x = CX + side * spec.cp2x;
		const cp2y = WING_ROOT_Y + spec.cp2y;
		const x3 = CX + side * spec.tipX;
		const y3 = WING_ROOT_Y + spec.tipY;

		const px = mt2 * mt * x0 + 3 * mt2 * t * cp1x + 3 * mt * t2 * cp2x + t2 * t * x3;
		const py = mt2 * mt * y0 + 3 * mt2 * t * cp1y + 3 * mt * t2 * cp2y + t2 * t * y3;
		// Subtle organic plasma ripple perpendicular-ish along the curve without changing its fan angle
		const ripple = Math.sin(tSec * 3.4 + spec.phase + t * 5.2) * waveAmp * t;
		return [px, py + ripple];
	}

	/**
	 * Draw one fiery Wing of Light collapsing IN ON ITSELF along its fixed angle/curve:
	 * `collapseT` in [0.14..1.0] controls how far along the curve (0 -> collapseT) the wing currently extends.
	 */
	function drawCollapsingWing(
		ctx: CanvasRenderingContext2D,
		side: -1 | 1,
		spec: WingSpec,
		collapseT: number,
		bandLvl: number,
		tSec: number
	) {
		const maxT = Math.max(0.12, Math.min(1, collapseT));
		const waveAmp = 1.4 + bandLvl * 3.8;
		const wScale = spec.width * (0.62 + maxT * 0.42 + bandLvl * 0.32);
		const alpha = Math.min(1, 0.5 + maxT * 0.44 + bandLvl * 0.25);

		const steps = 18;
		const spine: Array<[number, number]> = [];
		const upper: Array<[number, number]> = [];
		const lower: Array<[number, number]> = [];
		const vein1: Array<[number, number]> = [];
		const vein2: Array<[number, number]> = [];

		for (let i = 0; i <= steps; i++) {
			const u = i / steps; // normalized 0..1 along the CURRENT collapsed wing length
			const t = u * maxT; // actual parameter along the fixed-angle curve
			const [px, py] = evalWingCurve(side, spec, t, waveAmp, tSec);
			const [nx, ny] = evalWingCurve(side, spec, Math.min(1, t + 0.015), waveAmp, tSec);
			const tx = nx - px;
			const ty = ny - py;
			const tl = Math.max(0.001, Math.hypot(tx, ty));
			const perpX = -ty / tl;
			const perpY = tx / tl;

			// Organic tapering profile: pinched at root -> thick glowing mid-wing -> razor-sharp tip at u=1
			const profile = Math.sin(Math.pow(u, 0.65) * Math.PI) * (1 - u * 0.28);
			const half = Math.max(0.12, wScale * profile);
			spine.push([px, py]);
			upper.push([px + perpX * half, py + perpY * half]);
			lower.push([px - perpX * half, py - perpY * half]);

			// Crackling golden internal plasma veins weaving inside the wing shaft
			const v1Off = Math.sin(u * 13 + spec.phase + tSec * 2.2) * half * 0.44;
			const v2Off = Math.cos(u * 17 - spec.phase - tSec * 1.9) * half * 0.38;
			vein1.push([px + perpX * v1Off, py + perpY * v1Off]);
			vein2.push([px + perpX * v2Off, py + perpY * v2Off]);
		}

		// 1) Wide molten crimson-red outer aura along the active collapsed spine
		ctx.strokeStyle = `rgba(210, 24, 6, ${(alpha * 0.45).toFixed(3)})`;
		ctx.lineWidth = wScale * 2.2;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.beginPath();
		ctx.moveTo(spine[0][0], spine[0][1]);
		for (let i = 1; i <= steps; i++) ctx.lineTo(spine[i][0], spine[i][1]);
		ctx.stroke();

		// 2) Blazing vermilion-orange tapered wing body
		ctx.fillStyle = `rgba(255, 74, 12, ${(alpha * 0.92).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(upper[0][0], upper[0][1]);
		for (let i = 1; i <= steps; i++) ctx.lineTo(upper[i][0], upper[i][1]);
		for (let i = steps; i >= 0; i--) ctx.lineTo(lower[i][0], lower[i][1]);
		ctx.closePath();
		ctx.fill();

		// 3) Dual crackling golden-yellow internal plasma veins (signature EoE wing texture)
		ctx.strokeStyle = `rgba(255, 224, 96, ${(alpha * 0.9).toFixed(3)})`;
		ctx.lineWidth = Math.max(0.6, wScale * 0.24);
		ctx.beginPath();
		ctx.moveTo(vein1[0][0], vein1[0][1]);
		for (let i = 1; i <= steps; i++) ctx.lineTo(vein1[i][0], vein1[i][1]);
		ctx.stroke();

		ctx.strokeStyle = `rgba(255, 194, 58, ${(alpha * 0.72).toFixed(3)})`;
		ctx.lineWidth = Math.max(0.45, wScale * 0.16);
		ctx.beginPath();
		ctx.moveTo(vein2[0][0], vein2[0][1]);
		for (let i = 1; i <= steps; i++) ctx.lineTo(vein2[i][0], vein2[i][1]);
		ctx.stroke();

		// 4) Sharp fiery plasma barbs peeling off along the active curve (retract as wing collapses)
		for (let bi = 0; bi < spec.barbs.length; bi++) {
			const bt = spec.barbs[bi];
			if (maxT <= bt + 0.05) continue;
			const bScale = Math.min(1, (maxT - bt) / 0.22);
			const [bx, by] = evalWingCurve(side, spec, bt, waveAmp, tSec);
			const [bnx, bny] = evalWingCurve(side, spec, Math.min(1, bt + 0.04), waveAmp, tSec);
			const bdx = bnx - bx;
			const bdy = bny - by;
			const blen = Math.max(0.001, Math.hypot(bdx, bdy));
			const tipX = bx + (bdx / blen) * (24 * bScale);
			const tipY = by + (bdy / blen) * (24 * bScale) + (6 + bi * 2) * bScale;

			ctx.strokeStyle = `rgba(255, 86, 16, ${(alpha * 0.8 * bScale).toFixed(3)})`;
			ctx.lineWidth = Math.max(0.7, wScale * 0.32 * bScale);
			ctx.beginPath();
			ctx.moveTo(bx, by);
			ctx.lineTo(tipX, tipY);
			ctx.stroke();

			ctx.strokeStyle = `rgba(255, 224, 96, ${(alpha * 0.75 * bScale).toFixed(3)})`;
			ctx.lineWidth = Math.max(0.4, wScale * 0.14 * bScale);
			ctx.stroke();
		}
	}

	/** Draw a crisp, slender, sharp-apex white-mint EoE cross */
	function drawFieldCross(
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
		if (h < 3.2 || alpha < 0.03) return;
		const crossY = -h * crossRatio;
		const armHalf = Math.max(1.8, h * armRatio);
		const armThick = Math.max(0.45, w * 0.52);
		const midHalfW = Math.max(0.48, w * 0.48);
		const botHalfW = Math.max(0.28, w * 0.28);

		ctx.save();
		ctx.translate(x, y);
		if (tilt !== 0) ctx.rotate(tilt);

		// Tight mint-emerald outer bloom
		ctx.fillStyle = `rgba(105, 255, 168, ${(alpha * 0.34).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW * 2.1, 0.6);
		ctx.lineTo(-midHalfW * 2.2, crossY);
		ctx.lineTo(0, -(h + 1.8));
		ctx.lineTo(midHalfW * 2.2, crossY);
		ctx.lineTo(botHalfW * 2.1, 0.6);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-(armHalf + 1.5), crossY);
		ctx.lineTo(0, crossY - armThick * 2.0);
		ctx.lineTo(armHalf + 1.5, crossY);
		ctx.lineTo(0, crossY + armThick * 2.0);
		ctx.closePath();
		ctx.fill();

		// Blazing white-mint solid crucifix with sharp pointed apex & arms
		ctx.fillStyle = `rgba(244, 255, 249, ${(alpha * 0.96).toFixed(3)})`;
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

	/** Draw the iconic central figure silhouette standing at the crest of the LCL horizon */
	function drawCentralFigure(ctx: CanvasRenderingContext2D, glow: number) {
		const fx = CX;
		const fy = 104; // waist/hips on the horizon crest
		ctx.save();
		ctx.fillStyle = `rgba(235, 198, 194, ${(0.76 + glow * 0.22).toFixed(3)})`;
		ctx.strokeStyle = `rgba(92, 52, 60, 0.65)`;
		ctx.lineWidth = 0.6;

		// Head
		ctx.beginPath();
		ctx.arc(fx, fy - 24, 3.1, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();

		// Torso & outstretched arms
		ctx.beginPath();
		ctx.moveTo(fx - 2.2, fy - 20);
		ctx.lineTo(fx - 15.5, fy - 8);
		ctx.lineTo(fx - 14.0, fy - 6.5);
		ctx.lineTo(fx - 3.6, fy - 15);
		ctx.lineTo(fx - 3.8, fy - 4);
		ctx.lineTo(fx - 5.2, fy + 10);
		ctx.lineTo(fx - 2.0, fy + 10);
		ctx.lineTo(fx - 0.8, fy + 1);
		ctx.lineTo(fx + 0.8, fy + 1);
		ctx.lineTo(fx + 2.0, fy + 10);
		ctx.lineTo(fx + 5.2, fy + 10);
		ctx.lineTo(fx + 3.8, fy - 4);
		ctx.lineTo(fx + 3.6, fy - 15);
		ctx.lineTo(fx + 14.0, fy - 6.5);
		ctx.lineTo(fx + 15.5, fy - 8);
		ctx.lineTo(fx + 2.2, fy - 20);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();

		// Core orb at chest
		ctx.fillStyle = `rgba(68, 42, 48, 0.85)`;
		ctx.beginPath();
		ctx.arc(fx, fy - 16.5, 1.8, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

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
		const bandLevels = new Float32Array(32);
		const prevBands = new Float32Array(32);
		const bandCooldown = new Float32Array(32);
		// Per-wing-pair collapse length (0.14..1.0) so each pair telescopes in/out along its own angle
		const wingCollapse = new Float32Array(WING_PAIRS.length).fill(0.22);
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
			for (let k = 0; k < MAX_CROSSES; k++) {
				const cand = (crossCursor + k) % MAX_CROSSES;
				if (!crossPool[cand].alive) {
					idx = cand;
					break;
				}
			}
			if (idx === -1) idx = crossCursor;
			crossCursor = (idx + 1) % MAX_CROSSES;

			const normBand = band / 31;
			const side = Math.random() < 0.5 ? -1 : 1;
			const spreadX = Math.pow(Math.random(), 0.9) * (W * 0.49);
			const x = Math.max(4, Math.min(W - 4, CX + side * spreadX));
			const hY = domeHorizonY(x);
			const depth = Math.max(0.01, Math.min(0.99, Math.pow(Math.random(), 0.72 + normBand * 0.55)));
			const y = hY + 2 + depth * (H - hY);
			const persp = 0.28 + depth * 0.92;

			const c = crossPool[idx];
			c.alive = true;
			c.x = x;
			c.y = y;
			c.depth = depth;
			c.band = band;
			c.age = 0;
			c.duration = 0.65 + (1 - normBand) * 0.55 + Math.random() * 0.55;
			c.maxH = (8 + Math.random() * 14) * persp * (0.74 + level * 0.56);
			c.width = (0.65 + Math.random() * 0.6) * persp;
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
						if (bandLevels[b] > 0.35) spawnCross(b, bandLevels[b]);
						if (bandLevels[b] > 0.65) spawnCross(b, bandLevels[b]);
						bandCooldown[b] = Math.max(0.035, 0.18 - bandLevels[b] * 0.15);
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

			// Each wing pair telescopes / collapses in on itself along its own fixed angle based on sound + its band
			const curBass = (bandLevels[0] + bandLevels[1] + bandLevels[2] + bandLevels[3]) * 0.25;
			for (let w = 0; w < WING_PAIRS.length; w++) {
				const spec = WING_PAIRS[w];
				const bLvl = bandLevels[spec.band];
				const targetT =
					frameEnergy > 0.02
						? Math.min(1, 0.2 + Math.pow(frameEnergy * 1.15 + bLvl * 0.55 + curBass * 0.2, 0.78))
						: 0.14;
				const rate = targetT > wingCollapse[w] ? 10.5 : 3.8;
				wingCollapse[w] += (targetT - wingCollapse[w]) * Math.min(1, dt * rate);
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
			for (let i = 0; i < MAX_CROSSES; i++) {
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
				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
					ctx.fillStyle = '#000000';
					ctx.fillRect(0, 0, W, H);

					// 1) Warm atmospheric glow behind the curved horizon & wing pinch point
					const bgGlow = ctx.createRadialGradient(CX, 90, 12, CX, 108, 220);
					bgGlow.addColorStop(0, `rgba(110, 56, 52, ${(0.3 + smoothEnergy * 0.28).toFixed(3)})`);
					bgGlow.addColorStop(0.55, `rgba(64, 24, 24, ${(0.18 + smoothEnergy * 0.16).toFixed(3)})`);
					bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
					ctx.fillStyle = bgGlow;
					ctx.fillRect(0, 0, W, H);

					// 2) Obsidian Black Moon (Egg of Lilith) nestled right above the wing root
					ctx.save();
					ctx.fillStyle = '#070609';
					ctx.beginPath();
					ctx.arc(CX, MOON_Y, MOON_R, 0, Math.PI * 2);
					ctx.fill();
					// Bright crescent rim along top of Black Moon
					ctx.strokeStyle = `rgba(218, 206, 212, ${(0.36 + smoothEnergy * 0.34).toFixed(3)})`;
					ctx.lineWidth = 1.0;
					ctx.stroke();
					ctx.restore();

					// 3) Curved Rose-Crimson LCL Planetary Dome
					ctx.save();
					ctx.beginPath();
					ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
					ctx.clip();

					const domeGrad = ctx.createLinearGradient(0, 74, 0, H);
					domeGrad.addColorStop(0, '#cf6a72');
					domeGrad.addColorStop(0.18, '#c25462');
					domeGrad.addColorStop(0.58, '#a63e4e');
					domeGrad.addColorStop(1, '#7a2534');
					ctx.fillStyle = domeGrad;
					ctx.fillRect(0, 68, W, H - 68);

					// Soft misty horizon rim
					const rimGrad = ctx.createRadialGradient(CX, DOME_CY, DOME_R - 14, CX, DOME_CY, DOME_R);
					rimGrad.addColorStop(0, 'rgba(210, 238, 232, 0)');
					rimGrad.addColorStop(0.75, 'rgba(210, 238, 232, 0.24)');
					rimGrad.addColorStop(1, 'rgba(232, 250, 244, 0.56)');
					ctx.fillStyle = rimGrad;
					ctx.beginPath();
					ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
					ctx.fill();

					// Iconic giant teal-cyan cross/halo shadow cast across the LCL sea (matching reference!)
					ctx.save();
					// Giant oval ring shadow
					ctx.strokeStyle = `rgba(52, 134, 142, ${(0.52 + smoothEnergy * 0.22).toFixed(3)})`;
					ctx.lineWidth = 16 + smoothEnergy * 5;
					ctx.beginPath();
					ctx.ellipse(CX, 126, 118, 38, 0, 0, Math.PI * 2);
					ctx.stroke();
					// Vertical central teal shadow column extending from the figure down to the foreground
					const colGrad = ctx.createLinearGradient(CX, 98, CX, H);
					colGrad.addColorStop(0, 'rgba(42, 118, 128, 0.72)');
					colGrad.addColorStop(1, 'rgba(42, 118, 128, 0.48)');
					ctx.fillStyle = colGrad;
					ctx.beginPath();
					ctx.moveTo(CX - 7, 102);
					ctx.lineTo(CX + 7, 102);
					ctx.lineTo(CX + 22, H);
					ctx.lineTo(CX - 22, H);
					ctx.closePath();
					ctx.fill();
					ctx.restore();

					// 4) Reverberating elliptical waves pulsing outward from the center across the LCL sea
					const waveOriginY = 122;
					for (let i = 0; i < MAX_WAVES; i++) {
						const wv = waves[i];
						if (!wv.alive) continue;
						const u = wv.age / wv.duration;
						const ease = 1 - Math.pow(1 - u, 1.8);
						const rx = 28 + ease * 255;
						const ry = rx * 0.31;
						const alpha = (1 - u) * (0.28 + wv.strength * 0.48);

						ctx.strokeStyle = wv.isTeal
							? `rgba(112, 246, 224, ${(alpha * 0.85).toFixed(3)})`
							: `rgba(255, 86, 98, ${alpha.toFixed(3)})`;
						ctx.lineWidth = 1.6 + (1 - u) * 4.2 * wv.strength;
						ctx.beginPath();
						ctx.ellipse(CX, waveOriginY + ease * 22, rx, ry, 0, 0, Math.PI * 2);
						ctx.stroke();
					}

					ctx.restore();

					// 5) Central angelic figure standing on the horizon crest
					drawCentralFigure(ctx, smoothEnergy);

					// 6) Dense field of sharp white-mint EoE crosses popping up with the sound
					const activeCrosses: FieldCross[] = [];
					for (let i = 0; i < MAX_CROSSES; i++) {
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
							const liveBoost = 0.82 + bandLevels[c.band] * 0.42;
							drawFieldCross(
								ctx,
								c.x,
								c.y,
								c.maxH * (0.32 + env * 0.68) * liveBoost,
								c.width,
								Math.min(1, env * (0.88 + bandLevels[c.band] * 0.25)),
								c.crossRatio,
								c.armRatio,
								c.tilt
							);
						}
						ctx.restore();
					}

					// 7) 12 Fiery Orange-Red Wings of Light collapsing in on themselves along each of their angles
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					for (let w = 0; w < WING_PAIRS.length; w++) {
						const spec = WING_PAIRS[w];
						const lvl = bandLevels[spec.band];
						drawCollapsingWing(ctx, -1, spec, wingCollapse[w], lvl, tSec);
						drawCollapsingWing(ctx, 1, spec, wingCollapse[w], lvl, tSec);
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
