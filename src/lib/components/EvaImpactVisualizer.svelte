<svelte:options customElement={{ tag: 'eva-impact-visualizer', shadow: 'none' }} />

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

	// Orbital Earth sphere geometry (gentle curved limb across the frame matching EoE)
	const EARTH_CX = W * 0.62;
	const EARTH_CY = H * 3.18;
	const EARTH_R = H * 2.83;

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

	/** Deterministic pseudo-random helper for painterly clouds & LCL lobes */
	function prand(seed: number): number {
		const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
		return v - Math.floor(v);
	}

	/** Y coordinate of the curved Earth horizon at a given X */
	function horizonYAt(x: number): number {
		const dx = x - EARTH_CX;
		const inside = EARTH_R * EARTH_R - dx * dx;
		return inside > 0 ? EARTH_CY - Math.sqrt(inside) : H;
	}

	/** Pre-render the detailed orbital Earth, ocean, continents, clouds, and atmospheric limb once */
	function renderEarthBackdrop(ctx: CanvasRenderingContext2D, dpr: number) {
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.fillStyle = '#000000';
		ctx.fillRect(0, 0, W, H);

		// Outer atmospheric cyan-blue limb halo into deep space
		ctx.save();
		const atmGrad = ctx.createRadialGradient(
			EARTH_CX,
			EARTH_CY,
			EARTH_R - 6,
			EARTH_CX,
			EARTH_CY,
			EARTH_R + 18
		);
		atmGrad.addColorStop(0, 'rgba(130, 215, 255, 0.72)');
		atmGrad.addColorStop(0.28, 'rgba(72, 155, 245, 0.34)');
		atmGrad.addColorStop(0.65, 'rgba(26, 58, 160, 0.1)');
		atmGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
		ctx.fillStyle = atmGrad;
		ctx.beginPath();
		ctx.arc(EARTH_CX, EARTH_CY, EARTH_R + 18, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();

		// Clip all surface features to the planetary disk
		ctx.save();
		ctx.beginPath();
		ctx.arc(EARTH_CX, EARTH_CY, EARTH_R, 0, Math.PI * 2);
		ctx.clip();

		// Deep orbital ocean base gradient (bright cyan limb -> deep cobalt-navy foreground)
		const oceanGrad = ctx.createLinearGradient(0, 76, W * 0.75, H);
		oceanGrad.addColorStop(0, '#9bd4e8');
		oceanGrad.addColorStop(0.14, '#5ba0c8');
		oceanGrad.addColorStop(0.38, '#234a94');
		oceanGrad.addColorStop(0.72, '#102266');
		oceanGrad.addColorStop(1, '#081242');
		ctx.fillStyle = oceanGrad;
		ctx.fillRect(0, 60, W, H - 60);

		// Subtle dark olive-green continental landmass under the central cloud band
		ctx.save();
		const landGrad = ctx.createRadialGradient(W * 0.44, H * 0.88, 12, W * 0.44, H * 0.84, 140);
		landGrad.addColorStop(0, 'rgba(34, 58, 22, 0.92)');
		landGrad.addColorStop(0.55, 'rgba(24, 42, 18, 0.65)');
		landGrad.addColorStop(1, 'rgba(14, 28, 42, 0)');
		ctx.fillStyle = landGrad;
		ctx.beginPath();
		ctx.ellipse(W * 0.43, H * 0.86, 135, 62, -0.22, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();

		// Sweeping orbital cloud decks (bright left/upper limb + wispy bands across center)
		for (let i = 0; i < 65; i++) {
			const t = i / 65;
			const cx = -20 + prand(i * 3.1) * (W * 0.96);
			const hY = horizonYAt(cx);
			const depth = Math.pow(prand(i * 7.3), 1.35) * (H - hY + 18);
			const cy = hY + depth;
			// Denser bright cloud blanket on the left & upper limb, sparser wisps over lower-right ocean
			const leftWeight = Math.max(0.18, 1.15 - cx / (W * 0.85));
			const alpha = (0.08 + prand(i * 11.7) * 0.24) * leftWeight;
			const rx = 26 + prand(i * 5.9) * 78;
			const ry = 6 + prand(i * 13.3) * 20;
			const ang = -0.22 + (prand(i * 17.1) - 0.5) * 0.28;

			const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
			g.addColorStop(0, `rgba(222, 246, 250, ${alpha.toFixed(3)})`);
			g.addColorStop(0.55, `rgba(176, 224, 236, ${(alpha * 0.55).toFixed(3)})`);
			g.addColorStop(1, 'rgba(140, 200, 225, 0)');
			ctx.save();
			ctx.translate(cx, cy);
			ctx.rotate(ang);
			ctx.scale(1, ry / rx);
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(0, 0, rx, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}

		// Crisp cumulus cloud speckles along the continental/ocean boundary
		for (let i = 0; i < 120; i++) {
			const cx = prand(i * 19.3 + 2) * W;
			const hY = horizonYAt(cx);
			const cy = hY + 12 + prand(i * 23.7 + 5) * (H - hY - 6);
			const r = 1.6 + prand(i * 29.1) * 5.5;
			const alpha = 0.08 + prand(i * 31.7) * 0.22;
			ctx.fillStyle = `rgba(215, 240, 248, ${alpha.toFixed(3)})`;
			ctx.beginPath();
			ctx.ellipse(cx, cy, r * 1.9, r * 0.72, -0.15, 0, Math.PI * 2);
			ctx.fill();
		}

		// Bright cyan-white atmospheric horizon rim glaze
		const rimGrad = ctx.createRadialGradient(
			EARTH_CX,
			EARTH_CY,
			EARTH_R - 22,
			EARTH_CX,
			EARTH_CY,
			EARTH_R
		);
		rimGrad.addColorStop(0, 'rgba(150, 225, 255, 0)');
		rimGrad.addColorStop(0.65, 'rgba(170, 234, 255, 0.34)');
		rimGrad.addColorStop(1, 'rgba(220, 248, 255, 0.85)');
		ctx.fillStyle = rimGrad;
		ctx.beginPath();
		ctx.arc(EARTH_CX, EARTH_CY, EARTH_R, 0, Math.PI * 2);
		ctx.fill();

		ctx.restore();
	}

	// Precomputed overlapping LCL goo lobes that expand organically from upper-right across Earth
	interface LclLobe {
		cx: number;
		cy: number;
		rx: number;
		ry: number;
		delay: number;
		hot: number;
	}

	const LCL_LOBES: LclLobe[] = [
		{ cx: 438, cy: 96, rx: 95, ry: 22, delay: 0.0, hot: 0.35 },
		{ cx: 365, cy: 98, rx: 88, ry: 20, delay: 0.08, hot: 0.45 },
		{ cx: 412, cy: 118, rx: 105, ry: 34, delay: 0.16, hot: 0.3 },
		{ cx: 295, cy: 102, rx: 86, ry: 24, delay: 0.24, hot: 0.55 },
		{ cx: 342, cy: 136, rx: 112, ry: 44, delay: 0.32, hot: 0.5 },
		{ cx: 222, cy: 114, rx: 92, ry: 32, delay: 0.42, hot: 0.65 },
		{ cx: 278, cy: 158, rx: 120, ry: 54, delay: 0.5, hot: 0.6 },
		{ cx: 425, cy: 178, rx: 125, ry: 68, delay: 0.56, hot: 0.25 },
		{ cx: 146, cy: 128, rx: 96, ry: 36, delay: 0.64, hot: 0.72 },
		{ cx: 205, cy: 184, rx: 124, ry: 62, delay: 0.72, hot: 0.55 },
		{ cx: 68, cy: 136, rx: 95, ry: 38, delay: 0.8, hot: 0.68 },
		{ cx: 318, cy: 214, rx: 145, ry: 72, delay: 0.84, hot: 0.3 }
	];

	// Pool of EoE Third Impact luminous green crosses & red soul-spark curtains
	interface CrossSlot {
		x: number;
		yFrac: number; // 0 = right on horizon, 1 = foreground
		appearAt: number; // impact threshold 0..0.92
		baseHeight: number;
		width: number;
		band: number; // FFT band index 0..31
		phase: number;
		hasSoulCurtain: boolean;
		curtainWidth: number;
		curtainSeed: number;
	}

	const CROSS_SLOTS: CrossSlot[] = Array.from({ length: 58 }, (_, i) => {
		// Early crosses spawn on the far right horizon (matching Frame 2), later ones flood left & foreground (Frames 3-4)
		const t = i / 58;
		const appearAt = Math.pow(t, 1.15) * 0.88;
		const rightBias = 1 - appearAt * 0.94;
		const x = Math.max(
			10,
			Math.min(W - 8, W * (0.1 + rightBias * 0.88) + (prand(i * 7.1) - 0.5) * (95 + appearAt * 140))
		);
		const yFrac = Math.pow(prand(i * 11.3), 1.55) * (0.14 + appearAt * 0.86);
		const depthScale = 0.65 + yFrac * 0.85;
		return {
			x,
			yFrac,
			appearAt,
			baseHeight: (34 + prand(i * 13.7) * 76) * depthScale,
			width: (1.8 + prand(i * 17.9) * 2.8) * depthScale,
			band: i % 32,
			phase: prand(i * 23.3) * Math.PI * 2,
			hasSoulCurtain: prand(i * 29.7) > 0.42,
			curtainWidth: (5 + prand(i * 31.1) * 11) * depthScale,
			curtainSeed: i * 19.7
		};
	}).sort((a, b) => a.yFrac - b.yFrac); // Painter's algorithm: far horizon crosses behind foreground crosses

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
			analyser.smoothingTimeConstant = 0.78;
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

	/** Draw an iconic End of Evangelion luminous emerald-green vertical cross with upper crossbar flare */
	function drawEvaCross(
		ctx: CanvasRenderingContext2D,
		x: number,
		baseY: number,
		h: number,
		w: number,
		alpha: number
	) {
		if (h < 5 || alpha < 0.02) return;
		const topY = baseY - h;
		const crossY = topY + h * 0.17;
		const armSpan = Math.min(36, h * 0.24 + w * 2.5);

		// 1) Soft emerald outer vertical beam glow
		const vGrad = ctx.createLinearGradient(x, topY, x, baseY);
		vGrad.addColorStop(0, `rgba(92, 255, 130, 0)`);
		vGrad.addColorStop(0.18, `rgba(74, 255, 118, ${(alpha * 0.55).toFixed(3)})`);
		vGrad.addColorStop(0.75, `rgba(60, 245, 108, ${(alpha * 0.65).toFixed(3)})`);
		vGrad.addColorStop(1, `rgba(88, 255, 132, 0)`);
		ctx.fillStyle = vGrad;
		ctx.beginPath();
		ctx.moveTo(x, topY - 4);
		ctx.lineTo(x + w * 1.9, crossY);
		ctx.lineTo(x + w * 1.5, baseY - h * 0.15);
		ctx.lineTo(x, baseY + 2);
		ctx.lineTo(x - w * 1.5, baseY - h * 0.15);
		ctx.lineTo(x - w * 1.9, crossY);
		ctx.closePath();
		ctx.fill();

		// 2) Horizontal crossbar emerald + white-hot flare
		const hGrad = ctx.createLinearGradient(x - armSpan, crossY, x + armSpan, crossY);
		hGrad.addColorStop(0, 'rgba(84, 255, 128, 0)');
		hGrad.addColorStop(0.32, `rgba(98, 255, 140, ${(alpha * 0.62).toFixed(3)})`);
		hGrad.addColorStop(0.5, `rgba(235, 255, 240, ${(alpha * 0.96).toFixed(3)})`);
		hGrad.addColorStop(0.68, `rgba(98, 255, 140, ${(alpha * 0.62).toFixed(3)})`);
		hGrad.addColorStop(1, 'rgba(84, 255, 128, 0)');
		ctx.fillStyle = hGrad;
		ctx.beginPath();
		ctx.moveTo(x - armSpan, crossY);
		ctx.lineTo(x, crossY - Math.max(1.2, w * 0.72));
		ctx.lineTo(x + armSpan, crossY);
		ctx.lineTo(x, crossY + Math.max(1.2, w * 0.72));
		ctx.closePath();
		ctx.fill();

		// 3) Razor-sharp white-hot inner vertical needle
		const coreGrad = ctx.createLinearGradient(x, topY, x, baseY);
		coreGrad.addColorStop(0, 'rgba(230, 255, 236, 0)');
		coreGrad.addColorStop(0.16, `rgba(236, 255, 242, ${(alpha * 0.95).toFixed(3)})`);
		coreGrad.addColorStop(0.82, `rgba(210, 255, 222, ${(alpha * 0.85).toFixed(3)})`);
		coreGrad.addColorStop(1, 'rgba(180, 255, 200, 0)');
		ctx.fillStyle = coreGrad;
		ctx.beginPath();
		ctx.moveTo(x, topY);
		ctx.lineTo(x + w * 0.52, crossY);
		ctx.lineTo(x + w * 0.42, baseY - h * 0.14);
		ctx.lineTo(x, baseY);
		ctx.lineTo(x - w * 0.42, baseY - h * 0.14);
		ctx.lineTo(x - w * 0.52, crossY);
		ctx.closePath();
		ctx.fill();
	}

	onMount(() => {
		let prev = performance.now();
		const earthCanvas = document.createElement('canvas');
		const earthCtx = earthCanvas.getContext('2d');
		let cachedW = 0;
		let cachedH = 0;

		const bandLevels = new Float32Array(32);
		const crossGrowth = new Float32Array(CROSS_SLOTS.length);
		let impact = 0; // 0 = serene Earth, 0.25 = Frame 2, 0.55 = Frame 3, 1.0 = Frame 4 full Third Impact
		let smoothEnergy = 0;
		let tSec = 0;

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

				let energySum = 0;
				for (let b = 0; b < 32; b++) {
					const b0 = Math.max(1, Math.floor(Math.pow(b / 32, 1.7) * 260));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((b + 1) / 32, 1.7) * 260));
					let sum = 0;
					let pk = 0;
					for (let i = b0; i < b1 && i < n; i++) {
						const v = freqBuf[i] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const combined = avg * 0.55 + (pk / 255) * 0.45;
					const gated = combined <= 0.055 ? 0 : (combined - 0.055) / 0.945;
					const target = gated === 0 ? 0 : Math.min(1.15, Math.pow(gated, 1.05));
					const rate = target > bandLevels[b] ? 20 : 6.5;
					bandLevels[b] += (target - bandLevels[b]) * Math.min(1, dt * rate);
					energySum += bandLevels[b];
				}
				frameEnergy = energySum / 32;
			} else {
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 6);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
			}

			smoothEnergy += (frameEnergy - smoothEnergy) * Math.min(1, dt * 6);

			// Impact progression: rises smoothly with sound energy toward full Third Impact, recedes to serene Earth on silence
			if (frameEnergy > 0.025) {
				const targetImpact = Math.min(1, Math.pow(frameEnergy * 1.45, 0.82));
				const climbRate = targetImpact > impact ? 0.34 + frameEnergy * 0.55 : 0.14;
				impact += (targetImpact - impact) * Math.min(1, dt * climbRate);
				// Also slowly advance impact while sustained audio plays so songs naturally build across Frames 2 -> 3 -> 4
				impact = Math.min(1, impact + dt * frameEnergy * 0.085);
			} else {
				impact = Math.max(0, impact - dt * 0.24);
			}

			// Animate individual cross pop-in growth
			for (let i = 0; i < CROSS_SLOTS.length; i++) {
				const slot = CROSS_SLOTS[i];
				const active = impact > slot.appearAt;
				const targetG = active
					? Math.min(1, (impact - slot.appearAt) / 0.18) * (0.55 + bandLevels[slot.band] * 0.72)
					: 0;
				const gRate = targetG > crossGrowth[i] ? 14 : 5.5;
				crossGrowth[i] += (targetG - crossGrowth[i]) * Math.min(1, dt * gRate);
			}

			if (canvasEl) {
				const dpr = Math.min(2, window.devicePixelRatio || 1);
				const targetW = Math.round(W * dpr);
				const targetH = Math.round(H * dpr);
				if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
					canvasEl.width = targetW;
					canvasEl.height = targetH;
				}
				if (earthCtx && (cachedW !== targetW || cachedH !== targetH)) {
					earthCanvas.width = targetW;
					earthCanvas.height = targetH;
					renderEarthBackdrop(earthCtx, dpr);
					cachedW = targetW;
					cachedH = targetH;
				}

				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
					// 1) Serene orbital Earth backdrop (Frame 1)
					ctx.drawImage(earthCanvas, 0, 0, W, H);

					if (impact > 0.008) {
						// 2) Crimson-red atmospheric haze bleeding into upper-right space during Third Impact
						const skyHaze = ctx.createRadialGradient(
							W * 0.85,
							H * 0.28,
							12,
							W * 0.75,
							H * 0.34,
							W * 0.65
						);
						skyHaze.addColorStop(0, `rgba(175, 18, 24, ${(impact * 0.42).toFixed(3)})`);
						skyHaze.addColorStop(0.55, `rgba(110, 12, 18, ${(impact * 0.22).toFixed(3)})`);
						skyHaze.addColorStop(1, 'rgba(0, 0, 0, 0)');
						ctx.fillStyle = skyHaze;
						ctx.fillRect(0, 0, W, H);

						// 3) Spreading crimson-orange LCL goo sea clipped to Earth's curved horizon
						ctx.save();
						ctx.beginPath();
						ctx.arc(EARTH_CX, EARTH_CY, EARTH_R + 1.5, 0, Math.PI * 2);
						ctx.clip();

						for (let l = 0; l < LCL_LOBES.length; l++) {
							const lobe = LCL_LOBES[l];
							const p = Math.max(0, Math.min(1, (impact - lobe.delay) / 0.36));
							if (p <= 0) continue;
							const ease = 1 - Math.pow(1 - p, 2.2);
							const rx = lobe.rx * (0.25 + ease * 0.88) + smoothEnergy * 8;
							const ry = lobe.ry * (0.25 + ease * 0.88) + smoothEnergy * 3;

							const lclGrad = ctx.createRadialGradient(
								lobe.cx - rx * 0.12,
								lobe.cy - ry * 0.1,
								rx * 0.05,
								lobe.cx,
								lobe.cy,
								rx
							);
							if (lobe.hot > 0.55) {
								// Fiery orange-gold LCL interior highlights (Frame 4)
								lclGrad.addColorStop(0, `rgba(248, 138, 28, ${(0.88 * ease).toFixed(3)})`);
								lclGrad.addColorStop(0.42, `rgba(218, 56, 16, ${(0.92 * ease).toFixed(3)})`);
								lclGrad.addColorStop(0.85, `rgba(154, 22, 10, ${(0.95 * ease).toFixed(3)})`);
								lclGrad.addColorStop(1, `rgba(110, 12, 8, ${(0.9 * ease).toFixed(3)})`);
							} else {
								// Deep blood-crimson LCL ocean (Frames 2-4)
								lclGrad.addColorStop(0, `rgba(214, 52, 16, ${(0.9 * ease).toFixed(3)})`);
								lclGrad.addColorStop(0.55, `rgba(164, 24, 12, ${(0.94 * ease).toFixed(3)})`);
								lclGrad.addColorStop(1, `rgba(104, 10, 8, ${(0.92 * ease).toFixed(3)})`);
							}

							ctx.fillStyle = lclGrad;
							ctx.beginPath();
							ctx.ellipse(lobe.cx, lobe.cy, rx, ry, -0.05, 0, Math.PI * 2);
							ctx.fill();
						}
						ctx.restore();

						// 4) Rising red-pink soul-spark curtains + luminous emerald-green EoE crosses
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';

						for (let i = 0; i < CROSS_SLOTS.length; i++) {
							const slot = CROSS_SLOTS[i];
							const g = crossGrowth[i];
							if (g < 0.03) continue;

							const hY = horizonYAt(slot.x);
							const baseY = hY + slot.yFrac * (H - hY - 6);
							const lvl = bandLevels[slot.band];
							const h = slot.baseHeight * (0.45 + g * 0.72 + lvl * 0.38);

							// Shimmering crimson/pink rising soul-spark column (Frames 2-4)
							if (slot.hasSoulCurtain) {
								const cw = slot.curtainWidth;
								const ch = h * 0.82;
								const sGrad = ctx.createLinearGradient(slot.x, baseY - ch, slot.x, baseY);
								sGrad.addColorStop(0, 'rgba(255, 64, 112, 0)');
								sGrad.addColorStop(0.45, `rgba(255, 76, 122, ${(g * 0.34).toFixed(3)})`);
								sGrad.addColorStop(0.88, `rgba(255, 130, 158, ${(g * 0.42).toFixed(3)})`);
								sGrad.addColorStop(1, 'rgba(255, 50, 80, 0)');
								ctx.fillStyle = sGrad;
								ctx.fillRect(slot.x - cw * 0.5, baseY - ch, cw, ch);

								// Rising tiny glowing soul-spark motes inside the curtain
								for (let m = 0; m < 5; m++) {
									const u = (tSec * (0.42 + (m % 3) * 0.16) + prand(slot.curtainSeed + m * 3.7)) % 1;
									const mx =
										slot.x +
										(prand(slot.curtainSeed + m * 11.3) - 0.5) * cw * 1.15 +
										Math.sin(tSec * 3 + m + slot.phase) * 1.2;
									const my = baseY - u * ch;
									const mAlpha = g * (1 - u) * (0.48 + lvl * 0.45);
									ctx.fillStyle = `rgba(255, 175, 198, ${mAlpha.toFixed(3)})`;
									ctx.fillRect(mx, my, 1.3, 2.2);
								}
							}

							// Luminous emerald-green Third Impact cross
							const pulse = 0.84 + 0.16 * Math.sin(tSec * 5.2 + slot.phase);
							drawEvaCross(
								ctx,
								slot.x,
								baseY,
								h,
								slot.width,
								Math.min(1, g * pulse * (0.8 + lvl * 0.35))
							);
						}

						ctx.restore();
					}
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

<div class="im-wrap" class:is-live={isLive}>
	<div class="im-stage">
		<canvas
			bind:this={canvasEl}
			class="im-canvas"
			aria-label="Third Impact Orbital Earth Audio Visualizer"
		></canvas>
	</div>

	{#if showControls}
		<div class="im-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn static-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="im-track">{isLive ? `PLAYING: ${activeTrack}` : `READY: ${activeTrack}`}</span>
		</div>
	{/if}
</div>

<style>
	.im-wrap {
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

	.im-wrap.is-live {
		border-color: #46f76a;
		outline-color: rgba(70, 247, 106, 0.5);
		box-shadow: inset 0 0 18px rgba(70, 247, 106, 0.14);
	}

	.im-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
	}

	.im-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.im-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.im-track {
		font-family: var(--eva-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
