<svelte:options customElement={{ tag: 'eva-kabbalah-visualizer', shadow: 'none' }} />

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

	// Perspective projection constants: low-angle EoE sky view looking up the Tree plane
	const VANISH_Y = -4;
	const Z_NEAR = 1.35;
	const Z_SCALE = 1.45;
	const CAM_H = 234;
	const FOCAL_U = 308;

	interface Pt2 {
		x: number;
		y: number;
		s: number; // local perspective scale (1 / z)
	}

	function project(u: number, v: number): Pt2 {
		const z = Math.max(0.35, Z_NEAR + v * Z_SCALE);
		const invZ = 1 / z;
		return {
			x: CX + u * FOCAL_U * invZ,
			y: VANISH_Y + CAM_H * invZ,
			s: invZ
		};
	}

	function prand(seed: number): number {
		const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
		return x - Math.floor(x);
	}

	interface Sephira {
		id: number;
		name: string;
		latin: string;
		hebrew: string;
		u: number;
		v: number;
		r: number;
		band: number; // FFT band index 0..9
	}

	// 10 Sephiroth in the End of Evangelion Kircher orientation (Kether foreground -> Malkuth apex)
	const SEPHIROTH: Sephira[] = [
		{ id: 0, name: 'Kether', latin: 'Corona', hebrew: 'כתר', u: 0.0, v: 0.0, r: 0.245, band: 0 },
		{ id: 1, name: 'Chokmah', latin: 'Sapientia', hebrew: 'חכמה', u: -0.72, v: 0.78, r: 0.235, band: 1 },
		{ id: 2, name: 'Binah', latin: 'Intelligentia', hebrew: 'בינה', u: 0.72, v: 0.78, r: 0.235, band: 2 },
		{ id: 3, name: 'Chesed', latin: 'Magnificentia', hebrew: 'חסד', u: -0.72, v: 1.82, r: 0.23, band: 3 },
		{ id: 4, name: 'Geburah', latin: 'Severitas', hebrew: 'גבורה', u: 0.72, v: 1.82, r: 0.23, band: 4 },
		{ id: 5, name: 'Tiphereth', latin: 'Pulchritudo', hebrew: 'תפארת', u: 0.0, v: 2.58, r: 0.225, band: 5 },
		{ id: 6, name: 'Netzach', latin: 'Victoria', hebrew: 'נצח', u: -0.72, v: 3.48, r: 0.22, band: 6 },
		{ id: 7, name: 'Hod', latin: 'Gloria', hebrew: 'הוד', u: 0.72, v: 3.48, r: 0.22, band: 7 },
		{ id: 8, name: 'Yesod', latin: 'Fundamentum', hebrew: 'יסוד', u: 0.0, v: 4.38, r: 0.215, band: 8 },
		{ id: 9, name: 'Malkuth', latin: 'Regnum', hebrew: 'מלכות', u: 0.0, v: 5.38, r: 0.21, band: 9 }
	];

	// The 22 traditional Kircher paths connecting the 10 Sephiroth
	const CHANNELS: [number, number][] = [
		[0, 1], // 1 Aleph: Kether - Chokmah
		[0, 2], // 2 Beth: Kether - Binah
		[0, 5], // 3 Gimel: Kether - Tiphereth (Linea Media)
		[1, 2], // 4 Daleth: Chokmah - Binah (32 Semitae / 50 Portae)
		[1, 5], // 5 Heh: Chokmah - Tiphereth
		[1, 3], // 6 Vav: Chokmah - Chesed
		[2, 5], // 7 Zayin: Binah - Tiphereth
		[2, 4], // 8 Cheth: Binah - Geburah
		[3, 4], // 9 Teth: Chesed - Geburah
		[3, 5], // 10 Yod: Chesed - Tiphereth
		[3, 6], // 11 Kaph: Chesed - Netzach
		[4, 5], // 12 Lamed: Geburah - Tiphereth
		[4, 7], // 13 Mem: Geburah - Hod
		[5, 6], // 14 Nun: Tiphereth - Netzach
		[5, 8], // 15 Samekh: Tiphereth - Yesod
		[5, 7], // 16 Ayin: Tiphereth - Hod
		[6, 7], // 17 Peh: Netzach - Hod
		[6, 8], // 18 Tzaddi: Netzach - Yesod
		[6, 9], // 19 Qoph: Netzach - Malkuth
		[7, 8], // 20 Resh: Hod - Yesod
		[7, 9], // 21 Shin: Hod - Malkuth
		[8, 9] // 22 Tav: Yesod - Malkuth
	];

	const RING_GLYPHS = ['כתר', 'חכמה', 'בינה', 'חסד', 'גבורה', 'תפארת', 'נצח', 'הוד', 'יסוד', 'מלכות'];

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

	// Helper: stroke a perspective circle in (u, v) space
	function tracePerspectiveCircle(
		ctx: CanvasRenderingContext2D,
		cu: number,
		cv: number,
		ru: number,
		rv: number,
		steps = 48
	) {
		ctx.beginPath();
		for (let i = 0; i <= steps; i++) {
			const a = (i / steps) * Math.PI * 2;
			const p = project(cu + Math.cos(a) * ru, cv + Math.sin(a) * rv);
			if (i === 0) ctx.moveTo(p.x, p.y);
			else ctx.lineTo(p.x, p.y);
		}
		ctx.closePath();
	}

	// Helper: draw a double-lined perspective channel between two Sephiroth, trimmed at their outer rings
	function drawPerspectiveChannel(
		ctx: CanvasRenderingContext2D,
		a: Sephira,
		b: Sephira,
		halfWidth: number
	) {
		const du = b.u - a.u;
		const dv = b.v - a.v;
		const dist = Math.hypot(du, dv);
		if (dist < 0.01) return;
		const ux = du / dist;
		const uv = dv / dist;
		// Perpendicular in plane space
		const pu = -uv * halfWidth;
		const pv = ux * halfWidth * 0.72;

		const startT = (a.r * 0.98) / dist;
		const endT = 1 - (b.r * 0.98) / dist;
		if (endT <= startT) return;

		const u1 = a.u + du * startT;
		const v1 = a.v + dv * startT;
		const u2 = a.u + du * endT;
		const v2 = a.v + dv * endT;

		const p1L = project(u1 + pu, v1 + pv);
		const p2L = project(u2 + pu, v2 + pv);
		const p2R = project(u2 - pu, v2 - pv);
		const p1R = project(u1 - pu, v1 - pv);

		// Subtle luminous channel fill
		ctx.fillStyle = 'rgba(130, 152, 255, 0.12)';
		ctx.beginPath();
		ctx.moveTo(p1L.x, p1L.y);
		ctx.lineTo(p2L.x, p2L.y);
		ctx.lineTo(p2R.x, p2R.y);
		ctx.lineTo(p1R.x, p1R.y);
		ctx.closePath();
		ctx.fill();

		// Outer glow edges
		const avgS = (p1L.s + p2L.s) * 0.5;
		ctx.strokeStyle = 'rgba(175, 195, 255, 0.34)';
		ctx.lineWidth = Math.max(0.7, avgS * 2.5);
		ctx.beginPath();
		ctx.moveTo(p1L.x, p1L.y);
		ctx.lineTo(p2L.x, p2L.y);
		ctx.moveTo(p1R.x, p1R.y);
		ctx.lineTo(p2R.x, p2R.y);
		ctx.stroke();

		// Crisp white-lavender core lines
		ctx.strokeStyle = 'rgba(242, 246, 255, 0.92)';
		ctx.lineWidth = Math.max(0.45, avgS * 1.15);
		ctx.beginPath();
		ctx.moveTo(p1L.x, p1L.y);
		ctx.lineTo(p2L.x, p2L.y);
		ctx.moveTo(p1R.x, p1R.y);
		ctx.lineTo(p2R.x, p2R.y);
		ctx.stroke();
	}

	// Helper: draw perspective-foreshortened angelic wing emblem inside a Sephira center
	function drawSephiraWings(ctx: CanvasRenderingContext2D, s: Sephira, alpha: number) {
		const c = project(s.u, s.v);
		const wingSpan = s.r * 0.62 * FOCAL_U * c.s;
		const wingH = wingSpan * 0.34;
		if (wingSpan < 2.2) return;

		ctx.save();
		ctx.translate(c.x, c.y);

		// Soft luminous glow core
		const g = ctx.createRadialGradient(0, 0, 0, 0, 0, wingSpan * 0.9);
		g.addColorStop(0, `rgba(255, 255, 255, ${0.52 * alpha})`);
		g.addColorStop(0.5, `rgba(205, 218, 255, ${0.22 * alpha})`);
		g.addColorStop(1, 'rgba(150, 175, 255, 0)');
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.ellipse(0, 0, wingSpan * 0.95, wingH * 1.4, 0, 0, Math.PI * 2);
		ctx.fill();

		// Left & right feathered Eva/angel wings
		for (const side of [-1, 1]) {
			ctx.fillStyle = `rgba(244, 248, 255, ${0.78 * alpha})`;
			ctx.beginPath();
			ctx.moveTo(0, -wingH * 0.15);
			ctx.quadraticCurveTo(side * wingSpan * 0.42, -wingH * 0.62, side * wingSpan * 0.96, -wingH * 0.25);
			ctx.quadraticCurveTo(side * wingSpan * 0.72, wingH * 0.18, side * wingSpan * 0.48, wingH * 0.38);
			ctx.quadraticCurveTo(side * wingSpan * 0.22, wingH * 0.45, 0, wingH * 0.28);
			ctx.closePath();
			ctx.fill();

			// Fine feather notch strokes
			ctx.strokeStyle = `rgba(185, 204, 255, ${0.55 * alpha})`;
			ctx.lineWidth = Math.max(0.35, wingSpan * 0.025);
			for (let f = 1; f <= 4; f++) {
				const t = f / 5;
				ctx.beginPath();
				ctx.moveTo(side * wingSpan * (0.18 + t * 0.22), 0);
				ctx.lineTo(side * wingSpan * (0.35 + t * 0.56), -wingH * (0.3 - t * 0.35));
				ctx.stroke();
			}
		}

		// Central slender body silhouette
		ctx.fillStyle = `rgba(255, 255, 255, ${0.88 * alpha})`;
		ctx.beginPath();
		ctx.ellipse(0, wingH * 0.08, Math.max(0.8, wingSpan * 0.08), wingH * 0.72, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	// Helper: draw perspective-projected text positioned at (u, v) along plane tangent angle
	function drawPlaneLabel(
		ctx: CanvasRenderingContext2D,
		text: string,
		u: number,
		v: number,
		du: number,
		dv: number,
		baseSize: number,
		color = 'rgba(244, 247, 255, 0.92)',
		italic = true
	) {
		const p0 = project(u, v);
		const p1 = project(u + du, v + dv);
		const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
		const fontSize = Math.max(2.2, baseSize * p0.s);
		if (fontSize < 2.2) return;

		ctx.save();
		ctx.translate(p0.x, p0.y);
		ctx.rotate(angle);
		// Foreshorten text height slightly based on perspective depth
		const vSquash = Math.max(0.36, Math.min(0.82, 0.42 + p0.s * 0.48));
		ctx.scale(1, vSquash);
		ctx.font = `${italic ? 'italic ' : ''}600 ${fontSize.toFixed(1)}px "Times New Roman", Georgia, serif`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = color;
		ctx.fillText(text, 0, 0);
		ctx.restore();
	}

	// Pre-bake the sky, bottom cumulus cloud bank, and full 3D perspective Tree of Kabbalah diagram onto 2x offscreen canvas
	function buildStaticBackdrop(): HTMLCanvasElement {
		const scale = 2;
		const off = document.createElement('canvas');
		off.width = W * scale;
		off.height = H * scale;
		const ctx = off.getContext('2d');
		if (!ctx) return off;

		ctx.scale(scale, scale);

		// 1) Deep cerulean / royal cobalt End of Evangelion sky gradient
		const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
		skyGrad.addColorStop(0.0, '#02124d');
		skyGrad.addColorStop(0.24, '#06237a');
		skyGrad.addColorStop(0.54, '#1645a8');
		skyGrad.addColorStop(0.76, '#4876c7');
		skyGrad.addColorStop(0.9, '#88aadf');
		skyGrad.addColorStop(1.0, '#b5cceb');
		ctx.fillStyle = skyGrad;
		ctx.fillRect(0, 0, W, H);

		// Subtle radial zenith vignette so the upper corners stay deep navy-cobalt
		const vig = ctx.createRadialGradient(CX, H * 0.62, 40, CX, H * 0.45, W * 0.72);
		vig.addColorStop(0, 'rgba(70, 120, 220, 0.14)');
		vig.addColorStop(0.65, 'rgba(6, 26, 98, 0.08)');
		vig.addColorStop(1, 'rgba(1, 10, 48, 0.48)');
		ctx.fillStyle = vig;
		ctx.fillRect(0, 0, W, H);

		// 2) Luminous cumulus cloud banks along the bottom horizon
		// Back layer (soft periwinkle-blue distant cloud tops)
		for (let i = 0; i < 42; i++) {
			const frac = i / 41;
			const cx = -24 + frac * (W + 48) + (prand(i * 3.1) - 0.5) * 18;
			const edgeLift = Math.pow(Math.abs(frac - 0.5) * 2, 1.8) * 18;
			const cy = H - 22 - edgeLift + (prand(i * 7.7) - 0.5) * 16;
			const r = 18 + prand(i * 11.3) * 24;
			const g = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
			g.addColorStop(0, 'rgba(225, 236, 252, 0.72)');
			g.addColorStop(0.55, 'rgba(164, 190, 228, 0.46)');
			g.addColorStop(1, 'rgba(110, 146, 206, 0)');
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.fill();
		}

		// Mid & foreground billowing cumulus puffs with cool blue-grey undersides
		for (let i = 0; i < 64; i++) {
			const frac = i / 63;
			const cx = -18 + frac * (W + 36) + (prand(i * 13.7 + 5) - 0.5) * 20;
			const edgeLift = Math.pow(Math.abs(frac - 0.5) * 2, 2.0) * 15;
			const cy = H - 10 - edgeLift + (prand(i * 19.3 + 2) - 0.5) * 14;
			const r = 12 + prand(i * 23.1 + 9) * 20;

			// Shadow belly
			const sg = ctx.createRadialGradient(cx + 2, cy + r * 0.22, r * 0.1, cx, cy + r * 0.15, r * 1.05);
			sg.addColorStop(0, 'rgba(128, 152, 192, 0.58)');
			sg.addColorStop(0.6, 'rgba(112, 138, 182, 0.3)');
			sg.addColorStop(1, 'rgba(90, 120, 175, 0)');
			ctx.fillStyle = sg;
			ctx.beginPath();
			ctx.arc(cx, cy + r * 0.15, r * 1.05, 0, Math.PI * 2);
			ctx.fill();

			// Bright sunlit cloud crown
			const cg = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.28, r * 0.08, cx, cy - r * 0.06, r * 0.92);
			cg.addColorStop(0, 'rgba(246, 250, 255, 0.78)');
			cg.addColorStop(0.55, 'rgba(214, 227, 246, 0.45)');
			cg.addColorStop(1, 'rgba(176, 198, 232, 0)');
			ctx.fillStyle = cg;
			ctx.beginPath();
			ctx.arc(cx, cy - r * 0.06, r * 0.92, 0, Math.PI * 2);
			ctx.fill();
		}

		// 3) Flanking perspective caption plaques (left/right of Chesed-Geburah and Netzach-Hod, matching EoE)
		const drawPlaque = (u0: number, v0: number, uw: number, vh: number, lines: string[]) => {
			const tl = project(u0 - uw * 0.5, v0 + vh * 0.5);
			const tr = project(u0 + uw * 0.5, v0 + vh * 0.5);
			const br = project(u0 + uw * 0.5, v0 - vh * 0.5);
			const bl = project(u0 - uw * 0.5, v0 - vh * 0.5);
			ctx.fillStyle = 'rgba(105, 130, 235, 0.12)';
			ctx.strokeStyle = 'rgba(232, 240, 255, 0.65)';
			ctx.lineWidth = Math.max(0.45, tl.s * 0.95);
			ctx.beginPath();
			ctx.moveTo(tl.x, tl.y);
			ctx.lineTo(tr.x, tr.y);
			ctx.lineTo(br.x, br.y);
			ctx.lineTo(bl.x, bl.y);
			ctx.closePath();
			ctx.fill();
			ctx.stroke();

			for (let i = 0; i < lines.length; i++) {
				const vf = v0 + vh * (0.3 - (i / Math.max(1, lines.length - 1)) * 0.6);
				drawPlaneLabel(ctx, lines[i], u0, vf, 0.1, 0, 8.2, 'rgba(236, 242, 255, 0.78)', true);
			}
		};

		drawPlaque(-1.32, 1.85, 0.46, 0.34, ['Principia', 'Sephirotica', 'Mundorum']);
		drawPlaque(1.32, 1.85, 0.46, 0.34, ['Severitas', 'Disciplina', 'Origines']);
		drawPlaque(-1.26, 3.45, 0.42, 0.32, ['Triumphus', 'Victoria']);
		drawPlaque(1.26, 3.45, 0.42, 0.32, ['Splendor', 'Gloria']);

		// 4) Iconic Mosaic Tablets (Tabula Mosaica / Lex Moyis) flanking Linea Media
		const drawTablet = (u0: number, v0: number, caption: string) => {
			const w = 0.14;
			const h = 0.18;
			const bl = project(u0 - w * 0.5, v0 - h * 0.5);
			const br = project(u0 + w * 0.5, v0 - h * 0.5);
			const tr = project(u0 + w * 0.5, v0 + h * 0.42);
			const top = project(u0, v0 + h * 0.58);
			const tl = project(u0 - w * 0.5, v0 + h * 0.42);

			ctx.fillStyle = 'rgba(225, 236, 255, 0.26)';
			ctx.strokeStyle = 'rgba(244, 248, 255, 0.82)';
			ctx.lineWidth = Math.max(0.5, bl.s * 1.1);
			ctx.beginPath();
			ctx.moveTo(bl.x, bl.y);
			ctx.lineTo(br.x, br.y);
			ctx.lineTo(tr.x, tr.y);
			ctx.quadraticCurveTo(top.x, top.y, tl.x, tl.y);
			ctx.closePath();
			ctx.fill();
			ctx.stroke();

			// Tiny tablet inscription lines
			ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
			ctx.lineWidth = Math.max(0.35, bl.s * 0.6);
			for (let r = 0; r < 3; r++) {
				const rv = v0 - h * 0.25 + r * h * 0.22;
				const l = project(u0 - w * 0.32, rv);
				const rr = project(u0 + w * 0.32, rv);
				ctx.beginPath();
				ctx.moveTo(l.x, l.y);
				ctx.lineTo(rr.x, rr.y);
				ctx.stroke();
			}
			drawPlaneLabel(ctx, caption, u0, v0 - h * 0.85, 0.1, 0, 10.5, 'rgba(240, 245, 255, 0.88)', true);
		};

		drawTablet(-0.27, 1.38, 'Mosaica');
		drawTablet(0.27, 1.38, 'Tabula');
		drawPlaneLabel(ctx, 'Vmbra Eterna', -0.25, 1.66, 0.1, 0, 9.2, 'rgba(232, 240, 255, 0.78)', true);
		drawPlaneLabel(ctx, 'Lex Moyis', 0.25, 1.66, 0.1, 0, 9.2, 'rgba(232, 240, 255, 0.78)', true);

		// 5) Draw all 22 double-lined perspective channels
		for (const [ia, ib] of CHANNELS) {
			drawPerspectiveChannel(ctx, SEPHIROTH[ia], SEPHIROTH[ib], 0.044);
		}

		// 6) Authentic Latin & Hebrew channel inscriptions
		drawPlaneLabel(ctx, 'Canalis I', -0.36, 0.39, 0.36, -0.39, 12.5);
		drawPlaneLabel(ctx, 'א  Aleph', -0.46, 0.30, 0.36, -0.39, 13.5, 'rgba(250, 252, 255, 0.96)', false);
		drawPlaneLabel(ctx, 'Canalis 2', 0.36, 0.39, 0.36, 0.39, 12.5);
		drawPlaneLabel(ctx, 'ב  Beth', 0.46, 0.30, 0.36, 0.39, 13.5, 'rgba(250, 252, 255, 0.96)', false);

		drawPlaneLabel(ctx, 'Mundus Archetypus', 0.0, 0.42, 0.1, 0, 11.0);
		drawPlaneLabel(ctx, '32 Semitae Sapientiae', -0.30, 0.72, 0.1, 0, 10.5);
		drawPlaneLabel(ctx, '50 Portae Lucis', 0.30, 0.72, 0.1, 0, 10.5);
		drawPlaneLabel(ctx, 'Daleth', -0.31, 0.87, 0.1, 0, 10.5);
		drawPlaneLabel(ctx, 'Linea Media', -0.09, 1.24, 0, 0.1, 10.2);

		// Foreground outer flanking titles (Sephira II & Sephira III)
		drawPlaneLabel(ctx, 'Sephira II', -1.16, 0.36, 0.1, 0, 14.5, 'rgba(246, 249, 255, 0.94)', true);
		drawPlaneLabel(ctx, 'Summa Sapientia', -1.12, 0.50, 0.1, 0, 13.2, 'rgba(235, 242, 255, 0.88)', true);
		drawPlaneLabel(ctx, 'Sephira III', 1.16, 0.36, 0.1, 0, 14.5, 'rgba(246, 249, 255, 0.94)', true);
		drawPlaneLabel(ctx, 'Intelligentia Sive Spiritus', 1.18, 0.50, 0.1, 0, 12.4, 'rgba(235, 242, 255, 0.88)', true);

		// 7) Draw all 10 Sephiroth nodes (back-to-front so foreground Kether is crispest)
		for (let i = SEPHIROTH.length - 1; i >= 0; i--) {
			const s = SEPHIROTH[i];
			const c = project(s.u, s.v);

			// Translucent indigo-violet inner disc glow
			tracePerspectiveCircle(ctx, s.u, s.v, s.r, s.r * 0.96, 48);
			const dg = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, s.r * FOCAL_U * c.s);
			dg.addColorStop(0, 'rgba(130, 148, 255, 0.38)');
			dg.addColorStop(0.6, 'rgba(72, 92, 212, 0.24)');
			dg.addColorStop(1, 'rgba(54, 72, 185, 0.14)');
			ctx.fillStyle = dg;
			ctx.fill();

			// Outer concentric ring (soft glow + sharp white core)
			ctx.strokeStyle = 'rgba(182, 198, 255, 0.42)';
			ctx.lineWidth = Math.max(1.0, c.s * 3.4);
			ctx.stroke();

			ctx.strokeStyle = 'rgba(246, 249, 255, 0.96)';
			ctx.lineWidth = Math.max(0.55, c.s * 1.45);
			ctx.stroke();

			// Inner concentric ring
			tracePerspectiveCircle(ctx, s.u, s.v, s.r * 0.44, s.r * 0.42, 36);
			ctx.strokeStyle = 'rgba(195, 208, 255, 0.38)';
			ctx.lineWidth = Math.max(0.7, c.s * 2.1);
			ctx.stroke();
			ctx.strokeStyle = 'rgba(244, 248, 255, 0.92)';
			ctx.lineWidth = Math.max(0.45, c.s * 1.0);
			ctx.stroke();

			// Radial Hebrew Kabbalistic glyphs in the annulus between inner and outer rings
			const glyphCount = i <= 4 ? 10 : 8;
			const glyphFontSize = Math.max(2.3, 12.2 * c.s);
			if (glyphFontSize >= 2.4) {
				ctx.save();
				ctx.font = `700 ${glyphFontSize.toFixed(1)}px "Times New Roman", "Frank Ruhl Libre", serif`;
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillStyle = 'rgba(244, 247, 255, 0.92)';
				for (let gIdx = 0; gIdx < glyphCount; gIdx++) {
					const a = (gIdx / glyphCount) * Math.PI * 2 - Math.PI * 0.5;
					const gu = s.u + Math.cos(a) * s.r * 0.72;
					const gv = s.v + Math.sin(a) * s.r * 0.69;
					const gp = project(gu, gv);
					const angScreen = Math.atan2(gp.y - c.y, gp.x - c.x);

					ctx.save();
					ctx.translate(gp.x, gp.y);
					ctx.rotate(angScreen + Math.PI * 0.5);
					ctx.scale(1, Math.max(0.45, Math.min(0.88, 0.45 + gp.s * 0.5)));
					ctx.fillText(RING_GLYPHS[(gIdx + i) % RING_GLYPHS.length], 0, 0);
					ctx.restore();
				}
				ctx.restore();
			}

			// Angelic wing emblem hovering inside each Sephira's inner circle
			drawSephiraWings(ctx, s, i <= 2 ? 0.92 : 0.72);

			// Center Hebrew & Latin name inside the inner circle
			if (c.s > 0.22) {
				drawPlaneLabel(ctx, s.hebrew, s.u, s.v + s.r * 0.14, 0.1, 0, 12.5, 'rgba(255, 255, 255, 0.95)', false);
				drawPlaneLabel(ctx, s.name, s.u, s.v - s.r * 0.06, 0.1, 0, 10.5, 'rgba(244, 248, 255, 0.94)', true);
				drawPlaneLabel(ctx, s.latin, s.u, s.v + s.r * 0.30, 0.1, 0, 8.8, 'rgba(232, 240, 255, 0.84)', true);
			}
		}

		// 8) Distant apex halo & micro-dots behind Malkuth near the vanishing point
		const apex = project(0, 5.95);
		const apexG = ctx.createRadialGradient(apex.x, apex.y, 0, apex.x, apex.y, 46);
		apexG.addColorStop(0, 'rgba(210, 224, 255, 0.34)');
		apexG.addColorStop(0.5, 'rgba(130, 158, 240, 0.12)');
		apexG.addColorStop(1, 'rgba(30, 60, 160, 0)');
		ctx.fillStyle = apexG;
		ctx.beginPath();
		ctx.ellipse(apex.x, apex.y, 52, 16, 0, 0, Math.PI * 2);
		ctx.fill();

		return off;
	}

	// Draw the iconic EoE blazing fiery red-orange & molten golden Cross / Unit-01 Wings of Light
	function drawFieryCross(
		ctx: CanvasRenderingContext2D,
		tSec: number,
		bass: number,
		mid: number,
		treble: number,
		energy: number
	) {
		const ketherP = project(0, 0.0);
		const tipherethP = project(0, 2.58);
		const nexusX = tipherethP.x;
		const nexusY = tipherethP.y;

		// Dynamic audio-reactive sizing
		const wingSpread = 152 + mid * 28 + bass * 16; // spans ~[CX - 180, CX + 180]
		const wingThick = 5.4 + bass * 4.2 + mid * 2.0;
		const spearThick = 4.6 + bass * 3.6;
		const pulseAlpha = Math.min(1, 0.84 + energy * 0.24);
		const bottomTipY = ketherP.y - 6 - bass * 5;
		const topTipY = -4;

		ctx.save();

		// 1) Broad additive crimson-scarlet atmospheric glow around the cross
		ctx.globalCompositeOperation = 'lighter';
		const glowG = ctx.createRadialGradient(nexusX, nexusY, 2, nexusX, nexusY, 82 + energy * 38);
		glowG.addColorStop(0, `rgba(255, 210, 110, ${0.42 + energy * 0.25})`);
		glowG.addColorStop(0.28, `rgba(255, 58, 32, ${0.34 + bass * 0.22})`);
		glowG.addColorStop(0.65, `rgba(220, 20, 48, ${0.14 + bass * 0.1})`);
		glowG.addColorStop(1, 'rgba(180, 10, 40, 0)');
		ctx.fillStyle = glowG;
		ctx.beginPath();
		ctx.ellipse(nexusX, nexusY, wingSpread * 0.82, 42 + energy * 16, 0, 0, Math.PI * 2);
		ctx.fill();

		// Vertical pillar crimson bloom
		const vGlow = ctx.createLinearGradient(nexusX, topTipY, nexusX, bottomTipY);
		vGlow.addColorStop(0, `rgba(255, 45, 35, ${0.28 + bass * 0.2})`);
		vGlow.addColorStop(0.25, `rgba(255, 72, 32, ${0.42 + energy * 0.22})`);
		vGlow.addColorStop(0.72, `rgba(255, 38, 42, ${0.36 + bass * 0.2})`);
		vGlow.addColorStop(1, 'rgba(255, 24, 48, 0.08)');
		ctx.strokeStyle = vGlow;
		ctx.lineWidth = spearThick * 3.8;
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.moveTo(nexusX, topTipY);
		ctx.lineTo(nexusX, bottomTipY);
		ctx.stroke();

		// Helper: trace one horizontal fiery wing polygon (side = -1 left, +1 right)
		const traceWing = (side: number, scaleW: number, scaleH: number) => {
			const span = wingSpread * scaleW;
			const th = wingThick * scaleH;
			const droop = 10.5 + mid * 4.5 + Math.sin(tSec * 2.4) * 1.2;

			ctx.beginPath();
			ctx.moveTo(nexusX, nexusY - th * 0.34);
			// Upper sweeping ridge with slight organic double-arch
			ctx.bezierCurveTo(
				nexusX + side * span * 0.22,
				nexusY - th * 1.38,
				nexusX + side * span * 0.54,
				nexusY - th * 0.65 + droop * 0.28,
				nexusX + side * span,
				nexusY + droop
			);
			// Lower return edge tapering back to nexus
			ctx.bezierCurveTo(
				nexusX + side * span * 0.56,
				nexusY + th * 1.18 + droop * 0.42,
				nexusX + side * span * 0.24,
				nexusY + th * 1.12,
				nexusX,
				nexusY + th * 0.38
			);
			ctx.closePath();
		};

		// Helper: trace vertical fiery lance/pillar (top above nexus + long lower blade down to Kether)
		const traceVerticalPillar = (scaleW: number) => {
			const sw = spearThick * scaleW;
			// Lower pillar: nexus -> Kether center
			ctx.beginPath();
			ctx.moveTo(nexusX, bottomTipY);
			ctx.bezierCurveTo(
				nexusX - sw * 1.35,
				bottomTipY - (bottomTipY - nexusY) * 0.34,
				nexusX - sw * 1.15,
				nexusY + (bottomTipY - nexusY) * 0.28,
				nexusX - sw * 0.34,
				nexusY
			);
			// Upper pillar: nexus -> top of viewport
			ctx.bezierCurveTo(
				nexusX - sw * 1.05,
				nexusY * 0.52,
				nexusX - sw * 0.9,
				nexusY * 0.16,
				nexusX - sw * 0.45,
				topTipY
			);
			ctx.lineTo(nexusX + sw * 0.45, topTipY);
			ctx.bezierCurveTo(
				nexusX + sw * 0.9,
				nexusY * 0.16,
				nexusX + sw * 1.05,
				nexusY * 0.52,
				nexusX + sw * 0.34,
				nexusY
			);
			ctx.bezierCurveTo(
				nexusX + sw * 1.15,
				nexusY + (bottomTipY - nexusY) * 0.28,
				nexusX + sw * 1.35,
				bottomTipY - (bottomTipY - nexusY) * 0.34,
				nexusX,
				bottomTipY
			);
			ctx.closePath();
		};

		// 2) Switch to source-over for rich saturated scarlet-crimson outer body (gives crisp contrast against royal blue sky!)
		ctx.globalCompositeOperation = 'source-over';

		// Outer crimson body
		ctx.fillStyle = `rgba(245, 24, 34, ${pulseAlpha})`;
		ctx.strokeStyle = 'rgba(255, 60, 48, 0.95)';
		ctx.lineWidth = 1.6;
		traceVerticalPillar(1.0);
		ctx.fill();
		ctx.stroke();

		for (const side of [-1, 1]) {
			traceWing(side, 1.0, 1.0);
			ctx.fill();
			ctx.stroke();
		}

		// Inner fiery orange plasma core
		ctx.fillStyle = `rgba(255, 110, 22, ${0.9 * pulseAlpha})`;
		traceVerticalPillar(0.62);
		ctx.fill();
		for (const side of [-1, 1]) {
			traceWing(side, 0.94, 0.58);
			ctx.fill();
		}

		// 3) Additive molten golden-yellow crackling plasma veins along wings & vertical pillar
		ctx.globalCompositeOperation = 'lighter';
		const veinJitter = 1.0 + treble * 1.6 + bass * 0.8;

		// Wing crackling filaments (3 intertwined jagged golden veins per wing)
		for (const side of [-1, 1]) {
			const span = wingSpread * 0.96;
			const droop = 10.5 + mid * 4.5 + Math.sin(tSec * 2.4) * 1.2;

			for (let strand = 0; strand < 3; strand++) {
				const strandOff = (strand - 1) * 0.42;
				ctx.beginPath();
				const segs = 18;
				for (let k = 0; k <= segs; k++) {
					const t = k / segs;
					const env = Math.sin(t * Math.PI);
					const px = nexusX + side * span * t;
					const archY = nexusY + droop * t * t - Math.sin(t * Math.PI * 0.9) * wingThick * 0.22;
					const crackle =
						Math.sin(t * 22 + tSec * (6.5 + strand * 1.9) + side * 2.1 + strand * 4.2) *
						wingThick *
						0.42 *
						env *
						veinJitter;
					const py = archY + strandOff * wingThick * env + crackle;
					if (k === 0) ctx.moveTo(px, py);
					else ctx.lineTo(px, py);
				}
				ctx.strokeStyle =
					strand === 1
						? `rgba(255, 248, 168, ${0.88 + treble * 0.12})`
						: `rgba(255, 198, 56, ${0.72 + mid * 0.24})`;
				ctx.lineWidth = strand === 1 ? 1.35 + treble * 0.7 : 0.9 + mid * 0.45;
				ctx.stroke();
			}
		}

		// Vertical pillar crackling golden filaments (bottomTipY -> topTipY)
		for (let strand = 0; strand < 3; strand++) {
			const strandOff = (strand - 1) * 0.38;
			ctx.beginPath();
			const segs = 24;
			for (let k = 0; k <= segs; k++) {
				const t = k / segs;
				const py = topTipY + (bottomTipY - topTipY) * t;
				// Taper width at bottom tip and pinch slightly at nexus
				const tipEnv = Math.min(1, (1 - t) * 4.5);
				const nexusPinch = 0.45 + 0.55 * Math.min(1, Math.abs(py - nexusY) / 28);
				const crackle =
					Math.sin(t * 28 - tSec * (7.2 + strand * 2.1) + strand * 3.7) *
					spearThick *
					0.55 *
					tipEnv *
					nexusPinch *
					veinJitter;
				const px = nexusX + strandOff * spearThick * tipEnv * nexusPinch + crackle;
				if (k === 0) ctx.moveTo(px, py);
				else ctx.lineTo(px, py);
			}
			ctx.strokeStyle =
				strand === 1
					? `rgba(255, 250, 185, ${0.9 + bass * 0.1})`
					: `rgba(255, 192, 48, ${0.72 + energy * 0.22})`;
			ctx.lineWidth = strand === 1 ? 1.25 + bass * 0.65 : 0.85 + mid * 0.4;
			ctx.stroke();
		}

		// 4) Blazing Unit-01 star flare at Tiphereth intersection
		const coreR = 7 + energy * 9 + bass * 5;
		const coreG = ctx.createRadialGradient(nexusX, nexusY, 0, nexusX, nexusY, coreR * 2.4);
		coreG.addColorStop(0, 'rgba(255, 255, 245, 0.98)');
		coreG.addColorStop(0.28, 'rgba(255, 232, 128, 0.85)');
		coreG.addColorStop(0.62, 'rgba(255, 86, 36, 0.34)');
		coreG.addColorStop(1, 'rgba(255, 24, 40, 0)');
		ctx.fillStyle = coreG;
		ctx.beginPath();
		ctx.arc(nexusX, nexusY, coreR * 2.4, 0, Math.PI * 2);
		ctx.fill();

		ctx.restore();
	}

	function setupAudio() {
		if (audioEl) return;
		audioEl = new Audio(audioSrc);
		audioEl.crossOrigin = 'anonymous';
		audioEl.loop = true;
		audioEl.addEventListener('ended', () => {
			isPlaying = false;
		});
	}

	async function togglePlay() {
		setupAudio();
		if (!audioEl) return;
		if (isPlaying) {
			audioEl.pause();
			isPlaying = false;
			return;
		}
		if (!audioCtx) {
			const Ctx =
				window.AudioContext ||
				(window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			audioCtx = new Ctx();
			analyser = audioCtx.createAnalyser();
			analyser.fftSize = 2048;
			analyser.smoothingTimeConstant = 0.72;
			sourceNode = audioCtx.createMediaElementSource(audioEl);
			sourceNode.connect(analyser);
			analyser.connect(audioCtx.destination);
			freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
		}
		if (audioCtx.state === 'suspended') {
			await audioCtx.resume();
		}
		await audioEl.play();
		isPlaying = true;
	}

	function handleFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		setupAudio();
		if (!audioEl) return;
		if (objectUrl) URL.revokeObjectURL(objectUrl);
		objectUrl = URL.createObjectURL(file);
		audioEl.src = objectUrl;
		trackLabel = file.name.toUpperCase();
		if (isPlaying) {
			audioEl.play().catch(() => {});
		}
	}

	// Energy pulse particles traveling along the 22 Kabbalah channels
	interface ChannelPulse {
		chanIdx: number;
		t: number; // 0..1
		dir: 1 | -1;
		speed: number;
		life: number;
		hue: number; // 0 = white-lavender, 1 = cyan-ice, 2 = molten gold
	}

	// Expanding shockwave rings around triggered Sephiroth
	interface SephiraRipple {
		sephiraId: number;
		progress: number; // 0..1
		intensity: number;
	}

	// Rising luminous motes from the cloud bank
	interface SkyMote {
		x: number;
		y: number;
		vy: number;
		r: number;
		phase: number;
	}

	onMount(() => {
		const staticBackdrop = buildStaticBackdrop();

		// Precompute screen-space projected Sephira centers & radii for fast per-frame additive glow
		const projSephiroth = SEPHIROTH.map((s) => {
			const c = project(s.u, s.v);
			const edgeX = project(s.u + s.r, s.v);
			const edgeY = project(s.u, s.v + s.r * 0.96);
			return {
				cx: c.x,
				cy: c.y,
				rx: Math.abs(edgeX.x - c.x),
				ry: Math.abs(c.y - edgeY.y),
				s: c.s
			};
		});

		const bandLevels = new Float32Array(10);
		const prevBands = new Float32Array(10);
		let smoothBass = 0;
		let smoothMid = 0;
		let smoothTreble = 0;
		let smoothEnergy = 0;

		const pulses: ChannelPulse[] = [];
		const ripples: SephiraRipple[] = [];
		const motes: SkyMote[] = Array.from({ length: 34 }, (_, i) => ({
			x: prand(i * 4.7 + 1) * W,
			y: 65 + prand(i * 9.3 + 2) * (H - 70),
			vy: 4 + prand(i * 15.1 + 3) * 9,
			r: 0.65 + prand(i * 21.7 + 4) * 1.15,
			phase: prand(i * 29.3 + 5) * Math.PI * 2
		}));

		// Seed a few gentle ambient pulses for standby mode
		for (let i = 0; i < 6; i++) {
			pulses.push({
				chanIdx: (i * 3) % CHANNELS.length,
				t: prand(i * 7.1),
				dir: i % 2 === 0 ? 1 : -1,
				speed: 0.35 + prand(i * 11.9) * 0.35,
				life: 1,
				hue: i % 3
			});
		}

		let prevMs = performance.now();

		const tick = (nowMs: number) => {
			const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
			prevMs = nowMs;
			const tSec = nowMs * 0.001;

			// 1) Read 10 spectral bands (sub-bass -> treble) from active analyser or gentle standby wave
			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			const live = !!activeNode && (isPlaying || externalPlaying);

			if (live && activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);
				const sr = activeNode.context.sampleRate || 48000;
				const binHz = sr / activeNode.fftSize;

				// Logarithmic frequency edges for the 10 Sephiroth (35 Hz -> 11 kHz)
				const edges = [35, 75, 140, 260, 480, 900, 1650, 3000, 5600, 9000, 14000];
				for (let b = 0; b < 10; b++) {
					const i0 = Math.max(1, Math.floor(edges[b] / binHz));
					const i1 = Math.min(freqBuf.length - 1, Math.max(i0 + 1, Math.ceil(edges[b + 1] / binHz)));
					let sum = 0;
					let peak = 0;
					for (let k = i0; k <= i1; k++) {
						const v = freqBuf[k] / 255;
						sum += v;
						if (v > peak) peak = v;
					}
					const avg = sum / Math.max(1, i1 - i0 + 1);
					const raw = Math.min(1, avg * 0.65 + peak * 0.45);
					prevBands[b] = bandLevels[b];
					const lerp = raw > bandLevels[b] ? 0.46 : 0.14;
					bandLevels[b] += (raw - bandLevels[b]) * lerp;
				}
			} else {
				// Calm meditative standby breath across the Tree of Life
				for (let b = 0; b < 10; b++) {
					prevBands[b] = bandLevels[b];
					const wave =
						0.12 +
						0.09 * Math.sin(tSec * 1.15 - b * 0.55) +
						0.04 * Math.sin(tSec * 2.3 + b * 1.1);
					bandLevels[b] += (wave - bandLevels[b]) * 0.1;
				}
			}

			const bassRaw = (bandLevels[0] * 0.55 + bandLevels[1] * 0.25 + bandLevels[2] * 0.2);
			const midRaw = (bandLevels[3] + bandLevels[4] + bandLevels[5] + bandLevels[6]) * 0.25;
			const trebleRaw = (bandLevels[7] + bandLevels[8] + bandLevels[9]) / 3;
			const energyRaw = bassRaw * 0.42 + midRaw * 0.38 + trebleRaw * 0.2;

			smoothBass += (bassRaw - smoothBass) * 0.28;
			smoothMid += (midRaw - smoothMid) * 0.25;
			smoothTreble += (trebleRaw - smoothTreble) * 0.3;
			smoothEnergy += (energyRaw - smoothEnergy) * 0.24;

			// 2) Spawn audio-reactive Sephira ripples & channel energy pulses on transients
			for (let b = 0; b < 10; b++) {
				const delta = bandLevels[b] - prevBands[b];
				if (live && delta > 0.085 && bandLevels[b] > 0.36 && ripples.length < 18) {
					ripples.push({
						sephiraId: b,
						progress: 0,
						intensity: Math.min(1, bandLevels[b] * 1.15)
					});
				}
				if (live && delta > 0.065 && bandLevels[b] > 0.3 && pulses.length < 44) {
					// Find channels touching this Sephira
					for (let cIdx = 0; cIdx < CHANNELS.length; cIdx++) {
						const [ia, ib] = CHANNELS[cIdx];
						if ((ia === b || ib === b) && Math.random() < 0.38) {
							pulses.push({
								chanIdx: cIdx,
								t: ia === b ? 0 : 1,
								dir: ia === b ? 1 : -1,
								speed: 0.75 + bandLevels[b] * 1.25,
								life: 1,
								hue: b === 5 ? 2 : b <= 2 ? 0 : 1
							});
							if (pulses.length >= 44) break;
						}
					}
				}
			}

			// Maintain gentle ambient pulses in standby
			if (!live && pulses.length < 6 && Math.random() < 0.05) {
				pulses.push({
					chanIdx: Math.floor(Math.random() * CHANNELS.length),
					t: 0,
					dir: 1,
					speed: 0.32 + Math.random() * 0.25,
					life: 0.7,
					hue: Math.floor(Math.random() * 2)
				});
			}

			// 3) Render frame
			if (canvasEl) {
				const dpr = Math.min(window.devicePixelRatio || 1, 2);
				const tw = Math.round(W * dpr);
				const th = Math.round(H * dpr);
				if (canvasEl.width !== tw || canvasEl.height !== th) {
					canvasEl.width = tw;
					canvasEl.height = th;
				}
				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

					// A) Blit pre-baked sky, clouds, and 3D perspective Tree of Kabbalah
					ctx.drawImage(staticBackdrop, 0, 0, W, H);

					// B) Subtle atmospheric violet-cobalt pulse on bass swells
					if (smoothBass > 0.14) {
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						const atm = ctx.createRadialGradient(CX, 90, 12, CX, 90, 210);
						atm.addColorStop(0, `rgba(118, 138, 255, ${smoothBass * 0.16})`);
						atm.addColorStop(0.55, `rgba(68, 92, 230, ${smoothBass * 0.08})`);
						atm.addColorStop(1, 'rgba(20, 40, 160, 0)');
						ctx.fillStyle = atm;
						ctx.fillRect(0, 0, W, H);
						ctx.restore();
					}

					// C) Audio-reactive halos & expanding perspective ripples on the 10 Sephiroth
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					for (let i = 0; i < SEPHIROTH.length; i++) {
						const s = SEPHIROTH[i];
						const p = projSephiroth[i];
						const lvl = bandLevels[s.band];

						// Glowing lavender-white / ice-blue aura pulsing with band energy
						const auraR = Math.max(p.rx, p.ry) * (1.05 + lvl * 0.52);
						const ag = ctx.createRadialGradient(p.cx, p.cy, 0, p.cx, p.cy, auraR);
						if (i === 5) {
							// Tiphereth blends warm gold-violet under the fiery cross
							ag.addColorStop(0, `rgba(255, 224, 172, ${0.22 + lvl * 0.44})`);
							ag.addColorStop(0.45, `rgba(215, 168, 255, ${0.14 + lvl * 0.28})`);
							ag.addColorStop(1, 'rgba(130, 110, 255, 0)');
						} else {
							ag.addColorStop(0, `rgba(240, 246, 255, ${0.12 + lvl * 0.42})`);
							ag.addColorStop(0.48, `rgba(162, 186, 255, ${0.08 + lvl * 0.26})`);
							ag.addColorStop(1, 'rgba(105, 132, 255, 0)');
						}
						ctx.fillStyle = ag;
						ctx.beginPath();
						ctx.ellipse(p.cx, p.cy, p.rx * (1.1 + lvl * 0.45), p.ry * (1.1 + lvl * 0.45), 0, 0, Math.PI * 2);
						ctx.fill();

						// Brightened ring rim on loud hits
						if (lvl > 0.25) {
							tracePerspectiveCircle(ctx, s.u, s.v, s.r, s.r * 0.96, 40);
							ctx.strokeStyle = `rgba(232, 244, 255, ${(lvl - 0.22) * 0.78})`;
							ctx.lineWidth = Math.max(0.7, p.s * (1.6 + lvl * 2.2));
							ctx.stroke();
						}
					}

					// Expanding perspective shockwave rings around triggered Sephiroth
					for (let i = ripples.length - 1; i >= 0; i--) {
						const rip = ripples[i];
						rip.progress += dt * 1.45;
						if (rip.progress >= 1) {
							ripples.splice(i, 1);
							continue;
						}
						const s = SEPHIROTH[rip.sephiraId];
						const rScale = 1.0 + rip.progress * 0.65;
						const alpha = (1 - rip.progress) * rip.intensity * 0.65;
						tracePerspectiveCircle(ctx, s.u, s.v, s.r * rScale, s.r * 0.96 * rScale, 36);
						ctx.strokeStyle = `rgba(205, 226, 255, ${alpha})`;
						ctx.lineWidth = Math.max(0.5, projSephiroth[rip.sephiraId].s * 1.6);
						ctx.stroke();
					}

					// D) Traveling luminous energy pulses along the 22 connecting channels
					for (let i = pulses.length - 1; i >= 0; i--) {
						const pl = pulses[i];
						pl.t += pl.dir * pl.speed * dt;
						if (pl.t < 0 || pl.t > 1) {
							pulses.splice(i, 1);
							continue;
						}
						const [ia, ib] = CHANNELS[pl.chanIdx];
						const sa = SEPHIROTH[ia];
						const sb = SEPHIROTH[ib];

						// Head & tail along channel
						const tHead = pl.t;
						const tTail = Math.max(0, Math.min(1, pl.t - pl.dir * 0.18));
						const pHead = project(sa.u + (sb.u - sa.u) * tHead, sa.v + (sb.v - sa.v) * tHead);
						const pTail = project(sa.u + (sb.u - sa.u) * tTail, sa.v + (sb.v - sa.v) * tTail);

						const colHead =
							pl.hue === 2
								? `rgba(255, 220, 120, ${0.88 * pl.life})`
								: pl.hue === 1
									? `rgba(175, 238, 255, ${0.88 * pl.life})`
									: `rgba(240, 245, 255, ${0.88 * pl.life})`;
						const colTail =
							pl.hue === 2
								? 'rgba(255, 110, 40, 0)'
								: pl.hue === 1
									? 'rgba(110, 195, 255, 0)'
									: 'rgba(165, 185, 255, 0)';

						const pg = ctx.createLinearGradient(pTail.x, pTail.y, pHead.x, pHead.y);
						pg.addColorStop(0, colTail);
						pg.addColorStop(1, colHead);
						ctx.strokeStyle = pg;
						ctx.lineWidth = Math.max(1.0, pHead.s * 3.4);
						ctx.lineCap = 'round';
						ctx.beginPath();
						ctx.moveTo(pTail.x, pTail.y);
						ctx.lineTo(pHead.x, pHead.y);
						ctx.stroke();

						// Glowing spark head
						const sr = Math.max(1.4, pHead.s * 4.2);
						const sg = ctx.createRadialGradient(pHead.x, pHead.y, 0, pHead.x, pHead.y, sr);
						sg.addColorStop(0, colHead);
						sg.addColorStop(1, colTail);
						ctx.fillStyle = sg;
						ctx.beginPath();
						ctx.arc(pHead.x, pHead.y, sr, 0, Math.PI * 2);
						ctx.fill();
					}

					// E) Drifting luminous sky motes rising gently from the clouds
					for (let i = 0; i < motes.length; i++) {
						const m = motes[i];
						m.y -= (m.vy + smoothEnergy * 16) * dt;
						if (m.y < 10) {
							m.y = H - 8 - prand(i * 3.3 + tSec) * 24;
							m.x = prand(i * 11.7 + tSec * 0.1) * W;
						}
						const mx = m.x + Math.sin(tSec * 1.4 + m.phase) * 4;
						const mAlpha = (0.18 + 0.25 * Math.sin(tSec * 2.2 + m.phase) + smoothTreble * 0.35) * Math.min(1, m.y / 50);
						ctx.fillStyle = `rgba(225, 238, 255, ${Math.max(0, mAlpha)})`;
						ctx.beginPath();
						ctx.arc(mx, m.y, m.r, 0, Math.PI * 2);
						ctx.fill();
					}
					ctx.restore();

					// F) Central Blazing Fiery Crimson-Gold Cross / Unit-01 Wings of Light
					drawFieryCross(ctx, tSec, smoothBass, smoothMid, smoothTreble, smoothEnergy);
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

<div class="kb-wrap" class:is-live={isLive}>
	<div class="kb-stage">
		<canvas
			bind:this={canvasEl}
			class="kb-canvas"
			aria-label="Tree of Kabbalah Sephirotic Audio Visualizer"
		></canvas>
	</div>

	{#if showControls}
		<div class="kb-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn static-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="kb-track">{isLive ? `PLAYING: ${activeTrack}` : `READY: ${activeTrack}`}</span>
		</div>
	{/if}
</div>

<style>
	.kb-wrap {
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

	.kb-wrap.is-live {
		border-color: #72a8ff;
		outline-color: rgba(114, 168, 255, 0.55);
		box-shadow: inset 0 0 18px rgba(80, 130, 255, 0.18);
	}

	.kb-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #02124d;
		overflow: hidden;
	}

	.kb-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.kb-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.kb-track {
		font-family: var(--eva-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
