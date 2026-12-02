<svelte:options customElement={{ tag: 'eva-terrain-wave', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		audioSrc?: string;
		ridges?: number;
		spikeIntensity?: number;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		audioSrc = '/audio/nerv-pulse.mp3',
		ridges = 28,
		spikeIntensity = 1,
		showControls = true,
		externalAnalyser = null,
		externalPlaying = false,
		externalTrackLabel = ''
	}: Props = $props();

	const W = 460;
	const H = 236;
	const COLS = 72;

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
	let timeBuf: Uint8Array<ArrayBuffer> | null = null;
	let rafId = 0;
	let objectUrl: string | null = null;

	/** Chunky retro CRT white-noise snow offscreen canvas (2x2 grain) */
	function createNoiseBuffer() {
		const nw = Math.ceil(W / 2);
		const nh = Math.ceil(H / 2);
		const c = document.createElement('canvas');
		c.width = nw;
		c.height = nh;
		const nctx = c.getContext('2d');
		const img = nctx ? nctx.createImageData(nw, nh) : null;
		return { c, nctx, img, nw, nh };
	}

	function fillSnow(img: ImageData) {
		const d = img.data;
		// Fast xorshift32 PRNG for crisp 60fps monochrome TV snow
		let seed = ((performance.now() * 1000) | 0) ^ 0x9e3779b9;
		for (let i = 0; i < d.length; i += 4) {
			seed ^= seed << 13;
			seed ^= seed >>> 17;
			seed ^= seed << 5;
			const r = seed & 255;
			// High-contrast chunky black/white CRT snow matching Frame 1
			const v = r > 118 ? (r > 180 ? 248 : 212) : r < 68 ? 10 : 38;
			d[i] = v;
			d[i + 1] = Math.min(255, v + (v > 180 ? 4 : 0));
			d[i + 2] = v;
			d[i + 3] = 255;
		}
	}

	onMount(() => {
		const noise = createNoiseBuffer();
		let prev = performance.now();
		let t = 0;

		const maxRows = 44;
		const bandLevels = new Float32Array(32);

		// Fixed 3D GeoFront crater/basin topographic heightmap (normalized nx, depthFrac -> elevation)
		function craterHeight(nx: number, nz: number): number {
			// Distance from crater center (0.5, 0.52)
			const dx = (nx - 0.5) * 2.0;
			const dz = (nz - 0.52) * 2.0;
			const dist = Math.hypot(dx * 0.92, dz * 1.15);

			// Basin dip in center + raised crater rim around dist ~ 0.65..0.95 + outer ridges
			const basin = -14 * Math.exp(-Math.pow(dist / 0.42, 2));
			const rim = 17 * Math.exp(-Math.pow((dist - 0.78) / 0.28, 2));
			// Asymmetric mountain ridges matching Frames 3 & 4 (higher left/back-right walls)
			const flankL = 13 * Math.exp(-Math.pow((nx - 0.08) / 0.22, 2)) * (0.55 + 0.45 * Math.sin(nz * 5.2));
			const flankR = 11 * Math.exp(-Math.pow((nx - 0.92) / 0.24, 2)) * (0.5 + 0.5 * Math.cos(nz * 4.6));
			const detail =
				Math.sin(nx * 14.5 + nz * 6.2) * 2.6 +
				Math.cos(nx * 23.0 - nz * 11.4) * 1.3 +
				Math.sin(nx * 7.8 - nz * 9.5) * 3.1;
			return 16 + basin + rim + flankL + flankR + detail;
		}

		// Wipe state: 0 = full TV static snow, 1 = full terrain revealed
		let wipe = 0;
		let silenceTimer = 2;
		let smoothBass = 0;
		let smoothMid = 0;
		let spikeVal = 0;
		let resonancePhase = 0;
		let snowFrameAcc = 0;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;
			t += dt;

			const rowCount = Math.max(14, Math.min(maxRows, Math.floor(ridges)));
			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;

			let avgSignal = 0;
			let bass = 0;
			let mid = 0;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				if (!timeBuf || timeBuf.length !== activeNode.fftSize) {
					timeBuf = new Uint8Array(new ArrayBuffer(activeNode.fftSize));
				}
				activeNode.getByteFrequencyData(freqBuf);
				activeNode.getByteTimeDomainData(timeBuf);

				const binCount = freqBuf.length;
				for (let b = 0; b < 32; b++) {
					const i0 = Math.max(1, Math.floor(Math.pow(b / 32, 1.52) * 100));
					const i1 = Math.max(i0 + 1, Math.floor(Math.pow((b + 1) / 32, 1.52) * 100));
					let sum = 0;
					let pk = 0;
					for (let k = i0; k < i1 && k < binCount; k++) {
						const v = freqBuf[k] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, i1 - i0) / 255;
					const combined = (avg * 0.55 + (pk / 255) * 0.45) * (1 + (b / 32) * 0.6);
					const gated = combined <= 0.06 ? 0 : (combined - 0.06) / 0.94;
					const raw = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.3));
					const rate = raw > bandLevels[b] ? 22 : 8.5;
					bandLevels[b] += (raw - bandLevels[b]) * Math.min(1, dt * rate);

					avgSignal += avg;
					if (b < 5) bass += bandLevels[b];
					else if (b < 18) mid += bandLevels[b];
				}
				avgSignal /= 32;
				bass /= 5;
				mid /= 13;
			} else {
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 9);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
			}

			// Detect audible sound vs silence so TV static sweeps down when sound arrives and returns when silent
			const hasSound = Boolean(activeNode && avgSignal > 0.02);
			if (hasSound) {
				silenceTimer = 0;
			} else {
				silenceTimer = Math.min(3, silenceTimer + dt);
			}

			const targetWipe = hasSound || (activeNode && silenceTimer < 1.1) ? 1 : 0;
			const wipeSpeed = targetWipe > wipe ? 1.55 : 1.15;
			if (wipe < targetWipe) wipe = Math.min(1, wipe + dt * wipeSpeed);
			else if (wipe > targetWipe) wipe = Math.max(0, wipe - dt * wipeSpeed);

			// Bass-triggered central Angel spike & radial seismic reverberation
			const bassDelta = Math.max(0, bass - smoothBass);
			smoothBass += (bass - smoothBass) * Math.min(1, dt * 8);
			smoothMid += (mid - smoothMid) * Math.min(1, dt * 9);
			resonancePhase += dt * (hasSound ? 5.5 + smoothBass * 7.5 : 0.8);

			const spikeTarget =
				hasSound && (bass > 0.34 || bassDelta > 0.06)
					? Math.min(1.38, (bass * 0.88 + bassDelta * 2.9) * spikeIntensity)
					: 0;
			const spikeRate = spikeTarget > spikeVal ? 24 : 7.5;
			spikeVal += (spikeTarget - spikeVal) * Math.min(1, dt * spikeRate);

			// Render frame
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

					// 1) Draw fixed 3D GeoFront crater wireframe resonating in-place whenever wipe > 0
					if (wipe > 0.005) {
						ctx.save();
						const revealH = Math.round(wipe * H);
						ctx.beginPath();
						ctx.rect(0, 0, W, revealH);
						ctx.clip();

						const topMargin = 10;
						const bottomMargin = H - 6;
						const spanY = bottomMargin - topMargin;
						const tLen = timeBuf ? timeBuf.length : 0;

						for (let r = 0; r < rowCount; r++) {
							const nz = r / (rowCount - 1); // 0 = far back (top), 1 = foreground (bottom)
							const baseY = topMargin + Math.pow(nz, 1.06) * spanY;
							const spikeRowWeight = Math.exp(-Math.pow((nz - 0.52) / 0.095, 2));

							ctx.beginPath();
							ctx.moveTo(-4, H + 6);
							for (let c = 0; c < COLS; c++) {
								const nx = c / (COLS - 1);
								const x = -4 + nx * (W + 8);

								// Fixed crater topography (does not scroll)
								const terrain = craterHeight(nx, nz);

								// Radial distance from crater center for concentric seismic reverberation
								const dx = (nx - 0.5) * 2.0;
								const dz = (nz - 0.52) * 2.0;
								const dist = Math.hypot(dx * 0.92, dz * 1.15);

								// Band energy mapped radially from center (bass) to outer rim (highs)
								const bandIdx = Math.min(31, Math.floor(Math.min(1, dist * 0.92) * 31));
								const bandE = bandLevels[bandIdx];

								// Standing-wave seismic reverberation pulsing outward from the crater center
								const reverb =
									Math.sin(dist * 14.0 - resonancePhase) *
									(smoothMid * 6.5 + bandE * 9.5) *
									Math.exp(-dist * 0.45);

								// Subtle high-frequency wireframe shimmer from time-domain audio
								const td =
									activeNode && timeBuf && tLen > 0
										? ((timeBuf[Math.floor(nx * (tLen - 1))] ?? 128) - 128) / 128
										: 0;
								const tremor = td * (4.5 + smoothBass * 6.0) * (0.45 + nz * 0.55);

								// Sharp central vertical Angel spike erupting from crater center on beats (Frame 4)
								const centerDist = (nx - 0.5) / 0.022;
								const flankDist = (nx - 0.5) / 0.055;
								const spike =
									spikeVal *
									spikeRowWeight *
									(Math.exp(-centerDist * centerDist) * 78 +
										Math.exp(-flankDist * flankDist) * 20);

								const y = baseY - (terrain + bandE * 11 + reverb + tremor + spike);
								ctx.lineTo(x, y);
							}
							ctx.lineTo(W + 4, H + 6);
							ctx.closePath();

							ctx.fillStyle = '#000000';
							ctx.fill();

							const alpha = 0.44 + nz * 0.54;
							ctx.strokeStyle =
								spikeVal > 0.65 && spikeRowWeight > 0.55
									? `rgba(182, 255, 204, ${Math.min(1, alpha + 0.16).toFixed(2)})`
									: `rgba(74, 245, 114, ${alpha.toFixed(2)})`;
							ctx.lineWidth = 0.85 + nz * 0.45;
							ctx.stroke();
						}

						// 2) Signature crimson topographic contour loops anchored to the crater + subtle tremor
						ctx.save();
						ctx.strokeStyle = 'rgba(224, 42, 54, 0.78)';
						ctx.fillStyle = 'rgba(235, 56, 66, 0.88)';
						ctx.lineWidth = 1.25;
						ctx.font = '700 7.2px "IBM Plex Mono", monospace';

						const shift1 = -smoothBass * 5.5 + Math.sin(resonancePhase * 0.5) * smoothMid * 2;
						ctx.beginPath();
						ctx.moveTo(78, 12 + shift1);
						ctx.bezierCurveTo(135, 44 + shift1, 210, 48 + shift1, 232, 30 + shift1);
						ctx.bezierCurveTo(212, 16 + shift1, 145, 8 + shift1, 78, 12 + shift1);
						ctx.stroke();
						ctx.fillText('R138', 164, 22 + shift1);

						ctx.beginPath();
						ctx.moveTo(235, 6 + shift1 * 0.6);
						ctx.bezierCurveTo(315, 22 + shift1, 395, 36 + shift1, 456, 72 + shift1);
						ctx.stroke();

						const shift2 = -smoothBass * 4 + Math.cos(resonancePhase * 0.45) * smoothMid * 1.8;
						ctx.beginPath();
						ctx.moveTo(112, 184 + shift2);
						ctx.bezierCurveTo(188, 180 + shift2, 295, 200 + shift2, 372, 208 + shift2);
						ctx.bezierCurveTo(320, 184 + shift2, 210, 170 + shift2, 112, 184 + shift2);
						ctx.stroke();
						ctx.fillText('R01', 228, 192 + shift2);

						const redBoxes = [
							[32, 34],
							[44, 42],
							[198, 32],
							[312, 20],
							[360, 34],
							[422, 54],
							[60, 214]
						];
						for (const [bx, by] of redBoxes) {
							ctx.strokeRect(bx, by + shift1 * 0.35, 3.5, 6.5);
						}
						ctx.restore();

						// 3) 8 Crisp white registration crosshairs (+) down left & right margins
						ctx.strokeStyle = 'rgba(232, 245, 236, 0.85)';
						ctx.lineWidth = 1;
						const crossCols = [56, W - 52];
						const crossRows = [22, 86, 152, 218];
						for (const cx of crossCols) {
							for (const cy of crossRows) {
								ctx.beginPath();
								ctx.moveTo(cx - 8, cy);
								ctx.lineTo(cx + 8, cy);
								ctx.moveTo(cx, cy - 6);
								ctx.lineTo(cx, cy + 6);
								ctx.stroke();
							}
						}

						ctx.restore();
					}

					// 4) TV White Noise Snow curtain below the wipe edge (sweeps down as sound arrives)
					if (wipe < 0.995 && noise.nctx && noise.img) {
						snowFrameAcc += dt;
						// Refresh CRT static at ~24fps for authentic analog grain feel
						if (snowFrameAcc >= 0.04) {
							snowFrameAcc = 0;
							fillSnow(noise.img);
							noise.nctx.putImageData(noise.img, 0, 0);
						}
						const wipeY = Math.round(wipe * H);
						// Thick black horizontal shutter bar at the leading edge of the wipe (Frame 2)
						if (wipe > 0.01) {
							ctx.fillStyle = '#000000';
							ctx.fillRect(0, Math.max(0, wipeY - 12), W, 14);
						}
						ctx.imageSmoothingEnabled = false;
						ctx.drawImage(
							noise.c,
							0,
							Math.floor((wipeY / H) * noise.nh),
							noise.nw,
							Math.max(1, noise.nh - Math.floor((wipeY / H) * noise.nh)),
							0,
							wipeY,
							W,
							H - wipeY
						);
						ctx.imageSmoothingEnabled = true;
					}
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
			timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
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

<div class="tw-wrap" class:is-live={isLive}>
	<div class="tw-stage">
		<canvas
			bind:this={canvasEl}
			class="tw-canvas"
			aria-label="GeoFront Topographic Waveform and Static Wipe Visualizer"
		></canvas>
	</div>

	{#if showControls}
		<div class="tw-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="tw-track">{activeTrack}</span>
		</div>
	{/if}
</div>

<style>
	.tw-wrap {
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

	.tw-wrap.is-live {
		border-color: #46f76a;
		outline-color: rgba(70, 247, 106, 0.55);
	}

	.tw-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
		border-radius: 3px;
	}

	.tw-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.tw-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}

	.tw-track {
		font-family: var(--eva-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
