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

	// Detailed real Earth continental & island outlines [lonDeg, latDeg] submerged under the crimson LCL sea
	const CONTINENTS_DEG: Array<Array<[number, number]>> = [
		// North America (Alaska, Hudson Bay, Florida, Gulf of Mexico, Baja)
		[
			[-168, 65], [-162, 70], [-142, 70], [-126, 70], [-110, 68], [-95, 69], [-82, 65],
			[-90, 62], [-94, 58], [-88, 55], [-80, 52], [-78, 58], [-76, 62], [-66, 60],
			[-60, 54], [-55, 51], [-61, 46], [-66, 44], [-71, 41], [-75, 35], [-80, 31],
			[-80, 25], [-82, 25], [-83, 29], [-89, 30], [-94, 29], [-97, 26], [-97, 20],
			[-92, 18], [-88, 21], [-87, 17], [-83, 15], [-83, 10], [-78, 8], [-80, 7],
			[-85, 10], [-92, 15], [-98, 16], [-105, 19], [-109, 25], [-114, 31], [-112, 27],
			[-110, 23], [-113, 26], [-117, 32], [-121, 35], [-124, 41], [-124, 48], [-129, 53],
			[-136, 58], [-146, 61], [-154, 58], [-162, 55], [-166, 60]
		],
		// Cuba & Hispaniola
		[[-84, 22], [-79, 23], [-74, 20], [-77, 19], [-82, 21]],
		// Greenland
		[
			[-52, 60], [-44, 60], [-36, 65], [-22, 70], [-18, 76], [-22, 82], [-38, 83],
			[-56, 81], [-68, 76], [-58, 71], [-53, 66]
		],
		// Iceland
		[[-24, 64], [-18, 66], [-13, 65], [-16, 63], [-22, 63]],
		// South America
		[
			[-78, 9], [-74, 11], [-68, 11], [-62, 10], [-54, 6], [-50, 1], [-44, -2],
			[-35, -6], [-35, -10], [-39, -15], [-40, -21], [-44, -23], [-49, -28], [-53, -34],
			[-58, -38], [-64, -42], [-66, -47], [-68, -54], [-72, -55], [-75, -50], [-73, -41],
			[-72, -33], [-70, -20], [-76, -14], [-81, -5], [-80, 1], [-78, 6]
		],
		// UK & Ireland
		[[-6, 50], [-3, 53], [-5, 57], [-2, 58], [1, 53], [1, 51], [-3, 50]],
		[[-10, 52], [-9, 54], [-6, 55], [-6, 52]],
		// Eurasia (Iberia, Italy, Greece, Scandinavia, Siberia, Arabia, India, SE Asia, Kamchatka)
		[
			[-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [9, 57], [11, 55],
			[6, 59], [5, 62], [14, 68], [24, 71], [30, 70], [26, 65], [21, 61], [28, 60],
			[22, 56], [19, 54], [32, 66], [42, 68], [58, 70], [72, 73], [92, 76], [112, 74],
			[136, 72], [162, 69], [178, 66], [168, 61], [160, 56], [156, 51], [158, 58],
			[148, 59], [140, 54], [141, 48], [135, 43], [130, 40], [129, 35], [126, 35],
			[125, 39], [121, 39], [118, 38], [122, 35], [122, 30], [119, 25], [114, 22],
			[108, 21], [109, 15], [107, 10], [103, 11], [100, 13], [102, 7], [104, 2],
			[101, 4], [98, 12], [96, 17], [92, 22], [87, 21], [82, 16], [79, 9], [76, 9],
			[73, 18], [69, 23], [66, 25], [58, 25], [52, 27], [48, 30], [51, 25], [56, 24],
			[59, 22], [54, 17], [45, 13], [42, 14], [39, 21], [35, 28], [33, 30], [35, 34],
			[36, 37], [28, 37], [26, 40], [23, 38], [20, 40], [15, 44], [18, 40], [15, 38],
			[12, 42], [9, 44], [5, 43], [1, 41], [-2, 37], [-6, 36]
		],
		// Sri Lanka
		[[80, 9], [82, 7], [80, 6], [79, 8]],
		// Japan (Honshu, Hokkaido, Kyushu)
		[[130, 31], [132, 33], [135, 34], [139, 35], [141, 38], [141, 41], [139, 40], [136, 37], [132, 34]],
		[[140, 42], [143, 44], [145, 43], [142, 41]],
		// Taiwan & Philippines
		[[120, 22], [122, 25], [121, 25], [120, 23]],
		[[120, 18], [122, 18], [124, 13], [126, 7], [123, 7], [121, 13]],
		// Sumatra, Java, Borneo, New Guinea
		[[95, 5], [99, 2], [105, -5], [103, -6], [98, 0]],
		[[106, -6], [114, -8], [113, -8.5], [105, -7]],
		[[109, 2], [115, 6], [119, 4], [117, -3], [111, -3]],
		[[131, -1], [141, -3], [150, -10], [146, -9], [138, -7], [133, -4]],
		// Africa (Gibraltar, Horn, Gulf of Guinea, Cape)
		[
			[-17, 15], [-16, 21], [-12, 28], [-6, 35], [3, 37], [11, 37], [11, 33], [18, 31],
			[25, 32], [32, 31], [34, 27], [38, 20], [43, 12], [51, 12], [49, 6], [42, 0],
			[40, -7], [40, -15], [35, -24], [30, -31], [24, -34], [18, -34], [15, -26],
			[12, -16], [12, -6], [9, 2], [4, 5], [-4, 5], [-10, 6], [-15, 11]
		],
		// Madagascar
		[[44, -25], [47, -25], [50, -14], [49, -12], [46, -16], [43, -21]],
		// Australia & Tasmania
		[
			[114, -22], [119, -20], [124, -15], [130, -12], [136, -12], [137, -15], [141, -17],
			[142, -11], [145, -15], [150, -22], [153, -27], [150, -37], [144, -38], [138, -35],
			[132, -32], [124, -34], [115, -34], [114, -27]
		],
		[[145, -41], [148, -41], [147, -43], [145, -43]],
		// New Zealand
		[[173, -35], [178, -38], [175, -41], [173, -39]],
		[[167, -46], [171, -44], [174, -41], [170, -43], [166, -45]],
		// Antarctica
		[
			[-180, -72], [-150, -75], [-120, -74], [-90, -72], [-62, -65], [-55, -72],
			[-30, -75], [0, -70], [30, -69], [60, -68], [90, -66], [120, -67], [150, -69],
			[180, -72], [180, -88], [-180, -88]
		]
	];

	// Major mountain / tectonic ridges [lonDeg, latDeg] for subtle inland geographic relief
	const RIDGES_DEG: Array<Array<[number, number]>> = [
		// Rockies
		[[-132, 58], [-120, 50], [-112, 43], [-107, 36], [-102, 26]],
		// Andes
		[[-76, 5], [-77, -6], [-70, -18], [-69, -32], [-72, -46]],
		// Himalayas & Tibetan Plateau
		[[68, 36], [78, 33], [88, 28], [98, 28], [103, 33]],
		// East African Rift
		[[39, 9], [36, 0], [34, -10], [34, -18]],
		// Alps & Ural
		[[6, 46], [12, 47], [16, 47]],
		[[60, 66], [59, 58], [58, 52]]
	];

	// High-res equirectangular texture (1024x512, baked once) + 2x supersampled sphere LUT for razor-sharp coastlines
	const TEX_W = 1024;
	const TEX_H = 512;
	const PLANET_SCALE = 2;
	const MOON_X = W * 0.85;
	const MOON_Y = H * 0.2;
	const MOON_R = 14;

	/** Pre-render a realistic Evangelion blood-streaked Moon at 3x supersampling */
	function bakeMoonCanvas(): HTMLCanvasElement {
		const scale = 3;
		const pad = 8;
		const size = (MOON_R + pad) * 2 * scale;
		const cx = size * 0.5;
		const cy = size * 0.5;
		const r = MOON_R * scale;

		const c = document.createElement('canvas');
		c.width = size;
		c.height = size;
		const g = c.getContext('2d')!;

		// Subtle distant lunar glow
		const halo = g.createRadialGradient(cx, cy, r * 0.88, cx, cy, r + pad * scale);
		halo.addColorStop(0, 'rgba(185, 194, 210, 0.22)');
		halo.addColorStop(0.5, 'rgba(115, 122, 138, 0.06)');
		halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
		g.fillStyle = halo;
		g.beginPath();
		g.arc(cx, cy, r + pad * scale, 0, Math.PI * 2);
		g.fill();

		g.save();
		g.beginPath();
		g.arc(cx, cy, r, 0, Math.PI * 2);
		g.clip();

		// Realistic 3D-lit lunar regolith base (sunlit upper-left matching Earth's sunlight!)
		const baseGrad = g.createRadialGradient(cx - r * 0.3, cy - r * 0.28, r * 0.08, cx, cy, r * 1.15);
		baseGrad.addColorStop(0, '#d8dadf');
		baseGrad.addColorStop(0.42, '#a4a7ae');
		baseGrad.addColorStop(0.78, '#62666e');
		baseGrad.addColorStop(1, '#26282e');
		g.fillStyle = baseGrad;
		g.fillRect(cx - r, cy - r, r * 2, r * 2);

		// Multi-layered basaltic maria (Oceanus Procellarum, Mare Imbrium, Serenitatis, Tranquillitatis)
		const maria: Array<[number, number, number, number, number, number]> = [
			[-0.38, -0.14, 0.36, 0.42, -0.25, 0.44],
			[-0.16, -0.34, 0.28, 0.24, 0.2, 0.46],
			[0.14, -0.26, 0.22, 0.22, -0.1, 0.42],
			[0.34, -0.06, 0.24, 0.2, 0.3, 0.44],
			[0.48, -0.22, 0.16, 0.14, 0.1, 0.38],
			[-0.22, 0.18, 0.24, 0.18, -0.3, 0.32],
			[0.18, 0.12, 0.2, 0.16, 0.15, 0.34]
		];
		for (const [mx, my, rx, ry, rot, a] of maria) {
			const px = cx + mx * r;
			const py = cy + my * r;
			const mg = g.createRadialGradient(px, py, 1, px, py, rx * r);
			mg.addColorStop(0, `rgba(42, 45, 52, ${a})`);
			mg.addColorStop(0.62, `rgba(56, 60, 68, ${a * 0.65})`);
			mg.addColorStop(1, 'rgba(56, 60, 68, 0)');
			g.save();
			g.translate(px, py);
			g.rotate(rot);
			g.scale(1, ry / rx);
			g.fillStyle = mg;
			g.beginPath();
			g.arc(0, 0, rx * r, 0, Math.PI * 2);
			g.fill();
			g.restore();
		}

		// Fine mottled regolith noise & shadowed impact craters
		for (let i = 0; i < 65; i++) {
			const a = prand(i * 9.1 + 1) * Math.PI * 2;
			const d = Math.sqrt(prand(i * 5.3 + 2)) * r * 0.92;
			const x = cx + Math.cos(a) * d;
			const y = cy + Math.sin(a) * d;
			const cr = (0.45 + prand(i * 13.7) * 1.9) * scale;
			// Shadowed inner floor + sunlit opposite rim
			g.fillStyle = 'rgba(28, 30, 36, 0.32)';
			g.beginPath();
			g.arc(x - 0.4 * scale, y - 0.4 * scale, cr, 0, Math.PI * 2);
			g.fill();
			g.fillStyle = 'rgba(225, 228, 236, 0.24)';
			g.beginPath();
			g.arc(x + 0.35 * scale, y + 0.35 * scale, cr * 0.72, 0, Math.PI * 2);
			g.fill();
		}

		// Faint Tycho southern crater bright ejecta rays
		const tychoX = cx + r * 0.08;
		const tychoY = cy + r * 0.56;
		g.strokeStyle = 'rgba(232, 236, 244, 0.18)';
		g.lineWidth = 0.75 * scale;
		for (let ri = 0; ri < 7; ri++) {
			const ang = -2.6 + ri * 0.42;
			const len = (0.28 + prand(ri * 17.3) * 0.48) * r;
			g.beginPath();
			g.moveTo(tychoX, tychoY);
			g.lineTo(tychoX + Math.cos(ang) * len, tychoY + Math.sin(ang) * len);
			g.stroke();
		}

		// Sleeker, sharper diagonal crimson blood streak (from ~11 o'clock to ~4 o'clock)
		g.save();
		g.translate(cx + r * 0.08, cy - r * 0.02);
		g.rotate(-0.64);
		const bandW = r * 0.24;
		const bandH = r * 2.4;

		// Tight feathered crimson edge
		const edgeGrad = g.createLinearGradient(-bandW * 0.75, 0, bandW * 0.75, 0);
		edgeGrad.addColorStop(0, 'rgba(130, 10, 6, 0)');
		edgeGrad.addColorStop(0.24, 'rgba(162, 16, 8, 0.72)');
		edgeGrad.addColorStop(0.5, 'rgba(116, 6, 4, 0.92)');
		edgeGrad.addColorStop(0.76, 'rgba(162, 16, 8, 0.72)');
		edgeGrad.addColorStop(1, 'rgba(130, 10, 6, 0)');
		g.fillStyle = edgeGrad;
		g.fillRect(-bandW * 0.75, -bandH * 0.5, bandW * 1.5, bandH);

		// Organic uneven blood smear core
		const coreGrad = g.createLinearGradient(0, -r, 0, r);
		coreGrad.addColorStop(0, 'rgba(196, 30, 10, 0.92)');
		coreGrad.addColorStop(0.45, 'rgba(128, 8, 5, 0.95)');
		coreGrad.addColorStop(1, 'rgba(98, 5, 5, 0.92)');
		g.fillStyle = coreGrad;
		g.beginPath();
		g.moveTo(-bandW * 0.42, -r * 1.15);
		for (let s = 0; s <= 14; s++) {
			const yy = -r * 1.15 + (s / 14) * r * 2.3;
			const wob = (prand(s * 7.3 + 2) - 0.5) * bandW * 0.24;
			g.lineTo(-bandW * 0.4 + wob, yy);
		}
		for (let s = 14; s >= 0; s--) {
			const yy = -r * 1.15 + (s / 14) * r * 2.3;
			const wob = (prand(s * 11.9 + 5) - 0.5) * bandW * 0.24;
			g.lineTo(bandW * 0.4 + wob, yy);
		}
		g.closePath();
		g.fill();
		g.restore();

		// 3D lunar limb terminator vignette
		const vig = g.createRadialGradient(cx - r * 0.26, cy - r * 0.24, r * 0.42, cx, cy, r);
		vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
		vig.addColorStop(0.75, 'rgba(0, 0, 0, 0.22)');
		vig.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
		g.fillStyle = vig;
		g.fillRect(cx - r, cy - r, r * 2, r * 2);

		g.restore();
		return c;
	}

	/** Bake the high-detail LCL-covered Earth equirectangular texture ONCE into an offscreen 512x256 canvas */
	function bakeEarthTexture(): Uint8ClampedArray {
		const c = document.createElement('canvas');
		c.width = TEX_W;
		c.height = TEX_H;
		const g = c.getContext('2d')!;

		const lonToX = (lonDeg: number) => ((lonDeg + 180) / 360) * TEX_W;
		const latToY = (latDeg: number) => ((90 - latDeg) / 180) * TEX_H;

		// 1) Rich molten crimson LCL ocean base
		const bg = g.createLinearGradient(0, 0, 0, TEX_H);
		bg.addColorStop(0, '#a8180e');
		bg.addColorStop(0.35, '#d42e12');
		bg.addColorStop(0.5, '#e24416');
		bg.addColorStop(0.65, '#c82410');
		bg.addColorStop(1, '#8c100c');
		g.fillStyle = bg;
		g.fillRect(0, 0, TEX_W, TEX_H);

		// 2) Seamless liquid LCL swirls wrapped across 0..TEX_W
		for (let i = 0; i < 40; i++) {
			const x = prand(i * 6.1 + 3) * TEX_W;
			const y = (0.08 + prand(i * 11.3 + 5) * 0.84) * TEX_H;
			const rx = (18 + prand(i * 15.7) * 42) * 2;
			const ry = (7 + prand(i * 17.9) * 18) * 2;
			const hot = prand(i * 23.3) > 0.45;
			for (const off of [-TEX_W, 0, TEX_W]) {
				const sx = x + off;
				if (sx + rx < 0 || sx - rx > TEX_W) continue;
				const sg = g.createRadialGradient(sx, y, 1, sx, y, rx);
				if (hot) {
					sg.addColorStop(0, 'rgba(255, 146, 36, 0.36)');
					sg.addColorStop(1, 'rgba(220, 48, 16, 0)');
				} else {
					sg.addColorStop(0, 'rgba(72, 6, 8, 0.42)');
					sg.addColorStop(1, 'rgba(72, 6, 8, 0)');
				}
				g.save();
				g.translate(sx, y);
				g.scale(1, ry / rx);
				g.fillStyle = sg;
				g.beginPath();
				g.arc(0, 0, rx, 0, Math.PI * 2);
				g.fill();
				g.restore();
			}
		}

		// 3) Detailed Earth continents & islands with soft coastal shelf + crisp glowing shoreline
		for (let ci = 0; ci < CONTINENTS_DEG.length; ci++) {
			const poly = CONTINENTS_DEG[ci];
			if (poly.length < 3) continue;
			g.beginPath();
			g.moveTo(lonToX(poly[0][0]), latToY(poly[0][1]));
			for (let pi = 1; pi < poly.length; pi++) {
				g.lineTo(lonToX(poly[pi][0]), latToY(poly[pi][1]));
			}
			g.closePath();
			g.fillStyle = 'rgba(54, 6, 9, 0.82)';
			g.fill();
			g.strokeStyle = 'rgba(255, 118, 38, 0.34)';
			g.lineWidth = 4.6;
			g.stroke();
			g.strokeStyle = 'rgba(255, 174, 86, 0.76)';
			g.lineWidth = 1.6;
			g.stroke();
		}

		// 5) Inland mountain / tectonic relief ridges
		g.strokeStyle = 'rgba(255, 154, 72, 0.36)';
		g.lineWidth = 2.2;
		g.lineCap = 'round';
		for (let ri = 0; ri < RIDGES_DEG.length; ri++) {
			const ridge = RIDGES_DEG[ri];
			g.beginPath();
			g.moveTo(lonToX(ridge[0][0]), latToY(ridge[0][1]));
			for (let pi = 1; pi < ridge.length; pi++) {
				g.lineTo(lonToX(ridge[pi][0]), latToY(ridge[pi][1]));
			}
			g.stroke();
		}

		return g.getImageData(0, 0, TEX_W, TEX_H).data;
	}

	/** Precompute exact 3D sphere lookup tables at 2x resolution for crisp, zero-artifact, 60 FPS rotation */
	function buildSphereLUT() {
		const rPx = R * PLANET_SCALE;
		const size = rPx * 2;
		const maxPix = size * size;
		const dstOff = new Int32Array(maxPix);
		const rowOff = new Int32Array(maxPix);
		const lon0 = new Int32Array(maxPix);
		const shade = new Float32Array(maxPix);
		const rimR = new Float32Array(maxPix);
		const rimG = new Float32Array(maxPix);
		const rimB = new Float32Array(maxPix);
		const alpha = new Uint8Array(maxPix);

		// Sunlight vector from upper-left
		const lx = -0.52;
		const ly = -0.48;
		const lz = 0.706;
		let count = 0;

		for (let iy = 0; iy < size; iy++) {
			const ny = (iy + 0.5 - rPx) / rPx;
			for (let ix = 0; ix < size; ix++) {
				const nx = (ix + 0.5 - rPx) / rPx;
				const r2 = nx * nx + ny * ny;
				if (r2 >= 1) continue;
				const nz = Math.sqrt(1 - r2);
				// Invert axial tilt to get sphere-local (x0, y0, z0); negate y0 so North (+lat) is UP
				const y0 = ny * COS_T + nz * SIN_T;
				const z0 = -ny * SIN_T + nz * COS_T;
				const lat = -Math.asin(Math.max(-1, Math.min(1, y0)));
				const lon = Math.atan2(nx, z0); // -pi..pi

				const ty = Math.max(0, Math.min(TEX_H - 1, Math.floor((0.5 - lat / Math.PI) * TEX_H)));
				const tx = (((Math.floor((lon / (Math.PI * 2) + 0.5) * TEX_W)) % TEX_W) + TEX_W) % TEX_W;

				const dot = Math.max(0, nx * lx + ny * ly + nz * lz);
				const fresnel = Math.pow(1 - nz, 3.0);
				const edgeDist = (1 - Math.sqrt(r2)) * rPx;

				dstOff[count] = (iy * size + ix) * 4;
				rowOff[count] = ty * TEX_W;
				lon0[count] = tx;
				shade[count] = 0.24 + dot * 0.96;
				rimR[count] = fresnel * 245;
				rimG[count] = fresnel * 140;
				rimB[count] = fresnel * 52;
				alpha[count] = edgeDist >= 1 ? 255 : Math.max(0, Math.min(255, Math.round(edgeDist * 255)));
				count++;
			}
		}

		return {
			size,
			count,
			dstOff: dstOff.subarray(0, count),
			rowOff: rowOff.subarray(0, count),
			lon0: lon0.subarray(0, count),
			shade: shade.subarray(0, count),
			rimR: rimR.subarray(0, count),
			rimG: rimG.subarray(0, count),
			rimB: rimB.subarray(0, count),
			alpha: alpha.subarray(0, count)
		};
	}

	// Floating pink-red/white soul dots drifting across the crimson LCL ocean (matching EoE reference)
	const SOUL_DOTS = Array.from({ length: 110 }, (_, i) => ({
		lat: (prand(i * 4.7 + 1) - 0.5) * Math.PI * 0.92,
		lon: prand(i * 8.3 + 2) * Math.PI * 2,
		r: 0.65 + prand(i * 13.1) * 1.15,
		phase: prand(i * 19.7) * Math.PI * 2,
		band: i % 32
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
		crossRatio: number; // intersection height ratio along vertical shaft (0.64..0.85)
		armRatio: number; // horizontal crossbar half-span ratio (0.15..0.30)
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
		crossRatio: 0.77,
		armRatio: 0.22,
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

	/** Project spherical (lat, lon) onto tilted 3D unit vector (nx, ny, nz) with North (+lat) UP */
	function projectSphere(lat: number, lon: number): { nx: number; ny: number; nz: number } {
		const cl = Math.cos(lat);
		const x0 = cl * Math.sin(lon);
		const y0 = -Math.sin(lat);
		const z0 = cl * Math.cos(lon);
		const ny = y0 * COS_T - z0 * SIN_T;
		const nz = y0 * SIN_T + z0 * COS_T;
		return { nx: x0, ny, nz };
	}

	/** Draw an iconic EoE sculptural solid glowing white-mint crucifix with sharp top & varied proportions */
	function drawEvaCrucifix(
		ctx: CanvasRenderingContext2D,
		bx: number,
		by: number,
		angle: number,
		h: number,
		w: number,
		alpha: number,
		crossRatio: number,
		armRatio: number
	) {
		if (h < 4.5 || alpha < 0.03) return;
		const crossY = -h * crossRatio;
		const armHalf = Math.max(3.0, h * armRatio);
		const armThick = Math.max(0.85, w * 0.58);
		const midHalfW = Math.max(0.8, w * 0.54);
		const botHalfW = Math.max(0.42, w * 0.32);

		ctx.save();
		ctx.translate(bx, by);
		ctx.rotate(angle);

		// 1) Crisp emerald-mint outer halo silhouette with sharp apex
		const haloW = midHalfW * 2.3;
		const haloArmT = armThick * 2.05;
		ctx.fillStyle = `rgba(94, 255, 146, ${(alpha * 0.34).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW * 2.0, 1);
		ctx.lineTo(-haloW, crossY);
		ctx.lineTo(0, -(h + 2.8));
		ctx.lineTo(haloW, crossY);
		ctx.lineTo(botHalfW * 2.0, 1);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-(armHalf + 2.6), crossY);
		ctx.lineTo(-armHalf * 0.3, crossY - haloArmT);
		ctx.lineTo(armHalf * 0.3, crossY - haloArmT);
		ctx.lineTo(armHalf + 2.6, crossY);
		ctx.lineTo(armHalf * 0.3, crossY + haloArmT);
		ctx.lineTo(-armHalf * 0.3, crossY + haloArmT);
		ctx.closePath();
		ctx.fill();

		// 2) Solid luminous white-mint crucifix body with sharp pointed apex & arms
		ctx.fillStyle = `rgba(232, 255, 240, ${(alpha * 0.96).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW, 0);
		ctx.lineTo(-midHalfW, crossY);
		ctx.lineTo(0, -h);
		ctx.lineTo(midHalfW, crossY);
		ctx.lineTo(botHalfW, 0);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-armHalf, crossY);
		ctx.lineTo(-armHalf * 0.16, crossY - armThick);
		ctx.lineTo(armHalf * 0.16, crossY - armThick);
		ctx.lineTo(armHalf, crossY);
		ctx.lineTo(armHalf * 0.16, crossY + armThick);
		ctx.lineTo(-armHalf * 0.16, crossY + armThick);
		ctx.closePath();
		ctx.fill();

		// 3) Bright white-hot intersection spark at the crossbar center
		ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`;
		ctx.beginPath();
		ctx.arc(0, crossY, Math.max(0.85, w * 0.6), 0, Math.PI * 2);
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

		// Pre-baked equirectangular Earth texture + 3D sphere pixel LUT + blood-streaked Moon canvas
		const texData = bakeEarthTexture();
		const lut = buildSphereLUT();
		const moonCanvas = bakeMoonCanvas();
		const planetCanvas = document.createElement('canvas');
		planetCanvas.width = lut.size;
		planetCanvas.height = lut.size;
		const planetCtx = planetCanvas.getContext('2d');
		const planetImg = planetCtx ? planetCtx.createImageData(lut.size, lut.size) : null;

		// Real-time tempo (BPM) tracker from low-end onset intervals to drive planet revolution speed
		let prevBass = 0;
		let avgBassFlux = 0.04;
		let lastBeatMs = 0;
		let detectedBpm = 108;
		let beatKick = 0;
		const ibiHistory: number[] = [];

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
			c.crossRatio = 0.64 + Math.random() * 0.21;
			c.armRatio = 0.15 + Math.random() * 0.16;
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

			// Tempo (BPM) detection from bass/kick spectral flux
			const curBass =
				(bandLevels[0] + bandLevels[1] + bandLevels[2] + bandLevels[3] + bandLevels[4]) * 0.2;
			const bassFlux = Math.max(0, curBass - prevBass);
			prevBass = curBass;
			avgBassFlux += (bassFlux - avgBassFlux) * Math.min(1, dt * 3.5);
			beatKick = Math.max(0, beatKick - dt * 4.5);

			if (activeNode && frameEnergy > 0.04 && bassFlux > Math.max(0.035, avgBassFlux * 1.65)) {
				const ibiSec = (now - lastBeatMs) / 1000;
				if (ibiSec >= 0.28) {
					lastBeatMs = now;
					beatKick = 1;
					if (ibiSec <= 1.25) {
						ibiHistory.push(ibiSec);
						if (ibiHistory.length > 8) ibiHistory.shift();
						// Median inter-beat interval resists double/half-time jitter
						const sorted = [...ibiHistory].sort((a, b) => a - b);
						const medianIbi = sorted[sorted.length >> 1];
						const rawBpm = Math.max(55, Math.min(200, 60 / medianIbi));
						detectedBpm += (rawBpm - detectedBpm) * 0.25;
					}
				}
			}

			// Tie planet revolution speed directly to detected tempo (with calm drift on silence)
			const targetRotSpeed =
				frameEnergy > 0.03 ? (detectedBpm / 120) * 0.34 + beatKick * 0.06 : 0.09;
			rotAngle += dt * targetRotSpeed;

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

					// 1b) Distant blood-streaked Moon silhouette in upper-right deep space
					const moonDrawR = MOON_R + 8;
					ctx.imageSmoothingEnabled = true;
					ctx.imageSmoothingQuality = 'high';
					ctx.drawImage(
						moonCanvas,
						MOON_X - moonDrawR,
						MOON_Y - moonDrawR,
						moonDrawR * 2,
						moonDrawR * 2
					);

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
						crossRatio: number;
						armRatio: number;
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
						const radialLen = Math.hypot(nx, ny);
						// Exclude crosses within 30 degrees of the planet center (sin(30°) = 0.5) on the front face
						// and smoothly fade them out between 38° (0.62) and 30° (0.50) to prevent radial spin artifacts
						if (nz >= 0 && radialLen <= 0.5) continue;
						const centerFade = nz >= 0 ? Math.max(0, Math.min(1, (radialLen - 0.5) / 0.14)) : 1;

						const bx = CX + nx * R;
						const by = CY + ny * R;
						const angle = Math.atan2(nx, -ny) + c.tiltJitter;
						const liveBoost = 0.85 + bandLevels[c.band] * 0.38;
						const h = c.maxHeight * (0.28 + env * 0.72) * liveBoost * (0.62 + 0.46 * radialLen);
						const w = c.width * (0.72 + env * 0.28);
						const alpha = Math.min(1, env * centerFade * (0.85 + bandLevels[c.band] * 0.25));
						if (alpha < 0.03) continue;

						const item: ProjectedCross = {
							bx,
							by,
							nz,
							angle,
							h,
							w,
							alpha,
							crossRatio: c.crossRatio,
							armRatio: c.armRatio
						};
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
							drawEvaCrucifix(ctx, c.bx, c.by, c.angle, c.h, c.w, c.alpha * 0.85, c.crossRatio, c.armRatio);
						}
						ctx.restore();
					}

					// 4) Revolving 3D LCL-covered Earth (2x supersampled precomputed LUT blit — razor-sharp, 60 FPS)
					if (planetCtx && planetImg) {
						const dst = planetImg.data;
						const shift = (((Math.round((rotAngle / (Math.PI * 2)) * TEX_W)) % TEX_W) + TEX_W) % TEX_W;
						const mask = TEX_W - 1;
						const rimBoost = 0.85 + smoothEnergy * 0.45;
						const { count, dstOff, rowOff, lon0, shade, rimR, rimG, rimB, alpha } = lut;

						for (let k = 0; k < count; k++) {
							const tx = (lon0[k] - shift) & mask;
							const srcIdx = (rowOff[k] + tx) * 4;
							const dIdx = dstOff[k];
							const sh = shade[k];
							const r = texData[srcIdx] * sh + rimR[k] * rimBoost;
							const g = texData[srcIdx + 1] * sh + rimG[k] * rimBoost;
							const b = texData[srcIdx + 2] * sh + rimB[k] * rimBoost;
							dst[dIdx] = r > 255 ? 255 : r;
							dst[dIdx + 1] = g > 255 ? 255 : g;
							dst[dIdx + 2] = b > 255 ? 255 : b;
							dst[dIdx + 3] = alpha[k];
						}

						planetCtx.putImageData(planetImg, 0, 0);
						ctx.imageSmoothingEnabled = true;
						ctx.imageSmoothingQuality = 'high';
						ctx.drawImage(planetCanvas, CX - R, CY - R, R * 2, R * 2);
					}

					// Floating pink-red / white soul dots dotting the LCL sea
					for (let s = 0; s < SOUL_DOTS.length; s++) {
						const dot = SOUL_DOTS[s];
						const { nx, ny, nz } = projectSphere(dot.lat, dot.lon + rotAngle);
						if (nz <= 0.05) continue;
						const dx = CX + nx * R;
						const dy = CY + ny * R;
						const lvl = bandLevels[dot.band];
						const tw = 0.5 + 0.5 * Math.sin(tSec * 4.2 + dot.phase);
						const alpha = (0.18 + tw * 0.3 + lvl * 0.48) * Math.min(1, nz * 1.4);
						ctx.fillStyle = `rgba(255, 198, 212, ${Math.min(0.95, alpha).toFixed(3)})`;
						ctx.fillRect(dx - dot.r * 0.5, dy - dot.r * 0.5, dot.r * (1.2 + lvl * 0.6), dot.r * (1.2 + lvl * 0.6));
					}

					// 5) Front-hemisphere sculptural white-mint EoE crosses popping up from Earth's regions
					if (frontCrosses.length > 0) {
						frontCrosses.sort((a, b) => a.nz - b.nz);
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < frontCrosses.length; i++) {
							const c = frontCrosses[i];
							drawEvaCrucifix(ctx, c.bx, c.by, c.angle, c.h, c.w, c.alpha, c.crossRatio, c.armRatio);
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
