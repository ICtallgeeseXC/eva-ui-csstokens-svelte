<svelte:options customElement={{ tag: 'eva-pattern-matrix', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaHudBox from './EvaHudBox.svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		patternName?: string;
		classification?: string;
		bars?: number;
		animated?: boolean;
		showAtField?: boolean;
		audioSrc?: string;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		patternName = 'PATTERN: BLUE',
		classification = 'AT-FIELD SPECTRUM',
		bars = 32,
		animated = true,
		showAtField = true,
		audioSrc = '/audio/nerv-pulse.mp3',
		showControls = true,
		externalAnalyser = null,
		externalPlaying = false,
		externalTrackLabel = ''
	}: Props = $props();

	const W = 460;
	const H = 236;

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let isPlaying = $state(false);
	let peakHz = $state(0);
	let rmsDb = $state(-48.0);
	let atFieldPct = $state(0);
	let breachActive = $state(false);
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

	const MAX_BARS = 64;
	const smoothLevels = new Float32Array(MAX_BARS);
	const peakHold = new Float32Array(MAX_BARS);
	const peakVel = new Float32Array(MAX_BARS);

	function drawOctagon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rot: number) {
		ctx.beginPath();
		for (let i = 0; i < 8; i++) {
			const a = rot + (Math.PI / 4) * i + Math.PI / 8;
			const x = cx + Math.cos(a) * r;
			const y = cy + Math.sin(a) * r;
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.closePath();
	}

	onMount(() => {
		let prev = performance.now();
		let fieldPhase = 0;
		let smoothBass = 0;
		let hudAcc = 0;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			const count = Math.max(8, Math.min(MAX_BARS, Math.floor(bars)));
			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;

			let bass = 0;
			let totalEnergy = 0;
			let maxBin = 0;
			let maxVal = 0;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);
				const binCount = freqBuf.length;

				for (let i = 0; i < count; i++) {
					const b0 = Math.max(1, Math.floor(Math.pow(i / count, 1.52) * 108));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((i + 1) / count, 1.52) * 108));
					let sum = 0;
					let pk = 0;
					for (let b = b0; b < b1 && b < binCount; b++) {
						const v = freqBuf[b] ?? 0;
						sum += v;
						if (v > pk) pk = v;
						if (v > maxVal) {
							maxVal = v;
							maxBin = b;
						}
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const tilt = 1 + (i / count) * 0.72;
					const combined = (avg * 0.52 + (pk / 255) * 0.48) * tilt;
					const gated = combined <= 0.07 ? 0 : (combined - 0.07) / 0.93;
					const raw = gated === 0 ? 0 : Math.min(1.18, Math.pow(gated, 1.32));

					const rate = raw > smoothLevels[i] ? 24 : 8.5;
					smoothLevels[i] += (raw - smoothLevels[i]) * Math.min(1, dt * rate);

					if (smoothLevels[i] >= peakHold[i]) {
						peakHold[i] = smoothLevels[i];
						peakVel[i] = 0;
					} else {
						peakVel[i] += dt * 1.45;
						peakHold[i] = Math.max(smoothLevels[i], peakHold[i] - peakVel[i] * dt);
					}

					if (i < Math.max(3, Math.floor(count * 0.16))) bass += smoothLevels[i];
					totalEnergy += smoothLevels[i];
				}
				bass /= Math.max(3, Math.floor(count * 0.16));
				totalEnergy /= count;
			} else {
				// Authentic zero-signal baseline: bars and peak caps decay smoothly to 0
				for (let i = 0; i < count; i++) {
					smoothLevels[i] *= Math.max(0, 1 - dt * 9);
					if (smoothLevels[i] < 0.002) smoothLevels[i] = 0;
					peakHold[i] = Math.max(0, peakHold[i] - dt * 0.9);
					peakVel[i] = 0;
				}
			}

			smoothBass += (bass - smoothBass) * Math.min(1, dt * 8);
			if (animated) {
				fieldPhase += dt * (activeNode ? 0.55 + smoothBass * 1.4 : 0.12);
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

					const plotLeft = 14;
					const plotRight = W - 14;
					const plotW = plotRight - plotLeft;
					const baselineY = H - 46;
					const plotTop = 36;
					const plotH = baselineY - plotTop;
					const cx = W * 0.5;
					const cy = plotTop + plotH * 0.52;

					// 1) Subtle precision telemetry grid + dB reference rules
					ctx.lineWidth = 0.75;
					ctx.strokeStyle = 'rgba(114, 247, 255, 0.09)';
					for (let gx = plotLeft; gx <= plotRight; gx += 24) {
						ctx.beginPath();
						ctx.moveTo(gx, plotTop);
						ctx.lineTo(gx, baselineY);
						ctx.stroke();
					}
					const dbLevels = [0.25, 0.5, 0.75, 1];
					for (let di = 0; di < dbLevels.length; di++) {
						const frac = dbLevels[di];
						const y = baselineY - frac * plotH;
						ctx.strokeStyle =
							frac === 1 ? 'rgba(255, 43, 26, 0.35)' : 'rgba(114, 247, 255, 0.14)';
						ctx.setLineDash(frac === 1 ? [] : [3, 4]);
						ctx.beginPath();
						ctx.moveTo(plotLeft, y);
						ctx.lineTo(plotRight, y);
						ctx.stroke();
					}
					ctx.setLineDash([]);

					// 2) Concentric Octagonal A.T. Field Resonance Rings
					if (showAtField) {
						const rings = 7;
						ctx.save();
						for (let r = 0; r < rings; r++) {
							const frac = ((r / rings) + (fieldPhase * 0.16) % (1 / rings)) % 1;
							const rad = 18 + frac * (145 + smoothBass * 55);
							const fade = (1 - frac) * (activeNode ? 0.24 + smoothBass * 0.56 : 0.15);
							const isHot = smoothBass > 0.65 && r % 2 === 0;
							ctx.strokeStyle = isHot
								? `rgba(255, 68, 34, ${fade.toFixed(2)})`
								: activeNode
									? `rgba(255, 168, 38, ${fade.toFixed(2)})`
									: `rgba(114, 247, 255, ${fade.toFixed(2)})`;
							ctx.lineWidth = isHot ? 1.8 : 1.1;
							drawOctagon(ctx, cx, cy, rad, Math.sin(fieldPhase * 0.25) * 0.06);
							ctx.stroke();
						}
						if (smoothBass > 0.15) {
							const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 80 + smoothBass * 90);
							grad.addColorStop(0, `rgba(255, 148, 26, ${(smoothBass * 0.22).toFixed(2)})`);
							grad.addColorStop(0.55, `rgba(114, 247, 255, ${(smoothBass * 0.1).toFixed(2)})`);
							grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
							ctx.fillStyle = grad;
							ctx.fillRect(plotLeft, plotTop, plotW, plotH);
						}
						ctx.restore();
					}

					// 3) Segmented CRT Phosphor Spectrum Bars + Mirrored Floor + Peak Hold Caps
					const slotW = plotW / count;
					const barW = Math.max(3, slotW - 3);
					const segCount = 18;
					const segGap = 2;
					const segH = (plotH - (segCount - 1) * segGap) / segCount;

					const splinePts: { x: number; y: number }[] = [];

					for (let i = 0; i < count; i++) {
						const lvl = Math.min(1.08, smoothLevels[i]);
						const pk = Math.min(1.08, peakHold[i]);
						const x = plotLeft + i * slotW + (slotW - barW) * 0.5;
						const litSegs = Math.round(Math.min(1, lvl) * segCount);
						const topY = baselineY - Math.min(1.05, lvl) * plotH;
						splinePts.push({ x: x + barW * 0.5, y: topY });

						for (let s = 0; s < segCount; s++) {
							const sy = baselineY - (s + 1) * segH - s * segGap;
							const sFrac = (s + 1) / segCount;

							if (s < litSegs) {
								if (sFrac > 0.84) {
									ctx.fillStyle = '#ff2b1a';
								} else if (sFrac > 0.66) {
									ctx.fillStyle = '#fff275';
								} else if (sFrac > 0.35) {
									ctx.fillStyle = '#72f7ff';
								} else {
									ctx.fillStyle = '#1ca8ff';
								}
								ctx.fillRect(x, sy, barW, segH);
							} else {
								ctx.fillStyle = 'rgba(114, 247, 255, 0.06)';
								ctx.fillRect(x, sy, barW, segH);
							}
						}

						if (lvl > 0.02) {
							const refH = Math.min(26, lvl * 28);
							const refGrad = ctx.createLinearGradient(0, baselineY + 4, 0, baselineY + 4 + refH);
							refGrad.addColorStop(
								0,
								lvl > 0.8 ? 'rgba(255, 242, 117, 0.34)' : 'rgba(114, 247, 255, 0.28)'
							);
							refGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
							ctx.fillStyle = refGrad;
							ctx.fillRect(x, baselineY + 4, barW, refH);
						}

						if (pk > 0.03) {
							const py = baselineY - Math.min(1.04, pk) * plotH;
							ctx.fillStyle = pk > 0.82 ? '#ff4a3a' : '#fff275';
							ctx.fillRect(x, py - 2.2, barW, 2.2);
						}

						// Zero-indexed scale indices every 4th bar (00, 04, 08, ...)
						if (i % 4 === 0) {
							ctx.fillStyle = 'rgba(255, 148, 26, 0.72)';
							ctx.font = '700 6.5px "IBM Plex Mono", monospace';
							ctx.textAlign = 'center';
							ctx.fillText(String(i).padStart(2, '0'), x + barW * 0.5, H - 8);
						}
					}

					// 4) Glowing Harmonic Spline Envelope across bar tops
					if (activeNode && splinePts.length > 1) {
						ctx.save();
						ctx.shadowColor = 'rgba(114, 247, 255, 0.85)';
						ctx.shadowBlur = 6;
						ctx.strokeStyle = smoothBass > 0.7 ? '#fff275' : '#b8fbff';
						ctx.lineWidth = 1.4;
						ctx.beginPath();
						for (let i = 0; i < splinePts.length; i++) {
							const p = splinePts[i];
							if (i === 0) ctx.moveTo(p.x, p.y);
							else {
								const prevP = splinePts[i - 1];
								const mx = (prevP.x + p.x) * 0.5;
								ctx.quadraticCurveTo(prevP.x, prevP.y, mx, (prevP.y + p.y) * 0.5);
							}
						}
						const last = splinePts[splinePts.length - 1];
						ctx.lineTo(last.x, last.y);
						ctx.stroke();
						ctx.restore();
					}

					// 5) Crisp graduated baseline ruler
					ctx.strokeStyle = '#72f7ff';
					ctx.lineWidth = 1.25;
					ctx.beginPath();
					ctx.moveTo(plotLeft, baselineY + 1.5);
					ctx.lineTo(plotRight, baselineY + 1.5);
					ctx.stroke();

					for (let gx = plotLeft; gx <= plotRight; gx += 8) {
						const major = (gx - plotLeft) % 32 === 0;
						ctx.strokeStyle = major ? '#ff941a' : 'rgba(114, 247, 255, 0.55)';
						ctx.lineWidth = major ? 1.1 : 0.75;
						ctx.beginPath();
						ctx.moveTo(gx, baselineY + 1.5);
						ctx.lineTo(gx, baselineY + (major ? 6.5 : 4));
						ctx.stroke();
					}

					hudAcc += dt;
					if (hudAcc >= 0.06) {
						hudAcc = 0;
						if (activeNode) {
							const sr = activeNode.context.sampleRate || 48000;
							peakHz = maxVal > 10 ? Math.round((maxBin / activeNode.frequencyBinCount) * (sr / 2)) : 0;
							rmsDb = Math.max(-48, Math.min(0, -48 + totalEnergy * 48));
							atFieldPct = Math.min(100, (bass * 0.65 + totalEnergy * 0.55) * 100);
							breachActive = bass > 0.72 || atFieldPct > 78;
						} else {
							peakHz = 0;
							rmsDb = -48.0;
							atFieldPct = 0;
							breachActive = false;
						}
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

	function ensureAudioGraph() {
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
		ensureAudioGraph();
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

	async function handleFileUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		ensureAudioGraph();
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

<div class="eva-pattern" class:is-live={isLive} class:is-breach={breachActive}>
	<div class="pm-stage">
		<canvas
			bind:this={canvasEl}
			class="pm-canvas"
			aria-label="A.T. Field Pattern Blue Spectrum Visualizer"
		></canvas>

		<div class="pm-hud-tl">
			<EvaHudBox
				size="xs"
				color={breachActive ? '#fff275' : '#72f7ff'}
				borderColor={breachActive ? '#ff2b1a' : '#72f7ff'}
				text={patternName}
			/>
			<EvaHudBox
				size="xs"
				color="#ff941a"
				text={isLive ? `PEAK: ${String(peakHz).padStart(5, '0')} Hz` : classification}
				mono
			/>
		</div>

		<div class="pm-hud-tr">
			<EvaHudBox
				size="xs"
				eyebrow="A.T. FIELD"
				color={breachActive ? '#ff2b1a' : isLive ? '#fff275' : '#72f7ff'}
				borderColor={breachActive ? '#ff2b1a' : '#ff941a'}
				text={breachActive
					? `BREACH ${atFieldPct.toFixed(0)}%`
					: isLive
						? `PHASE ${atFieldPct.toFixed(0).padStart(2, '0')}%`
						: 'STANDBY'}
				mono
			/>
			<EvaHudBox size="xs" color="#ff941a" text={`${rmsDb.toFixed(1).padStart(5, ' ')} dB`} mono />
		</div>
	</div>

	{#if showControls}
		<div class="eva-pattern__controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn upload-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFileUpload} hidden />
			</label>
			<span class="track-name">{isLive ? `PLAYING: ${activeTrack}` : `READY: ${activeTrack}`}</span>
		</div>
	{/if}
</div>

<style>
	.eva-pattern {
		background: #000000;
		border: 1.5px solid var(--eva-border-strong);
		outline: 1px solid var(--eva-border);
		outline-offset: 2px;
		border-radius: 5px;
		padding: 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		container-type: inline-size;
		min-width: 0;
	}

	.eva-pattern.is-live {
		border-color: #72f7ff;
		outline-color: rgba(114, 247, 255, 0.55);
		box-shadow: inset 0 0 18px rgba(114, 247, 255, 0.14);
	}

	.eva-pattern.is-breach {
		border-color: #ff2b1a;
		outline-color: rgba(255, 43, 26, 0.65);
		box-shadow: inset 0 0 22px rgba(255, 43, 26, 0.22);
	}

	.pm-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
		border-radius: 3px;
	}

	.pm-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.pm-hud-tl {
		position: absolute;
		top: 0.4rem;
		left: 0.45rem;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.24rem;
		transform-origin: top left;
		pointer-events: none;
	}

	.pm-hud-tr {
		position: absolute;
		top: 0.4rem;
		right: 0.45rem;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.24rem;
		transform-origin: top right;
		pointer-events: none;
	}

	@container (min-width: 680px) {
		.pm-hud-tl,
		.pm-hud-tr {
			transform: scale(1.18);
		}
	}

	@container (min-width: 860px) {
		.pm-hud-tl,
		.pm-hud-tr {
			transform: scale(1.34);
		}
	}

	.eva-pattern__controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.upload-btn {
		position: relative;
		overflow: hidden;
	}

	.track-name {
		font-family: var(--eva-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
