<svelte:options customElement={{ tag: 'eva-wings-visualizer', shadow: 'none' }} />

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
	const DOME_CY = H * 2.02;
	const DOME_R = H * 1.62;
	const MOON_Y = 21;
	const MOON_R = 13.5;
	const WING_ROOT_Y = 44;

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

	function prand(seed: number): number {
		const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
		return v - Math.floor(v);
	}

	function domeHorizonY(x: number): number {
		const dx = x - CX;
		const inside = DOME_R * DOME_R - dx * dx;
		return inside > 0 ? DOME_CY - Math.sqrt(inside) : H;
	}

	// Distant deep-space starfield above the LCL planetary dome
	const STARS = Array.from({ length: 68 }, (_, i) => {
		const x = prand(i * 3.7 + 1) * W;
		const maxY = Math.max(8, domeHorizonY(x) - 4);
		return {
			x,
			y: 2 + prand(i * 7.1 + 2) * maxY,
			r: 0.38 + prand(i * 11.3) * 0.72,
			phase: prand(i * 17.9) * Math.PI * 2,
			alpha: 0.16 + prand(i * 23.1) * 0.48
		};
	});

	// True 4-segment Forward Kinematics (FK) wing skeleton [P0(root), P1, P2, P3, P4(tip)]
	// Constant rigid segment ratios (L1 > L2 > L3 > L4) with 3 curling joints [shoulder, j1, j2, j3] (in degrees).
	// All 3 joints curl monotonically clockwise in one continuous spiral-accordion motion:
	//   open  (1.00): Extended sweeping Wings of Light (~10-18 deg gentle arch)
	//   bug   (0.45): Spider curling inward (~75-115 deg per joint, legs curling back toward center)
	//   lotus (0.00): Joints collapse completely into themselves (~176 deg accordion fold) into smaller overlapping wings
	type Pt = [number, number];
	type Angles4 = [number, number, number, number]; // [shoulderDeg, j1BendDeg, j2BendDeg, j3BendDeg]
	interface ArticulatedWing {
		root: Pt;
		lengths: [number, number, number, number];
		lotus: Angles4;
		bug: Angles4;
		open: Angles4;
		width: number;
		bandStart: number;
		bandEnd: number;
		phase: number;
	}

	const DEG2RAD = Math.PI / 180;

	const WINGS: ArticulatedWing[] = [
		// Pair 1 (topmost, hugs Black Moon -> horizontal upper blade — Sub-Bass)
		{
			root: [3, -2],
			lengths: [38, 34, 30, 24],
			lotus: [-82, 176, 184, 176],
			bug: [-82, 108, 92, 76],
			open: [-38, 18, 12, 6],
			width: 3.1,
			bandStart: 0,
			bandEnd: 3,
			phase: 0.0
		},
		// Pair 2 (upper-mid arching wing — Bass)
		{
			root: [4, -2],
			lengths: [48, 44, 38, 30],
			lotus: [-68, 176, 184, 176],
			bug: [-66, 106, 94, 80],
			open: [-24, 14, 12, 10],
			width: 3.5,
			bandStart: 3,
			bandEnd: 7,
			phase: 0.65
		},
		// Pair 3 (grand sweeping outer wing — Low-Mid)
		{
			root: [5, -1],
			lengths: [58, 52, 46, 38],
			lotus: [-54, 176, 184, 176],
			bug: [-48, 102, 94, 82],
			open: [-8, 12, 12, 12],
			width: 3.9,
			bandStart: 7,
			bandEnd: 12,
			phase: 1.3
		},
		// Pair 4 (mid-lower sweeping blade — Mid / Vocals)
		{
			root: [5, 0],
			lengths: [46, 42, 36, 28],
			lotus: [-40, 176, 184, 176],
			bug: [-30, 100, 92, 82],
			open: [8, 10, 10, 8],
			width: 3.5,
			bandStart: 12,
			bandEnd: 18,
			phase: 1.95
		},
		// Pair 5 (lower downward-sweeping blade — Upper-Mid)
		{
			root: [4, 1],
			lengths: [38, 34, 28, 22],
			lotus: [-26, 176, 184, 176],
			bug: [-14, 104, 92, 80],
			open: [26, 8, 8, 6],
			width: 3.1,
			bandStart: 18,
			bandEnd: 24,
			phase: 2.6
		},
		// Pair 6 (innermost steep downward V-blade -> horizontal bottom overlapping feather — Treble)
		{
			root: [4, 2],
			lengths: [32, 28, 24, 18],
			lotus: [-11, 176, 184, 176],
			bug: [2, 112, 92, 76],
			open: [44, 6, 6, 4],
			width: 2.8,
			bandStart: 24,
			bandEnd: 31,
			phase: 3.25
		}
	];

	function lerpNum(a: number, b: number, t: number): number {
		return a + (b - a) * t;
	}

	interface WingPose {
		pts: [Pt, Pt, Pt, Pt, Pt];
		bends: [number, number, number];
	}

	function evalWingSkeleton(
		wing: ArticulatedWing,
		openVal: number,
		bandLvl: number,
		tSec: number
	): WingPose {
		const c = Math.max(0, Math.min(1, openVal));
		let a0: number;
		let b1: number;
		let b2: number;
		let b3: number;
		if (c < 0.45) {
			const u = c / 0.45;
			const e = u * u * (3 - 2 * u);
			a0 = lerpNum(wing.lotus[0], wing.bug[0], e);
			b1 = lerpNum(wing.lotus[1], wing.bug[1], e);
			b2 = lerpNum(wing.lotus[2], wing.bug[2], e);
			b3 = lerpNum(wing.lotus[3], wing.bug[3], e);
		} else {
			const u = (c - 0.45) / 0.55;
			const e = u * u * (3 - 2 * u);
			a0 = lerpNum(wing.bug[0], wing.open[0], e);
			b1 = lerpNum(wing.bug[1], wing.open[1], e);
			b2 = lerpNum(wing.bug[2], wing.open[2], e);
			b3 = lerpNum(wing.bug[3], wing.open[3], e);
		}

		// Subtle organic angular tremor only when audio is active
		const tremor = bandLvl > 0.02 ? Math.sin(tSec * 3.8 + wing.phase) * bandLvl * 2.2 : 0;
		const r0 = (a0 + tremor) * DEG2RAD;
		const r1 = r0 + (b1 - tremor * 0.5) * DEG2RAD;
		const r2 = r1 + b2 * DEG2RAD;
		const r3 = r2 + b3 * DEG2RAD;

		// Slight natural compaction as joints collapse into themselves (0.76x collapsed -> 1.0x extended)
		const lenScale = 0.76 + 0.24 * Math.pow(c, 0.7);
		const L1 = wing.lengths[0] * lenScale;
		const L2 = wing.lengths[1] * lenScale;
		const L3 = wing.lengths[2] * lenScale;
		const L4 = wing.lengths[3] * lenScale;
		const p0: Pt = [wing.root[0], wing.root[1]];
		const p1: Pt = [p0[0] + Math.cos(r0) * L1, p0[1] + Math.sin(r0) * L1];
		const p2: Pt = [p1[0] + Math.cos(r1) * L2, p1[1] + Math.sin(r1) * L2];
		const p3: Pt = [p2[0] + Math.cos(r2) * L3, p2[1] + Math.sin(r2) * L3];
		const p4: Pt = [p3[0] + Math.cos(r3) * L4, p3[1] + Math.sin(r3) * L4];
		return { pts: [p0, p1, p2, p3, p4], bends: [b1, b2, b3] };
	}

	/**
	 * Draw one 4-segment articulated hollow-neon EoE Wing of Light:
	 * renders each rigid segment as a sleek miter-pointed hollow blade so acute 176 deg accordion folds
	 * collapse cleanly into overlapping sharp-tipped petals without twisting or blunt ends.
	 */
	function drawArticulatedWing(
		ctx: CanvasRenderingContext2D,
		side: -1 | 1,
		pose: WingPose,
		width: number,
		alpha: number,
		bandLvl: number,
		treble: number,
		tSec: number,
		phase: number
	) {
		const wPts: Pt[] = pose.pts.map(([x, y]) => [CX + side * x, WING_ROOT_Y + y]);
		const wScale = width * (0.68 + bandLvl * 0.36);
		const nodeW = [0.26, 0.72, 0.62, 0.46, 0.05];

		// Pinch blade width smoothly to a sharp point whenever a joint folds acutely (> 115 deg)
		const jointHalf = (idx: number): number => {
			const base = wScale * nodeW[idx];
			if (idx >= 1 && idx <= 3) {
				const bend = Math.abs(pose.bends[idx - 1]);
				const foldT = Math.max(0, Math.min(1, (bend - 115) / 61));
				return base * (1 - 0.74 * foldT);
			}
			return base;
		};

		// Trace all 4 rigid segments into one combined path for unified crimson bloom + vermilion/gold neon rails
		ctx.beginPath();
		for (let seg = 0; seg < 4; seg++) {
			const a = wPts[seg];
			const b = wPts[seg + 1];
			const dx = b[0] - a[0];
			const dy = b[1] - a[1];
			const len = Math.max(0.001, Math.hypot(dx, dy));
			const ux = dx / len;
			const uy = dy / len;
			const nx = -uy;
			const ny = ux;

			const hA = jointHalf(seg);
			const hB = jointHalf(seg + 1);
			const capA = seg === 0 ? 0 : Math.min(len * 0.25, hA * 0.7);
			const capB = seg === 3 ? 0 : Math.min(len * 0.25, hB * 0.9);

			const axTip = a[0] - ux * capA;
			const ayTip = a[1] - uy * capA;
			const bxTip = b[0] + ux * capB;
			const byTip = b[1] + uy * capB;

			ctx.moveTo(axTip, ayTip);
			ctx.lineTo(a[0] + nx * hA, a[1] + ny * hA);
			ctx.lineTo(b[0] + nx * hB, b[1] + ny * hB);
			ctx.lineTo(bxTip, byTip);
			ctx.lineTo(b[0] - nx * hB, b[1] - ny * hB);
			ctx.lineTo(a[0] - nx * hA, a[1] - ny * hA);
			ctx.closePath();
		}

		// 1) Dark hollow obsidian-crimson core (colors preserved identically)
		ctx.fillStyle = `rgba(62, 6, 2, ${(alpha * (0.34 + bandLvl * 0.14)).toFixed(3)})`;
		ctx.fill();

		// 2) Wide molten crimson outer neon bloom
		ctx.lineJoin = 'miter';
		ctx.miterLimit = 4;
		ctx.strokeStyle = `rgba(228, 22, 6, ${(alpha * 0.5).toFixed(3)})`;
		ctx.lineWidth = 3.4 + bandLvl * 1.9;
		ctx.stroke();

		// 3) Vivid vermilion-orange razor neon tube outline
		ctx.strokeStyle = `rgba(255, 74, 14, ${(alpha * 0.98).toFixed(3)})`;
		ctx.lineWidth = 1.35 + bandLvl * 0.45;
		ctx.stroke();

		// 4) Incandescent golden-amber crisp inner filament edge
		ctx.strokeStyle = `rgba(255, 224, 98, ${(alpha * (0.78 + bandLvl * 0.22)).toFixed(3)})`;
		ctx.lineWidth = 0.58;
		ctx.stroke();

		// 5) Organic crackling molten-gold plasma veins along the 4 straight angular segments when energized
		const veinAlpha = alpha * (0.28 + bandLvl * 0.68);
		if (veinAlpha > 0.14 && bandLvl > 0.08) {
			ctx.strokeStyle = `rgba(255, 240, 142, ${Math.min(1, veinAlpha).toFixed(3)})`;
			ctx.lineWidth = 0.5 + bandLvl * 0.42;
			ctx.beginPath();
			const subSteps = 4;
			for (let seg = 0; seg < 4; seg++) {
				const a = wPts[seg];
				const b = wPts[seg + 1];
				const dx = b[0] - a[0];
				const dy = b[1] - a[1];
				const len = Math.max(0.001, Math.hypot(dx, dy));
				const nx = -dy / len;
				const ny = dx / len;
				const segW = ((jointHalf(seg) + jointHalf(seg + 1)) * 0.5) * 0.55;

				for (let k = 0; k <= subSteps; k++) {
					const u = k / subSteps;
					const env = Math.sin(u * Math.PI);
					const jitter =
						Math.sin(tSec * (9.5 + treble * 6) + phase * 2.3 + seg * 3.7 + k * 2.1) *
						segW *
						env *
						(0.55 + bandLvl * 0.75);
					const px = a[0] + dx * u + nx * jitter;
					const py = a[1] + dy * u + ny * jitter;
					if (seg === 0 && k === 0) ctx.moveTo(px, py);
					else ctx.lineTo(px, py);
				}
			}
			ctx.stroke();

			// Hot white-gold spark flare at articulated joints on loud hits
			if (bandLvl > 0.42) {
				const jAlpha = Math.min(0.88, (bandLvl - 0.35) * 1.15);
				ctx.fillStyle = `rgba(255, 248, 204, ${jAlpha.toFixed(3)})`;
				for (let j = 1; j <= 3; j++) {
					ctx.beginPath();
					ctx.arc(wPts[j][0], wPts[j][1], 1.0 + bandLvl * 1.15, 0, Math.PI * 2);
					ctx.fill();
				}
			}
		}
	}

	/** Draw a slender, sharp-apex white-mint EoE crucifix */
	function drawSlenderCross(
		ctx: CanvasRenderingContext2D,
		x: number,
		y: number,
		h: number,
		w: number,
		alpha: number,
		crossRatio: number,
		armRatio: number,
		tilt: number,
		tintCyan = false
	) {
		if (h < 2.6 || alpha < 0.03) return;
		const crossY = -h * crossRatio;
		const armHalf = Math.max(1.4, h * armRatio);
		const armThick = Math.max(0.36, w * 0.48);
		const midHalfW = Math.max(0.4, w * 0.46);
		const botHalfW = Math.max(0.22, w * 0.25);

		ctx.save();
		ctx.translate(x, y);
		if (tilt !== 0) ctx.rotate(tilt);

		// Tight mint-emerald / cyan outer bloom
		ctx.fillStyle = tintCyan
			? `rgba(116, 255, 232, ${(alpha * 0.42).toFixed(3)})`
			: `rgba(112, 255, 184, ${(alpha * 0.34).toFixed(3)})`;
		ctx.beginPath();
		ctx.moveTo(-botHalfW * 2.1, 0.5);
		ctx.lineTo(-midHalfW * 2.2, crossY);
		ctx.lineTo(0, -(h + 1.5));
		ctx.lineTo(midHalfW * 2.2, crossY);
		ctx.lineTo(botHalfW * 2.1, 0.5);
		ctx.closePath();
		ctx.fill();

		ctx.beginPath();
		ctx.moveTo(-(armHalf + 1.3), crossY);
		ctx.lineTo(0, crossY - armThick * 1.9);
		ctx.lineTo(armHalf + 1.3, crossY);
		ctx.lineTo(0, crossY + armThick * 1.9);
		ctx.closePath();
		ctx.fill();

		// Blazing white-mint solid crucifix with sharp apex & arms
		ctx.fillStyle = `rgba(248, 255, 252, ${(alpha * 0.96).toFixed(3)})`;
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
		ctx.lineTo(0, crossY - armThick);
		ctx.lineTo(armHalf, crossY);
		ctx.lineTo(0, crossY + armThick);
		ctx.closePath();
		ctx.fill();

		ctx.restore();
	}

	/** Pre-render the film-density rose-LCL planetary dome, teal shadow column/halo, and 600-cross ambient carpet ONCE */
	function bakeDomeBackdrop(ctx: CanvasRenderingContext2D, dpr: number) {
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, W, H);

		ctx.save();
		ctx.beginPath();
		ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
		ctx.clip();

		// 1) Rich luminous rose-salmon LCL planetary dome
		const domeGrad = ctx.createLinearGradient(0, 92, 0, H);
		domeGrad.addColorStop(0, '#e07d86');
		domeGrad.addColorStop(0.16, '#ce5c6a');
		domeGrad.addColorStop(0.54, '#ad3f54');
		domeGrad.addColorStop(1, '#701d30');
		ctx.fillStyle = domeGrad;
		ctx.fillRect(0, 88, W, H - 88);

		// Soft mint-white horizon atmospheric mist along planetary limb
		const rimGrad = ctx.createRadialGradient(CX, DOME_CY, DOME_R - 16, CX, DOME_CY, DOME_R);
		rimGrad.addColorStop(0, 'rgba(210, 246, 238, 0)');
		rimGrad.addColorStop(0.68, 'rgba(210, 246, 238, 0.28)');
		rimGrad.addColorStop(1, 'rgba(238, 255, 250, 0.66)');
		ctx.fillStyle = rimGrad;
		ctx.beginPath();
		ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
		ctx.fill();

		// 2) Iconic teal-cyan central Anti-A.T. Field shadow column & elliptical pool
		const colGrad = ctx.createLinearGradient(CX, 108, CX, H);
		colGrad.addColorStop(0, 'rgba(34, 126, 138, 0.82)');
		colGrad.addColorStop(0.55, 'rgba(40, 142, 152, 0.68)');
		colGrad.addColorStop(1, 'rgba(32, 110, 124, 0.56)');
		ctx.fillStyle = colGrad;
		ctx.beginPath();
		ctx.moveTo(CX - 7, 108);
		ctx.lineTo(CX + 7, 108);
		ctx.lineTo(CX + 23, H);
		ctx.lineTo(CX - 23, H);
		ctx.closePath();
		ctx.fill();

		ctx.strokeStyle = 'rgba(52, 152, 162, 0.46)';
		ctx.lineWidth = 9.5;
		ctx.beginPath();
		ctx.ellipse(CX, 122, 48, 15.5, 0, 0, Math.PI * 2);
		ctx.stroke();

		// 3) Film-density ambient carpet of 600 slender white-mint crosses (far horizon -> foreground)
		const ambient: Array<{ x: number; y: number; d: number; i: number }> = [];
		for (let i = 0; i < 600; i++) {
			const x = prand(i * 3.1 + 1) * W;
			const hY = domeHorizonY(x);
			const d = Math.pow(prand(i * 7.3 + 2), 0.9);
			const y = hY + 1.5 + d * (H - hY + 2);
			ambient.push({ x, y, d, i });
		}
		ambient.sort((a, b) => a.d - b.d);

		for (let k = 0; k < ambient.length; k++) {
			const a = ambient[k];
			const persp = 0.22 + a.d * 0.86;
			const h = (5.2 + prand(a.i * 11.7) * 7.8) * persp;
			const w = (0.52 + prand(a.i * 13.1) * 0.4) * persp;
			const tilt = ((a.x - CX) / (W * 0.5)) * 0.16;
			drawSlenderCross(ctx, a.x, a.y, h, w, 0.34 + a.d * 0.26, 0.74, 0.22, tilt);
		}

		ctx.restore();
	}

	/** Draw closer, anatomically sculpted Gainax cel-shaded Lilith standing at the planetary horizon crest (Img 1) */
	function drawLilithFigure(ctx: CanvasRenderingContext2D, energy: number, resonance: number) {
		const fx = CX;
		const fy = 114;
		ctx.save();

		// 1) Iconic rose-crimson LCL splash / hip wings flanking her waist & submerged thighs (matching Img 1)
		const lclGrad = ctx.createRadialGradient(fx, fy + 4, 4, fx, fy + 4, 28 + energy * 8);
		lclGrad.addColorStop(0, `rgba(186, 48, 72, ${(0.82 + energy * 0.16).toFixed(3)})`);
		lclGrad.addColorStop(0.55, `rgba(154, 34, 58, ${(0.52 + resonance * 0.22).toFixed(3)})`);
		lclGrad.addColorStop(1, 'rgba(140, 26, 52, 0)');
		ctx.fillStyle = lclGrad;
		ctx.beginPath();
		ctx.ellipse(fx, fy + 4, 28 + energy * 8, 12 + energy * 4, 0, 0, Math.PI * 2);
		ctx.fill();

		// Feathered crimson hip-wing splashes billowing out from either side of her hips
		ctx.fillStyle = `rgba(176, 42, 68, ${(0.76 + energy * 0.18).toFixed(3)})`;
		for (const side of [-1, 1]) {
			ctx.beginPath();
			ctx.moveTo(fx + side * 4.5, fy + 1.5);
			ctx.quadraticCurveTo(fx + side * 14, fy - 4.5, fx + side * 21.5, fy + 1.5);
			ctx.quadraticCurveTo(fx + side * 23.5, fy + 7.5, fx + side * 16.5, fy + 10.5);
			ctx.quadraticCurveTo(fx + side * 10.5, fy + 11.2, fx + side * 5.2, fy + 8.5);
			ctx.closePath();
			ctx.fill();
		}

		// Subtle luminous rim halo behind head & outstretched arms on loud surges
		if (energy > 0.1) {
			ctx.save();
			ctx.globalCompositeOperation = 'lighter';
			const halo = ctx.createRadialGradient(fx, fy - 18, 2, fx, fy - 16, 24 + energy * 12);
			halo.addColorStop(0, `rgba(214, 255, 248, ${(energy * 0.34).toFixed(3)})`);
			halo.addColorStop(0.6, `rgba(255, 168, 184, ${(energy * 0.16).toFixed(3)})`);
			halo.addColorStop(1, 'rgba(255, 100, 120, 0)');
			ctx.fillStyle = halo;
			ctx.beginPath();
			ctx.arc(fx, fy - 16, 24 + energy * 12, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}

		// Warm Gainax porcelain-alabaster skin -> rose-plum horizon shading gradient
		const bodyGrad = ctx.createLinearGradient(fx, fy - 35, fx, fy + 18);
		bodyGrad.addColorStop(0.0, `rgba(244, 224, 220, ${(0.92 + energy * 0.08).toFixed(3)})`);
		bodyGrad.addColorStop(0.55, `rgba(226, 188, 188, ${(0.9 + energy * 0.08).toFixed(3)})`);
		bodyGrad.addColorStop(0.84, 'rgba(168, 128, 136, 0.85)');
		bodyGrad.addColorStop(1.0, 'rgba(66, 98, 108, 0.72)');
		ctx.fillStyle = bodyGrad;
		ctx.strokeStyle = 'rgba(64, 34, 46, 0.78)';
		ctx.lineWidth = 0.62;

		// 2) Full anatomically sculpted Lilith silhouette (~1.45x scale, head y=78 -> submerged thighs y=132)
		ctx.beginPath();
		// Top hairline -> chin-length flowing pale bob hair (right half)
		ctx.moveTo(fx, fy - 34.8);
		ctx.quadraticCurveTo(fx + 4.2, fy - 34.6, fx + 4.4, fy - 29.8);
		ctx.quadraticCurveTo(fx + 3.2, fy - 27.6, fx + 2.0, fy - 27.0);
		// Slender neck -> right shoulder -> outstretched arm (~48 deg) -> open hand
		ctx.lineTo(fx + 2.1, fy - 25.4);
		ctx.quadraticCurveTo(fx + 5.2, fy - 24.4, fx + 8.0, fy - 21.6);
		ctx.lineTo(fx + 14.5, fy - 15.2);
		ctx.lineTo(fx + 21.8, fy - 9.0);
		// Delicate open fingers
		ctx.lineTo(fx + 22.8, fy - 7.4);
		ctx.lineTo(fx + 21.0, fy - 6.9);
		ctx.lineTo(fx + 19.6, fy - 7.5);
		// Forearm underside -> elbow -> torso side -> narrow waist
		ctx.lineTo(fx + 13.0, fy - 13.0);
		ctx.lineTo(fx + 6.4, fy - 18.6);
		ctx.quadraticCurveTo(fx + 5.2, fy - 19.6, fx + 4.8, fy - 17.5);
		ctx.quadraticCurveTo(fx + 4.2, fy - 12.2, fx + 3.8, fy - 8.2);
		// Sculpted curved right hip & slender leg plunging into the teal sea
		ctx.quadraticCurveTo(fx + 7.2, fy - 1.8, fx + 7.0, fy + 6.4);
		ctx.quadraticCurveTo(fx + 6.6, fy + 13.0, fx + 5.2, fy + 18.2);
		ctx.lineTo(fx + 2.2, fy + 18.2);
		ctx.quadraticCurveTo(fx + 1.5, fy + 9.2, fx + 0.65, fy + 3.4);
		// Inner thigh apex -> left leg -> left hip
		ctx.lineTo(fx - 0.65, fy + 3.4);
		ctx.quadraticCurveTo(fx - 1.5, fy + 9.2, fx - 2.2, fy + 18.2);
		ctx.lineTo(fx - 5.2, fy + 18.2);
		ctx.quadraticCurveTo(fx - 6.6, fy + 13.0, fx - 7.0, fy + 6.4);
		ctx.quadraticCurveTo(fx - 7.2, fy - 1.8, fx - 3.8, fy - 8.2);
		// Left waist -> torso -> outstretched left arm -> open hand
		ctx.quadraticCurveTo(fx - 4.2, fy - 12.2, fx - 4.8, fy - 17.5);
		ctx.quadraticCurveTo(fx - 5.2, fy - 19.6, fx - 6.4, fy - 18.6);
		ctx.lineTo(fx - 13.0, fy - 13.0);
		ctx.lineTo(fx - 19.6, fy - 7.5);
		ctx.lineTo(fx - 21.0, fy - 6.9);
		ctx.lineTo(fx - 22.8, fy - 7.4);
		ctx.lineTo(fx - 21.8, fy - 9.0);
		ctx.lineTo(fx - 14.5, fy - 15.2);
		ctx.lineTo(fx - 8.0, fy - 21.6);
		// Left shoulder -> slender neck -> bob hair -> top of head
		ctx.quadraticCurveTo(fx - 5.2, fy - 24.4, fx - 2.1, fy - 25.4);
		ctx.lineTo(fx - 2.0, fy - 27.0);
		ctx.quadraticCurveTo(fx - 3.2, fy - 27.6, fx - 4.4, fy - 29.8);
		ctx.quadraticCurveTo(fx - 4.2, fy - 34.6, fx, fy - 34.8);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();

		// 3) Submerged dark-teal lower thighs blending cleanly into the Anti-A.T. Field shadow column
		ctx.fillStyle = 'rgba(26, 86, 98, 0.78)';
		for (const side of [-1, 1]) {
			ctx.beginPath();
			ctx.moveTo(fx + side * 6.5, fy + 7.2);
			ctx.quadraticCurveTo(fx + side * 6.2, fy + 13.2, fx + side * 5.1, fy + 18.2);
			ctx.lineTo(fx + side * 2.2, fy + 18.2);
			ctx.quadraticCurveTo(fx + side * 1.4, fy + 11.8, fx + side * 1.0, fy + 7.2);
			ctx.closePath();
			ctx.fill();
		}

		// 4) Subtle collarbone & ribcage cel shading
		ctx.strokeStyle = 'rgba(132, 92, 102, 0.45)';
		ctx.lineWidth = 0.48;
		ctx.beginPath();
		ctx.moveTo(fx - 3.4, fy - 23.0);
		ctx.quadraticCurveTo(fx, fy - 22.1, fx + 3.4, fy - 23.0);
		ctx.stroke();

		// 5) Iconic dark obsidian Chamber of Guf chest cavity centered beneath collarbones
		ctx.fillStyle = 'rgba(34, 18, 28, 0.94)';
		ctx.strokeStyle = 'rgba(220, 178, 178, 0.42)';
		ctx.lineWidth = 0.45;
		ctx.beginPath();
		ctx.arc(fx, fy - 20.6, 2.05, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();

		ctx.restore();
	}

	/** Subtle geometric octagonal Anti-A.T. Field shimmer expanding over the dome on strong transients */
	function drawAntiAtFieldOctagon(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, alpha: number) {
		if (alpha < 0.02) return;
		ctx.beginPath();
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
			const px = cx + Math.cos(a) * rx;
			const py = cy + Math.sin(a) * ry;
			if (i === 0) ctx.moveTo(px, py);
			else ctx.lineTo(px, py);
		}
		ctx.closePath();
		ctx.strokeStyle = `rgba(255, 168, 92, ${(alpha * 0.72).toFixed(3)})`;
		ctx.lineWidth = 1.05;
		ctx.stroke();
	}

	// Reverberating elliptical Anti-A.T. Field waves
	interface ReverbWave {
		alive: boolean;
		age: number;
		duration: number;
		strength: number;
		isTeal: boolean;
		hasOctagon: boolean;
	}
	const MAX_WAVES = 16;
	const waves: ReverbWave[] = Array.from({ length: MAX_WAVES }, () => ({
		alive: false,
		age: 0,
		duration: 1.8,
		strength: 0,
		isTeal: true,
		hasOctagon: false
	}));

	// Live popping bright crosses over the ambient carpet
	interface LiveCross {
		alive: boolean;
		x: number;
		y: number;
		depth: number;
		band: number;
		age: number;
		duration: number;
		maxH: number;
		width: number;
		crossRatio: number;
		armRatio: number;
		tilt: number;
	}
	const MAX_LIVE_CROSSES = 260;
	const crossPool: LiveCross[] = Array.from({ length: MAX_LIVE_CROSSES }, () => ({
		alive: false,
		x: 0,
		y: 0,
		depth: 0,
		band: 0,
		age: 0,
		duration: 1,
		maxH: 12,
		width: 0.9,
		crossRatio: 0.76,
		armRatio: 0.24,
		tilt: 0
	}));

	// Ascending human soul orbs (Chamber of Guf spiral streams flowing from the LCL sea into the Black Moon)
	interface SoulOrb {
		alive: boolean;
		t: number; // 0 (horizon) -> 1 (Black Moon)
		speed: number;
		startX: number;
		startY: number;
		swirlAmp: number;
		swirlFreq: number;
		phase: number;
		size: number;
		warm: boolean;
	}
	const MAX_SOULS = 96;
	const soulPool: SoulOrb[] = Array.from({ length: MAX_SOULS }, () => ({
		alive: false,
		t: 0,
		speed: 0.45,
		startX: CX,
		startY: 130,
		swirlAmp: 18,
		swirlFreq: 2.2,
		phase: 0,
		size: 1.4,
		warm: true
	}));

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
			timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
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
		const domeCanvas = document.createElement('canvas');
		const domeCtx = domeCanvas.getContext('2d');
		// Dedicated emissive wing/soul layer + half-res optical bloom buffer for theatrical 1997 cel halation
		const glowCanvas = document.createElement('canvas');
		const glowCtx = glowCanvas.getContext('2d');
		const bloomCanvas = document.createElement('canvas');
		bloomCanvas.width = Math.round(W * 0.5);
		bloomCanvas.height = Math.round(H * 0.5);
		const bloomCtx = bloomCanvas.getContext('2d');

		let cachedW = 0;
		let cachedH = 0;

		const bandLevels = new Float32Array(32);
		const prevBands = new Float32Array(32);
		const bandCooldown = new Float32Array(32);
		// 16 symmetric horizon spectral cross-surge bins (mirrored left & right from center)
		const horizonBins = new Float32Array(16);
		// Per-wing-pair origami open state (0.0 = lotus crown -> 0.45 = bug curl -> 1.0 = full open)
		const wingOpen = new Float32Array(WINGS.length).fill(0);
		const wingVel = new Float32Array(WINGS.length);
		let smoothEnergy = 0;
		let smoothBass = 0;
		let smoothTreble = 0;
		let smoothClipFrac = 0;
		let prevBass = 0;
		let peakDrive = 0.55; // Adaptive dynamic ceiling so quiet-to-loud tracks use the full 0..1 wing travel
		let resonance = 0; // 0..1 sustained Third Impact phase escalation
		let waveCooldown = 0;
		let waveCursor = 0;
		let crossCursor = 0;
		let soulCursor = 0;
		let tSec = 0;

		function spawnWave(strength: number, isTeal: boolean, hasOctagon: boolean) {
			const w = waves[waveCursor];
			waveCursor = (waveCursor + 1) % MAX_WAVES;
			w.alive = true;
			w.age = 0;
			w.duration = 1.6 + (1 - Math.min(1, strength)) * 0.72;
			w.strength = Math.min(1, strength);
			w.isTeal = isTeal;
			w.hasOctagon = hasOctagon;
		}

		function spawnCross(band: number, level: number) {
			let idx = -1;
			for (let k = 0; k < MAX_LIVE_CROSSES; k++) {
				const cand = (crossCursor + k) % MAX_LIVE_CROSSES;
				if (!crossPool[cand].alive) {
					idx = cand;
					break;
				}
			}
			if (idx === -1) idx = crossCursor;
			crossCursor = (idx + 1) % MAX_LIVE_CROSSES;

			const normBand = band / 31;
			const side = Math.random() < 0.5 ? -1 : 1;
			// Spatial frequency mapping: low bands near center/mid, highs spreading toward horizon edges
			const spreadX = (0.08 + normBand * 0.42 + Math.random() * 0.48) * (W * 0.49);
			const x = Math.max(4, Math.min(W - 4, CX + side * Math.min(W * 0.49, spreadX)));
			const hY = domeHorizonY(x);
			const depth = Math.max(0.01, Math.min(0.99, Math.pow(Math.random(), 0.75 + normBand * 0.5)));
			const y = hY + 2 + depth * (H - hY);
			const persp = 0.28 + depth * 0.92;

			const c = crossPool[idx];
			c.alive = true;
			c.x = x;
			c.y = y;
			c.depth = depth;
			c.band = band;
			c.age = 0;
			c.duration = 0.52 + (1 - normBand) * 0.48 + Math.random() * 0.42;
			c.maxH = (8.5 + Math.random() * 14.5) * persp * (0.75 + level * 0.6);
			c.width = (0.62 + Math.random() * 0.55) * persp;
			c.crossRatio = 0.67 + Math.random() * 0.17;
			c.armRatio = 0.17 + Math.random() * 0.14;
			c.tilt = ((x - CX) / (W * 0.5)) * 0.16;
		}

		function spawnSoul(strength: number) {
			const s = soulPool[soulCursor];
			soulCursor = (soulCursor + 1) % MAX_SOULS;
			const side = Math.random() < 0.5 ? -1 : 1;
			const sx = CX + side * (16 + Math.random() * (W * 0.42));
			s.alive = true;
			s.t = 0;
			s.speed = 0.36 + Math.random() * 0.34 + strength * 0.25;
			s.startX = sx;
			s.startY = domeHorizonY(sx) + 6 + Math.random() * 68;
			s.swirlAmp = (10 + Math.random() * 24) * side;
			s.swirlFreq = 1.6 + Math.random() * 2.2;
			s.phase = Math.random() * Math.PI * 2;
			s.size = 0.9 + Math.random() * 1.15 + strength * 0.5;
			s.warm = Math.random() < 0.72;
		}

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;
			tSec += dt;

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			const live = !!activeNode && (isPlaying || externalPlaying);
			let frameEnergy = 0;
			let clippingBins = 0;

			if (live && activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				if (!timeBuf || timeBuf.length !== activeNode.fftSize) {
					timeBuf = new Uint8Array(new ArrayBuffer(activeNode.fftSize));
				}
				activeNode.getByteFrequencyData(freqBuf);
				activeNode.getByteTimeDomainData(timeBuf);
				const n = freqBuf.length;

				for (let i = 1; i < n; i++) {
					if ((freqBuf[i] ?? 0) >= 220) clippingBins++;
				}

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
					const combined = avg * 0.46 + (pk / 255) * 0.54;
					const gated = combined <= 0.04 ? 0 : (combined - 0.04) / 0.96;
					const target = gated === 0 ? 0 : Math.min(1.25, Math.pow(gated, 0.96));
					const rate = target > bandLevels[b] ? 24 : 7.8;
					bandLevels[b] += (target - bandLevels[b]) * Math.min(1, dt * rate);
					eSum += bandLevels[b];

					bandCooldown[b] = Math.max(0, bandCooldown[b] - dt);
					const rise = bandLevels[b] - prevBands[b];
					if (bandCooldown[b] <= 0 && (rise > 0.032 || bandLevels[b] > 0.15)) {
						spawnCross(b, bandLevels[b]);
						if (bandLevels[b] > 0.42) spawnCross(b, bandLevels[b]);
						bandCooldown[b] = Math.max(0.032, 0.16 - bandLevels[b] * 0.13);
					}
				}
				frameEnergy = eSum / 32;
			} else {
				for (let b = 0; b < 32; b++) {
					bandLevels[b] *= Math.max(0, 1 - dt * 6.5);
					if (bandLevels[b] < 0.002) bandLevels[b] = 0;
				}
			}

			// Compute 16 symmetric horizon EQ bins from the 32 bands
			for (let h = 0; h < 16; h++) {
				const raw = (bandLevels[h * 2] + bandLevels[h * 2 + 1]) * 0.5;
				horizonBins[h] += (raw - horizonBins[h]) * Math.min(1, dt * 16);
			}

			const curBass = (bandLevels[0] + bandLevels[1] + bandLevels[2] + bandLevels[3]) * 0.25;
			const curTreble = (bandLevels[24] + bandLevels[26] + bandLevels[28] + bandLevels[30]) * 0.25;
			smoothEnergy += (frameEnergy - smoothEnergy) * Math.min(1, dt * 6.5);
			smoothBass += (curBass - smoothBass) * Math.min(1, dt * 10);
			smoothTreble += (curTreble - smoothTreble) * Math.min(1, dt * 10);

			// Sustained Instrumentality resonance phase escalation (builds during energetic passages, slowly subsides in quiet)
			const resTarget = live ? Math.min(1, smoothEnergy * 1.45) : 0;
			resonance += (resTarget - resonance) * Math.min(1, dt * (resTarget > resonance ? 0.55 : 0.35));

			// Cohesive mechanical FK wing choreography with >=3 clipping bins (>= 220/255) & critically-damped smoothing:
			// - Silence -> 0.0 (lotus crown)
			// - Non-clipping audio -> nearer midway point (0.0 .. ~0.58)
			// - >= 3 FFT frequency bins clipping (>= 220/255) -> full extension (1.0)
			const baseDrive = smoothEnergy * 0.72 + smoothBass * 0.34;
			if (live && baseDrive > peakDrive) {
				peakDrive += (baseDrive - peakDrive) * Math.min(1, dt * 4.5);
			} else {
				peakDrive = Math.max(0.42, peakDrive - dt * 0.08);
			}
			const rawClipFrac = live ? Math.min(1, clippingBins / 3) : 0;
			const clipRate = rawClipFrac > smoothClipFrac ? 6.5 : 2.6;
			smoothClipFrac += (rawClipFrac - smoothClipFrac) * Math.min(1, dt * clipRate);
			const isClippingFull = live && clippingBins >= 3;

			for (let w = 0; w < WINGS.length; w++) {
				const spec = WINGS[w];
				let bSum = 0;
				for (let b = spec.bandStart; b <= spec.bandEnd; b++) bSum += bandLevels[b];
				const octLvl = bSum / (spec.bandEnd - spec.bandStart + 1);
				const rawDrive = (baseDrive + octLvl * 0.24) / Math.max(0.42, peakDrive * 1.12);
				const midDrive = Math.min(0.58, Math.pow(Math.max(0, rawDrive), 1.08) * 0.58);
				const targetOpen =
					!live || smoothEnergy <= 0.008
						? 0
						: isClippingFull
							? 1
							: Math.min(0.95, midDrive + smoothClipFrac * (0.95 - midDrive));

				// Critically-damped spring eliminates abrupt direction reversals & micro-jitter
				const omega = targetOpen > wingOpen[w] ? 6.2 : 3.6;
				const accel = (targetOpen - wingOpen[w]) * omega * omega - wingVel[w] * (2 * omega);
				wingVel[w] += accel * dt;
				wingOpen[w] = Math.max(0, Math.min(1, wingOpen[w] + wingVel[w] * dt));
			}

			// Reverberating concentric Anti-A.T. Field waves & hexagonal impact shockwaves
			const bassFlux = Math.max(0, curBass - prevBass);
			prevBass = curBass;
			waveCooldown = Math.max(0, waveCooldown - dt);
			if (live && waveCooldown <= 0 && (bassFlux > 0.038 || (frameEnergy > 0.24 && Math.random() < dt * 2.8))) {
				const strong = bassFlux > 0.095 || curBass > 0.58;
				spawnWave(Math.max(curBass, frameEnergy * 1.2), Math.random() < 0.65, strong);
				waveCooldown = 0.21;
			}

			// Chamber of Guf ascending soul streams drawn up into the Black Moon
			if (live && (smoothEnergy > 0.12 || bassFlux > 0.04)) {
				const spawnChance = (0.35 + smoothEnergy * 1.8 + resonance * 1.4) * dt * 24;
				const count = Math.floor(spawnChance) + (Math.random() < spawnChance % 1 ? 1 : 0);
				for (let s = 0; s < Math.min(4, count); s++) {
					spawnSoul(smoothEnergy);
				}
			} else if (!live && Math.random() < dt * 1.4) {
				spawnSoul(0.12);
			}

			for (let i = 0; i < MAX_WAVES; i++) {
				if (!waves[i].alive) continue;
				waves[i].age += dt;
				if (waves[i].age >= waves[i].duration) waves[i].alive = false;
			}
			for (let i = 0; i < MAX_LIVE_CROSSES; i++) {
				if (!crossPool[i].alive) continue;
				crossPool[i].age += dt;
				if (crossPool[i].age >= crossPool[i].duration) crossPool[i].alive = false;
			}
			for (let i = 0; i < MAX_SOULS; i++) {
				if (!soulPool[i].alive) continue;
				soulPool[i].t += soulPool[i].speed * dt;
				if (soulPool[i].t >= 1) soulPool[i].alive = false;
			}

			if (canvasEl) {
				const dpr = Math.min(2, window.devicePixelRatio || 1);
				const targetW = Math.round(W * dpr);
				const targetH = Math.round(H * dpr);
				if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
					canvasEl.width = targetW;
					canvasEl.height = targetH;
				}
				if (domeCtx && (cachedW !== targetW || cachedH !== targetH)) {
					domeCanvas.width = targetW;
					domeCanvas.height = targetH;
					bakeDomeBackdrop(domeCtx, dpr);
					glowCanvas.width = targetW;
					glowCanvas.height = targetH;
					cachedW = targetW;
					cachedH = targetH;
				}

				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
					ctx.fillStyle = '#000000';
					ctx.fillRect(0, 0, W, H);

					// 0) Deep-space starfield in the obsidian void above Earth's LCL horizon
					for (let i = 0; i < STARS.length; i++) {
						const st = STARS[i];
						const tw = 0.65 + 0.35 * Math.sin(tSec * 2.1 + st.phase);
						ctx.fillStyle = `rgba(226, 234, 255, ${(st.alpha * tw).toFixed(3)})`;
						ctx.fillRect(st.x, st.y, st.r, st.r);
					}

					// 1) Horizontal anamorphic lunar eclipse lens flare (Frames 2-4)
					const moonGlow = ctx.createLinearGradient(0, MOON_Y, W, MOON_Y);
					const mgA = 0.14 + smoothEnergy * 0.28 + resonance * 0.14;
					moonGlow.addColorStop(0, 'rgba(255, 225, 232, 0)');
					moonGlow.addColorStop(0.28, `rgba(255, 185, 198, ${(mgA * 0.42).toFixed(3)})`);
					moonGlow.addColorStop(0.5, `rgba(255, 236, 242, ${(mgA * 1.25).toFixed(3)})`);
					moonGlow.addColorStop(0.72, `rgba(255, 185, 198, ${(mgA * 0.42).toFixed(3)})`);
					moonGlow.addColorStop(1, 'rgba(255, 225, 232, 0)');
					ctx.fillStyle = moonGlow;
					ctx.fillRect(0, MOON_Y - 16, W, 32);

					// Radial solar-eclipse crimson corona behind the Black Moon during high resonance
					if (smoothBass > 0.08 || resonance > 0.15) {
						const cRad = MOON_R + 14 + smoothBass * 18 + resonance * 12;
						const cg = ctx.createRadialGradient(CX, MOON_Y, MOON_R * 0.88, CX, MOON_Y, cRad);
						cg.addColorStop(0, `rgba(255, 245, 235, ${(0.38 + smoothBass * 0.45).toFixed(3)})`);
						cg.addColorStop(0.32, `rgba(255, 76, 36, ${(0.28 + resonance * 0.35).toFixed(3)})`);
						cg.addColorStop(1, 'rgba(180, 12, 24, 0)');
						ctx.fillStyle = cg;
						ctx.beginPath();
						ctx.arc(CX, MOON_Y, cRad, 0, Math.PI * 2);
						ctx.fill();
					}

					// 2) Obsidian Black Moon (Egg of Lilith) + live circular audio waveform eclipse corona
					ctx.save();
					ctx.fillStyle = '#060508';
					ctx.beginPath();
					ctx.arc(CX, MOON_Y, MOON_R, 0, Math.PI * 2);
					ctx.fill();

					// Live oscilloscope waveform wrapped around the Black Moon's eclipse limb!
					if (live && timeBuf) {
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						const samples = 72;
						const step = Math.floor(timeBuf.length / samples);
						ctx.beginPath();
						for (let k = 0; k <= samples; k++) {
							const a = (k / samples) * Math.PI * 2 - Math.PI * 0.5;
							const v = ((timeBuf[(k % samples) * step] ?? 128) - 128) / 128;
							const rad = MOON_R + 1.2 + Math.abs(v) * (6.5 + smoothBass * 5.5);
							const px = CX + Math.cos(a) * rad;
							const py = MOON_Y + Math.sin(a) * rad;
							if (k === 0) ctx.moveTo(px, py);
							else ctx.lineTo(px, py);
						}
						ctx.closePath();
						ctx.strokeStyle = `rgba(255, 198, 128, ${(0.45 + smoothEnergy * 0.5).toFixed(3)})`;
						ctx.lineWidth = 1.1;
						ctx.stroke();
						ctx.restore();
					}

					ctx.strokeStyle = `rgba(238, 228, 240, ${(0.46 + smoothEnergy * 0.42).toFixed(3)})`;
					ctx.lineWidth = 1.05;
					ctx.beginPath();
					ctx.arc(CX, MOON_Y, MOON_R, 0, Math.PI * 2);
					ctx.stroke();
					ctx.restore();

					// 3) Pre-baked film-density rose-LCL dome + teal shadow column + 600 ambient crosses
					ctx.drawImage(domeCanvas, 0, 0, W, H);

					// 4) Reverberating elliptical Anti-A.T. Field waves & octagonal lattice clipped to LCL dome
					ctx.save();
					ctx.beginPath();
					ctx.arc(CX, DOME_CY, DOME_R, 0, Math.PI * 2);
					ctx.clip();

					// Pulsing cyan-teal soul-convergence light column down the center beneath Lilith
					if (smoothEnergy > 0.06) {
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						const beamG = ctx.createLinearGradient(CX, 108, CX, H);
						beamG.addColorStop(0, `rgba(116, 255, 236, ${(smoothEnergy * 0.34).toFixed(3)})`);
						beamG.addColorStop(0.55, `rgba(68, 212, 208, ${(smoothEnergy * 0.22).toFixed(3)})`);
						beamG.addColorStop(1, 'rgba(32, 130, 148, 0)');
						ctx.fillStyle = beamG;
						ctx.beginPath();
						ctx.moveTo(CX - 6, 108);
						ctx.lineTo(CX + 6, 108);
						ctx.lineTo(CX + 20 + smoothBass * 10, H);
						ctx.lineTo(CX - 20 - smoothBass * 10, H);
						ctx.closePath();
						ctx.fill();
						ctx.restore();
					}

					const waveOriginY = 122;
					for (let i = 0; i < MAX_WAVES; i++) {
						const wv = waves[i];
						if (!wv.alive) continue;
						const u = wv.age / wv.duration;
						const ease = 1 - Math.pow(1 - u, 1.8);
						const rx = 22 + ease * 265;
						const ry = rx * 0.3;
						const alpha = (1 - u) * (0.34 + wv.strength * 0.52);

						ctx.strokeStyle = wv.isTeal
							? `rgba(116, 252, 232, ${(alpha * 0.9).toFixed(3)})`
							: `rgba(255, 92, 108, ${alpha.toFixed(3)})`;
						ctx.lineWidth = 1.5 + (1 - u) * 4.4 * wv.strength;
						ctx.beginPath();
						ctx.ellipse(CX, waveOriginY + ease * 22, rx, ry, 0, 0, Math.PI * 2);
						ctx.stroke();

						if (wv.hasOctagon) {
							drawAntiAtFieldOctagon(ctx, CX, waveOriginY + ease * 18, rx * 0.92, ry * 0.92, alpha * 0.72);
						}
					}
					ctx.restore();

					// 5) 32-Band Symmetric Horizon Cross-EQ Surge (16 mirrored pairs riding the curved planetary crest!)
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					for (let h = 0; h < 16; h++) {
						const lvl = horizonBins[h];
						if (lvl < 0.03) continue;
						const frac = (h + 0.65) / 16.5;
						const offset = 16 + frac * (W * 0.465);
						const crossH = 7 + lvl * 28;
						const crossW = 0.68 + lvl * 0.62;
						const alpha = Math.min(1, 0.36 + lvl * 0.72);
						for (const side of [-1, 1]) {
							const hx = CX + side * offset;
							const hy = domeHorizonY(hx) + 2.5;
							const tilt = ((hx - CX) / (W * 0.5)) * 0.22;
							drawSlenderCross(ctx, hx, hy, crossH, crossW, alpha, 0.73, 0.24, tilt, h < 6);
						}
					}
					ctx.restore();

					// 6) Refined Lilith silhouette standing at the horizon crest
					drawLilithFigure(ctx, smoothEnergy, resonance);

					// 7) Live audio-reactive popping crosses blazing over the ambient cross sea
					const activeCrosses: LiveCross[] = [];
					for (let i = 0; i < MAX_LIVE_CROSSES; i++) {
						if (crossPool[i].alive) activeCrosses.push(crossPool[i]);
					}
					if (activeCrosses.length > 0) {
						activeCrosses.sort((a, b) => a.depth - b.depth);
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						for (let i = 0; i < activeCrosses.length; i++) {
							const c = activeCrosses[i];
							const u = c.age / c.duration;
							const env = u < 0.14 ? u / 0.14 : u < 0.62 ? 1 : Math.max(0, 1 - (u - 0.62) / 0.38);
							const liveBoost = 0.85 + bandLevels[c.band] * 0.48;
							drawSlenderCross(
								ctx,
								c.x,
								c.y,
								c.maxH * (0.35 + env * 0.65) * liveBoost,
								c.width,
								Math.min(1, env * (0.9 + bandLevels[c.band] * 0.25)),
								c.crossRatio,
								c.armRatio,
								c.tilt
							);
						}
						ctx.restore();
					}

					// 8) Render Emissive Layer (Chamber of Guf ascending souls + 12 Articulated Fiery Wings)
					//    onto glowCanvas -> single half-res Gaussian bloom pass -> additive composite for genuine 1997 cel halation!
					if (glowCtx && bloomCtx) {
						glowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
						glowCtx.clearRect(0, 0, W, H);
						glowCtx.globalCompositeOperation = 'lighter';

						// A) Chamber of Guf ascending soul orbs spiraling from LCL cross sea into the Black Moon
						for (let i = 0; i < MAX_SOULS; i++) {
							const s = soulPool[i];
							if (!s.alive) continue;
							const u = s.t;
							const ease = u * u * (3 - 2 * u);
							const env = Math.sin(u * Math.PI);
							const swirl = Math.sin(u * Math.PI * s.swirlFreq + s.phase) * s.swirlAmp * (1 - u);
							const sx = s.startX + (CX - s.startX) * ease + swirl;
							const sy = s.startY + (MOON_Y - s.startY) * ease;

							// Short luminous soul tail
							const uPrev = Math.max(0, u - 0.045);
							const easeP = uPrev * uPrev * (3 - 2 * uPrev);
							const swirlP = Math.sin(uPrev * Math.PI * s.swirlFreq + s.phase) * s.swirlAmp * (1 - uPrev);
							const px = s.startX + (CX - s.startX) * easeP + swirlP;
							const py = s.startY + (MOON_Y - s.startY) * easeP;

							glowCtx.strokeStyle = s.warm
								? `rgba(255, 118, 56, ${(env * 0.68).toFixed(3)})`
								: `rgba(255, 224, 152, ${(env * 0.72).toFixed(3)})`;
							glowCtx.lineWidth = s.size * 0.85;
							glowCtx.beginPath();
							glowCtx.moveTo(px, py);
							glowCtx.lineTo(sx, sy);
							glowCtx.stroke();

							glowCtx.fillStyle = s.warm
								? `rgba(255, 212, 138, ${(env * 0.92).toFixed(3)})`
								: `rgba(255, 250, 220, ${(env * 0.95).toFixed(3)})`;
							glowCtx.beginPath();
							glowCtx.arc(sx, sy, s.size * (0.55 + env * 0.45), 0, Math.PI * 2);
							glowCtx.fill();
						}

						// B) 12 Articulated Fiery Neon Wings with per-octave origami folding & crackling veins
						for (let w = 0; w < WINGS.length; w++) {
							const spec = WINGS[w];
							let bSum = 0;
							for (let b = spec.bandStart; b <= spec.bandEnd; b++) bSum += bandLevels[b];
							const octLvl = bSum / (spec.bandEnd - spec.bandStart + 1);
							const pts = evalWingSkeleton(spec, wingOpen[w], octLvl, tSec);
							const wAlpha = Math.min(1, 0.66 + wingOpen[w] * 0.26 + octLvl * 0.25);
							const wWidth = spec.width * (0.56 + wingOpen[w] * 0.44);
							drawArticulatedWing(glowCtx, -1, pts, wWidth, wAlpha, octLvl, smoothTreble, tSec, spec.phase);
							drawArticulatedWing(glowCtx, 1, pts, wWidth, wAlpha, octLvl, smoothTreble, tSec, spec.phase);
						}

						// Single fast half-res Gaussian bloom pass
						bloomCtx.clearRect(0, 0, bloomCanvas.width, bloomCanvas.height);
						bloomCtx.imageSmoothingEnabled = true;
						bloomCtx.imageSmoothingQuality = 'high';
						bloomCtx.filter = `blur(${(2.6 + smoothEnergy * 1.8).toFixed(1)}px)`;
						bloomCtx.drawImage(glowCanvas, 0, 0, bloomCanvas.width, bloomCanvas.height);
						bloomCtx.filter = 'none';

						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						ctx.imageSmoothingEnabled = true;
						ctx.imageSmoothingQuality = 'high';
						ctx.globalAlpha = Math.min(0.95, 0.68 + smoothEnergy * 0.3);
						ctx.drawImage(bloomCanvas, 0, 0, W, H);
						ctx.globalAlpha = 1;
						ctx.drawImage(glowCanvas, 0, 0, W, H);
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

<div class="wg-wrap" class:is-live={isLive}>
	<div class="wg-stage">
		<canvas
			bind:this={canvasEl}
			class="wg-canvas"
			aria-label="Wings of Light Third Impact Audio Visualizer"
		></canvas>
	</div>

	{#if showControls}
		<div class="wg-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn static-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="wg-track">{isLive ? `PLAYING: ${activeTrack}` : `READY: ${activeTrack}`}</span>
		</div>
	{/if}
</div>

<style>
	.wg-wrap {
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

	.wg-wrap.is-live {
		border-color: #ff6a1a;
		outline-color: rgba(255, 106, 26, 0.55);
		box-shadow: inset 0 0 18px rgba(255, 106, 26, 0.16);
	}

	.wg-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
	}

	.wg-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.wg-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.wg-track {
		font-family: var(--eva-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
