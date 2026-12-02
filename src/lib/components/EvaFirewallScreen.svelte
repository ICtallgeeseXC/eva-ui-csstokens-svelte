<svelte:options customElement={{ tag: 'eva-firewall-screen', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		audioSrc?: string;
		screenCode?: string;
		spinSpeed?: number;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		audioSrc = '/audio/nerv-pulse.mp3',
		screenCode = '666',
		spinSpeed = 1,
		showControls = true,
		externalAnalyser = null,
		externalPlaying = false,
		externalTrackLabel = ''
	}: Props = $props();

	const W = 460;
	const H = 236;
	const CX = W * 0.5;
	const CY = H * 0.5;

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

	const INNER_RINGS = 8;
	const OUTER_RINGS = 8;
	const WING_SECTIONS = ['CELEBRUM', 'CELEBELLUM', 'CALLOSUM', 'OBLONGATE'];
	const WINGS = [
		{ name: 'MELCHIOR-1', angleDeg: -120 },
		{ name: 'BALTHASAR-2', angleDeg: 0 },
		{ name: 'CASPER-3', angleDeg: 120 }
	];

	// Shared equilateral inverted triangle geometry so all 3 wings lock 100% flush with zero gaps
	const TRI_S = 40;
	const TRI_R = TRI_S / Math.sqrt(3);
	const V_TR_X = TRI_S * 0.5;
	const V_TR_Y = -TRI_R * 0.5;
	const V_B_X = 0;
	const V_B_Y = TRI_R;

	function formatSec(val: number): string {
		const n = Math.max(0, Math.floor(val));
		const s = String(n).padStart(6, '0');
		return `${s.slice(0, 3)},${s.slice(3)}`;
	}

	/** Smooth Green -> Yellow -> Red phosphor gradient (t in 0..1) */
	function gyrColor(t: number, alpha: number): string {
		const c = Math.max(0, Math.min(1, t));
		let r: number;
		let g: number;
		let b: number;
		if (c < 0.5) {
			const u = c * 2; // Green (#4ef57c) -> Yellow (#ffe652)
			r = Math.round(78 + (255 - 78) * u);
			g = Math.round(245 + (230 - 245) * u);
			b = Math.round(124 + (82 - 124) * u);
		} else {
			const u = (c - 0.5) * 2; // Yellow (#ffe652) -> Red (#f2362a)
			r = Math.round(255 + (242 - 255) * u);
			g = Math.round(230 + (54 - 230) * u);
			b = Math.round(82 + (42 - 82) * u);
		}
		return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
	}

	// Precomputed 64-step opaque RGB lookup table for zero-allocation hot-loop cipher rendering
	const GYR_LUT_SIZE = 64;
	const GYR_LUT: string[] = Array.from({ length: GYR_LUT_SIZE }, (_, i) => {
		const c = i / (GYR_LUT_SIZE - 1);
		let r: number;
		let g: number;
		let b: number;
		if (c < 0.5) {
			const u = c * 2;
			r = Math.round(78 + (255 - 78) * u);
			g = Math.round(245 + (230 - 245) * u);
			b = Math.round(124 + (82 - 124) * u);
		} else {
			const u = (c - 0.5) * 2;
			r = Math.round(255 + (242 - 255) * u);
			g = Math.round(230 + (54 - 230) * u);
			b = Math.round(82 + (42 - 82) * u);
		}
		return `rgb(${r},${g},${b})`;
	});

	/** Draw an EoE-style amber telemetry box flanked by glowing vertical capsule pills */
	function drawCornerBox(
		ctx: CanvasRenderingContext2D,
		x: number,
		y: number,
		w: number,
		h: number,
		topText: string,
		bottomText: string,
		isBigNum: boolean,
		accentHot: boolean
	) {
		// Flanking vertical orange capsule pills
		ctx.fillStyle = accentHot ? '#ff5522' : '#ff8c1a';
		ctx.beginPath();
		ctx.roundRect(x - 6, y, 3.4, h, 1.7);
		ctx.roundRect(x + w + 2.6, y, 3.4, h, 1.7);
		ctx.fill();

		// Box background & border
		ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
		ctx.strokeStyle = accentHot ? '#ff4422' : '#ff8c1a';
		ctx.lineWidth = 1.3;
		ctx.beginPath();
		ctx.roundRect(x, y, w, h, 2.5);
		ctx.fill();
		ctx.stroke();

		// Divider line
		const splitY = y + h * 0.44;
		ctx.strokeStyle = 'rgba(255, 140, 26, 0.72)';
		ctx.lineWidth = 0.85;
		ctx.beginPath();
		ctx.moveTo(x + 2, splitY);
		ctx.lineTo(x + w - 2, splitY);
		ctx.stroke();

		// Top label
		ctx.fillStyle = '#ff9c28';
		ctx.font = '700 6.5px "Archivo Narrow", "Barlow Condensed", sans-serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(topText, x + w * 0.5, y + h * 0.23, w - 6);

		// Bottom readout
		ctx.save();
		if (isBigNum) {
			ctx.shadowColor = accentHot ? 'rgba(255, 242, 117, 0.85)' : 'rgba(255, 148, 26, 0.85)';
			ctx.shadowBlur = 7;
			ctx.globalAlpha = 0.86;
		}
		ctx.fillStyle = accentHot ? '#fff275' : '#ff941a';
		ctx.font = isBigNum
			? '700 12px "IBM Plex Mono", monospace'
			: '700 7.2px "Archivo Narrow", "Barlow Condensed", sans-serif';
		ctx.fillText(bottomText, x + w * 0.5, y + h * 0.73, w - 6);
		ctx.restore();
	}

	/** Draw one of the 3 120°-symmetric MAGI-01 parallelogram wings flush against the central equilateral triangle */
	function drawMagiWing(
		ctx: CanvasRenderingContext2D,
		angleDeg: number,
		name: string,
		level: number
	) {
		ctx.save();
		ctx.translate(CX, CY);
		ctx.rotate((angleDeg * Math.PI) / 180);

		const wingLen = 78;
		const nameW = 13.5;
		const totalH = V_B_Y - V_TR_Y; // 1.5 * TRI_R

		// Helper: point along the shared triangle edge (f = 0 at V_TR, f = 1 at V_B) plus horizontal offset dx
		const edgePt = (f: number, dx: number): [number, number] => [
			V_TR_X + (V_B_X - V_TR_X) * f + dx,
			V_TR_Y + totalH * f
		];

		// Solid dark backdrop for the whole wing parallelogram
		const [p0x, p0y] = edgePt(0, 0);
		const [p1x, p1y] = edgePt(0, wingLen);
		const [p2x, p2y] = edgePt(1, wingLen);
		const [p3x, p3y] = edgePt(1, 0);

		ctx.beginPath();
		ctx.moveTo(p0x, p0y);
		ctx.lineTo(p1x, p1y);
		ctx.lineTo(p2x, p2y);
		ctx.lineTo(p3x, p3y);
		ctx.closePath();
		ctx.fillStyle = 'rgba(6, 1, 0, 0.96)';
		ctx.fill();

		// 4 parallel neural strips (CELEBRUM -> OBLONGATE) acting as 4-stage VU meter
		for (let s = 0; s < 4; s++) {
			const f0 = s / 4;
			const f1 = (s + 1) / 4;
			const [a0x, a0y] = edgePt(f0, nameW);
			const [a1x, a1y] = edgePt(f0, wingLen);
			const [a2x, a2y] = edgePt(f1, wingLen);
			const [a3x, a3y] = edgePt(f1, nameW);

			// Light from bottom (OBLONGATE, s=3) up to top (CELEBRUM, s=0)
			const stageIdx = 3 - s;
			const thresh = (stageIdx + 0.3) / 4;
			const lit = level > thresh;
			const intensity = Math.max(0, Math.min(1, (level - stageIdx * 0.22) * 2.2));

			ctx.beginPath();
			ctx.moveTo(a0x, a0y);
			ctx.lineTo(a1x, a1y);
			ctx.lineTo(a2x, a2y);
			ctx.lineTo(a3x, a3y);
			ctx.closePath();

			if (lit) {
				ctx.fillStyle =
					intensity > 0.85
						? `rgba(255, 224, 92, ${(0.48 + intensity * 0.44).toFixed(2)})`
						: `rgba(255, 118, 24, ${(0.28 + intensity * 0.48).toFixed(2)})`;
				ctx.fill();
			} else {
				ctx.fillStyle = 'rgba(220, 68, 16, 0.2)';
				ctx.fill();
			}

			ctx.strokeStyle = lit ? '#ffaa2a' : 'rgba(255, 110, 24, 0.78)';
			ctx.lineWidth = 0.85;
			ctx.stroke();

			ctx.fillStyle = lit && intensity > 0.8 ? '#000000' : '#ff941a';
			ctx.font = '700 6px "Archivo Narrow", sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			const midX = (a0x + a1x + a2x + a3x) * 0.25;
			const midY = (a0y + a2y) * 0.5 + 0.2;
			ctx.fillText(WING_SECTIONS[s], midX, midY);
		}

		// Inner unit name strip flush against triangle edge (dx: 0 -> nameW)
		const [n0x, n0y] = edgePt(0, 0);
		const [n1x, n1y] = edgePt(0, nameW);
		const [n2x, n2y] = edgePt(1, nameW);
		const [n3x, n3y] = edgePt(1, 0);

		ctx.beginPath();
		ctx.moveTo(n0x, n0y);
		ctx.lineTo(n1x, n1y);
		ctx.lineTo(n2x, n2y);
		ctx.lineTo(n3x, n3y);
		ctx.closePath();
		ctx.fillStyle = level > 0.55 ? 'rgba(255, 148, 26, 0.36)' : 'rgba(180, 48, 12, 0.3)';
		ctx.fill();
		ctx.strokeStyle = '#ff7722';
		ctx.lineWidth = 1.0;
		ctx.stroke();

		// Align unit name text cleanly along the 60° triangle edge
		const edgeAngle = Math.atan2(V_B_Y - V_TR_Y, V_B_X - V_TR_X);
		ctx.save();
		ctx.translate((n0x + n1x + n2x + n3x) * 0.25, (n0y + n2y) * 0.5);
		ctx.rotate(edgeAngle);
		ctx.fillStyle = level > 0.7 ? '#fff275' : '#ff9c28';
		ctx.font = '700 5.6px "Archivo Narrow", sans-serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(name, 0, 0);
		ctx.restore();

		// Crisp outer parallelogram border
		ctx.beginPath();
		ctx.moveTo(p0x, p0y);
		ctx.lineTo(p1x, p1y);
		ctx.lineTo(p2x, p2y);
		ctx.lineTo(p3x, p3y);
		ctx.closePath();
		ctx.strokeStyle = level > 0.78 ? '#fff275' : '#ff7b1a';
		ctx.lineWidth = 1.3;
		ctx.stroke();

		ctx.restore();
	}

	onMount(() => {
		let prev = performance.now();
		const outerLevels = new Float32Array(OUTER_RINGS);
		const innerLevels = new Float32Array(INNER_RINGS);
		const ringAngles = new Float32Array(OUTER_RINGS);
		const wingLevels = new Float32Array(3);
		let elapsedSec = 7;
		let remainSec = 223231;

		// Offscreen canvases for fast GPU-accelerated holographic bloom (avoids per-glyph shadowBlur)
		const cipherCanvas = document.createElement('canvas');
		const cipherCtx = cipherCanvas.getContext('2d');
		const bloomNearCanvas = document.createElement('canvas');
		bloomNearCanvas.width = Math.round(W / 3);
		bloomNearCanvas.height = Math.round(H / 3);
		const bloomNearCtx = bloomNearCanvas.getContext('2d');
		const bloomFarCanvas = document.createElement('canvas');
		bloomFarCanvas.width = Math.round(W / 6);
		bloomFarCanvas.height = Math.round(H / 6);
		const bloomFarCtx = bloomFarCanvas.getContext('2d');

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			let bass = 0;
			let mid = 0;
			let high = 0;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);
				const binCount = freqBuf.length;

				for (let r = 0; r < OUTER_RINGS; r++) {
					const b0 = Math.max(1, Math.floor(Math.pow(r / OUTER_RINGS, 1.55) * 96));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((r + 1) / OUTER_RINGS, 1.55) * 96));
					let sum = 0;
					let pk = 0;
					for (let b = b0; b < b1 && b < binCount; b++) {
						const v = freqBuf[b] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const combined = (avg * 0.52 + (pk / 255) * 0.48) * (1 + r * 0.08);
					const gated = combined <= 0.07 ? 0 : (combined - 0.07) / 0.93;
					const raw = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.32));

					const rate = raw > outerLevels[r] ? 22 : 8;
					outerLevels[r] += (raw - outerLevels[r]) * Math.min(1, dt * rate);

					// Counter-spinning outer firewall rings driven by each band's energy
					const dir = r % 2 === 0 ? 1 : -1;
					ringAngles[r] += dt * spinSpeed * dir * (0.08 + outerLevels[r] * 0.55);
				}

				bass = (outerLevels[0] + outerLevels[1]) * 0.5;
				mid = (outerLevels[2] + outerLevels[3] + outerLevels[4]) / 3;
				high = (outerLevels[5] + outerLevels[6] + outerLevels[7]) / 3;

				for (let ir = 0; ir < INNER_RINGS; ir++) {
					const target = outerLevels[Math.min(OUTER_RINGS - 1, Math.floor((ir / INNER_RINGS) * OUTER_RINGS))];
					const rate = target > innerLevels[ir] ? 20 : 7;
					innerLevels[ir] += (target - innerLevels[ir]) * Math.min(1, dt * rate);
				}

				wingLevels[0] += (bass - wingLevels[0]) * Math.min(1, dt * 18);
				wingLevels[1] += (mid - wingLevels[1]) * Math.min(1, dt * 18);
				wingLevels[2] += (high - wingLevels[2]) * Math.min(1, dt * 18);

				elapsedSec += dt;
				remainSec = Math.max(0, remainSec - dt * (1 + bass * 4));
			} else {
				// Authentic zero-signal baseline: rings & wings decay cleanly to calm standby
				for (let r = 0; r < OUTER_RINGS; r++) {
					outerLevels[r] *= Math.max(0, 1 - dt * 8);
					if (outerLevels[r] < 0.002) outerLevels[r] = 0;
				}
				for (let ir = 0; ir < INNER_RINGS; ir++) {
					innerLevels[ir] *= Math.max(0, 1 - dt * 8);
					if (innerLevels[ir] < 0.002) innerLevels[ir] = 0;
				}
				for (let w = 0; w < 3; w++) {
					wingLevels[w] *= Math.max(0, 1 - dt * 8);
					if (wingLevels[w] < 0.002) wingLevels[w] = 0;
				}
			}

			// Render canvas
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

					// 1) Inner 8 concentric defense rings with smooth Green -> Yellow -> Red vertical + audio gradient
					for (let ir = 0; ir < INNER_RINGS; ir++) {
						const r = 34 + ir * 9.8;
						const lvl = innerLevels[ir];
						const alpha = Math.min(1, 0.38 + lvl * 0.62);
						const heat = Math.min(0.45, lvl * 0.42);
						const grad = ctx.createLinearGradient(CX, CY - r, CX, CY + r);
						grad.addColorStop(0, gyrColor(heat, alpha));
						grad.addColorStop(0.5, gyrColor(Math.min(1, 0.48 + heat * 0.8), alpha));
						grad.addColorStop(1, gyrColor(Math.min(1, 0.92 + heat * 0.2), alpha));

						const gap = 0.085;
						ctx.strokeStyle = grad;
						ctx.lineWidth = 2.6 + lvl * 2.2;
						for (let q = 0; q < 4; q++) {
							const a0 = q * (Math.PI / 2) + gap;
							const a1 = (q + 1) * (Math.PI / 2) - gap;
							ctx.beginPath();
							ctx.arc(CX, CY, r, a0, a1);
							ctx.stroke();
						}
					}

					// 2) Outer 8 concentric contiguous Type-666 cipher firewall ribbons (fast offscreen holo-bloom pass)
					const cipherChars = (screenCode || '666').split('');
					const cipherLen = cipherChars.length;
					if (cipherCtx) {
						if (cipherCanvas.width !== targetW || cipherCanvas.height !== targetH) {
							cipherCanvas.width = targetW;
							cipherCanvas.height = targetH;
						}
						cipherCtx.setTransform(1, 0, 0, 1, 0, 0);
						cipherCtx.clearRect(0, 0, targetW, targetH);
						cipherCtx.textAlign = 'center';
						cipherCtx.textBaseline = 'middle';

						const invH = 1 / H;
						const invRings = 1 / Math.max(1, OUTER_RINGS - 1);
						const shimmerBase = elapsedSec * 4.5;
						let avgOuterLvl = 0;

						for (let r = 0; r < OUTER_RINGS; r++) {
							const rad = 114 + r * 14.5;
							const lvl = outerLevels[r];
							avgOuterLvl += lvl;
							const charCount = Math.max(60, Math.round((Math.PI * 2 * rad) / 5.2));
							const step = (Math.PI * 2) / charCount;
							const rot = ringAngles[r];
							const fontSize = 6.8 + lvl * 1.1;
							const radialTerm = r * invRings * 0.28 + lvl * 0.55;
							const baseAlpha = 0.36 + lvl * 0.44;
							const ringPhase = shimmerBase + r * 1.1;

							cipherCtx.font = `700 ${fontSize.toFixed(1)}px "IBM Plex Mono", monospace`;

							for (let s = 0; s < charCount; s++) {
								const a = rot + s * step;
								const sinA = Math.sin(a);
								const cosA = Math.cos(a);
								if (Math.abs(sinA) < 0.042 || Math.abs(cosA) < 0.036) continue;

								const x = CX + cosA * rad;
								const y = CY + sinA * rad;
								if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;

								const yNorm = y <= 0 ? 0 : y >= H ? 1 : y * invH;
								const gradT = yNorm * 0.42 + radialTerm;
								const lutIdx = gradT >= 1 ? GYR_LUT_SIZE - 1 : gradT <= 0 ? 0 : (gradT * (GYR_LUT_SIZE - 1)) | 0;
								const holoShimmer = 0.86 + 0.14 * Math.sin(ringPhase + s * 0.55);
								const alpha = baseAlpha * holoShimmer;

								cipherCtx.setTransform(-sinA * dpr, cosA * dpr, -cosA * dpr, -sinA * dpr, x * dpr, y * dpr);
								cipherCtx.globalAlpha = alpha > 0.78 ? 0.78 : alpha;
								cipherCtx.fillStyle = GYR_LUT[lutIdx];
								cipherCtx.fillText(cipherChars[s % cipherLen], 0, 0);
							}
						}

						avgOuterLvl /= OUTER_RINGS;

						// 2-tier downscale-upscale bilinear bloom (GPU-fast, zero per-glyph shadowBlur)
						if (bloomNearCtx && bloomFarCtx) {
							bloomNearCtx.clearRect(0, 0, bloomNearCanvas.width, bloomNearCanvas.height);
							bloomNearCtx.imageSmoothingEnabled = true;
							bloomNearCtx.drawImage(cipherCanvas, 0, 0, bloomNearCanvas.width, bloomNearCanvas.height);

							bloomFarCtx.clearRect(0, 0, bloomFarCanvas.width, bloomFarCanvas.height);
							bloomFarCtx.imageSmoothingEnabled = true;
							bloomFarCtx.drawImage(bloomNearCanvas, 0, 0, bloomFarCanvas.width, bloomFarCanvas.height);

							ctx.save();
							ctx.globalCompositeOperation = 'lighter';
							ctx.imageSmoothingEnabled = true;
							// Wide soft phosphor halo
							ctx.globalAlpha = Math.min(0.9, 0.52 + avgOuterLvl * 0.35);
							ctx.drawImage(bloomFarCanvas, 0, 0, W, H);
							// Tight bright inner glow
							ctx.globalAlpha = Math.min(0.95, 0.68 + avgOuterLvl * 0.25);
							ctx.drawImage(bloomNearCanvas, 0, 0, W, H);
							// Crisp holo-transparent digits
							ctx.globalAlpha = 0.84;
							ctx.drawImage(cipherCanvas, 0, 0, W, H);
							ctx.restore();
						}
					}

					// Crisp concentric channel separator tracks following the same green -> yellow -> red gradient
					for (let r = 0; r < OUTER_RINGS; r++) {
						const rad = 114 + r * 14.5;
						const lvl = outerLevels[r];
						const trackGrad = ctx.createLinearGradient(CX, 0, CX, H);
						const tAlpha = Math.min(0.85, 0.36 + lvl * 0.42);
						trackGrad.addColorStop(0, gyrColor(lvl * 0.35, tAlpha));
						trackGrad.addColorStop(0.5, gyrColor(0.4 + lvl * 0.35, tAlpha));
						trackGrad.addColorStop(1, gyrColor(0.85 + lvl * 0.15, tAlpha));
						ctx.strokeStyle = trackGrad;
						ctx.lineWidth = 1.15 + lvl * 0.65;
						ctx.beginPath();
						ctx.arc(CX, CY, rad + 6.8, 0, Math.PI * 2);
						ctx.stroke();
					}

					// 3) Cardinal crosshair tracks with glowing green/amber ticks
					ctx.strokeStyle = 'rgba(88, 248, 134, 0.42)';
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.moveTo(0, CY - 5);
					ctx.lineTo(CX - 110, CY - 5);
					ctx.moveTo(0, CY + 5);
					ctx.lineTo(CX - 110, CY + 5);
					ctx.moveTo(CX + 110, CY - 5);
					ctx.lineTo(W, CY - 5);
					ctx.moveTo(CX + 110, CY + 5);
					ctx.lineTo(W, CY + 5);
					ctx.stroke();

					// 4) Central 3-Wing MAGI-01 Pinwheel (MELCHIOR-1, BALTHASAR-2, CASPER-3)
					for (let w = 0; w < 3; w++) {
						drawMagiWing(ctx, WINGS[w].angleDeg, WINGS[w].name, wingLevels[w]);
					}

					// Center inverted equilateral triangle (exact shared vertices with all 3 wings)
					ctx.beginPath();
					ctx.moveTo(CX - V_TR_X, CY + V_TR_Y);
					ctx.lineTo(CX + V_TR_X, CY + V_TR_Y);
					ctx.lineTo(CX + V_B_X, CY + V_B_Y);
					ctx.closePath();
					ctx.fillStyle = '#050100';
					ctx.fill();
					ctx.strokeStyle = bass > 0.72 ? '#fff275' : '#ff7b1a';
					ctx.lineWidth = 1.6;
					ctx.stroke();

					ctx.fillStyle = bass > 0.72 ? '#fff275' : '#ff941a';
					ctx.textAlign = 'center';
					ctx.textBaseline = 'middle';
					ctx.font = '700 7.8px "Archivo Narrow", sans-serif';
					ctx.fillText('MAGI', CX, CY - 5.5);
					ctx.font = '700 8.2px "IBM Plex Mono", monospace';
					ctx.fillText('01', CX, CY + 2.5);
					ctx.font = '700 4.2px "Archivo Narrow", sans-serif';
					ctx.fillText('ORIGINAL', CX, CY + 9.2);

					// 5) 4 Corner Capsule-Flanked Telemetry Boxes (exact Type-666 layout)
					const cipher = screenCode || '666';
					const hot = bass > 0.7;
					drawCornerBox(ctx, 16, 10, 114, 32, 'DANANG TYPE-B DEFENSE SCREEN', 'on MAGI-01 ORIGINAL', false, hot);
					drawCornerBox(
						ctx,
						W - 130,
						10,
						114,
						32,
						'TIME REMAINING TO COLLAPSE',
						`${formatSec(remainSec)} sec.`,
						true,
						hot
					);
					drawCornerBox(
						ctx,
						16,
						H - 42,
						114,
						32,
						`PROTECT NO. ${cipher}`,
						'on MAGI-01 ORIGINAL',
						false,
						hot
					);
					drawCornerBox(
						ctx,
						W - 130,
						H - 42,
						114,
						32,
						'TIME SINCE SCREEN RAISED',
						`${formatSec(elapsedSec)} sec.`,
						true,
						hot
					);
				}
			}

			rafId = requestAnimationFrame(tick);
		};

		rafId = requestAnimationFrame(tick);

		return () => {
			cancelAnimationFrame(rafId);
			audioEl?.pause();
			if (objectUrl) URL.revokeObjectURL(objectUrl);
			audioCtx?.close().catch(() => {});
		};
	});

	function ensureAudio() {
		if (!audioEl) {
			audioEl = new Audio(audioSrc);
			audioEl.loop = true;
			audioEl.crossOrigin = 'anonymous';
			audioEl.addEventListener('ended', () => {
				isPlaying = false;
			});
		}
		if (!audioCtx) {
			audioCtx = new AudioContext();
			analyser = audioCtx.createAnalyser();
			analyser.fftSize = 256;
			analyser.smoothingTimeConstant = 0.72;
			freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
			sourceNode = audioCtx.createMediaElementSource(audioEl);
			sourceNode.connect(analyser);
			analyser.connect(audioCtx.destination);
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

	async function handleFile(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		ensureAudio();
		if (!audioEl || !audioCtx) return;
		if (objectUrl) URL.revokeObjectURL(objectUrl);
		objectUrl = URL.createObjectURL(file);
		audioEl.src = objectUrl;
		trackLabel = file.name.toUpperCase();
		if (audioCtx.state === 'suspended') await audioCtx.resume();
		await audioEl.play();
		isPlaying = true;
	}
</script>

<div class="fw-wrap" class:is-live={isLive}>
	<div class="fw-stage">
		<canvas
			bind:this={canvasEl}
			class="fw-canvas"
			aria-label="MAGI-01 Type-666 Defense Screen Audio Visualizer"
		></canvas>
	</div>

	{#if showControls}
		<div class="fw-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="fw-track">{activeTrack}</span>
		</div>
	{/if}
</div>

<style>
	.fw-wrap {
		background: #000000;
		border: 1.5px solid var(--eva-border-strong);
		outline: 1px solid var(--eva-border);
		outline-offset: 2px;
		border-radius: 5px;
		padding: 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
	}

	.fw-wrap.is-live {
		border-color: #46f76a;
		outline-color: rgba(70, 247, 106, 0.55);
	}

	.fw-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
		border-radius: 3px;
	}

	.fw-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.fw-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}

	.fw-track {
		font-family: var(--eva-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
