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
	const DOME_CY = H * 2.08;
	const DOME_R = H * 1.62;
	const WING_ROOT_Y = 64;
	const MOON_Y = 46;
	const MOON_R = 17;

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

	// 6 symmetrical pairs of fiery orange-red Wings of Light (12 wings total)
	interface WingSpec {
		len: number; // full extended horizontal reach
		archY: number; // upward arch height above root
		droopY: number; // downward tip sweep below root
		width: number;
		band: number;
		phase: number;
		forkAt: number; // 0..1 where secondary energy tendril branches
	}

	const WING_PAIRS: WingSpec[] = [
		{ len: 142, archY: 28, droopY: -6, width: 4.2, band: 2, phase: 0.0, forkAt: 0.58 },
		{ len: 178, archY: 24, droopY: 10, width: 4.8, band: 5, phase: 0.7, forkAt: 0.52 },
		{ len: 214, archY: 16, droopY: 32, width: 5.4, band: 9, phase: 1.4, forkAt: 0.48 },
		{ len: 232, archY: 8, droopY: 54, width: 5.8, band: 13, phase: 2.1, forkAt: 0.45 },
		{ len: 196, archY: 0, droopY: 62, width: 4.6, band: 19, phase: 2.8, forkAt: 0.55 },
		{ len: 148, archY: -6, droopY: 56, width: 3.8, band: 25, phase: 3.5, forkAt: 0.62 }
	];

	// Reverberating elliptical wave rings across the LCL sea
	interface ReverbWave {
		alive: boolean;
		age: number;
		duration: number;
		strength: number;
		isCrimson: boolean;
	}
	const MAX_WAVES = 14;
	const waves: ReverbWave[] = Array.from({ length: MAX_WAVES }, () => ({
		alive: false,
		age: 0,
		duration: 1.8,
		strength: 0,
		isCrimson: false
	}));

	// Swirling crimson soul-ring motes hovering above the LCL center (Frame 2)
	const RING_MOTES = Array.from({ length: 120 }, (_, i) => ({
		ang: (i / 120) * Math.PI * 2 + (prand(i * 3.7) - 0.5) * 0.14,
		radOff: (prand(i * 7.3) - 0.5) * 18,
		yOff: (prand(i * 11.9) - 0.5) * 4.5,
		size: 1.1 + prand(i * 17.1) * 1.9,
		speed: 0.35 + prand(i * 23.3) * 0.4,
		phase: prand(i * 29.7) * Math.PI * 2
	}));

	// Dense perspective field of sharp-apex EoE white-mint crosses popping up with sound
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
	const MAX_CROSSES = 200;
	const crossPool: FieldCross[] = Array.from({ length: MAX_CROSSES }, () => ({
		alive: false,
		x: 0,
		y: 0,
		depth: 0,
		band: 0,
		age: 0,
		duration: 1,
		maxH: 14,
		width: 1,
		crossRatio: 0.76,
		armRatio: 0.24,
		tilt: 0
	}));

	/** Draw one fiery tapered Wing of Light tendril with molten red aura, orange body, and golden inner vein */
	function drawWingTendril(
		ctx: CanvasRenderingContext2D,
		side: -1 | 1,
		spec: WingSpec,
		spread: number,
		bandLvl: number,
		tSec: number
	) {
		const ext = 0.22 + spread * 0.78 + bandLvl * 0.08;
		const len = spec.len * ext;
		// When collapsed (spread near 0), wings fold inward and droop slightly; when open, they arch grandly
		const foldLift = (1 - spread) * 14;
		const wave = Math.sin(tSec * 2.8 + spec.phase) * (2.5 + bandLvl * 5.5);

		const x0 = CX + side * 4;
		const y0 = WING_ROOT_Y;

		const cp1x = CX + side * len * 0.32;
		const cp1y = y0 - spec.archY * (0.45 + spread * 0.65) + foldLift * 0.4 + wave * 0.5;

		const cp2x = CX + side * len * 0.72;
		const cp2y = y0 + spec.droopY * (0.35 + spread * 0.55) - spec.archY * 0.25 + wave;

		const x3 = CX + side * len;
		const y3 = y0 + spec.droopY * (0.55 + spread * 0.52) + foldLift + wave * 1.15;

		const wScale = (0.55 + spread * 0.55 + bandLvl * 0.35) * spec.width;
		const alpha = Math.min(1, 0.42 + spread * 0.52 + bandLvl * 0.28);

		// Helper to evaluate cubic Bézier point
		const evalPt = (t: number): [number, number] => {
			const mt = 1 - t;
			const mt2 = mt * mt;
			const t2 = t * t;
			const x = mt2 * mt * x0 + 3 * mt2 * t * cp1x + 3 * mt * t2 * cp2x + t2 * t * x3;
			const y = mt2 * mt * y0 + 3 * mt2 * t * cp1y + 3 * mt * t2 * cp2y + t2 * t * y3;
			return [x, y];
		};

		// Build tapered ribbon polygon along the Bézier spine
		const steps = 14;
		const upper: Array<[number, number]> = [];
		const lower: Array<[number, number]> = [];
		for (let i = 0; i <= steps; i++) {
			const t = i / steps;
			const [px, py] = evalPt(t);
			const [nx, ny] = evalPt(Math.min(1, t + 0.02));
			const tx = nx - px;
			const ty = ny - py;
			const tl = Math.max(0.001, Math.hypot(tx, ty));
			const perpX = -ty / tl;
			const perpY = tx / tl;
			// Taper gracefully from root -> swollen mid -> razor-sharp tip
			const profile = Math.sin(Math.pow(t, 0.72) * Math.PI) * (1 - t * 0.32);
			const half = Math.max(0.15, wScale * profile);
			upper.push([px + perpX * half, py + perpY * half]);
			lower.push([px - perpX * half, py - perpY * half]);
		}

		// 1) Wide molten crimson-red outer aura
		ctx.strokeStyle = `rgba(218, 28, 8, ${(alpha * 0.42).toFixed(3)})`;
		ctx.lineWidth = wScale * 2.1;
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x3, y3);
		ctx.stroke();

		// 2) Fiery orange-red tapered wing body
		ctx.fillStyle = `rgba(255, 84, 16, ${(alpha * 0.88).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(upper[0][0], upper[0][1]);
		for (let i = 1; i <= steps; i++) ctx.lineTo(upper[i][0], upper[i][1]);
		for (let i = steps; i >= 0; i--) ctx.lineTo(lower[i][0], lower[i][1]);
		ctx.closePath();
		ctx.fill();

		// 3) Bright golden-yellow electric inner vein
		ctx.strokeStyle = `rgba(255, 224, 92, ${(alpha * 0.92).toFixed(3)})`;
		ctx.lineWidth = Math.max(0.65, wScale * 0.28);
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x3, y3);
		ctx.stroke();

		// 4) Secondary organic fork branch near outer third
		const [fx, fy] = evalPt(spec.forkAt);
		const fTipX = fx + side * len * 0.26;
		const fTipY = fy - 7 - spread * 6 + wave * 0.6;
		ctx.strokeStyle = `rgba(255, 110, 22, ${(alpha * 0.68).toFixed(3)})`;
		ctx.lineWidth = Math.max(0.8, wScale * 0.34);
		ctx.beginPath();
		ctx.moveTo(fx, fy);
		ctx.quadraticCurveTo(fx + side * len * 0.13, fy - 5, fTipX, fTipY);
		ctx.stroke();
	}

	/** Draw a crisp sharp-apex white-mint EoE cross on the LCL dome */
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
		if (h < 3.5 || alpha < 0.03) return;
		const crossY = -h * crossRatio;
		const armHalf = Math.max(2.0, h * armRatio);
		const armThick = Math.max(0.55, w * 0.56);
		const midHalfW = Math.max(0.55, w * 0.52);
		const botHalfW = Math.max(0.32, w * 0.32);

		ctx.save();
		ctx.translate(x, y);
		if (tilt !== 0) ctx.rotate(tilt);

		// Soft emerald-mint outer halo
		ctx.fillStyle = `rgba(98, 255, 154, ${(alpha * 0.32).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW * 2.1, 0.8);
		ctx.lineTo(-midHalfW * 2.2, crossY);
		ctx.lineTo(0, -(h + 2));
		ctx.lineTo(midHalfW * 2.2, crossY);
		ctx.lineTo(botHalfW * 2.1, 0.8);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-(armHalf + 1.8), crossY);
		ctx.lineTo(0, crossY - armThick * 2.0);
		ctx.lineTo(armHalf + 1.8, crossY);
		ctx.lineTo(0, crossY + armThick * 2.0);
		ctx.closePath();
		ctx.fill();

		// Solid luminous white-mint body with sharp apex & arms
		ctx.fillStyle = `rgba(238, 255, 245, ${(alpha * 0.95).toFixed(3)})`;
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
		let smoothEnergy = 0;
		let wingSpread = 0.16; // collapses inward on silence, unfurls dramatically with sound
		let prevBass = 0;
		let waveCooldown = 0;
		let waveCursor = 0;
		let crossCursor = 0;
		let tSec = 0;

		function spawnWave(strength: number, isCrimson: boolean) {
			const w = waves[waveCursor];
			waveCursor = (waveCursor + 1) % MAX_WAVES;
			w.alive = true;
			w.age = 0;
			w.duration = 1.65 + (1 - Math.min(1, strength)) * 0.7;
			w.strength = Math.min(1, strength);
			w.isCrimson = isCrimson;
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

			// Map frequency across horizontal symmetry + depth bands on the LCL dome
			const normBand = band / 31; // 0 = bass (foreground/center), 1 = treble (horizon/outer)
			const side = Math.random() < 0.5 ? -1 : 1;
			const spreadX = (0.06 + Math.pow(Math.random(), 0.85) * 0.92) * (W * 0.5);
			const x = Math.max(6, Math.min(W - 6, CX + side * spreadX));
			const hY = domeHorizonY(x);
			// Bass tends slightly closer to foreground, highs closer to horizon, with rich overlap
			const depth = Math.max(0.03, Math.min(0.98, Math.pow(Math.random(), 0.78 + normBand * 0.55)));
			const y = hY + 3 + depth * (H - hY - 2);
			const persp = 0.36 + depth * 0.92;

			const c = crossPool[idx];
			c.alive = true;
			c.x = x;
			c.y = y;
			c.depth = depth;
			c.band = band;
			c.age = 0;
			c.duration = 0.65 + (1 - normBand) * 0.6 + Math.random() * 0.5;
			c.maxH = (9 + Math.random() * 14) * persp * (0.72 + level * 0.58);
			c.width = (0.75 + Math.random() * 0.7) * persp;
			c.crossRatio = 0.66 + Math.random() * 0.18;
			c.armRatio = 0.17 + Math.random() * 0.15;
			// Slight radial lean following Earth's curvature
			c.tilt = ((x - CX) / (W * 0.5)) * 0.14;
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
					const gated = combined <= 0.055 ? 0 : (combined - 0.055) / 0.945;
					const target = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.02));
					const rate = target > bandLevels[b] ? 22 : 7.5;
					bandLevels[b] += (target - bandLevels[b]) * Math.min(1, dt * rate);
					eSum += bandLevels[b];

					bandCooldown[b] = Math.max(0, bandCooldown[b] - dt);
					const rise = bandLevels[b] - prevBands[b];
					if (bandCooldown[b] <= 0 && (rise > 0.04 || bandLevels[b] > 0.2)) {
						spawnCross(b, bandLevels[b]);
						if (bandLevels[b] > 0.55) spawnCross(b, bandLevels[b]);
						bandCooldown[b] = Math.max(0.045, 0.22 - bandLevels[b] * 0.18);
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

			// Orange Wings of Light collapse inward on quiet/silence and unfurl dramatically with sound
			const curBass = (bandLevels[0] + bandLevels[1] + bandLevels[2] + bandLevels[3]) * 0.25;
			const targetSpread =
				frameEnergy > 0.02 ? Math.min(1, Math.pow(frameEnergy * 1.55 + curBass * 0.35, 0.78)) : 0.08;
			const wingRate = targetSpread > wingSpread ? 8.5 : 3.2;
			wingSpread += (targetSpread - wingSpread) * Math.min(1, dt * wingRate);

			// Spawn reverberating concentric waves across the LCL surface on bass/energy pulses
			const bassFlux = Math.max(0, curBass - prevBass);
			prevBass = curBass;
			waveCooldown = Math.max(0, waveCooldown - dt);
			if (waveCooldown <= 0 && (bassFlux > 0.045 || (frameEnergy > 0.22 && Math.random() < dt * 2.5))) {
				spawnWave(Math.max(curBass, frameEnergy * 1.2), Math.random() < 0.6);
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

					// 1) Towering rose-white sky cross flare behind the Black Moon (Frame 2)
					const skyAlpha = 0.22 + smoothEnergy * 0.75;
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					// Vertical beam from LCL dome through Black Moon to top edge
					const vBeam = ctx.createLinearGradient(CX, 0, CX, 132);
					vBeam.addColorStop(0, `rgba(255, 224, 232, ${(skyAlpha * 0.85).toFixed(3)})`);
					vBeam.addColorStop(0.25, `rgba(255, 185, 200, ${(skyAlpha * 0.55).toFixed(3)})`);
					vBeam.addColorStop(1, 'rgba(255, 110, 120, 0)');
					ctx.fillStyle = vBeam;
					ctx.fillRect(CX - (2.2 + smoothEnergy * 2.5), 0, (2.2 + smoothEnergy * 2.5) * 2, 132);

					// Sweeping horizontal upper sky flare crossing at y = 13
					const hBeam = ctx.createLinearGradient(0, 13, W, 13);
					hBeam.addColorStop(0, 'rgba(255, 190, 200, 0)');
					hBeam.addColorStop(0.35, `rgba(255, 196, 208, ${(skyAlpha * 0.32).toFixed(3)})`);
					hBeam.addColorStop(0.5, `rgba(255, 240, 246, ${(skyAlpha * 0.92).toFixed(3)})`);
					hBeam.addColorStop(0.65, `rgba(255, 196, 208, ${(skyAlpha * 0.32).toFixed(3)})`);
					hBeam.addColorStop(1, 'rgba(255, 190, 200, 0)');
					ctx.fillStyle = hBeam;
					ctx.fillRect(0, 13 - (1.2 + smoothEnergy * 1.6), W, (1.2 + smoothEnergy * 1.6) * 2);

					// Soft fiery amber glow behind the wings
					const wingGlow = ctx.createRadialGradient(CX, WING_ROOT_Y, 4, CX, WING_ROOT_Y + 8, 120 + wingSpread * 110);
					wingGlow.addColorStop(0, `rgba(255, 92, 18, ${(0.22 + wingSpread * 0.25).toFixed(3)})`);
					wingGlow.addColorStop(0.5, `rgba(170, 26, 8, ${(0.1 + wingSpread * 0.14).toFixed(3)})`);
					wingGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
					ctx.fillStyle = wingGlow;
					ctx.fillRect(0, 0, W, 165);
					ctx.restore();

					// 2) Dark Obsidian Black Moon (Egg of Lilith) with crisp silver-white eclipse rim
					ctx.save();
					ctx.fillStyle = '#09080b';
					ctx.beginPath();
					ctx.arc(CX, MOON_Y, MOON_R, 0, Math.PI * 2);
					ctx.fill();
					ctx.strokeStyle = `rgba(230, 222, 234, ${(0.45 + smoothEnergy * 0.35).toFixed(3)})`;
					ctx.lineWidth = 1.1;
					ctx.stroke();
					ctx.restore();

					// 3) Curved Crimson-Rose LCL Planetary Horizon Dome
					ctx.save();
					ctx.beginPath();
					ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
					ctx.clip();

					const domeGrad = ctx.createLinearGradient(0, 108, 0, H);
					domeGrad.addColorStop(0, '#c85b6a');
					domeGrad.addColorStop(0.14, '#a63448');
					domeGrad.addColorStop(0.45, '#7e1e30');
					domeGrad.addColorStop(0.82, '#5a1120');
					domeGrad.addColorStop(1, '#3c0914');
					ctx.fillStyle = domeGrad;
					ctx.fillRect(0, 100, W, H - 100);

					// Pale misty atmospheric rim along the curved horizon
					const rimGrad = ctx.createRadialGradient(CX, DOME_CY, DOME_R - 18, CX, DOME_CY, DOME_R);
					rimGrad.addColorStop(0, 'rgba(210, 235, 228, 0)');
					rimGrad.addColorStop(0.75, 'rgba(215, 238, 230, 0.25)');
					rimGrad.addColorStop(1, 'rgba(235, 250, 244, 0.62)');
					ctx.fillStyle = rimGrad;
					ctx.beginPath();
					ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
					ctx.fill();

					// 4) Reverberating elliptical Anti-A.T. Field waves across the curved LCL dome
					const waveOriginY = 132;
					for (let i = 0; i < MAX_WAVES; i++) {
						const wv = waves[i];
						if (!wv.alive) continue;
						const u = wv.age / wv.duration;
						const ease = 1 - Math.pow(1 - u, 1.8);
						const rx = 24 + ease * 255;
						const ry = rx * 0.26;
						const alpha = (1 - u) * (0.28 + wv.strength * 0.48);

						ctx.strokeStyle = wv.isCrimson
							? `rgba(255, 58, 72, ${alpha.toFixed(3)})`
							: `rgba(115, 240, 210, ${(alpha * 0.78).toFixed(3)})`;
						ctx.lineWidth = 1.6 + (1 - u) * 3.8 * wv.strength;
						ctx.beginPath();
						ctx.ellipse(CX, waveOriginY + ease * 24, rx, ry, 0, 0, Math.PI * 2);
						ctx.stroke();
					}

					// Swirling crimson red soul-ring hovering over the center (Frame 2)
					const ringRx = 62 + smoothEnergy * 24;
					const ringRy = 14 + smoothEnergy * 5;
					const ringY = 128;
					const ringAlpha = 0.35 + smoothEnergy * 0.65;
					ctx.strokeStyle = `rgba(220, 20, 32, ${(ringAlpha * 0.45).toFixed(3)})`;
					ctx.lineWidth = 6 + smoothEnergy * 4;
					ctx.beginPath();
					ctx.ellipse(CX, ringY, ringRx, ringRy, 0, 0, Math.PI * 2);
					ctx.stroke();

					for (let m = 0; m < RING_MOTES.length; m++) {
						const mo = RING_MOTES[m];
						const ang = mo.ang + tSec * mo.speed * (0.5 + smoothEnergy * 1.4);
						const mx = CX + Math.cos(ang) * (ringRx + mo.radOff * (0.65 + smoothEnergy * 0.5));
						const my = ringY + Math.sin(ang) * (ringRy + mo.yOff);
						const tw = 0.55 + 0.45 * Math.sin(tSec * 5 + mo.phase);
						ctx.fillStyle = `rgba(255, 36, 48, ${(ringAlpha * tw * 0.85).toFixed(3)})`;
						ctx.beginPath();
						ctx.arc(mx, my, mo.size, 0, Math.PI * 2);
						ctx.fill();
					}

					ctx.restore();

					// 5) Popping sharp white-mint EoE crosses across the curved LCL sea (painter's order: far -> near)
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
							const env = u < 0.14 ? u / 0.14 : u < 0.6 ? 1 : Math.max(0, 1 - (u - 0.6) / 0.4);
							const liveBoost = 0.82 + bandLevels[c.band] * 0.42;
							drawFieldCross(
								ctx,
								c.x,
								c.y,
								c.maxH * (0.3 + env * 0.7) * liveBoost,
								c.width,
								Math.min(1, env * (0.85 + bandLevels[c.band] * 0.25)),
								c.crossRatio,
								c.armRatio,
								c.tilt
							);
						}
						ctx.restore();
					}

					// 6) 12 Fiery Orange-Red Wings of Light collapsing in & out depending on sound
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					for (let w = 0; w < WING_PAIRS.length; w++) {
						const spec = WING_PAIRS[w];
						const lvl = bandLevels[spec.band];
						drawWingTendril(ctx, -1, spec, wingSpread, lvl, tSec);
						drawWingTendril(ctx, 1, spec, wingSpread, lvl, tSec);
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
