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
	const CX = W * 0.5;
	const CY = H * 0.52;
	const R = 74;
	const TILT = 0.22; // subtle axial tilt (radians)
	const COS_T = Math.cos(TILT);
	const SIN_T = Math.sin(TILT);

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

	// Distant background stars
	const STARS = Array.from({ length: 72 }, (_, i) => ({
		x: prand(i * 3.1 + 1) * W,
		y: prand(i * 5.7 + 2) * H,
		r: 0.45 + prand(i * 7.3) * 0.9,
		phase: prand(i * 11.1) * Math.PI * 2,
		alpha: 0.2 + prand(i * 13.7) * 0.55
	}));

	// Revolving 3D LCL goo blobs / fiery pools / dark crimson swirls on the planet surface
	interface SurfacePatch {
		lat: number;
		lon: number;
		rx: number;
		ry: number;
		rot: number;
		kind: 'amber' | 'crimson' | 'dark';
	}

	const SURFACE_PATCHES: SurfacePatch[] = Array.from({ length: 42 }, (_, i) => {
		const lat = (prand(i * 4.3 + 1) - 0.5) * Math.PI * 0.86;
		const lon = prand(i * 9.7 + 2) * Math.PI * 2;
		const k = prand(i * 17.3);
		return {
			lat,
			lon,
			rx: 14 + prand(i * 11.9) * 26,
			ry: 7 + prand(i * 13.1) * 14,
			rot: (prand(i * 19.7) - 0.5) * 0.9,
			kind: k > 0.62 ? 'amber' : k > 0.25 ? 'crimson' : 'dark'
		};
	});

	// 64 Fibonacci-sphere 3D anchor points for neon green crosses & red soul-spark pillars
	interface CrossAnchor {
		lat: number;
		lon: number;
		band: number;
		maxHeight: number;
		width: number;
		threshold: number;
		phase: number;
		hasSoul: boolean;
	}

	const CROSS_COUNT = 64;
	const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
	const CROSS_ANCHORS: CrossAnchor[] = Array.from({ length: CROSS_COUNT }, (_, i) => {
		const y = 1 - ((i + 0.5) / CROSS_COUNT) * 2; // 1..-1
		const lat = Math.asin(Math.max(-0.94, Math.min(0.94, y)));
		const lon = (i * GOLDEN_ANGLE) % (Math.PI * 2);
		const band = i % 32;
		// Bass bands spawn taller monumental crosses; higher bands spawn crisp agile spikes
		const bassWeight = 1 - band / 32;
		return {
			lat,
			lon,
			band,
			maxHeight: 24 + bassWeight * 42 + prand(i * 7.7) * 22,
			width: 1.5 + bassWeight * 1.8 + prand(i * 13.3) * 0.9,
			threshold: 0.08 + prand(i * 23.1) * 0.24,
			phase: prand(i * 31.7) * Math.PI * 2,
			hasSoul: prand(i * 19.3) > 0.55
		};
	});

	/** Project spherical (lat, lon) onto tilted 3D unit vector (nx, ny, nz) */
	function projectSphere(lat: number, lon: number): { nx: number; ny: number; nz: number } {
		const cl = Math.cos(lat);
		const x0 = cl * Math.sin(lon);
		const y0 = Math.sin(lat);
		const z0 = cl * Math.cos(lon);
		// Apply axial tilt around X axis
		const ny = y0 * COS_T - z0 * SIN_T;
		const nz = y0 * SIN_T + z0 * COS_T;
		return { nx: x0, ny, nz };
	}

	/** Draw a luminous neon-green Evangelion cross aligned along the 3D surface radial normal */
	function drawRadialCross(
		ctx: CanvasRenderingContext2D,
		bx: number,
		by: number,
		angle: number,
		h: number,
		w: number,
		alpha: number,
		hasSoul: boolean,
		tSec: number,
		phase: number
	) {
		if (h < 4 || alpha < 0.03) return;
		const crossDist = h * 0.82;
		const armSpan = Math.min(26, h * 0.24 + w * 2.2);

		ctx.save();
		ctx.translate(bx, by);
		ctx.rotate(angle);

		// Optional shimmering pink-crimson soul-spark mist around the base of the cross
		if (hasSoul && h > 16) {
			const sw = w * 3.8;
			const sh = h * 0.72;
			const sGrad = ctx.createLinearGradient(0, 0, 0, -sh);
			sGrad.addColorStop(0, `rgba(255, 110, 145, ${(alpha * 0.36).toFixed(3)})`);
			sGrad.addColorStop(0.55, `rgba(255, 56, 108, ${(alpha * 0.24).toFixed(3)})`);
			sGrad.addColorStop(1, 'rgba(255, 40, 88, 0)');
			ctx.fillStyle = sGrad;
			ctx.fillRect(-sw * 0.5, -sh, sw, sh);

			for (let m = 0; m < 3; m++) {
				const u = (tSec * (0.55 + m * 0.18) + phase + m * 0.33) % 1;
				const mx = Math.sin(tSec * 4 + m * 2.1 + phase) * sw * 0.45;
				const my = -u * sh;
				ctx.fillStyle = `rgba(255, 185, 208, ${(alpha * (1 - u) * 0.65).toFixed(3)})`;
				ctx.fillRect(mx - 0.6, my - 1, 1.2, 2);
			}
		}

		// 1) Emerald outer glow beam
		const vGrad = ctx.createLinearGradient(0, 0, 0, -h);
		vGrad.addColorStop(0, `rgba(72, 255, 120, ${(alpha * 0.2).toFixed(3)})`);
		vGrad.addColorStop(0.18, `rgba(56, 255, 114, ${(alpha * 0.65).toFixed(3)})`);
		vGrad.addColorStop(0.84, `rgba(92, 255, 138, ${(alpha * 0.58).toFixed(3)})`);
		vGrad.addColorStop(1, 'rgba(92, 255, 138, 0)');
		ctx.fillStyle = vGrad;
		ctx.beginPath();
		ctx.moveTo(0, 1.5);
		ctx.lineTo(w * 1.65, -h * 0.18);
		ctx.lineTo(w * 1.85, -crossDist);
		ctx.lineTo(0, -(h + 3));
		ctx.lineTo(-w * 1.85, -crossDist);
		ctx.lineTo(-w * 1.65, -h * 0.18);
		ctx.closePath();
		ctx.fill();

		// 2) Neon green + white-hot horizontal crossbar flare
		const hGrad = ctx.createLinearGradient(-armSpan, -crossDist, armSpan, -crossDist);
		hGrad.addColorStop(0, 'rgba(68, 255, 122, 0)');
		hGrad.addColorStop(0.32, `rgba(88, 255, 136, ${(alpha * 0.65).toFixed(3)})`);
		hGrad.addColorStop(0.5, `rgba(235, 255, 240, ${(alpha * 0.96).toFixed(3)})`);
		hGrad.addColorStop(0.68, `rgba(88, 255, 136, ${(alpha * 0.65).toFixed(3)})`);
		hGrad.addColorStop(1, 'rgba(68, 255, 122, 0)');
		ctx.fillStyle = hGrad;
		ctx.beginPath();
		ctx.moveTo(-armSpan, -crossDist);
		ctx.lineTo(0, -crossDist - Math.max(1.1, w * 0.68));
		ctx.lineTo(armSpan, -crossDist);
		ctx.lineTo(0, -crossDist + Math.max(1.1, w * 0.68));
		ctx.closePath();
		ctx.fill();

		// 3) White-hot inner vertical needle
		const coreGrad = ctx.createLinearGradient(0, 0, 0, -h);
		coreGrad.addColorStop(0, `rgba(200, 255, 215, ${(alpha * 0.35).toFixed(3)})`);
		coreGrad.addColorStop(0.18, `rgba(235, 255, 242, ${(alpha * 0.95).toFixed(3)})`);
		coreGrad.addColorStop(0.86, `rgba(242, 255, 246, ${(alpha * 0.92).toFixed(3)})`);
		coreGrad.addColorStop(1, 'rgba(220, 255, 232, 0)');
		ctx.fillStyle = coreGrad;
		ctx.beginPath();
		ctx.moveTo(0, 0);
		ctx.lineTo(w * 0.48, -h * 0.16);
		ctx.lineTo(w * 0.52, -crossDist);
		ctx.lineTo(0, -h);
		ctx.lineTo(-w * 0.52, -crossDist);
		ctx.lineTo(-w * 0.48, -h * 0.16);
		ctx.closePath();
		ctx.fill();

		// 4) Bright emerald impact spark at the LCL surface root
		const rootR = Math.max(2.2, w * 1.9);
		const rGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, rootR);
		rGrad.addColorStop(0, `rgba(235, 255, 242, ${(alpha * 0.9).toFixed(3)})`);
		rGrad.addColorStop(0.45, `rgba(74, 255, 126, ${(alpha * 0.55).toFixed(3)})`);
		rGrad.addColorStop(1, 'rgba(56, 255, 114, 0)');
		ctx.fillStyle = rGrad;
		ctx.beginPath();
		ctx.arc(0, 0, rootR, 0, Math.PI * 2);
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
			analyser.smoothingTimeConstant = 0.76;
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
		const crossLife = new Float32Array(CROSS_COUNT);
		let rotAngle = 0;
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

				let eSum = 0;
				for (let b = 0; b < 32; b++) {
					const b0 = Math.max(1, Math.floor(Math.pow(b / 32, 1.75) * 260));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((b + 1) / 32, 1.75) * 260));
					let sum = 0;
					let pk = 0;
					for (let i = b0; i < b1 && i < n; i++) {
						const v = freqBuf[i] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const combined = avg * 0.5 + (pk / 255) * 0.5;
					const gated = combined <= 0.055 ? 0 : (combined - 0.055) / 0.945;
					const target = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.05));
					const rate = target > bandLevels[b] ? 22 : 7.5;
					bandLevels[b] += (target - bandLevels[b]) * Math.min(1, dt * rate);
					eSum += bandLevels[b];
				}
				frameEnergy = eSum / 32;
			} else {
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 7);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
			}

			smoothEnergy += (frameEnergy - smoothEnergy) * Math.min(1, dt * 6);
			rotAngle += dt * (0.2 + smoothEnergy * 0.36);

			// Update pop-up / fade-out life for each 3D cross based on its frequency band
			for (let i = 0; i < CROSS_COUNT; i++) {
				const a = CROSS_ANCHORS[i];
				const lvl = bandLevels[a.band];
				const target = lvl > a.threshold ? Math.min(1.15, (lvl - a.threshold) / (1 - a.threshold) * 1.25) : 0;
				const rate = target > crossLife[i] ? 18 : 5.2;
				crossLife[i] += (target - crossLife[i]) * Math.min(1, dt * rate);
				if (crossLife[i] < 0.008) crossLife[i] = 0;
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

					// 1) Deep-space starfield
					for (let i = 0; i < STARS.length; i++) {
						const st = STARS[i];
						const tw = 0.65 + 0.35 * Math.sin(tSec * 2.2 + st.phase);
						ctx.fillStyle = `rgba(215, 232, 255, ${(st.alpha * tw).toFixed(3)})`;
						ctx.fillRect(st.x, st.y, st.r, st.r);
					}

					// 2) Outer crimson-amber LCL atmospheric corona behind the revolving globe
					const coronaR = R + 28 + smoothEnergy * 18;
					const corona = ctx.createRadialGradient(CX, CY, R * 0.85, CX, CY, coronaR);
					corona.addColorStop(0, `rgba(255, 86, 24, ${(0.42 + smoothEnergy * 0.3).toFixed(3)})`);
					corona.addColorStop(0.45, `rgba(190, 24, 14, ${(0.22 + smoothEnergy * 0.22).toFixed(3)})`);
					corona.addColorStop(1, 'rgba(0, 0, 0, 0)');
					ctx.fillStyle = corona;
					ctx.beginPath();
					ctx.arc(CX, CY, coronaR, 0, Math.PI * 2);
					ctx.fill();

					// Project all active crosses into back-hemisphere (behind planet) vs front-hemisphere
					interface ProjectedCross {
						bx: number;
						by: number;
						nz: number;
						angle: number;
						h: number;
						w: number;
						alpha: number;
						hasSoul: boolean;
						phase: number;
					}
					const backCrosses: ProjectedCross[] = [];
					const frontCrosses: ProjectedCross[] = [];

					for (let i = 0; i < CROSS_COUNT; i++) {
						const life = crossLife[i];
						if (life < 0.02) continue;
						const a = CROSS_ANCHORS[i];
						const { nx, ny, nz } = projectSphere(a.lat, a.lon + rotAngle);
						const bx = CX + nx * R;
						const by = CY + ny * R;
						// Radial outward angle from planet center (0 = straight up along -Y)
						const angle = Math.atan2(nx, -ny);
						const radialLen = Math.hypot(nx, ny);
						// Foreshorten height slightly near center of disk, full dramatic height near limb
						const limbFactor = 0.52 + 0.58 * radialLen;
						const h = a.maxHeight * life * limbFactor;
						const w = a.width * (0.72 + life * 0.4);
						const pulse = 0.86 + 0.14 * Math.sin(tSec * 6.5 + a.phase);
						const item: ProjectedCross = {
							bx,
							by,
							nz,
							angle,
							h,
							w,
							alpha: Math.min(1, life * pulse * 1.1),
							hasSoul: a.hasSoul,
							phase: a.phase
						};
						if (nz < -0.05) {
							// Only show back-side crosses whose tips poke past the planetary horizon
							if (radialLen * R + h > R + 2) backCrosses.push(item);
						} else {
							frontCrosses.push(item);
						}
					}

					// 3) Back-hemisphere crosses erupting over the horizon into space
					if (backCrosses.length > 0) {
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < backCrosses.length; i++) {
							const c = backCrosses[i];
							drawRadialCross(ctx, c.bx, c.by, c.angle, c.h, c.w, c.alpha * 0.82, c.hasSoul, tSec, c.phase);
						}
						ctx.restore();
					}

					// 4) Revolving 3D LCL-covered planet sphere
					ctx.save();
					ctx.beginPath();
					ctx.arc(CX, CY, R, 0, Math.PI * 2);
					ctx.clip();

					// Base 3D-lit molten LCL ocean gradient (upper-left warm sunlit amber -> deep crimson-burgundy)
					const sphereGrad = ctx.createRadialGradient(
						CX - R * 0.36,
						CY - R * 0.34,
						R * 0.08,
						CX,
						CY,
						R * 1.05
					);
					sphereGrad.addColorStop(0, '#ff9c28');
					sphereGrad.addColorStop(0.28, '#e04214');
					sphereGrad.addColorStop(0.62, '#9e160c');
					sphereGrad.addColorStop(0.88, '#4a0808');
					sphereGrad.addColorStop(1, '#1d0304');
					ctx.fillStyle = sphereGrad;
					ctx.fillRect(CX - R, CY - R, R * 2, R * 2);

					// Revolving 3D LCL goo pools & swirling currents
					for (let p = 0; p < SURFACE_PATCHES.length; p++) {
						const patch = SURFACE_PATCHES[p];
						const { nx, ny, nz } = projectSphere(patch.lat, patch.lon + rotAngle);
						if (nz <= -0.15) continue;
						const px = CX + nx * R;
						const py = CY + ny * R;
						const foreshorten = Math.max(0.18, nz);
						const rx = patch.rx * foreshorten;
						const ry = patch.ry * (0.65 + foreshorten * 0.35);
						const vis = Math.min(1, (nz + 0.15) * 1.15);

						const pg = ctx.createRadialGradient(px, py, 0.5, px, py, Math.max(rx, ry));
						if (patch.kind === 'amber') {
							pg.addColorStop(0, `rgba(255, 168, 42, ${(0.42 * vis).toFixed(3)})`);
							pg.addColorStop(0.55, `rgba(232, 68, 18, ${(0.28 * vis).toFixed(3)})`);
							pg.addColorStop(1, 'rgba(180, 26, 12, 0)');
						} else if (patch.kind === 'crimson') {
							pg.addColorStop(0, `rgba(204, 34, 14, ${(0.52 * vis).toFixed(3)})`);
							pg.addColorStop(0.65, `rgba(138, 14, 10, ${(0.34 * vis).toFixed(3)})`);
							pg.addColorStop(1, 'rgba(90, 8, 8, 0)');
						} else {
							pg.addColorStop(0, `rgba(52, 4, 6, ${(0.56 * vis).toFixed(3)})`);
							pg.addColorStop(0.7, `rgba(82, 8, 10, ${(0.28 * vis).toFixed(3)})`);
							pg.addColorStop(1, 'rgba(52, 4, 6, 0)');
						}
						ctx.save();
						ctx.translate(px, py);
						ctx.rotate(patch.rot);
						ctx.scale(1, ry / Math.max(0.1, rx));
						ctx.fillStyle = pg;
						ctx.beginPath();
						ctx.arc(0, 0, rx, 0, Math.PI * 2);
						ctx.fill();
						ctx.restore();
					}

					// Faint rotating orbital meridian lines for crisp Evangelion tactical depth
					ctx.strokeStyle = `rgba(255, 178, 72, ${(0.1 + smoothEnergy * 0.08).toFixed(3)})`;
					ctx.lineWidth = 0.65;
					for (let m = 0; m < 6; m++) {
						const lon = rotAngle + (m * Math.PI) / 3;
						ctx.beginPath();
						let started = false;
						for (let s = -16; s <= 16; s++) {
							const lat = (s / 16) * (Math.PI * 0.48);
							const { nx, ny, nz } = projectSphere(lat, lon);
							if (nz >= 0) {
								const x = CX + nx * R;
								const y = CY + ny * R;
								if (!started) {
									ctx.moveTo(x, y);
									started = true;
								} else {
									ctx.lineTo(x, y);
								}
							} else {
								started = false;
							}
						}
						ctx.stroke();
					}

					// 3D night-side terminator shadow + glossy liquid rim light
					const shadeGrad = ctx.createRadialGradient(
						CX - R * 0.34,
						CY - R * 0.32,
						R * 0.25,
						CX + R * 0.15,
						CY + R * 0.15,
						R * 1.12
					);
					shadeGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
					shadeGrad.addColorStop(0.58, 'rgba(18, 2, 4, 0.22)');
					shadeGrad.addColorStop(1, 'rgba(8, 0, 2, 0.72)');
					ctx.fillStyle = shadeGrad;
					ctx.fillRect(CX - R, CY - R, R * 2, R * 2);

					// Luminous LCL atmospheric Fresnel edge
					const rimGrad = ctx.createRadialGradient(CX, CY, R - 10, CX, CY, R);
					rimGrad.addColorStop(0, 'rgba(255, 110, 32, 0)');
					rimGrad.addColorStop(0.7, `rgba(255, 118, 34, ${(0.28 + smoothEnergy * 0.22).toFixed(3)})`);
					rimGrad.addColorStop(1, `rgba(255, 198, 92, ${(0.68 + smoothEnergy * 0.25).toFixed(3)})`);
					ctx.fillStyle = rimGrad;
					ctx.beginPath();
					ctx.arc(CX, CY, R, 0, Math.PI * 2);
					ctx.fill();

					ctx.restore();

					// 5) Front-hemisphere neon-green crosses erupting radially from the LCL surface
					if (frontCrosses.length > 0) {
						frontCrosses.sort((a, b) => a.nz - b.nz);
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < frontCrosses.length; i++) {
							const c = frontCrosses[i];
							drawRadialCross(ctx, c.bx, c.by, c.angle, c.h, c.w, c.alpha, c.hasSoul, tSec, c.phase);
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
			aria-label="Third Impact Revolving LCL Planet Audio Visualizer"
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
