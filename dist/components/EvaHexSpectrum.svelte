<svelte:options customElement={{ tag: 'eva-hex-spectrum', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaHudBox from './EvaHudBox.svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		audioSrc?: string;
		hexRadius?: number;
		rippleStrength?: number;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		audioSrc = '/audio/nerv-pulse.mp3',
		hexRadius = 11,
		rippleStrength = 1,
		showControls = true,
		externalAnalyser = null,
		externalPlaying = false,
		externalTrackLabel = ''
	}: Props = $props();

	const W = 460;
	const H = 236;

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let isPlaying = $state(false);
	let trackLabel = $state('NERV-PULSE.MP3');
	const isLive = $derived(isPlaying || (externalPlaying && !!externalAnalyser));
	const activeTrack = $derived(
		!isPlaying && externalPlaying && externalTrackLabel ? externalTrackLabel : trackLabel
	);

	let corrosionPct = $state(0);
	let peakZone = $state('D-17');
	let alertActive = $state(false);

	let audioEl: HTMLAudioElement | null = null;
	let audioCtx: AudioContext | null = null;
	let analyser: AnalyserNode | null = null;
	let sourceNode: MediaElementAudioSourceNode | null = null;
	let freqBuf: Uint8Array<ArrayBuffer> | null = null;
	let rafId = 0;
	let objectUrl: string | null = null;

	interface HexNode {
		cx: number;
		cy: number;
		nx: number; // 0..1 horizontal
		ny: number; // 0..1 vertical
		dist: number; // distance from center normalized 0..1
		bandIdx: number;
		energy: number;
	}

	interface Ripple {
		cx: number;
		cy: number;
		r: number;
		maxR: number;
		strength: number;
		alert: boolean;
	}

	function buildGrid(r: number): HexNode[] {
		const nodes: HexNode[] = [];
		const dx = r * Math.sqrt(3);
		const dy = r * 1.5;
		const cols = Math.ceil(W / dx) + 2;
		const rows = Math.ceil(H / dy) + 2;
		const maxDist = Math.hypot(W * 0.5, H * 0.5);

		for (let row = -1; row < rows; row++) {
			for (let col = -1; col < cols; col++) {
				const cx = col * dx + (row & 1 ? dx * 0.5 : 0);
				const cy = row * dy;
				if (cx < -r || cx > W + r || cy < -r || cy > H + r) continue;
				const nx = Math.max(0, Math.min(1, cx / W));
				const ny = Math.max(0, Math.min(1, cy / H));
				const dist = Math.hypot(cx - W * 0.5, cy - H * 0.5) / maxDist;
				const bandIdx = Math.min(31, Math.floor(nx * 32));
				nodes.push({ cx, cy, nx, ny, dist, bandIdx, energy: 0 });
			}
		}
		return nodes;
	}

	function strokeColorForRow(ny: number): [number, number, number] {
		// SEQ_188 signature vertical mesh gradient: violet top -> electric blue mid -> phosphor green bottom
		if (ny < 0.5) {
			const t = ny * 2;
			return [
				Math.round(98 + (38 - 98) * t),
				Math.round(52 + (152 - 52) * t),
				Math.round(210 + (245 - 210) * t)
			];
		}
		const t = (ny - 0.5) * 2;
		return [
			Math.round(38 + (92 - 38) * t),
			Math.round(152 + (238 - 152) * t),
			Math.round(245 + (96 - 245) * t)
		];
	}

	function drawHexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
		ctx.beginPath();
		for (let i = 0; i < 6; i++) {
			const a = (Math.PI / 3) * i - Math.PI / 6;
			const x = cx + Math.cos(a) * r;
			const y = cy + Math.sin(a) * r;
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.closePath();
	}

	onMount(() => {
		let prev = performance.now();
		let currentRadius = Math.max(7, Math.min(20, hexRadius));
		let nodes = buildGrid(currentRadius);
		const bandLevels = new Float32Array(32);
		const prevBand = new Float32Array(32);
		const ripples: Ripple[] = [];
		let prevBass = 0;
		let rippleCooldown = 0;
		let hudAcc = 0;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			const rTarget = Math.max(7, Math.min(20, hexRadius));
			if (Math.abs(rTarget - currentRadius) > 0.25) {
				currentRadius = rTarget;
				nodes = buildGrid(currentRadius);
			}

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			let bass = 0;
			let avgEnergy = 0;
			let peakBandIdx = 0;
			let peakBandVal = 0;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);

				const binCount = freqBuf.length;
				for (let b = 0; b < 32; b++) {
					const i0 = Math.max(1, Math.floor(Math.pow(b / 32, 1.58) * 110));
					const i1 = Math.max(i0 + 1, Math.floor(Math.pow((b + 1) / 32, 1.58) * 110));
					let sum = 0;
					let pk = 0;
					for (let k = i0; k < i1 && k < binCount; k++) {
						const v = freqBuf[k] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, i1 - i0) / 255;
					const tilt = 1 + (b / 32) * 0.65;
					const combined = (avg * 0.55 + (pk / 255) * 0.45) * tilt;
					const gated = combined <= 0.08 ? 0 : (combined - 0.08) / 0.92;
					const raw = gated === 0 ? 0 : Math.min(1.25, Math.pow(gated, 1.38));

					const rate = raw > bandLevels[b] ? 22 : 7.5;
					bandLevels[b] += (raw - bandLevels[b]) * Math.min(1, dt * rate);
					prevBand[b] = raw;

					if (b < 5) bass += bandLevels[b];
					avgEnergy += bandLevels[b];
					if (bandLevels[b] > peakBandVal) {
						peakBandVal = bandLevels[b];
						peakBandIdx = b;
					}
				}
				bass /= 5;
				avgEnergy /= 32;

				rippleCooldown = Math.max(0, rippleCooldown - dt);
				const bassFlux = bass - prevBass;
				prevBass = prevBass * 0.8 + bass * 0.2;

				if ((bassFlux > 0.14 || bass > 0.72) && rippleCooldown <= 0 && rippleStrength > 0) {
					const hotX = W * (0.18 + (peakBandIdx / 31) * 0.64);
					const hotY = H * (0.28 + Math.random() * 0.44);
					ripples.push({
						cx: hotX,
						cy: hotY,
						r: currentRadius,
						maxR: 150 + bass * 160,
						strength: Math.min(1.3, (0.55 + bass * 0.7) * rippleStrength),
						alert: bass > 0.76
					});
					if (ripples.length > 6) ripples.shift();
					rippleCooldown = 0.22;
				}
			} else {
				// Authentic zero-signal baseline: decay smoothly to 0
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 8);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
				prevBass *= Math.max(0, 1 - dt * 8);
			}

			// Advance ripples
			for (let i = ripples.length - 1; i >= 0; i--) {
				const rp = ripples[i];
				rp.r += dt * (170 + rp.strength * 120);
				if (rp.r >= rp.maxR) ripples.splice(i, 1);
			}

			// Draw frame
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

					const rDraw = currentRadius - 0.85;
					let hotCells = 0;

					for (let i = 0; i < nodes.length; i++) {
						const n = nodes[i];
						const colLvl = bandLevels[n.bandIdx];
						// Column rises from bottom (ny = 1) upward proportional to FFT band level
						const heightReach = 1 - n.ny;
						let cellTarget = 0;
						if (colLvl > 0.01 && heightReach <= colLvl * 0.96) {
							const edge = Math.max(0, 1 - (colLvl * 0.96 - heightReach) * 2.2);
							cellTarget = Math.min(1.15, colLvl * (0.55 + edge * 0.55));
						}

						let rippleBoost = 0;
						let isAlertRipple = false;
						for (let ri = 0; ri < ripples.length; ri++) {
							const rp = ripples[ri];
							const d = Math.hypot(n.cx - rp.cx, n.cy - rp.cy);
							const ringDist = Math.abs(d - rp.r);
							const bandW = currentRadius * 2.1;
							if (ringDist < bandW) {
								const fade = 1 - rp.r / rp.maxR;
								const wave = (1 - ringDist / bandW) * fade * rp.strength;
								if (wave > rippleBoost) {
									rippleBoost = wave;
									if (rp.alert) isAlertRipple = true;
								}
							}
						}

						const target = Math.min(1.25, cellTarget + rippleBoost * 0.95);
						const rate = target > n.energy ? 24 : 8.5;
						n.energy += (target - n.energy) * Math.min(1, dt * rate);
						if (n.energy < 0.004) n.energy = 0;

						const e = n.energy;
						if (e > 0.35) hotCells++;

						const [mr, mg, mb] = strokeColorForRow(n.ny);
						drawHexPath(ctx, n.cx, n.cy, rDraw);

						if (e > 0.02) {
							if (e > 0.88 || (isAlertRipple && e > 0.62)) {
								// Polluted / clipping crimson-amber flare
								const a = Math.min(0.92, 0.32 + e * 0.52);
								ctx.fillStyle = `rgba(255, ${Math.round(62 + (1 - Math.min(1, e)) * 110)}, 24, ${a.toFixed(2)})`;
							} else if (e > 0.52) {
								const a = Math.min(0.75, 0.16 + e * 0.45);
								ctx.fillStyle = `rgba(255, 148, 26, ${a.toFixed(2)})`;
							} else {
								const a = Math.min(0.52, e * 0.72);
								ctx.fillStyle = `rgba(${mr}, ${mg}, ${mb}, ${a.toFixed(2)})`;
							}
							ctx.fill();
						}

						// SEQ_188 crisp honeycomb mesh stroke
						const strokeAlpha = Math.min(1, 0.38 + e * 0.62);
						if (e > 0.88) {
							ctx.strokeStyle = `rgba(255, 242, 117, ${strokeAlpha.toFixed(2)})`;
							ctx.lineWidth = 1.4;
						} else if (e > 0.55) {
							ctx.strokeStyle = `rgba(255, 148, 26, ${strokeAlpha.toFixed(2)})`;
							ctx.lineWidth = 1.25;
						} else {
							ctx.strokeStyle = `rgba(${mr}, ${mg}, ${mb}, ${strokeAlpha.toFixed(2)})`;
							ctx.lineWidth = 1.05;
						}
						ctx.stroke();
					}

					hudAcc += dt;
					if (hudAcc >= 0.06) {
						hudAcc = 0;
						const pct = nodes.length > 0 ? Math.min(100, (hotCells / nodes.length) * 145) : 0;
						corrosionPct = activeNode ? pct : 0;
						peakZone = `D-${String(10 + Math.floor((peakBandIdx / 31) * 18)).padStart(2, '0')}`;
						alertActive = Boolean(activeNode && (bass > 0.68 || pct > 42));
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

<div class="hx-wrap" class:is-live={isLive} class:is-alert={alertActive}>
	<div class="hx-stage">
		<canvas
			bind:this={canvasEl}
			class="hx-canvas"
			role="img"
			aria-label="Protein Wall Hex Spectrum Visualizer"
		></canvas>

		<!-- SEQ_188 signature top-left Sigma Unit amber callouts -->
		<div class="hx-hud-tl">
			<EvaHudBox
				size="sm"
				eyebrow={`SIGMA UNIT ${peakZone}`}
				color="#ff941a"
				borderColor="#ff5e1a"
				text="87th PROTEIN WALL"
			/>
			<EvaHudBox
				size="xs"
				color={alertActive ? '#fff275' : '#ff941a'}
				borderColor={alertActive ? '#ff2b1a' : '#ff5e1a'}
				text={`CORROSION: ${corrosionPct.toFixed(1).padStart(5, '0')}%`}
				mono
			/>
		</div>

		<!-- SEQ_188 signature Polluted Area alert callout (positioned left-of-corner to stay clear of camcorder OSD) -->
		<div class="hx-hud-bl">
			<EvaHudBox
				size="sm"
				eyebrow="POLLUTED AREA"
				color={alertActive ? '#ff2b1a' : '#ff941a'}
				borderColor={alertActive ? '#ff2b1a' : '#ff5e1a'}
				text={alertActive ? 'ALERT // BREACH' : isLive ? 'MONITORING' : 'STANDBY'}
			/>
		</div>
	</div>

	{#if showControls}
		<div class="hx-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="hx-track">{activeTrack}</span>
		</div>
	{/if}
</div>

<style>
	.hx-wrap {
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

	.hx-wrap.is-live {
		border-color: #46f76a;
		outline-color: rgba(70, 247, 106, 0.55);
	}

	.hx-wrap.is-alert {
		border-color: #ff2b1a;
		outline-color: rgba(255, 43, 26, 0.65);
		box-shadow: inset 0 0 18px rgba(255, 43, 26, 0.22);
	}

	.hx-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
		border-radius: 3px;
	}

	.hx-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.hx-hud-tl {
		position: absolute;
		top: 0.45rem;
		left: 0.5rem;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.28rem;
		transform-origin: top left;
		pointer-events: none;
	}

	.hx-hud-bl {
		position: absolute;
		bottom: 0.45rem;
		left: 0.5rem;
		transform-origin: bottom left;
		pointer-events: none;
	}

	@container (min-width: 680px) {
		.hx-hud-tl,
		.hx-hud-bl {
			transform: scale(1.22);
		}
	}

	@container (min-width: 860px) {
		.hx-hud-tl,
		.hx-hud-bl {
			transform: scale(1.38);
		}
	}

	.hx-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}

	.hx-track {
		font-family: var(--eva-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
