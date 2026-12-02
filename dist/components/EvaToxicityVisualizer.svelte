<svelte:options customElement={{ tag: 'eva-toxicity-visualizer', shadow: 'none' }} />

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

	// Bar track geometry matching the iconic NERV "MENTAL TOXICITY LEVEL" CRT display
	const BAR_X = 76;
	const SEG_COUNT = 34;
	const SEG_STEP = 11.0;
	const SEG_W = 7.4;
	const SEG_H = 37;
	const CAUTION_START_IDX = 23; // +0 tick
	const CAUTION_END_IDX = 28; // +10.0 tick
	const DANGER_START_IDX = 31; // +16.0 tick

	const TICK_MINUS100_X = BAR_X;
	const TICK_ZERO_X = BAR_X + CAUTION_START_IDX * SEG_STEP;
	const TICK_PLUS10_X = BAR_X + CAUTION_END_IDX * SEG_STEP;
	const TICK_PLUS16_X = BAR_X + DANGER_START_IDX * SEG_STEP;

	const SUBJECTS = [
		{ num: '00', sub: 'FIRST .C', yTop: 58 },
		{ num: '01', sub: 'THIRD .C', yTop: 116 },
		{ num: '02', sub: 'SECOND .C', yTop: 174 }
	] as const;

	// Exact 34-segment seafoam-green -> steel-teal -> sky-blue -> cobalt -> deep-indigo -> violet -> magenta gradient
	function segmentColor(idx: number): string {
		const t = idx / (SEG_COUNT - 1);
		const stops: Array<[number, number, number, number]> = [
			[0.0, 94, 158, 126], // -100.0: muted seafoam / sage green
			[0.2, 86, 150, 148], // muted teal
			[0.38, 72, 134, 184], // steel sky blue
			[0.54, 42, 92, 206], // cobalt blue
			[0.68, 18, 42, 178], // deep royal blue (+0)
			[0.8, 30, 18, 140], // deep indigo (CAUTION)
			[0.91, 68, 14, 126], // dark violet (+10.0)
			[1.0, 118, 14, 108] // deep magenta-violet (DANGER)
		];
		for (let i = 0; i < stops.length - 1; i++) {
			const [t0, r0, g0, b0] = stops[i];
			const [t1, r1, g1, b1] = stops[i + 1];
			if (t <= t1 || i === stops.length - 2) {
				const u = Math.max(0, Math.min(1, (t - t0) / Math.max(0.0001, t1 - t0)));
				const r = Math.round(r0 + (r1 - r0) * u);
				const g = Math.round(g0 + (g1 - g0) * u);
				const b = Math.round(b0 + (b1 - b0) * u);
				return `rgb(${r}, ${g}, ${b})`;
			}
		}
		return 'rgb(118, 14, 108)';
	}

	const SEG_COLORS = Array.from({ length: SEG_COUNT }, (_, i) => segmentColor(i));

	let isPlaying = $state(false);
	let trackLabel = $state('NERV-PULSE.MP3');
	const isLive = $derived(isPlaying || (externalPlaying && !!externalAnalyser));
	const activeTrack = $derived(
		!isPlaying && externalPlaying && externalTrackLabel ? externalTrackLabel : trackLabel
	);

	// Reactive per-subject levels (0..SEG_COUNT), peak-hold indices, and telemetry readouts
	let litCounts = $state<number[]>([0, 0, 0]);
	let peakIndices = $state<number[]>([-1, -1, -1]);
	let elapsedMin = $state(120);
	let purityStr = $state('99.9999989%');

	// NERV amber when all subjects are under DANGER; alert red once any subject crosses DANGER (+16.0)
	const anyDanger = $derived(
		litCounts[0] > DANGER_START_IDX ||
			litCounts[1] > DANGER_START_IDX ||
			litCounts[2] > DANGER_START_IDX
	);
	const uiColor = $derived(anyDanger ? '#ff311c' : '#ff7b1c');
	const uiStroke = $derived(anyDanger ? '#ff2a18' : '#ff7014');

	let audioEl: HTMLAudioElement | null = null;
	let audioCtx: AudioContext | null = null;
	let analyser: AnalyserNode | null = null;
	let sourceNode: MediaElementAudioSourceNode | null = null;
	let freqBuf: Uint8Array<ArrayBuffer> | null = null;
	let rafId = 0;
	let objectUrl: string | null = null;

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
			analyser.smoothingTimeConstant = 0.72;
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
		const smooth = [0, 0, 0];
		const peaks = [0, 0, 0];
		const peakHold = [0, 0, 0];
		let liveSeconds = 0;
		const BASE_PURITY = 99.9999989;
		let purityVal = BASE_PURITY;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);
				const n = freqBuf.length;
				const sampleRate = activeNode.context?.sampleRate || 48000;
				const hzToBin = (hz: number) => Math.round((hz * 2 * n) / sampleRate);

				const b500 = Math.max(2, hzToBin(500));
				const b2000 = Math.max(b500 + 1, hzToBin(2000));
				const b4000 = Math.max(b2000 + 1, hzToBin(4000));

				// 3 frequency bands: Subject 00 (<=500 Hz), Subject 01 (500-2000 Hz), Subject 02 (2000-4000 Hz)
				const bands: Array<[number, number, number]> = [
					[1, Math.min(n, b500), 1.08],
					[Math.min(n - 1, b500), Math.min(n, b2000), 1.24],
					[Math.min(n - 1, b2000), Math.min(n, b4000), 1.32]
				];

				for (let b = 0; b < 3; b++) {
					const [lo, hi, gain] = bands[b];
					let sum = 0;
					let pk1 = 0;
					let pk2 = 0;
					let pk3 = 0;
					let pk4 = 0;
					for (let i = lo; i < hi; i++) {
						const v = freqBuf[i] ?? 0;
						sum += v;
						if (v >= pk1) {
							pk4 = pk3;
							pk3 = pk2;
							pk2 = pk1;
							pk1 = v;
						} else if (v >= pk2) {
							pk4 = pk3;
							pk3 = pk2;
							pk2 = v;
						} else if (v >= pk3) {
							pk4 = pk3;
							pk3 = v;
						} else if (v > pk4) {
							pk4 = v;
						}
					}
					const count = Math.max(1, hi - lo);
					const avg = sum / count / 255;
					// Top 4 bins + (2 * avg), divided by 5, scaled by band gain
					const combined = (((pk1 + pk2 + pk3 + pk4) / 255 + avg * 2) / 5) * gain;
					const gated = combined <= 0.055 ? 0 : (combined - 0.055) / 0.945;
					const target = gated === 0 ? 0 : Math.min(1, Math.pow(gated, 0.88));

					const rate = target > smooth[b] ? 24 : 8.5;
					smooth[b] += (target - smooth[b]) * Math.min(1, dt * rate);

					if (smooth[b] >= peaks[b]) {
						peaks[b] = smooth[b];
						peakHold[b] = 0.28;
					} else if (peakHold[b] > 0) {
						peakHold[b] -= dt;
					} else {
						peaks[b] = Math.max(smooth[b], peaks[b] - dt * 0.65);
					}
				}

				liveSeconds += dt;
				elapsedMin = 120 + Math.floor(liveSeconds / 60);
			} else {
				for (let b = 0; b < 3; b++) {
					smooth[b] *= Math.max(0, 1 - dt * 9);
					if (smooth[b] < 0.005) smooth[b] = 0;
					peaks[b] *= Math.max(0, 1 - dt * 6);
					if (peaks[b] < 0.005) peaks[b] = 0;
				}
			}

			const nextLit = [
				Math.round(smooth[0] * SEG_COUNT),
				Math.round(smooth[1] * SEG_COUNT),
				Math.round(smooth[2] * SEG_COUNT)
			];

			// L.C.L. Purity dynamics:
			// - DANGER: continuously drops
			// - CAUTION: stagnantish (tiny micro-jitter, negligible drift)
			// - Below CAUTION: recovers back up toward 99.9999989%
			const dangerCount =
				(nextLit[0] > DANGER_START_IDX ? 1 : 0) +
				(nextLit[1] > DANGER_START_IDX ? 1 : 0) +
				(nextLit[2] > DANGER_START_IDX ? 1 : 0);
			const maxLit = Math.max(nextLit[0], nextLit[1], nextLit[2]);
			let displayPurity = purityVal;

			if (dangerCount > 0) {
				purityVal = Math.max(50, purityVal - dt * (0.0009 + dangerCount * 0.0009));
				displayPurity = purityVal;
			} else if (maxLit > CAUTION_START_IDX) {
				// Stagnantish in CAUTION zone with subtle sensor flutter
				displayPurity = Math.min(
					BASE_PURITY,
					Math.max(50, purityVal + Math.sin(now * 0.015) * 0.0000004)
				);
			} else {
				purityVal = Math.min(BASE_PURITY, purityVal + dt * 0.0012);
				displayPurity = purityVal;
			}
			purityStr = `${displayPurity.toFixed(7)}%`;
			const nextPeak = [
				peaks[0] > 0.03 ? Math.min(SEG_COUNT - 1, Math.round(peaks[0] * SEG_COUNT) - 1) : -1,
				peaks[1] > 0.03 ? Math.min(SEG_COUNT - 1, Math.round(peaks[1] * SEG_COUNT) - 1) : -1,
				peaks[2] > 0.03 ? Math.min(SEG_COUNT - 1, Math.round(peaks[2] * SEG_COUNT) - 1) : -1
			];

			if (
				nextLit[0] !== litCounts[0] ||
				nextLit[1] !== litCounts[1] ||
				nextLit[2] !== litCounts[2]
			) {
				litCounts = nextLit;
			}
			if (
				nextPeak[0] !== peakIndices[0] ||
				nextPeak[1] !== peakIndices[1] ||
				nextPeak[2] !== peakIndices[2]
			) {
				peakIndices = nextPeak;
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

<div class="tx-wrap" class:is-live={isLive} class:is-danger={anyDanger}>
	<div class="tx-stage">
		<svg
			viewBox="0 0 {W} {H}"
			class="tx-svg"
			role="img"
			aria-label="Mental Toxicity Level Audio Visualizer"
		>
			<defs>
				<filter id="tx-red-glow" x="-15%" y="-25%" width="130%" height="150%">
					<feGaussianBlur in="SourceGraphic" stdDeviation="1.35" result="blur" />
					<feMerge>
						<feMergeNode in="blur" />
						<feMergeNode in="SourceGraphic" />
					</feMerge>
				</filter>
				<filter id="tx-red-hot" x="-20%" y="-35%" width="140%" height="170%">
					<feGaussianBlur in="SourceGraphic" stdDeviation="2.2" result="blur" />
					<feMerge>
						<feMergeNode in="blur" />
						<feMergeNode in="SourceGraphic" />
					</feMerge>
				</filter>
				<filter id="tx-bar-glow" x="-12%" y="-12%" width="124%" height="124%">
					<feGaussianBlur in="SourceGraphic" stdDeviation="1.05" result="blur" />
					<feMerge>
						<feMergeNode in="blur" />
						<feMergeNode in="SourceGraphic" />
					</feMerge>
				</filter>
			</defs>

			<rect x="0" y="0" width={W} height={H} fill="#000000" />

			<!-- Top Header: MENTAL TOXICITY LEVEL + ELAPSED TIME / L.C.L. PURITY -->
			<g filter="url(#tx-red-glow)" fill={uiColor}>
				<text
					x="18"
					y="32"
					class="tx-title"
					textLength="202"
					lengthAdjust="spacingAndGlyphs"
				>
					MENTAL TOXICITY LEVEL
				</text>

				<text x="230" y="21" class="tx-meta">ELAPSED TIME:</text>
				<text x="342" y="21" class="tx-meta-val">{elapsedMin} min.</text>

				<text x="230" y="34" class="tx-meta">L.C.L. PURITY</text>
				<text x="334" y="34" class="tx-meta-val">: {purityStr}</text>

				<!-- Full-width horizontal divider -->
				<line x1="0" y1="42" x2={W} y2="42" stroke={uiStroke} stroke-width="1.5" />

				<!-- Scale axis labels directly above Row 00 ticks -->
				<text x={TICK_MINUS100_X} y="54" text-anchor="middle" class="tx-axis">-100.0</text>
				<text x={TICK_ZERO_X} y="54" text-anchor="middle" class="tx-axis">+0</text>
				<text x={TICK_PLUS10_X} y="54" text-anchor="middle" class="tx-axis">+10.0</text>
				<text x={TICK_PLUS16_X} y="54" text-anchor="middle" class="tx-axis">+16.0</text>
			</g>

			<!-- Three Subject Meter Rows (00 FIRST .C, 01 THIRD .C, 02 SECOND .C) -->
			{#each SUBJECTS as subj, rIdx}
				{@const lit = litCounts[rIdx]}
				{@const peak = peakIndices[rIdx]}
				{@const inCaution = lit > CAUTION_START_IDX}
				{@const inDanger = lit > DANGER_START_IDX}
				{@const tickY1 = subj.yTop + 1}
				{@const tickY2 = subj.yTop + 9}
				{@const barY = subj.yTop + 12}

				<!-- Per-row mini scale ticks + CAUTION / DANGER markers -->
				<g filter="url(#tx-red-glow)" fill={uiColor} stroke={uiStroke}>
					<line x1={TICK_MINUS100_X} y1={tickY1} x2={TICK_MINUS100_X} y2={tickY2} stroke-width="1.8" />
					<line x1={TICK_ZERO_X} y1={tickY1} x2={TICK_ZERO_X} y2={tickY2} stroke-width="1.8" />
					<line x1={TICK_PLUS10_X} y1={tickY1} x2={TICK_PLUS10_X} y2={tickY2} stroke-width="1.8" />
					<line x1={TICK_PLUS16_X} y1={tickY1} x2={TICK_PLUS16_X} y2={tickY2} stroke-width="1.8" />

					<text
						x={(TICK_ZERO_X + TICK_PLUS10_X) * 0.5}
						y={subj.yTop + 8}
						text-anchor="middle"
						stroke="none"
						class="tx-zone"
						fill={inCaution ? (anyDanger ? '#ff6a2b' : '#ffa63b') : uiColor}
						filter={inCaution ? 'url(#tx-red-hot)' : undefined}
					>
						CAUTION
					</text>
					<text
						x={TICK_PLUS16_X + 3.5}
						y={subj.yTop + 8}
						text-anchor="start"
						stroke="none"
						class="tx-zone"
						textLength="36"
						lengthAdjust="spacingAndGlyphs"
						fill={inDanger ? '#ff5226' : uiColor}
						filter={inDanger ? 'url(#tx-red-hot)' : undefined}
					>
						DANGER
					</text>
				</g>

				<!-- Left Subject Designation Block -->
				<g filter="url(#tx-red-glow)" fill={uiColor}>
					<text x="38" y={subj.yTop + 17} text-anchor="middle" class="tx-subj-lbl">SUBJECT</text>
					<text x="38" y={subj.yTop + 38} text-anchor="middle" class="tx-subj-num">{subj.num}</text>
					<text x="38" y={subj.yTop + 49} text-anchor="middle" class="tx-subj-sub">{subj.sub}</text>
				</g>

				<!-- 34 Vertical Rounded-Pill Segments -->
				<g filter="url(#tx-bar-glow)">
					{#each SEG_COLORS as col, sIdx}
						{@const sx = BAR_X + sIdx * SEG_STEP}
						{@const isLit = sIdx < lit}
						{@const isPeak = !isLit && sIdx === peak}
						{#if isLit}
							<rect
								x={sx}
								y={barY}
								width={SEG_W}
								height={SEG_H}
								rx="1.6"
								ry="1.6"
								fill={col}
							/>
						{:else if isPeak}
							<rect
								x={sx}
								y={barY}
								width={SEG_W}
								height={SEG_H}
								rx="1.6"
								ry="1.6"
								fill={col}
								opacity="0.34"
							/>
						{:else if !isLive}
							<rect
								x={sx}
								y={barY}
								width={SEG_W}
								height={SEG_H}
								rx="1.6"
								ry="1.6"
								fill={col}
								opacity="0.14"
							/>
						{/if}
					{/each}
				</g>
			{/each}
		</svg>
	</div>

	{#if showControls}
		<div class="tx-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn static-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="tx-track">{isLive ? `PLAYING: ${activeTrack}` : `READY: ${activeTrack}`}</span>
		</div>
	{/if}
</div>

<style>
	.tx-wrap {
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

	.tx-wrap.is-live {
		border-color: #ff7b1c;
		outline-color: rgba(255, 123, 28, 0.5);
		box-shadow: inset 0 0 18px rgba(255, 123, 28, 0.14);
	}

	.tx-wrap.is-live.is-danger {
		border-color: #ff311c;
		outline-color: rgba(255, 49, 28, 0.55);
		box-shadow: inset 0 0 18px rgba(255, 49, 28, 0.18);
	}

	.tx-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
	}

	.tx-svg {
		width: 100%;
		height: 100%;
		display: block;
	}

	.tx-title {
		font-family: 'Archivo Narrow', 'Barlow Condensed', var(--eva-font-display), sans-serif;
		font-size: 27px;
		font-weight: 800;
		letter-spacing: 0.2px;
	}

	.tx-meta,
	.tx-meta-val {
		font-family: var(--eva-font-num), 'IBM Plex Mono', monospace;
		font-size: 10.2px;
		font-weight: 700;
		letter-spacing: 0.2px;
	}

	.tx-axis {
		font-family: var(--eva-font-num), 'IBM Plex Mono', monospace;
		font-size: 9px;
		font-weight: 700;
	}

	.tx-zone {
		font-family: 'Archivo Narrow', 'Barlow Condensed', var(--eva-font-display), sans-serif;
		font-size: 8.6px;
		font-weight: 800;
		letter-spacing: 0.45px;
	}

	.tx-subj-lbl {
		font-family: var(--eva-font-display), 'Archivo Narrow', sans-serif;
		font-size: 7.8px;
		font-weight: 800;
		letter-spacing: 0.8px;
	}

	.tx-subj-num {
		font-family: var(--eva-font-num), 'IBM Plex Mono', sans-serif;
		font-size: 23px;
		font-weight: 800;
		letter-spacing: 0.6px;
	}

	.tx-subj-sub {
		font-family: var(--eva-font-display), 'Archivo Narrow', sans-serif;
		font-size: 7.8px;
		font-weight: 800;
		letter-spacing: 0.5px;
	}

	.tx-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.tx-track {
		font-family: var(--eva-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
