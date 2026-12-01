<svelte:options customElement={{ tag: 'eva-radar-sweep', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		audioSrc?: string;
		bars?: number;
		sweepSpeed?: number;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		audioSrc = '/audio/nerv-pulse.mp3',
		bars = 72,
		sweepSpeed = 1.1,
		showControls = true,
		externalAnalyser = null,
		externalPlaying = false,
		externalTrackLabel = ''
	}: Props = $props();

	// Radar geometry (matches the 460x236 camcorder aspect used on the visualizer page)
	const W = 460;
	const H = 236;
	const CX = W / 2;
	const CY = H / 2 + 2;
	const R_IN = 30;
	const R_RING = 100;
	const R_MAX_BAR = 76;
	const TAU = Math.PI * 2;
	const START = -Math.PI / 2;

	interface RadarBar {
		x1: number;
		y1: number;
		x2: number;
		y2: number;
		op: number;
		clip: boolean;
	}

	let isPlaying = $state(false);
	let trackLabel = $state('NERV-PULSE.MP3');
	const isLive = $derived(isPlaying || (externalPlaying && !!externalAnalyser));
	const activeTrack = $derived(
		!isPlaying && externalPlaying && externalTrackLabel ? externalTrackLabel : trackLabel
	);

	let sweepAngle = $state(START);
	let radarBars = $state<RadarBar[]>([]);
	let syncPct = $state(0);
	let peakBand = $state(0);
	let blipCount = $state(0);

	let audioEl: HTMLAudioElement | null = null;
	let audioCtx: AudioContext | null = null;
	let analyser: AnalyserNode | null = null;
	let sourceNode: MediaElementAudioSourceNode | null = null;
	let freqBuf: Uint8Array<ArrayBuffer> | null = null;
	let rafId = 0;
	let objectUrl: string | null = null;

	const MAX_BARS = 160;
	const smoothLvl = new Float32Array(MAX_BARS);
	const glow = new Float32Array(MAX_BARS);

	onMount(() => {
		let prev = performance.now();
		let sweep = START;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;
			const t = now * 0.001;

			sweep = (sweep + dt * sweepSpeed * (isLive ? 1.35 : 0.55)) % (TAU * 1000);
			sweepAngle = sweep;

			const node = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			if (node) {
				if (!freqBuf || freqBuf.length !== node.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(node.frequencyBinCount));
				}
				node.getByteFrequencyData(freqBuf);
			}

			const count = Math.max(12, Math.min(MAX_BARS, Math.floor(bars)));
			const half = count / 2;
			const next: RadarBar[] = new Array(count);
			let sumLvl = 0;
			let peakVal = 0;
			let peakIdx = 0;
			let blips = 0;

			for (let i = 0; i < count; i++) {
				// Mirror spectrum left/right so bass sits at the top of the dial
				const m = i < half ? i : count - 1 - i;
				let raw = 0;

				if (node && freqBuf) {
					const binCount = freqBuf.length;
					const b0 = Math.max(1, Math.floor(Math.pow(m / half, 1.6) * 84));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((m + 1) / half, 1.6) * 84));
					let sum = 0;
					let peak = 0;
					for (let b = b0; b < b1 && b < binCount; b++) {
						const v = freqBuf[b] ?? 0;
						sum += v;
						if (v > peak) peak = v;
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const tilt = 1 + (m / half) * 0.9;
					const lvl = (avg * 0.55 + (peak / 255) * 0.45) * tilt;
					const gated = lvl <= 0.07 ? 0 : (lvl - 0.07) / 0.93;
					raw = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.35));
				} else {
					// Authentic zero-signal baseline: faint breathing ring only
					raw = 0.025 + 0.012 * Math.sin(t * 1.3 + i * 0.5);
				}

				const rate = raw > smoothLvl[i] ? 20 : 7;
				smoothLvl[i] += (raw - smoothLvl[i]) * Math.min(1, dt * rate);
				const lvl = smoothLvl[i];

				const ang = START + (i / count) * TAU;

				// Phosphor persistence: bar flashes as the sweep passes over it, then decays
				let behind = (sweep - ang) % TAU;
				if (behind < 0) behind += TAU;
				if (behind < 0.32) glow[i] = 1;
				else glow[i] = Math.max(0, glow[i] - dt * 0.55);

				const len = Math.min(1.2, lvl) * R_MAX_BAR;
				const r2 = R_IN + 2 + len;
				const cos = Math.cos(ang);
				const sin = Math.sin(ang);
				const clip = lvl > 0.9;
				if (clip) blips++;

				next[i] = {
					x1: CX + cos * R_IN,
					y1: CY + sin * R_IN,
					x2: CX + cos * r2,
					y2: CY + sin * r2,
					op: 0.38 + 0.62 * Math.max(glow[i], Math.min(1, lvl * 1.2)),
					clip
				};

				sumLvl += lvl;
				if (lvl > peakVal) {
					peakVal = lvl;
					peakIdx = m;
				}
			}

			radarBars = next;
			syncPct = (sumLvl / count) * 100;
			peakBand = peakIdx;
			blipCount = blips;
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
			analyser.smoothingTimeConstant = 0.7;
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

	/** Pie-wedge path used for the fading sweep trail */
	function wedge(a0: number, a1: number, r: number): string {
		const x0 = CX + Math.cos(a0) * r;
		const y0 = CY + Math.sin(a0) * r;
		const x1 = CX + Math.cos(a1) * r;
		const y1 = CY + Math.sin(a1) * r;
		return `M${CX},${CY} L${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0 1 ${x1.toFixed(1)},${y1.toFixed(1)} Z`;
	}

	const TRAIL_SLICES = 18;
	const trailStep = 0.05;

	const sweepX = $derived(CX + Math.cos(sweepAngle) * R_RING);
	const sweepY = $derived(CY + Math.sin(sweepAngle) * R_RING);
	const degText = $derived(
		String(Math.round(((((sweepAngle - START) * 180) / Math.PI) % 360 + 360) % 360)).padStart(3, '0')
	);
</script>

<div class="rs-wrap" class:is-live={isLive}>
	<svg viewBox="0 0 {W} {H}" class="rs-svg" role="img" aria-label="Radial radar sweep spectrum visualizer">
		<defs>
			<filter id="rs-glow" x="-20%" y="-20%" width="140%" height="140%">
				<feGaussianBlur stdDeviation="1.5" result="b" />
				<feMerge>
					<feMergeNode in="b" />
					<feMergeNode in="SourceGraphic" />
				</feMerge>
			</filter>
			<clipPath id="rs-clip">
				<rect x="0" y="0" width={W} height={H} />
			</clipPath>
		</defs>

		<rect x="0" y="0" width={W} height={H} fill="#000000" />

		<g clip-path="url(#rs-clip)">
			<!-- Range rings -->
			{#each [R_IN, 52, 76, R_RING] as r, ri}
				<circle
					cx={CX}
					cy={CY}
					{r}
					fill="none"
					stroke={ri === 3 ? '#ff941a' : '#1f5a2c'}
					stroke-width={ri === 3 ? 1.4 : 0.9}
					stroke-dasharray={ri === 1 || ri === 2 ? '3 4' : undefined}
					opacity={ri === 3 ? 0.9 : 0.85}
				/>
			{/each}

			<!-- Crosshair axes -->
			<line x1={CX - R_RING - 14} y1={CY} x2={CX + R_RING + 14} y2={CY} stroke="#1f5a2c" stroke-width="0.9" />
			<line x1={CX} y1={CY - R_RING - 10} x2={CX} y2={CY + R_RING + 10} stroke="#1f5a2c" stroke-width="0.9" />

			<!-- Outer degree ticks -->
			{#each Array.from({ length: 72 }) as _, ti}
				{@const a = START + (ti / 72) * TAU}
				{@const major = ti % 6 === 0}
				<line
					x1={CX + Math.cos(a) * (R_RING + 1)}
					y1={CY + Math.sin(a) * (R_RING + 1)}
					x2={CX + Math.cos(a) * (R_RING + (major ? 8 : 4))}
					y2={CY + Math.sin(a) * (R_RING + (major ? 8 : 4))}
					stroke={major ? '#fff275' : '#ff941a'}
					stroke-width={major ? 1.3 : 0.8}
					opacity={major ? 0.9 : 0.6}
				/>
			{/each}

			<!-- Fading sweep trail -->
			{#each Array.from({ length: TRAIL_SLICES }) as _, si}
				<path
					d={wedge(sweepAngle - (si + 1) * trailStep, sweepAngle - si * trailStep, R_RING)}
					fill="#46f76a"
					opacity={(0.2 * (1 - si / TRAIL_SLICES)).toFixed(3)}
				/>
			{/each}

			<!-- Radial spectrum bars -->
			<g filter="url(#rs-glow)">
				{#each radarBars as b}
					<line
						x1={b.x1}
						y1={b.y1}
						x2={b.x2}
						y2={b.y2}
						stroke={b.clip ? '#ff2b1a' : '#46f76a'}
						stroke-width="3"
						opacity={b.op}
					/>
					{#if b.clip}
						<rect
							x={b.x2 - 2.2}
							y={b.y2 - 2.2}
							width="4.4"
							height="4.4"
							fill="#fff275"
							transform="rotate(45 {b.x2} {b.y2})"
						/>
					{/if}
				{/each}
			</g>

			<!-- Sweep arm -->
			<line
				x1={CX}
				y1={CY}
				x2={sweepX}
				y2={sweepY}
				stroke="#b8ffec"
				stroke-width="1.6"
				filter="url(#rs-glow)"
			/>

			<!-- Center hub -->
			<circle cx={CX} cy={CY} r="9" fill="#000000" stroke="#ff2b1a" stroke-width="1.4" />
			<circle cx={CX} cy={CY} r="2.4" fill="#ff2b1a" />
		</g>

		<!-- Corner readouts -->
		<g class="rs-tag">
			<text x="10" y="16">PATTERN SWEEP // 360°</text>
			<text x="10" y="28" class="rs-sub">SEQ_RADAR:R</text>
		</g>
		<g class="rs-tag rs-right">
			<text x={W - 10} y="16" text-anchor="end">BRG {degText}°</text>
			<text x={W - 10} y="28" text-anchor="end" class="rs-sub">BAND {String(peakBand).padStart(2, '0')}</text>
		</g>
		<g class="rs-tag">
			<text x="10" y={H - 20}>SYNC {syncPct.toFixed(1).padStart(5, '0')}%</text>
			<text x="10" y={H - 9} class="rs-sub">{isLive ? 'SIGNAL ACQUIRED' : 'NO SIGNAL'}</text>
		</g>
		<g class="rs-tag rs-right">
			<text x={W - 10} y={H - 20} text-anchor="end" class:rs-alert={blipCount > 0}>
				CLIP BLIPS {String(blipCount).padStart(2, '0')}
			</text>
			<text x={W - 10} y={H - 9} text-anchor="end" class="rs-sub">{bars} BEARINGS</text>
		</g>
	</svg>

	{#if showControls}
		<div class="rs-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="rs-track">{activeTrack}</span>
		</div>
	{/if}
</div>

<style>
	.rs-wrap {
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

	.rs-wrap.is-live {
		border-color: #46f76a;
		outline-color: rgba(70, 247, 106, 0.55);
	}

	.rs-svg {
		width: 100%;
		height: auto;
		display: block;
	}

	.rs-tag text {
		font-family: var(--eva-font-mono);
		font-size: 8.6px;
		font-weight: 700;
		fill: #fff275;
		letter-spacing: 0.05em;
	}

	.rs-tag .rs-sub {
		font-size: 7.2px;
		fill: #ff941a;
		font-weight: 600;
	}

	.rs-tag text.rs-alert {
		fill: #ff4a3a;
	}

	.rs-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}

	.rs-track {
		font-family: var(--eva-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
