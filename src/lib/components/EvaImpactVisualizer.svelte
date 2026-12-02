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
	const R = 76;
	const TILT = 0.22;
	const COS_T = Math.cos(TILT);
	const SIN_T = Math.sin(TILT);
	const DEG2RAD = Math.PI / 180;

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

	// Distant deep-space starfield
	const STARS = Array.from({ length: 72 }, (_, i) => ({
		x: prand(i * 3.1 + 1) * W,
		y: prand(i * 5.7 + 2) * H,
		r: 0.45 + prand(i * 7.3) * 0.9,
		phase: prand(i * 11.1) * Math.PI * 2,
		alpha: 0.2 + prand(i * 13.7) * 0.55
	}));

	// Simplified real Earth continental outlines [lonDeg, latDeg] submerged under the crimson LCL sea
	const CONTINENTS_DEG: Array<Array<[number, number]>> = [
		// North America
		[
			[-166, 65], [-140, 70], [-115, 70], [-95, 68], [-82, 62], [-64, 58], [-55, 50],
			[-68, 44], [-75, 36], [-81, 25], [-88, 29], [-97, 26], [-96, 18], [-84, 10],
			[-78, 8], [-92, 15], [-105, 20], [-112, 28], [-118, 34], [-124, 42], [-128, 52],
			[-142, 60], [-158, 58]
		],
		// Greenland
		[
			[-52, 60], [-42, 60], [-22, 70], [-20, 81], [-45, 82], [-64, 76], [-54, 68]
		],
		// South America
		[
			[-78, 9], [-68, 11], [-58, 7], [-50, 1], [-35, -6], [-38, -14], [-42, -23],
			[-52, -33], [-64, -42], [-68, -54], [-74, -52], [-73, -38], [-71, -20],
			[-80, -5], [-79, 2]
		],
		// Europe & Asia (Eurasia)
		[
			[-9, 37], [-9, 43], [-1, 48], [6, 54], [12, 58], [22, 64], [36, 69],
			[60, 72], [95, 75], [135, 72], [170, 66], [162, 55], [142, 52], [132, 42],
			[122, 38], [121, 30], [116, 22], [108, 14], [102, 6], [98, 16], [88, 22],
			[78, 8], [70, 22], [60, 25], [50, 28], [44, 13], [34, 30], [28, 37],
			[22, 37], [14, 41], [6, 43], [-2, 37]
		],
		// Japan (Tokyo-3)
		[
			[130, 31], [134, 34], [139, 35], [141, 40], [144, 44], [140, 42], [136, 37], [131, 33]
		],
		// Africa
		[
			[-17, 15], [-10, 32], [10, 37], [25, 32], [33, 31], [42, 12], [51, 11],
			[44, 2], [40, -10], [35, -24], [26, -34], [18, -34], [14, -22], [11, -6],
			[4, 5], [-8, 5], [-16, 11]
		],
		// Australia
		[
			[114, -22], [124, -15], [136, -12], [145, -15], [153, -26], [150, -37],
			[138, -35], [124, -33], [115, -34], [113, -26]
		],
		// Antarctica
		[
			[-180, -72], [-120, -74], [-60, -68], [0, -70], [60, -69], [120, -68], [180, -72],
			[180, -86], [-180, -86]
		]
	];

	// Convert continental outlines to radians once
	const CONTINENTS_RAD = CONTINENTS_DEG.map((poly) =>
		poly.map(([lon, lat]) => [lon * DEG2RAD, lat * DEG2RAD] as [number, number])
	);

	// Floating pink-red/white soul dots drifting across the crimson LCL ocean (matching EoE reference)
	const SOUL_DOTS = Array.from({ length: 130 }, (_, i) => ({
		lat: (prand(i * 4.7 + 1) - 0.5) * Math.PI * 0.92,
		lon: prand(i * 8.3 + 2) * Math.PI * 2,
		r: 0.65 + prand(i * 13.1) * 1.15,
		phase: prand(i * 19.7) * Math.PI * 2,
		band: i % 32
	}));

	// Subtle LCL ocean swirls for glossy liquid depth
	const LCL_SWIRLS = Array.from({ length: 26 }, (_, i) => ({
		lat: (prand(i * 6.1 + 3) - 0.5) * Math.PI * 0.85,
		lon: prand(i * 11.3 + 5) * Math.PI * 2,
		rx: 14 + prand(i * 15.7) * 24,
		ry: 6 + prand(i * 17.9) * 12,
		rot: (prand(i * 21.1) - 0.5) * 0.8,
		hot: prand(i * 23.3) > 0.5
	}));

	// Dynamic frequency-mapped cross pool:
	// Each frequency band (0..31) maps to a specific latitude/longitude region on Earth
	// and spawns crosses at random locations within that region when that frequency plays!
	interface ActiveCross {
		alive: boolean;
		lat: number;
		lon: number;
		band: number;
		age: number;
		duration: number;
		maxHeight: number;
		width: number;
		energy: number;
		tiltJitter: number;
		phase: number;
	}

	const MAX_CROSSES = 120;
	const crossPool: ActiveCross[] = Array.from({ length: MAX_CROSSES }, () => ({
		alive: false,
		lat: 0,
		lon: 0,
		band: 0,
		age: 0,
		duration: 1,
		maxHeight: 24,
		width: 2,
		energy: 0,
		tiltJitter: 0,
		phase: 0
	}));

	/** Map an exact FFT band (0..31) to a geographic region on Earth (lat/lon bounds) and pick a random spot inside it */
	function sampleRegionForBand(band: number): { lat: number; lon: number } {
		// Divide 32 bands into 8 geographic regions across Earth's latitudes & longitudes:
		// 0-3 (Sub-bass): Equatorial Africa & Indian Ocean
		// 4-7 (Bass): South America & South Atlantic
		// 8-11 (Low-mid): Japan / East Asia & West Pacific
		// 12-15 (Mid): Europe & Central Asia
		// 16-19 (Upper-mid): North America & North Atlantic
		// 20-23 (Presence): Australia & South Pacific
		// 24-27 (Brilliance): Northern Polar / Greenland / Siberia
		// 28-31 (Air/Treble): Southern Ocean & Antarctica
		const regions: Array<{ lonMin: number; lonMax: number; latMin: number; latMax: number }> = [
			{ lonMin: -15, lonMax: 65, latMin: -28, latMax: 24 },
			{ lonMin: -85, lonMax: -20, latMin: -42, latMax: 15 },
			{ lonMin: 95, lonMax: 165, latMin: 8, latMax: 52 },
			{ lonMin: -10, lonMax: 95, latMin: 24, latMax: 64 },
			{ lonMin: -145, lonMax: -55, latMin: 16, latMax: 62 },
			{ lonMin: 110, lonMax: 185, latMin: -48, latMax: -8 },
			{ lonMin: -75, lonMax: 155, latMin: 56, latMax: 78 },
			{ lonMin: -180, lonMax: 180, latMin: -78, latMax: -46 }
		];
		const reg = regions[Math.min(7, Math.floor(band / 4))];
		// Fine sub-band offset within the region so exact frequencies cluster naturally
		const sub = (band % 4) / 4;
		const lonSpan = reg.lonMax - reg.lonMin;
		const subCenter = reg.lonMin + (sub + 0.125) * lonSpan;
		const lonDeg = subCenter + (Math.random() - 0.5) * lonSpan * 0.45;
		const latDeg = reg.latMin + Math.random() * (reg.latMax - reg.latMin);
		return {
			lat: latDeg * DEG2RAD,
			lon: lonDeg * DEG2RAD
		};
	}

	/** Project spherical (lat, lon) onto tilted 3D unit vector (nx, ny, nz) */
	function projectSphere(lat: number, lon: number): { nx: number; ny: number; nz: number } {
		const cl = Math.cos(lat);
		const x0 = cl * Math.sin(lon);
		const y0 = Math.sin(lat);
		const z0 = cl * Math.cos(lon);
		const ny = y0 * COS_T - z0 * SIN_T;
		const nz = y0 * SIN_T + z0 * COS_T;
		return { nx: x0, ny, nz };
	}

	/** Draw an iconic EoE sculptural solid glowing white-mint crucifix aligned radially on the globe */
	function drawEvaCrucifix(
		ctx: CanvasRenderingContext2D,
		bx: number,
		by: number,
		angle: number,
		h: number,
		w: number,
		alpha: number
	) {
		if (h < 4.5 || alpha < 0.03) return;
		const crossY = -h * 0.77;
		const armHalf = Math.max(3.2, h * 0.22);
		const armThick = Math.max(0.9, w * 0.62);
		const topHalfW = Math.max(0.65, w * 0.44);
		const midHalfW = Math.max(0.85, w * 0.56);
		const botHalfW = Math.max(0.45, w * 0.34);

		ctx.save();
		ctx.translate(bx, by);
		ctx.rotate(angle);

		// 1) Crisp emerald-mint outer halo silhouette (matches EoE white-mint glow without muddying)
		const haloW = midHalfW * 2.35;
		const haloArmT = armThick * 2.1;
		ctx.fillStyle = `rgba(94, 255, 146, ${(alpha * 0.34).toFixed(3)})`;
		// Vertical halo bar
		ctx.beginPath();
		ctx.moveTo(-botHalfW * 2.1, 1);
		ctx.lineTo(-haloW, crossY);
		ctx.lineTo(-topHalfW * 2.0, -(h + 2));
		ctx.lineTo(topHalfW * 2.0, -(h + 2));
		ctx.lineTo(haloW, crossY);
		ctx.lineTo(botHalfW * 2.1, 1);
		ctx.closePath();
		ctx.fill();
		// Horizontal crossbar halo
		ctx.beginPath();
		ctx.moveTo(-(armHalf + 2.5), crossY);
		ctx.lineTo(-armHalf * 0.35, crossY - haloArmT);
		ctx.lineTo(armHalf * 0.35, crossY - haloArmT);
		ctx.lineTo(armHalf + 2.5, crossY);
		ctx.lineTo(armHalf * 0.35, crossY + haloArmT);
		ctx.lineTo(-armHalf * 0.35, crossY + haloArmT);
		ctx.closePath();
		ctx.fill();

		// 2) Solid luminous white-mint crucifix body (vertical shaft + head + horizontal crossbar)
		ctx.fillStyle = `rgba(232, 255, 240, ${(alpha * 0.96).toFixed(3)})`;
		// Vertical tapered shaft + head above crossbar
		ctx.beginPath();
		ctx.moveTo(-botHalfW, 0);
		ctx.lineTo(-midHalfW, crossY);
		ctx.lineTo(-topHalfW, -h);
		ctx.lineTo(topHalfW, -h);
		ctx.lineTo(midHalfW, crossY);
		ctx.lineTo(botHalfW, 0);
		ctx.closePath();
		ctx.fill();

		// Solid tapered horizontal crossbar
		ctx.beginPath();
		ctx.moveTo(-armHalf, crossY);
		ctx.lineTo(-armHalf * 0.18, crossY - armThick);
		ctx.lineTo(armHalf * 0.18, crossY - armThick);
		ctx.lineTo(armHalf, crossY);
		ctx.lineTo(armHalf * 0.18, crossY + armThick);
		ctx.lineTo(-armHalf * 0.18, crossY + armThick);
		ctx.closePath();
		ctx.fill();

		// 3) Bright white-hot intersection spark at the crossbar center
		ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`;
		ctx.beginPath();
		ctx.arc(0, crossY, Math.max(0.9, w * 0.65), 0, Math.PI * 2);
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
			analyser.smoothingTimeConstant = 0.74;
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
		const prevBands = new Float32Array(32);
		const bandCooldown = new Float32Array(32);
		let rotAngle = 0.4;
		let smoothEnergy = 0;
		let tSec = 0;
		let poolCursor = 0;

		function spawnCrossForBand(band: number, level: number) {
			// Pick an inactive slot or overwrite oldest via round-robin cursor
			let slotIdx = -1;
			for (let k = 0; k < MAX_CROSSES; k++) {
				const idx = (poolCursor + k) % MAX_CROSSES;
				if (!crossPool[idx].alive) {
					slotIdx = idx;
					break;
				}
			}
			if (slotIdx === -1) slotIdx = poolCursor;
			poolCursor = (slotIdx + 1) % MAX_CROSSES;

			const pos = sampleRegionForBand(band);
			const bassWeight = 1 - band / 32;
			const c = crossPool[slotIdx];
			c.alive = true;
			c.lat = pos.lat;
			c.lon = pos.lon;
			c.band = band;
			c.age = 0;
			c.duration = 0.65 + bassWeight * 0.75 + Math.random() * 0.55;
			c.maxHeight = (15 + bassWeight * 24 + Math.random() * 14) * (0.72 + level * 0.55);
			c.width = 1.2 + bassWeight * 1.15 + Math.random() * 0.55;
			c.energy = level;
			c.tiltJitter = (Math.random() - 0.5) * 0.08;
			c.phase = Math.random() * Math.PI * 2;
		}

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
					prevBands[b] = bandLevels[b];
					const b0 = Math.max(1, Math.floor(Math.pow(b / 32, 1.75) * 280));
					const b1 = Math.max(b0 + 1, Math.floor(Math.pow((b + 1) / 32, 1.75) * 280));
					let sum = 0;
					let pk = 0;
					for (let i = b0; i < b1 && i < n; i++) {
						const v = freqBuf[i] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, b1 - b0) / 255;
					const combined = avg * 0.48 + (pk / 255) * 0.52;
					const gated = combined <= 0.06 ? 0 : (combined - 0.06) / 0.94;
					const target = gated === 0 ? 0 : Math.min(1.2, Math.pow(gated, 1.05));
					const rate = target > bandLevels[b] ? 24 : 8;
					bandLevels[b] += (target - bandLevels[b]) * Math.min(1, dt * rate);
					eSum += bandLevels[b];

					// Spawn crosses in this frequency's geographic region on onset or sustained high energy
					bandCooldown[b] = Math.max(0, bandCooldown[b] - dt);
					const rise = bandLevels[b] - prevBands[b];
					if (bandCooldown[b] <= 0 && (rise > 0.045 || bandLevels[b] > 0.26)) {
						spawnCrossForBand(b, bandLevels[b]);
						// Higher energy spawns denser clusters faster
						bandCooldown[b] = Math.max(0.065, 0.28 - bandLevels[b] * 0.22);
					}
				}
				frameEnergy = eSum / 32;
			} else {
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 7);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
			}

			smoothEnergy += (frameEnergy - smoothEnergy) * Math.min(1, dt * 6);
			rotAngle += dt * (0.18 + smoothEnergy * 0.28);

			// Advance active crosses (fast pop-up, hold, smooth fade-out)
			for (let i = 0; i < MAX_CROSSES; i++) {
				const c = crossPool[i];
				if (!c.alive) continue;
				c.age += dt;
				if (c.age >= c.duration) {
					c.alive = false;
				}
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

					// 2) Outer crimson-amber LCL atmospheric corona
					const coronaR = R + 26 + smoothEnergy * 16;
					const corona = ctx.createRadialGradient(CX, CY, R * 0.85, CX, CY, coronaR);
					corona.addColorStop(0, `rgba(255, 76, 24, ${(0.42 + smoothEnergy * 0.28).toFixed(3)})`);
					corona.addColorStop(0.45, `rgba(185, 22, 14, ${(0.22 + smoothEnergy * 0.2).toFixed(3)})`);
					corona.addColorStop(1, 'rgba(0, 0, 0, 0)');
					ctx.fillStyle = corona;
					ctx.beginPath();
					ctx.arc(CX, CY, coronaR, 0, Math.PI * 2);
					ctx.fill();

					// Project all active crosses into back-hemisphere vs front-hemisphere
					interface ProjectedCross {
						bx: number;
						by: number;
						nz: number;
						angle: number;
						h: number;
						w: number;
						alpha: number;
					}
					const backCrosses: ProjectedCross[] = [];
					const frontCrosses: ProjectedCross[] = [];

					for (let i = 0; i < MAX_CROSSES; i++) {
						const c = crossPool[i];
						if (!c.alive) continue;
						const u = c.age / c.duration;
						// Fast pop-up (0..0.14), luminous hold (0.14..0.62), smooth dissolve (0.62..1.0)
						const env =
							u < 0.14 ? u / 0.14 : u < 0.62 ? 1 : Math.max(0, 1 - (u - 0.62) / 0.38);
						if (env < 0.03) continue;

						const { nx, ny, nz } = projectSphere(c.lat, c.lon + rotAngle);
						const bx = CX + nx * R;
						const by = CY + ny * R;
						const angle = Math.atan2(nx, -ny) + c.tiltJitter;
						const radialLen = Math.hypot(nx, ny);
						const liveBoost = 0.85 + bandLevels[c.band] * 0.38;
						const h = c.maxHeight * (0.28 + env * 0.72) * liveBoost * (0.58 + 0.5 * radialLen);
						const w = c.width * (0.75 + env * 0.3);
						const alpha = Math.min(1, env * (0.85 + bandLevels[c.band] * 0.25));

						const item: ProjectedCross = { bx, by, nz, angle, h, w, alpha };
						if (nz < -0.05) {
							if (radialLen * R + h > R + 2) backCrosses.push(item);
						} else {
							frontCrosses.push(item);
						}
					}

					// 3) Back-hemisphere crosses silhouetted over the planetary horizon
					if (backCrosses.length > 0) {
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < backCrosses.length; i++) {
							const c = backCrosses[i];
							drawEvaCrucifix(ctx, c.bx, c.by, c.angle, c.h, c.w, c.alpha * 0.85);
						}
						ctx.restore();
					}

					// 4) Revolving 3D LCL-covered Earth
					ctx.save();
					ctx.beginPath();
					ctx.arc(CX, CY, R, 0, Math.PI * 2);
					ctx.clip();

					// Base 3D-lit molten crimson LCL ocean
					const sphereGrad = ctx.createRadialGradient(
						CX - R * 0.35,
						CY - R * 0.34,
						R * 0.08,
						CX,
						CY,
						R * 1.06
					);
					sphereGrad.addColorStop(0, '#f2581c');
					sphereGrad.addColorStop(0.28, '#cc2212');
					sphereGrad.addColorStop(0.64, '#92110c');
					sphereGrad.addColorStop(0.88, '#480708');
					sphereGrad.addColorStop(1, '#1c0204');
					ctx.fillStyle = sphereGrad;
					ctx.fillRect(CX - R, CY - R, R * 2, R * 2);

					// Subtle liquid LCL swirls
					for (let p = 0; p < LCL_SWIRLS.length; p++) {
						const sw = LCL_SWIRLS[p];
						const { nx, ny, nz } = projectSphere(sw.lat, sw.lon + rotAngle);
						if (nz <= -0.1) continue;
						const px = CX + nx * R;
						const py = CY + ny * R;
						const vis = Math.min(1, (nz + 0.1) * 1.1);
						const rx = sw.rx * Math.max(0.2, nz);
						const ry = sw.ry * (0.65 + Math.max(0.2, nz) * 0.35);
						const pg = ctx.createRadialGradient(px, py, 0.5, px, py, Math.max(rx, ry));
						if (sw.hot) {
							pg.addColorStop(0, `rgba(255, 132, 34, ${(0.34 * vis).toFixed(3)})`);
							pg.addColorStop(1, 'rgba(200, 32, 14, 0)');
						} else {
							pg.addColorStop(0, `rgba(74, 6, 8, ${(0.42 * vis).toFixed(3)})`);
							pg.addColorStop(1, 'rgba(74, 6, 8, 0)');
						}
						ctx.save();
						ctx.translate(px, py);
						ctx.rotate(sw.rot);
						ctx.scale(1, ry / Math.max(0.1, rx));
						ctx.fillStyle = pg;
						ctx.beginPath();
						ctx.arc(0, 0, rx, 0, Math.PI * 2);
						ctx.fill();
						ctx.restore();
					}

					// Real Earth Continents submerged & stained beneath the crimson LCL sea
					ctx.fillStyle = 'rgba(66, 8, 10, 0.72)';
					ctx.strokeStyle = 'rgba(255, 126, 48, 0.38)';
					ctx.lineWidth = 0.75;
					for (let ci = 0; ci < CONTINENTS_RAD.length; ci++) {
						const poly = CONTINENTS_RAD[ci];
						let visiblePts = 0;
						const pts: Array<[number, number]> = [];
						for (let pi = 0; pi < poly.length; pi++) {
							const [lon, lat] = poly[pi];
							const { nx, ny, nz } = projectSphere(lat, lon + rotAngle);
							if (nz > -0.15) visiblePts++;
							// Clamp back-facing vertices gently onto the planetary limb so polygons never invert
							if (nz >= 0) {
								pts.push([CX + nx * R, CY + ny * R]);
							} else {
								const len = Math.max(0.001, Math.hypot(nx, ny));
								pts.push([CX + (nx / len) * R, CY + (ny / len) * R]);
							}
						}
						if (visiblePts < 3) continue;
						ctx.beginPath();
						ctx.moveTo(pts[0][0], pts[0][1]);
						for (let pi = 1; pi < pts.length; pi++) {
							ctx.lineTo(pts[pi][0], pts[pi][1]);
						}
						ctx.closePath();
						ctx.fill();
						ctx.stroke();
					}

					// Floating pink-red / white soul dots dotting the LCL sea (matching EoE reference)
					for (let s = 0; s < SOUL_DOTS.length; s++) {
						const dot = SOUL_DOTS[s];
						const { nx, ny, nz } = projectSphere(dot.lat, dot.lon + rotAngle);
						if (nz <= 0.02) continue;
						const dx = CX + nx * R;
						const dy = CY + ny * R;
						const lvl = bandLevels[dot.band];
						const tw = 0.5 + 0.5 * Math.sin(tSec * 4.2 + dot.phase);
						const alpha = (0.18 + tw * 0.32 + lvl * 0.48) * Math.min(1, nz * 1.4);
						ctx.fillStyle = `rgba(255, 198, 212, ${Math.min(0.95, alpha).toFixed(3)})`;
						ctx.beginPath();
						ctx.arc(dx, dy, dot.r * (0.75 + lvl * 0.55), 0, Math.PI * 2);
						ctx.fill();
					}

					// Subtle rotating latitude/longitude tactical lines
					ctx.strokeStyle = `rgba(255, 168, 72, ${(0.08 + smoothEnergy * 0.06).toFixed(3)})`;
					ctx.lineWidth = 0.55;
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

					// 3D night-side terminator shadow
					const shadeGrad = ctx.createRadialGradient(
						CX - R * 0.34,
						CY - R * 0.32,
						R * 0.25,
						CX + R * 0.16,
						CY + R * 0.16,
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
					rimGrad.addColorStop(0.7, `rgba(255, 118, 34, ${(0.26 + smoothEnergy * 0.2).toFixed(3)})`);
					rimGrad.addColorStop(1, `rgba(255, 198, 92, ${(0.64 + smoothEnergy * 0.24).toFixed(3)})`);
					ctx.fillStyle = rimGrad;
					ctx.beginPath();
					ctx.arc(CX, CY, R, 0, Math.PI * 2);
					ctx.fill();

					ctx.restore();

					// 5) Front-hemisphere sculptural white-mint EoE crosses popping up from Earth's regions
					if (frontCrosses.length > 0) {
						frontCrosses.sort((a, b) => a.nz - b.nz);
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < frontCrosses.length; i++) {
							const c = frontCrosses[i];
							drawEvaCrucifix(ctx, c.bx, c.by, c.angle, c.h, c.w, c.alpha);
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
			aria-label="Third Impact Revolving LCL Earth Audio Visualizer"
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
