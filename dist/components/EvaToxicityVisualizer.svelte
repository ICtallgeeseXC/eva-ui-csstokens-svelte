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
	let purityValState = $state(99.9999989);
	let purityStr = $state('99.9999989%');
	let isAngel11Locked = $state(false);
	let angel11GlitchDx = $state(0);
	let angel11GlitchDy = $state(0);
	let angel11Hot = $state(false);
	let infection = $state(0);
	let virusPulse = $state(0);
	let glitchDx = $state(0);

	// NERV amber when all subjects are under DANGER and purity >= 99%;
	// alert red once any subject crosses DANGER (+16.0) OR purity drops below 99% (until >= 99%)
	const anyDanger = $derived(
		litCounts[0] > DANGER_START_IDX ||
			litCounts[1] > DANGER_START_IDX ||
			litCounts[2] > DANGER_START_IDX
	);
	const isPurityLow = $derived(purityValState < 99);
	const isPatternBlue = $derived(purityValState <= 98);
	const isPatternBlueFull = $derived(purityValState <= 97);
	const isAlertRed = $derived(anyDanger || isPurityLow);
	const uiColor = $derived(isAlertRed ? '#ff311c' : '#ff7b1c');
	const uiStroke = $derived(isAlertRed ? '#ff2a18' : '#ff7014');

	// Ireul / MAGI BALTHASAR-2 variable-sized BSP memory-block invasion originating at the '%' sign (411, 31)
	interface VirusCell {
		x: number;
		y: number;
		w: number;
		h: number;
		threshold: number;
		hasBar: boolean;
	}

	function buildVirusBlocks(): VirusCell[] {
		const ox = 411; // exact '%' sign of L.C.L. PURITY
		const oy = 31;
		const leaves: Array<{ x: number; y: number; w: number; h: number }> = [];

		function split(x: number, y: number, w: number, h: number, depth: number) {
			const area = w * h;
			const containsOrigin = ox >= x && ox <= x + w && oy >= y && oy <= y + h;
			// Subdivide finer around the '%' origin so the infection starts tight on '%'
			const minArea = containsOrigin ? 180 : 320;
			const stopChance = containsOrigin ? 0.08 : depth >= 5 ? 0.34 : 0.14;

			if (
				depth >= 8 ||
				area < minArea ||
				(w < 16 && h < 14) ||
				(depth >= 4 && Math.random() < stopChance)
			) {
				leaves.push({ x, y, w, h });
				return;
			}

			// Choose split axis: mostly split the longer side, with ~24% chance of irregular slivers
			let splitVert = w > h * 1.18 ? Math.random() < 0.78 : h > w * 1.18 ? Math.random() < 0.22 : Math.random() < 0.5;
			if (w < 20) splitVert = false;
			if (h < 14) splitVert = true;

			const ratio = 0.27 + Math.random() * 0.46;
			if (splitVert) {
				const w1 = w * ratio;
				split(x, y, w1, h, depth + 1);
				split(x + w1, y, w - w1, h, depth + 1);
			} else {
				const h1 = h * ratio;
				split(x, y, w, h1, depth + 1);
				split(x, y + h1, w, h - h1, depth + 1);
			}
		}

		split(0, 0, W, H, 0);

		let minS = Infinity;
		let maxS = -Infinity;
		const scored = leaves.map((leaf) => {
			const cx = leaf.x + leaf.w * 0.5;
			const cy = leaf.y + leaf.h * 0.5;
			const isOrigin = ox >= leaf.x && ox <= leaf.x + leaf.w && oy >= leaf.y && oy <= leaf.y + leaf.h;
			const dx = (cx - ox) / W;
			const dy = (cy - oy) / H;
			const dist = Math.hypot(dx * 0.9, dy * 1.08);
			const jitter = Math.random() * 0.14;
			const score = isOrigin ? 0 : dist + jitter;
			if (score < minS) minS = score;
			if (score > maxS) maxS = score;
			return { ...leaf, score, hasBar: Math.random() > 0.52 };
		});

		const span = Math.max(0.0001, maxS - minS);
		return scored.map((cell) => ({
			x: cell.x - 0.35,
			y: cell.y - 0.35,
			w: cell.w + 0.7,
			h: cell.h + 0.7,
			threshold: ((cell.score - minS) / span) * 0.96,
			hasBar: cell.hasBar
		}));
	}

	let virusCells = $state<VirusCell[]>(buildVirusBlocks());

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
		let dangerStreak = 0;
		let under97Time = 0;
		let infectionVal = 0;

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
					[1, Math.min(n, b500), 1.05],
					[Math.min(n - 1, b500), Math.min(n, b2000), 1.2],
					[Math.min(n - 1, b2000), Math.min(n, b4000), 1.4]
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

			if (purityVal < 97) {
				under97Time += dt;
			}

			if (dangerCount > 0) {
				dangerStreak = Math.min(12, dangerStreak + dt * (0.35 + dangerCount * 0.2));
				const dropRate = 0.001 + dangerCount * 0.0025 + dangerStreak * 0.0035;
				purityVal = Math.max(50, purityVal - dt * dropRate);
				displayPurity = purityVal;
			} else if (maxLit > CAUTION_START_IDX) {
				dangerStreak = Math.max(0, dangerStreak - dt * 0.5);
				// Stagnantish in CAUTION zone with subtle sensor flutter
				displayPurity = Math.min(
					BASE_PURITY,
					Math.max(50, purityVal + Math.sin(now * 0.015) * 0.0000004)
				);
			} else {
				dangerStreak = Math.max(0, dangerStreak - dt * 1.2);
				const cycleCount = Math.min(6, Math.floor(under97Time / 33));
				const recRate =
					0.0015 * Math.pow(2.5, cycleCount) +
					(BASE_PURITY - purityVal) * 0.003 * Math.pow(2.0, cycleCount);
				purityVal = Math.min(BASE_PURITY, purityVal + dt * recRate);
				if (purityVal >= BASE_PURITY) {
					purityVal = BASE_PURITY;
					dangerStreak = 0;
					under97Time = 0;
				}
				displayPurity = purityVal;
			}

			// Viral Pattern Blue spread directly tied to L.C.L. purity:
			// starts showing on the '%' sign at 98.0% and reaches 100% full blue at 97.0%
			const targetInf =
				purityVal <= 98 ? Math.max(0.015, Math.min(1, 98 - purityVal)) : 0;
			const prevInf = infectionVal;
			if (prevInf === 0 && targetInf > 0) {
				// Generate a fresh random BSP memory-block partition for each new Pattern Blue invasion
				virusCells = buildVirusBlocks();
			}
			infectionVal += (targetInf - infectionVal) * Math.min(1, dt * 7);
			if (infectionVal < 0.002) infectionVal = 0;

			// Brief horizontal CRT glitch slice during active infection transition
			const infDelta = Math.abs(infectionVal - prevInf);
			if (infectionVal > 0.01 && infectionVal < 0.99 && infDelta > 0.00025) {
				const slice = Math.floor(now / 75);
				const burst = slice % 7 === 0 || slice % 13 === 0;
				glitchDx = burst ? (slice % 2 === 0 ? 2.4 : -2.4) : 0;
			} else {
				glitchDx = 0;
			}

			purityValState = purityVal;
			infection = infectionVal;
			virusPulse = 0.5 + 0.5 * Math.sin(now * 0.009);
			const formattedPurity = displayPurity.toFixed(7);
			// Ireul (11th Angel) Easter egg: lock last 2 decimal digits to "11" at <= 97% purity
			const locked11 = displayPurity <= 97;
			isAngel11Locked = locked11;
			purityStr = locked11 ? `${formattedPurity.slice(0, -2)}11%` : `${formattedPurity}%`;

			if (locked11) {
				// Intermittent glitch bursts on the locked "11" digits
				const tickSlot = Math.floor(now / 65);
				const cycle = tickSlot % 37;
				if (cycle === 3 || cycle === 4 || cycle === 19 || cycle === 20 || cycle === 21) {
					angel11GlitchDx = cycle % 2 === 0 ? 1.8 : -1.8;
					angel11GlitchDy = cycle % 3 === 0 ? -0.7 : 0.6;
					angel11Hot = true;
				} else {
					angel11GlitchDx = 0;
					angel11GlitchDy = 0;
					angel11Hot = false;
				}
			} else {
				angel11GlitchDx = 0;
				angel11GlitchDy = 0;
				angel11Hot = false;
			}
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

<div
	class="tx-wrap"
	class:is-live={isLive}
	class:is-danger={isAlertRed}
	class:is-pattern-blue={isPatternBlue}
>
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
				<filter id="tx-blue-glow" x="-20%" y="-30%" width="140%" height="160%">
					<feGaussianBlur in="SourceGraphic" stdDeviation="1.85" result="blur" />
					<feMerge>
						<feMergeNode in="blur" />
						<feMergeNode in="SourceGraphic" />
					</feMerge>
				</filter>
				{#if infection > 0.005}
					<clipPath id="tx-virus-clip">
						{#if infection >= 0.99}
							<rect x="0" y="0" width={W} height={H} />
						{:else}
							{#each virusCells as cell}
								{#if infection >= cell.threshold}
									<rect x={cell.x} y={cell.y} width={cell.w} height={cell.h} />
								{/if}
							{/each}
						{/if}
					</clipPath>
				{/if}
			</defs>

			{#snippet hudTextLayer(color: string, strokeCol: string, bluePass: boolean)}
				<!-- Top Header: MENTAL TOXICITY LEVEL + ELAPSED TIME / L.C.L. PURITY -->
				<g filter={bluePass ? 'url(#tx-blue-glow)' : 'url(#tx-red-glow)'} fill={color}>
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
					{#if isAngel11Locked}
						<text x="334" y="34" class="tx-meta-val"
							>: {purityStr.slice(0, -3)}<tspan
								dx={angel11GlitchDx}
								dy={angel11GlitchDy}
								fill={angel11Hot ? '#d8fbff' : undefined}
								>{purityStr.slice(-3, -1)}</tspan
							><tspan dx={-angel11GlitchDx} dy={-angel11GlitchDy}>%</tspan></text
						>
					{:else}
						<text x="334" y="34" class="tx-meta-val">: {purityStr}</text>
					{/if}

					<!-- Full-width horizontal divider -->
					<line x1="0" y1="42" x2={W} y2="42" stroke={strokeCol} stroke-width="1.5" />

					<!-- Scale axis labels directly above Row 00 ticks -->
					<text x={TICK_MINUS100_X} y="54" text-anchor="middle" class="tx-axis">-100.0</text>
					<text x={TICK_ZERO_X} y="54" text-anchor="middle" class="tx-axis">+0</text>
					<text x={TICK_PLUS10_X} y="54" text-anchor="middle" class="tx-axis">+10.0</text>
					<text x={TICK_PLUS16_X} y="54" text-anchor="middle" class="tx-axis">+16.0</text>
				</g>

				<!-- Three Subject Meter Rows (00 FIRST .C, 01 THIRD .C, 02 SECOND .C) -->
				{#each SUBJECTS as subj, rIdx}
					{@const lit = litCounts[rIdx]}
					{@const inCaution = lit > CAUTION_START_IDX}
					{@const inDanger = lit > DANGER_START_IDX}
					{@const tickY1 = subj.yTop + 1}
					{@const tickY2 = subj.yTop + 9}

					<!-- Per-row mini scale ticks + CAUTION / DANGER markers -->
					<g
						filter={bluePass ? 'url(#tx-blue-glow)' : 'url(#tx-red-glow)'}
						fill={color}
						stroke={strokeCol}
					>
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
							fill={bluePass ? '#6ee7ff' : inCaution ? (isAlertRed ? '#ff6a2b' : '#ffa63b') : color}
							filter={!bluePass && inCaution ? 'url(#tx-red-hot)' : undefined}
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
							fill={bluePass ? '#8cf0ff' : inDanger ? '#ff5226' : color}
							filter={!bluePass && inDanger ? 'url(#tx-red-hot)' : undefined}
						>
							DANGER
						</text>
					</g>

					<!-- Left Subject Designation Block -->
					<g filter={bluePass ? 'url(#tx-blue-glow)' : 'url(#tx-red-glow)'} fill={color}>
						<text x="38" y={subj.yTop + 17} text-anchor="middle" class="tx-subj-lbl">SUBJECT</text>
						<text x="38" y={subj.yTop + 38} text-anchor="middle" class="tx-subj-num">{subj.num}</text>
						<text x="38" y={subj.yTop + 49} text-anchor="middle" class="tx-subj-sub">{subj.sub}</text>
					</g>
				{/each}
			{/snippet}

			<rect x="0" y="0" width={W} height={H} fill="#000000" />

			<!-- Base UI text & dividers (Amber normally, Red on DANGER or L.C.L. Purity < 99%) -->
			{@render hudTextLayer(uiColor, uiStroke, false)}

			<!-- Viral Pattern Blue stepped MAGI block infection overlay spreading from '%' outward -->
			{#if infection > 0.005}
				<g clip-path="url(#tx-virus-clip)">
					<g transform={glitchDx !== 0 ? `translate(${glitchDx}, 0)` : undefined}>
						{@render hudTextLayer('#38d6ff', '#1fb8ff', true)}
					</g>
				</g>

				<!-- Stepped Ireul/BALTHASAR-2 memory-block corruption frontier while actively invading -->
				{#if infection < 0.99}
					<g pointer-events="none">
						{#each virusCells as cell}
							{@const delta = infection - cell.threshold}
							{#if delta >= 0 && delta < 0.09}
								<rect
									x={cell.x + 0.5}
									y={cell.y + 0.5}
									width={Math.max(1, cell.w - 1)}
									height={Math.max(1, cell.h - 1)}
									fill="rgba(56, 214, 255, 0.18)"
									stroke="#38d6ff"
									stroke-width="0.75"
									opacity={(1 - delta / 0.09).toFixed(2)}
								/>
								{#if cell.hasBar && cell.h > 8}
									<rect
										x={cell.x + 1}
										y={cell.y + cell.h * 0.35}
										width={cell.w * 0.72}
										height={Math.min(3.2, cell.h * 0.2)}
										fill="#000000"
										opacity={((1 - delta / 0.09) * 0.85).toFixed(2)}
									/>
								{/if}
							{/if}
						{/each}
					</g>
				{/if}
			{/if}

			<!-- Easter Egg Warning Banner: Purity < 99% (Red) / Pattern Blue < 98% (Angel Blue) -->
			{#if isPatternBlue}
				<g filter="url(#tx-blue-glow)" opacity={(0.65 + virusPulse * 0.35).toFixed(2)}>
					<rect x="230" y="3" width="215" height="9.5" rx="1.2" fill="rgba(0, 38, 62, 0.85)" stroke="#38d6ff" stroke-width="0.9" />
					<text x="337.5" y="9.8" text-anchor="middle" fill="#6ee7ff" class="tx-alert">
						{#if isPatternBlueFull}
							PATTERN BLUE // 11TH ANGEL IRUEL - TERROR OF GOD
						{:else}
							PATTERN BLUE // XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
						{/if}
					</text>
				</g>
			{:else if isPurityLow}
				<g filter="url(#tx-red-hot)" opacity={(0.65 + virusPulse * 0.35).toFixed(2)}>
					<rect x="230" y="3" width="215" height="9.5" rx="1.2" fill="rgba(56, 6, 4, 0.85)" stroke="#ff311c" stroke-width="0.9" />
					<text x="337.5" y="9.8" text-anchor="middle" fill="#ff5a36" class="tx-alert">
						L.C.L. PURITY WARNING // BELOW 99.0%
					</text>
				</g>
			{/if}

			<!-- Three Subject 34-Segment Vertical Pill Meters -->
			{#each SUBJECTS as subj, rIdx}
				{@const lit = litCounts[rIdx]}
				{@const peak = peakIndices[rIdx]}
				{@const barY = subj.yTop + 12}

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

	.tx-wrap.is-live.is-pattern-blue {
		border-color: #38d6ff;
		outline-color: rgba(56, 214, 255, 0.6);
		box-shadow: inset 0 0 20px rgba(56, 214, 255, 0.22);
	}

	.tx-alert {
		font-family: var(--eva-font-num), 'IBM Plex Mono', monospace;
		font-size: 6.8px;
		font-weight: 800;
		letter-spacing: 0.7px;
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
