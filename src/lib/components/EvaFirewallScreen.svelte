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
	const WING_SECTIONS = ['OBLONGATE', 'CALLOSUM', 'CELEBELLUM', 'CELEBRUM'];
	const WINGS = [
		{ name: 'MELCHIOR-1', angleDeg: -120 },
		{ name: 'BALTHASAR-2', angleDeg: 0 },
		{ name: 'CASPER-3', angleDeg: 120 }
	];

	function formatSec(val: number): string {
		const n = Math.max(0, Math.floor(val));
		const s = String(n).padStart(6, '0');
		return `${s.slice(0, 3)},${s.slice(3)}`;
	}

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
		ctx.fillStyle = accentHot ? '#fff275' : '#ff941a';
		ctx.font = isBigNum
			? '700 12px "IBM Plex Mono", monospace'
			: '700 7.2px "Archivo Narrow", "Barlow Condensed", sans-serif';
		ctx.fillText(bottomText, x + w * 0.5, y + h * 0.73, w - 6);
	}

	/** Draw one of the 3 angled MAGI-01 trapezoidal wings with 4 reactive neural strips */
	function drawMagiWing(
		ctx: CanvasRenderingContext2D,
		angleDeg: number,
		name: string,
		level: number
	) {
		ctx.save();
		ctx.translate(CX, CY);
		ctx.rotate((angleDeg * Math.PI) / 180);

		// Anchor wing flush to one edge of the central inverted triangle
		const x0 = 16;
		const len = 72;
		const halfH = 17.5;
		const skew = 10;

		// Wing outer trapezoid
		ctx.beginPath();
		ctx.moveTo(x0, -halfH);
		ctx.lineTo(x0 + len + skew, -halfH);
		ctx.lineTo(x0 + len - skew, halfH);
		ctx.lineTo(x0 - skew * 0.6, halfH);
		ctx.closePath();
		ctx.fillStyle = 'rgba(8, 2, 0, 0.94)';
		ctx.fill();

		// 4 longitudinal neural strips acting as 4-stage VU meter
		const stripH = (halfH * 2) / 4;
		for (let s = 0; s < 4; s++) {
			const sy0 = -halfH + s * stripH;
			const sy1 = sy0 + stripH;
			const frac0 = (sy0 + halfH) / (halfH * 2);
			const frac1 = (sy1 + halfH) / (halfH * 2);
			const xl0 = x0 - frac0 * skew * 0.6;
			const xl1 = x0 - frac1 * skew * 0.6;
			const xr0 = x0 + len + skew - frac0 * skew * 2;
			const xr1 = x0 + len + skew - frac1 * skew * 2;

			const thresh = (s + 0.35) / 4;
			const lit = level > thresh;
			const intensity = Math.max(0, Math.min(1, (level - s * 0.22) * 2.2));

			ctx.beginPath();
			ctx.moveTo(xl0 + 13, sy0);
			ctx.lineTo(xr0, sy0);
			ctx.lineTo(xr1, sy1);
			ctx.lineTo(xl1 + 13, sy1);
			ctx.closePath();

			if (lit) {
				ctx.fillStyle =
					intensity > 0.85
						? `rgba(255, 224, 92, ${(0.45 + intensity * 0.45).toFixed(2)})`
						: `rgba(255, 118, 24, ${(0.25 + intensity * 0.5).toFixed(2)})`;
				ctx.fill();
			} else {
				ctx.fillStyle = 'rgba(255, 84, 18, 0.14)';
				ctx.fill();
			}

			ctx.strokeStyle = lit ? '#ffaa2a' : 'rgba(255, 110, 24, 0.72)';
			ctx.lineWidth = 0.9;
			ctx.stroke();

			// Neural region label
			ctx.fillStyle = lit && intensity > 0.8 ? '#000000' : '#ff941a';
			ctx.font = '700 5.8px "Archivo Narrow", sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			const midX = (xl0 + 13 + xr0 + xl1 + 13 + xr1) * 0.25;
			ctx.fillText(WING_SECTIONS[3 - s], midX, (sy0 + sy1) * 0.5 + 0.3);
		}

		// Inner unit name strip (MELCHIOR-1 / BALTHASAR-2 / CASPER-3)
		ctx.beginPath();
		ctx.moveTo(x0, -halfH);
		ctx.lineTo(x0 + 13, -halfH);
		ctx.lineTo(x0 - skew * 0.6 + 13, halfH);
		ctx.lineTo(x0 - skew * 0.6, halfH);
		ctx.closePath();
		ctx.fillStyle = level > 0.55 ? 'rgba(255, 148, 26, 0.38)' : 'rgba(180, 48, 12, 0.28)';
		ctx.fill();
		ctx.strokeStyle = '#ff7722';
		ctx.lineWidth = 1.05;
		ctx.stroke();

		ctx.save();
		ctx.translate(x0 + 4.5, 0);
		ctx.rotate(-Math.PI / 2);
		ctx.fillStyle = level > 0.7 ? '#fff275' : '#ff9c28';
		ctx.font = '700 5.5px "Archivo Narrow", sans-serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(name, 0, 0);
		ctx.restore();

		// Outer crisp orange border
		ctx.beginPath();
		ctx.moveTo(x0, -halfH);
		ctx.lineTo(x0 + len + skew, -halfH);
		ctx.lineTo(x0 + len - skew, halfH);
		ctx.lineTo(x0 - skew * 0.6, halfH);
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

					// 1) Inner 8 concentric defense rings (olive-green upper -> crimson-red lower)
					for (let ir = 0; ir < INNER_RINGS; ir++) {
						const r = 34 + ir * 9.8;
						const lvl = innerLevels[ir];
						const isHot = lvl > 0.72;
						// Split into 4 quadrant arcs leaving crisp cardinal axis channels
						const gap = 0.085;
						for (let q = 0; q < 4; q++) {
							const a0 = q * (Math.PI / 2) + gap;
							const a1 = (q + 1) * (Math.PI / 2) - gap;
							const isLower = q === 0 || q === 1;
							const alpha = Math.min(1, 0.36 + lvl * 0.64);
							ctx.strokeStyle = isHot
								? `rgba(255, 86, 46, ${alpha.toFixed(2)})`
								: isLower
									? `rgba(178, 56, 44, ${alpha.toFixed(2)})`
									: `rgba(88, 168, 92, ${alpha.toFixed(2)})`;
							ctx.lineWidth = 2.6 + lvl * 2.2;
							ctx.beginPath();
							ctx.arc(CX, CY, r, a0, a1);
							ctx.stroke();
						}
					}

					// 2) Outer 8 concentric Type-666 cipher firewall rings (phosphor green + crimson accents)
					const cipher = screenCode || '666';
					for (let r = 0; r < OUTER_RINGS; r++) {
						const rad = 114 + r * 14.5;
						const lvl = outerLevels[r];
						const segs = 20 + r * 4;
						const step = (Math.PI * 2) / segs;
						const rot = ringAngles[r];

						for (let s = 0; s < segs; s++) {
							const a = rot + s * step;
							// Leave horizontal/vertical cardinal channels like the reference
							const modH = Math.abs(Math.sin(a));
							const modV = Math.abs(Math.cos(a));
							if (modH < 0.055 || modV < 0.045) continue;

							const x = CX + Math.cos(a) * rad;
							const y = CY + Math.sin(a) * rad;
							if (x < -16 || x > W + 16 || y < -16 || y > H + 16) continue;

							const isActiveSeg = (s + r) % 3 !== 0 || lvl > 0.35;
							const isFlare = lvl > 0.78 && (s + r) % 2 === 0;

							ctx.save();
							ctx.translate(x, y);
							ctx.rotate(a + Math.PI / 2);

							// Glowing phosphor-green / crimson cipher block
							const alpha = isActiveSeg ? Math.min(1, 0.42 + lvl * 0.58) : 0.22;
							ctx.fillStyle = isFlare
								? `rgba(255, 242, 117, ${alpha.toFixed(2)})`
								: r >= 6 && s % 3 === 0
									? `rgba(224, 62, 48, ${alpha.toFixed(2)})`
									: `rgba(88, 248, 134, ${alpha.toFixed(2)})`;
							ctx.font = `700 ${5.8 + lvl * 1.4}px "IBM Plex Mono", monospace`;
							ctx.textAlign = 'center';
							ctx.textBaseline = 'middle';
							ctx.fillText(cipher, 0, 0);
							ctx.restore();
						}

						// Thin concentric separator track between cipher bands
						ctx.strokeStyle =
							lvl > 0.65
								? `rgba(88, 248, 134, ${(0.28 + lvl * 0.4).toFixed(2)})`
								: 'rgba(64, 150, 86, 0.34)';
						ctx.lineWidth = 1.0 + lvl * 0.8;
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

					// Center inverted triangle: MAGI 01 ORIGINAL
					const triR = 23;
					ctx.beginPath();
					for (let i = 0; i < 3; i++) {
						const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
						const tx = CX + Math.cos(a) * triR;
						const ty = CY + Math.sin(a) * triR;
						if (i === 0) ctx.moveTo(tx, ty);
						else ctx.lineTo(tx, ty);
					}
					ctx.closePath();
					ctx.fillStyle = '#050100';
					ctx.fill();
					ctx.strokeStyle = bass > 0.72 ? '#fff275' : '#ff7b1a';
					ctx.lineWidth = 1.6;
					ctx.stroke();

					ctx.fillStyle = bass > 0.72 ? '#fff275' : '#ff941a';
					ctx.textAlign = 'center';
					ctx.textBaseline = 'middle';
					ctx.font = '700 8px "Archivo Narrow", sans-serif';
					ctx.fillText('MAGI', CX, CY - 6);
					ctx.font = '700 8.5px "IBM Plex Mono", monospace';
					ctx.fillText('01', CX, CY + 2.5);
					ctx.font = '700 4.2px "Archivo Narrow", sans-serif';
					ctx.fillText('ORIGINAL', CX, CY + 9.5);

					// 5) 4 Corner Capsule-Flanked Telemetry Boxes (exact Type-666 layout)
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
