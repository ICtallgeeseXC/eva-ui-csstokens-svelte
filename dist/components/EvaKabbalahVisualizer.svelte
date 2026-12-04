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
	const NODE_R = 13.4;
	const INNER_R = 6.2;

	function prand(seed: number): number {
		const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
		return x - Math.floor(x);
	}

	interface Sephira {
		id: number;
		numeral: string;
		name: string;
		divineHebrew: string;
		latinInner: string;
		x: number;
		y: number;
		band: number;
	}

	// Complete front-on Athanasius Kircher (Oedipus Aegyptiacus, 1652) Systema Sephiroticum
	// Left pillar = Severity (Binah, Pechad, Hod); Right pillar = Mercy (Cochma, Chesed, Nezach)
	const SEPHIROTH: Sephira[] = [
		{ id: 0, numeral: 'I', name: 'Kether', divineHebrew: 'אהיה', latinInner: 'Corona', x: CX, y: 34, band: 0 },
		{ id: 1, numeral: 'II', name: 'Cochma', divineHebrew: 'יה', latinInner: 'Sapientia', x: CX + 66, y: 62, band: 1 },
		{ id: 2, numeral: 'III', name: 'Binah', divineHebrew: 'יהוה אלהים', latinInner: 'Intelligentia', x: CX - 66, y: 62, band: 2 },
		{ id: 3, numeral: 'IV', name: 'Chesed', divineHebrew: 'אל', latinInner: 'Misericordia', x: CX + 66, y: 108, band: 3 },
		{ id: 4, numeral: 'V', name: 'Pechad', divineHebrew: 'אלהים', latinInner: 'Timor', x: CX - 66, y: 108, band: 4 },
		{ id: 5, numeral: 'VI', name: 'Tiphereth', divineHebrew: 'יהוה', latinInner: 'Pulchritudo', x: CX, y: 134, band: 5 },
		{ id: 6, numeral: 'VII', name: 'Nezach', divineHebrew: 'יהוה צבאות', latinInner: 'Victoria', x: CX + 66, y: 160, band: 6 },
		{ id: 7, numeral: 'VIII', name: 'Hod', divineHebrew: 'אלהים צבאות', latinInner: 'Honor', x: CX - 66, y: 160, band: 7 },
		{ id: 8, numeral: 'IX', name: 'Iesod', divineHebrew: 'אל חי', latinInner: 'Fundamentum', x: CX, y: 186, band: 8 },
		{ id: 9, numeral: 'X', name: 'Malchuth', divineHebrew: 'אדני', latinInner: 'Regnum', x: CX, y: 218, band: 9 }
	];

	// Exact Kabbalistic Lightning Flash of Creation order: Kether (0) -> Cochma (1) -> Binah (2) -> ... -> Malchuth (9)
	const LIGHTNING_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

	// Exact 10 Hebrew Sephiroth names arranged radially inside every node's outer annulus (Kircher 1652)
	const ANNULUS_NAMES = ['כתר', 'חכמה', 'בינה', 'גדולה', 'גבורה', 'תפארת', 'נצח', 'הוד', 'יסוד', 'מלכות'];

	interface KircherChannel {
		a: number;
		b: number;
		num: number;
		hebrew: string;
		letterName: string;
		innerLabel: string;
		outerLabel?: string;
		outerSide?: 1 | -1;
	}

	// All 22 exact Kircher Canales (1..22) with Hebrew letters & Latin inscriptions
	const CHANNELS: KircherChannel[] = [
		{ a: 0, b: 1, num: 1, hebrew: 'א', letterName: 'Aleph', innerLabel: 'Canalis 1', outerLabel: 'א Aleph', outerSide: -1 },
		{ a: 0, b: 2, num: 2, hebrew: 'ב', letterName: 'Beth', innerLabel: 'Canalis 2', outerLabel: 'ב Beth', outerSide: -1 },
		{ a: 0, b: 5, num: 3, hebrew: 'ג', letterName: 'Gimel', innerLabel: 'Canalis 3 · totius TRINITATIS influxus deferens' },
		{ a: 2, b: 1, num: 4, hebrew: 'ד', letterName: 'Daleth', innerLabel: 'Canalis reciprocus 50 Portarum et 32 Semitarum · Canalis 4' },
		{ a: 1, b: 5, num: 5, hebrew: 'ה', letterName: 'He', innerLabel: 'Canalis 5 · Aquarum Diuinæ Misericordiæ', outerLabel: 'ה He', outerSide: -1 },
		{ a: 1, b: 3, num: 6, hebrew: 'ו', letterName: 'Vau', innerLabel: 'Canalis 6', outerLabel: 'ו Vau', outerSide: 1 },
		{ a: 2, b: 5, num: 7, hebrew: 'ז', letterName: 'Zain', innerLabel: 'Canalis 7 · Ignium Diuinæ Iustitiæ et Iudicij', outerLabel: 'ז Zain', outerSide: 1 },
		{ a: 2, b: 4, num: 8, hebrew: 'ח', letterName: 'Cheth', innerLabel: 'Canalis 8', outerLabel: 'ח Cheth', outerSide: 1 },
		{ a: 4, b: 3, num: 9, hebrew: 'ט', letterName: 'Teth', innerLabel: 'Canalis Misericordiæ et Iustitiæ reciprocus · 9' },
		{ a: 3, b: 5, num: 10, hebrew: 'י', letterName: 'Iod', innerLabel: 'Canalis 10', outerLabel: 'י Iod', outerSide: 1 },
		{ a: 3, b: 6, num: 11, hebrew: 'כ', letterName: 'Kaph', innerLabel: 'Canalis 11', outerLabel: 'כ Kaph', outerSide: 1 },
		{ a: 4, b: 5, num: 12, hebrew: 'ל', letterName: 'Lamed', innerLabel: 'Canalis 12', outerLabel: 'ל Lamed', outerSide: -1 },
		{ a: 4, b: 7, num: 13, hebrew: 'מ', letterName: 'Mem', innerLabel: 'Canalis 13', outerLabel: 'מ Mem', outerSide: -1 },
		{ a: 5, b: 6, num: 14, hebrew: 'נ', letterName: 'Nun', innerLabel: 'Canalis 14', outerLabel: 'נ Nun', outerSide: -1 },
		{ a: 5, b: 8, num: 15, hebrew: 'ס', letterName: 'Samech', innerLabel: 'Canalis 15' },
		{ a: 5, b: 7, num: 16, hebrew: 'ע', letterName: 'Ayin', innerLabel: 'Canalis 16', outerLabel: 'ע Ayin', outerSide: 1 },
		{ a: 7, b: 6, num: 17, hebrew: 'פ', letterName: 'Pe', innerLabel: 'Canalis 17 · reciprocus Victoriæ et Honoris' },
		{ a: 6, b: 8, num: 18, hebrew: 'צ', letterName: 'Tzade', innerLabel: 'Canalis 18', outerLabel: 'צ Tzade', outerSide: 1 },
		{ a: 6, b: 9, num: 19, hebrew: 'ק', letterName: 'Koph', innerLabel: 'Canalis 19', outerLabel: 'ק Koph', outerSide: 1 },
		{ a: 7, b: 8, num: 20, hebrew: 'ר', letterName: 'Resch', innerLabel: 'Canalis 20', outerLabel: 'ר Resch', outerSide: -1 },
		{ a: 7, b: 9, num: 21, hebrew: 'ש', letterName: 'Schin', innerLabel: 'Canalis 21', outerLabel: 'ש Schin', outerSide: -1 },
		{ a: 8, b: 9, num: 22, hebrew: 'ת', letterName: 'Tau', innerLabel: '22' }
	];

	// Flanking plaques geometry (used both in static Kircher diagram AND live Pillar Severity/Mercy meters)
	const PLAQUES = [
		{ x: 84, y: 98, w: 52, h: 20, stemToX: CX - 66 - NODE_R, stemY: 108, side: -1, band: 4, lines: ['35 Principes', 'a seueritate ori-', 'ginem ducentes'] },
		{ x: 324, y: 98, w: 52, h: 20, stemToX: CX + 66 + NODE_R, stemY: 108, side: 1, band: 3, lines: ['35 Principes', 'a misericordia ori-', 'ginem ducentes'] },
		{ x: 94, y: 126, w: 46, h: 15, stemToX: CX - 66 - 2, stemY: 133.5, side: -1, band: 2, lines: ['365 Præcepta', 'Legis negatiua'] },
		{ x: 320, y: 126, w: 46, h: 15, stemToX: CX + 66 + 2, stemY: 133.5, side: 1, band: 1, lines: ['248 Præcepta', 'Legis affirmatiua'] },
		{ x: 94, y: 153, w: 44, h: 14, stemToX: CX - 66 - NODE_R, stemY: 160, side: -1, band: 7, lines: ['Columna Sinistra', 'Seueritatis'] },
		{ x: 322, y: 153, w: 44, h: 14, stemToX: CX + 66 + NODE_R, stemY: 160, side: 1, band: 6, lines: ['Columna Dextra', 'Clementiæ'] }
	] as const;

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

	// Draw a double-lined Kircher channel trimmed to node circumferences with centered Latin text
	function drawKircherChannel(ctx: CanvasRenderingContext2D, ch: KircherChannel) {
		const sa = SEPHIROTH[ch.a];
		const sb = SEPHIROTH[ch.b];
		const dx = sb.x - sa.x;
		const dy = sb.y - sa.y;
		const dist = Math.hypot(dx, dy);
		if (dist <= NODE_R * 2 + 1) return;

		const ux = dx / dist;
		const uy = dy / dist;
		const px = -uy;
		const py = ux;
		const hw = 2.05;

		const x1 = sa.x + ux * (NODE_R - 0.3);
		const y1 = sa.y + uy * (NODE_R - 0.3);
		const x2 = sb.x - ux * (NODE_R - 0.3);
		const y2 = sb.y - uy * (NODE_R - 0.3);

		ctx.fillStyle = 'rgba(130, 158, 255, 0.14)';
		ctx.beginPath();
		ctx.moveTo(x1 + px * hw, y1 + py * hw);
		ctx.lineTo(x2 + px * hw, y2 + py * hw);
		ctx.lineTo(x2 - px * hw, y2 - py * hw);
		ctx.lineTo(x1 - px * hw, y1 - py * hw);
		ctx.closePath();
		ctx.fill();

		ctx.strokeStyle = 'rgba(162, 188, 255, 0.44)';
		ctx.lineWidth = 1.15;
		ctx.beginPath();
		ctx.moveTo(x1 + px * hw, y1 + py * hw);
		ctx.lineTo(x2 + px * hw, y2 + py * hw);
		ctx.moveTo(x1 - px * hw, y1 - py * hw);
		ctx.lineTo(x2 - px * hw, y2 - py * hw);
		ctx.stroke();

		ctx.strokeStyle = 'rgba(246, 250, 255, 0.96)';
		ctx.lineWidth = 0.54;
		ctx.beginPath();
		ctx.moveTo(x1 + px * hw, y1 + py * hw);
		ctx.lineTo(x2 + px * hw, y2 + py * hw);
		ctx.moveTo(x1 - px * hw, y1 - py * hw);
		ctx.lineTo(x2 - px * hw, y2 - py * hw);
		ctx.stroke();

		const mx = (x1 + x2) * 0.5;
		const my = (y1 + y2) * 0.5;
		let angle = Math.atan2(dy, dx);
		if (angle > Math.PI * 0.55) angle -= Math.PI;
		else if (angle < -Math.PI * 0.55) angle += Math.PI;

		const clearLen = dist - NODE_R * 2 - 4;
		if (clearLen >= 8 && ch.innerLabel) {
			ctx.save();
			ctx.translate(mx, my);
			ctx.rotate(angle);
			ctx.font = 'italic 600 2.55px "Times New Roman", Georgia, serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(248, 251, 255, 0.96)';
			ctx.fillText(ch.innerLabel, 0, 0, Math.max(8, clearLen - 2));
			ctx.restore();
		}

		if (ch.outerLabel && ch.outerSide) {
			const off = hw + 3.1;
			const ox = mx + px * off * ch.outerSide;
			const oy = my + py * off * ch.outerSide;
			ctx.save();
			ctx.translate(ox, oy);
			ctx.rotate(angle);
			ctx.font = 'italic 600 3.1px "Times New Roman", Georgia, serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(238, 246, 255, 0.94)';
			ctx.fillText(ch.outerLabel, 0, 0);
			ctx.restore();
		}
	}

	function drawCherub(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
		ctx.save();
		ctx.translate(x, y);
		ctx.strokeStyle = 'rgba(244, 248, 255, 0.92)';
		ctx.fillStyle = 'rgba(218, 232, 255, 0.3)';
		ctx.lineWidth = 0.45;
		for (const side of [-1, 1]) {
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.quadraticCurveTo(side * 4.2 * s, -3.6 * s, side * 9.5 * s, -1.2 * s);
			ctx.quadraticCurveTo(side * 7.2 * s, 2.2 * s, side * 4.5 * s, 2.8 * s);
			ctx.quadraticCurveTo(side * 2.0 * s, 2.6 * s, 0, 1.4 * s);
			ctx.closePath();
			ctx.fill();
			ctx.stroke();
		}
		ctx.fillStyle = 'rgba(248, 252, 255, 0.95)';
		ctx.beginPath();
		ctx.arc(0, 0.3 * s, 1.6 * s, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	function drawMosaicTablet(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
		ctx.save();
		ctx.translate(x, y);
		ctx.fillStyle = 'rgba(220, 234, 255, 0.26)';
		ctx.strokeStyle = 'rgba(246, 250, 255, 0.92)';
		ctx.lineWidth = 0.55;
		ctx.beginPath();
		ctx.moveTo(-w * 0.5, h * 0.5);
		ctx.lineTo(w * 0.5, h * 0.5);
		ctx.lineTo(w * 0.5, -h * 0.2);
		ctx.arc(0, -h * 0.2, w * 0.5, 0, Math.PI, true);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();

		ctx.strokeStyle = 'rgba(248, 252, 255, 0.8)';
		ctx.lineWidth = 0.38;
		for (let i = 0; i < 5; i++) {
			const ly = -h * 0.22 + i * (h * 0.155);
			const lw = i === 0 ? w * 0.24 : w * 0.34;
			ctx.beginPath();
			ctx.moveTo(-lw, ly);
			ctx.lineTo(lw, ly);
			ctx.stroke();
		}
		ctx.restore();
	}

	function drawFlankingPlaque(
		ctx: CanvasRenderingContext2D,
		boxX: number,
		boxY: number,
		boxW: number,
		boxH: number,
		stemToX: number,
		stemY: number,
		lines: readonly string[]
	) {
		const edgeX = stemToX > boxX ? boxX + boxW : boxX;
		ctx.strokeStyle = 'rgba(244, 248, 255, 0.9)';
		ctx.lineWidth = 0.52;
		ctx.beginPath();
		ctx.moveTo(edgeX, stemY - 1.4);
		ctx.lineTo(stemToX, stemY - 1.4);
		ctx.moveTo(edgeX, stemY + 1.4);
		ctx.lineTo(stemToX, stemY + 1.4);
		ctx.stroke();

		ctx.fillStyle = 'rgba(64, 96, 210, 0.28)';
		ctx.strokeStyle = 'rgba(176, 200, 255, 0.48)';
		ctx.lineWidth = 1.2;
		ctx.fillRect(boxX, boxY, boxW, boxH);
		ctx.strokeRect(boxX, boxY, boxW, boxH);

		ctx.strokeStyle = 'rgba(246, 250, 255, 0.95)';
		ctx.lineWidth = 0.56;
		ctx.strokeRect(boxX, boxY, boxW, boxH);

		ctx.font = 'italic 600 3.35px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = 'rgba(250, 252, 255, 0.98)';
		const lineH = boxH / (lines.length + 0.5);
		for (let i = 0; i < lines.length; i++) {
			ctx.fillText(lines[i], boxX + boxW * 0.5, boxY + lineH * (i + 0.75), boxW - 3);
		}
	}

	/** Pre-bake Layer 1: Deep royal-cobalt EoE sky + volumetric bottom cumulus cloud bank at 2x */
	function buildSkyBackdrop(): HTMLCanvasElement {
		const scale = 2;
		const off = document.createElement('canvas');
		off.width = W * scale;
		off.height = H * scale;
		const ctx = off.getContext('2d');
		if (!ctx) return off;

		ctx.scale(scale, scale);

		const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
		skyGrad.addColorStop(0.0, '#010f44');
		skyGrad.addColorStop(0.24, '#051f72');
		skyGrad.addColorStop(0.54, '#1441a2');
		skyGrad.addColorStop(0.77, '#4472c5');
		skyGrad.addColorStop(0.91, '#84a8de');
		skyGrad.addColorStop(1.0, '#b6ceec');
		ctx.fillStyle = skyGrad;
		ctx.fillRect(0, 0, W, H);

		const vig = ctx.createRadialGradient(CX, H * 0.58, 35, CX, H * 0.44, W * 0.72);
		vig.addColorStop(0, 'rgba(72, 122, 224, 0.14)');
		vig.addColorStop(0.65, 'rgba(6, 24, 96, 0.1)');
		vig.addColorStop(1, 'rgba(1, 8, 42, 0.54)');
		ctx.fillStyle = vig;
		ctx.fillRect(0, 0, W, H);

		// Soft billowing cumulus cloud bank along the bottom horizon
		for (let i = 0; i < 44; i++) {
			const frac = i / 43;
			const cx = -24 + frac * (W + 48) + (prand(i * 3.1) - 0.5) * 18;
			const edgeLift = Math.pow(Math.abs(frac - 0.5) * 2, 1.8) * 18;
			const cy = H - 20 - edgeLift + (prand(i * 7.7) - 0.5) * 14;
			const r = 16 + prand(i * 11.3) * 22;
			const g = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
			g.addColorStop(0, 'rgba(228, 238, 254, 0.72)');
			g.addColorStop(0.55, 'rgba(164, 190, 228, 0.44)');
			g.addColorStop(1, 'rgba(110, 146, 206, 0)');
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.fill();
		}

		for (let i = 0; i < 64; i++) {
			const frac = i / 63;
			const cx = -18 + frac * (W + 36) + (prand(i * 13.7 + 5) - 0.5) * 18;
			const edgeLift = Math.pow(Math.abs(frac - 0.5) * 2, 2.0) * 15;
			const cy = H - 9 - edgeLift + (prand(i * 19.3 + 2) - 0.5) * 12;
			const r = 11 + prand(i * 23.1 + 9) * 18;

			const sg = ctx.createRadialGradient(cx + 2, cy + r * 0.22, r * 0.1, cx, cy + r * 0.15, r * 1.05);
			sg.addColorStop(0, 'rgba(122, 148, 190, 0.56)');
			sg.addColorStop(0.6, 'rgba(108, 134, 180, 0.28)');
			sg.addColorStop(1, 'rgba(90, 120, 175, 0)');
			ctx.fillStyle = sg;
			ctx.beginPath();
			ctx.arc(cx, cy + r * 0.15, r * 1.05, 0, Math.PI * 2);
			ctx.fill();

			const cg = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.28, r * 0.08, cx, cy - r * 0.06, r * 0.92);
			cg.addColorStop(0, 'rgba(248, 252, 255, 0.78)');
			cg.addColorStop(0.55, 'rgba(216, 230, 248, 0.44)');
			cg.addColorStop(1, 'rgba(176, 198, 232, 0)');
			ctx.fillStyle = cg;
			ctx.beginPath();
			ctx.arc(cx, cy - r * 0.06, r * 0.92, 0, Math.PI * 2);
			ctx.fill();
		}

		return off;
	}

	/**
	 * Pre-bake Layer 2: Transparent 4x supersampled exact Athanasius Kircher (1652) Systema Sephiroticum.
	 * Keeping it separate from the sky lets us composite the blazing fiery Wings of Light BEHIND the typography
	 * so every single Latin & Hebrew inscription stays 100% razor-sharp!
	 */
	function buildKircherDiagram(): HTMLCanvasElement {
		const scale = 4;
		const off = document.createElement('canvas');
		off.width = W * scale;
		off.height = H * scale;
		const ctx = off.getContext('2d');
		if (!ctx) return off;

		ctx.scale(scale, scale);

		// 1) Top En Soph orb + HORIZON ÆTERNITATIS + SYSTEMA SEPHIROTICVM / X DIVINORVM NOMINVM
		const orbG = ctx.createRadialGradient(CX, 3.5, 0, CX, 3.5, 16);
		orbG.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
		orbG.addColorStop(0.45, 'rgba(205, 224, 255, 0.48)');
		orbG.addColorStop(1, 'rgba(120, 160, 255, 0)');
		ctx.fillStyle = orbG;
		ctx.beginPath();
		ctx.arc(CX, 3.5, 16, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = '#f8fbff';
		ctx.beginPath();
		ctx.arc(CX, 2.5, 7.2, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = 'rgba(248, 251, 255, 0.98)';
		ctx.textBaseline = 'middle';

		ctx.font = '700 4.8px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('HORIZON', CX - 10, 5.5);
		ctx.textAlign = 'left';
		ctx.fillText('ÆTERNITATIS', CX + 10, 5.5);

		ctx.font = 'italic 600 3.9px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('Sephira', CX - 10, 12.2);
		ctx.fillText('Summa', CX - 10, 16.4);
		ctx.textAlign = 'left';
		ctx.fillText('Prima', CX + 10, 12.2);
		ctx.fillText('Corona', CX + 10, 16.4);

		ctx.font = '700 6.8px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('SYSTEMA', CX - 16, 25.0);
		ctx.fillText('X DIVINO', CX - 16, 33.8);
		ctx.textAlign = 'left';
		ctx.fillText('SEPHIROTICVM', CX + 16, 25.0);
		ctx.fillText('RVM NOMINVM', CX + 16, 33.8);

		// 2) All 22 exact double-lined Kircher channels
		for (const ch of CHANNELS) {
			drawKircherChannel(ctx, ch);
		}

		// 3) Exact interior inscriptions, cosmic worlds, cherubim, and Mosaic Tablets
		ctx.fillStyle = 'rgba(244, 248, 255, 0.95)';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';

		ctx.font = 'italic 600 3.3px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('Mundus Ar', CX - 3.2, 51.0);
		ctx.textAlign = 'left';
		ctx.fillText('chetypus', CX + 3.2, 51.0);

		drawCherub(ctx, CX - 16, 55.2, 0.85);
		drawCherub(ctx, CX + 16, 55.2, 0.85);

		ctx.font = 'italic 600 3.1px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'center';
		ctx.fillText('50 Portæ Lucis', CX - 26, 58.6);
		ctx.fillText('32 Semitæ Sapientiæ', CX + 27, 58.6);
		ctx.fillText('Daleth', CX + 24, 67.2);

		ctx.save();
		ctx.translate(CX + 5.2, 84);
		ctx.rotate(Math.PI * 0.5);
		ctx.font = 'italic 600 3.2px "Times New Roman", Georgia, serif';
		ctx.fillText('Linea Media', 0, 0);
		ctx.restore();

		ctx.font = 'italic 600 3.5px "Times New Roman", Georgia, serif';
		ctx.fillText('Tabulæ', CX - 17, 74.0);
		ctx.fillText('Mosaicæ', CX + 17, 74.0);
		drawMosaicTablet(ctx, CX - 17, 83.2, 8.6, 11.4);
		drawMosaicTablet(ctx, CX + 17, 83.2, 8.6, 11.4);

		ctx.font = 'italic 600 3.3px "Times New Roman", Georgia, serif';
		ctx.fillText('Lex Moysis', CX - 17, 92.6);
		ctx.fillText('Legis', CX - 17, 96.2);
		ctx.fillText('Vmbra', CX + 17, 92.6);
		ctx.fillText('æterna', CX + 17, 96.2);

		ctx.font = 'italic 600 3.2px "Times New Roman", Georgia, serif';
		ctx.fillText('Teth', CX - 15, 103.6);
		ctx.fillText('Mundus', CX - 24, 113.8);
		ctx.fillText('Orbium', CX + 24, 113.8);

		ctx.font = 'italic 600 2.6px "Times New Roman", Georgia, serif';
		ctx.fillText('72 mediæ', CX - 10, 119.2);
		ctx.fillText('potestates', CX - 10, 122.0);
		ctx.fillText('72 Potestates', CX - 27, 124.2);
		ctx.fillText('72 Potestates', CX + 27, 124.2);

		ctx.font = 'italic 600 3.2px "Times New Roman", Georgia, serif';
		ctx.fillText('Mundus', CX - 24, 152.5);
		ctx.fillText('Elementaris', CX + 24, 152.5);
		ctx.fillText('Mensa Panis', CX - 42, 140.0);
		ctx.fillText('Candelabrum', CX + 42, 140.0);

		ctx.font = 'italic 600 3.1px "Times New Roman", Georgia, serif';
		ctx.fillText('Mundus', CX - 22, 198.5);
		ctx.fillText('Sublunaris', CX + 22, 198.5);
		ctx.fillText('Terra', CX - 19, 212.0);
		ctx.fillText('Viuentium', CX + 20, 212.0);

		// 4) Exact Sephira Outer Titles (Sephira II .. Sephira X)
		ctx.font = 'italic 600 3.6px "Times New Roman", Georgia, serif';
		ctx.fillStyle = 'rgba(248, 251, 255, 0.98)';
		ctx.textAlign = 'center';

		ctx.fillText('Sephira III', CX - 72, 41.8);
		ctx.fillText('Intelligentia Siue Spiritus', CX - 75, 46.2);
		ctx.fillText('Sephira II', CX + 72, 41.8);
		ctx.fillText('Summa Sapientia', CX + 75, 46.2);

		ctx.fillText('Sephira V', CX - 72, 87.6);
		ctx.fillText('Timor · Seueritas', CX - 72, 91.8);
		ctx.fillText('Sephira IV', CX + 72, 87.6);
		ctx.fillText('Misericordia · Magnificentia', CX + 74, 91.8);

		ctx.textAlign = 'right';
		ctx.fillText('Sephi', CX - 15.5, 134);
		ctx.textAlign = 'left';
		ctx.fillText('ra VI', CX + 15.5, 134);

		ctx.textAlign = 'center';
		ctx.fillText('Sephira VIII', CX - 75, 141.6);
		ctx.fillText('Honor · Gloria', CX - 75, 145.6);
		ctx.fillText('Sephira VII', CX + 75, 141.6);
		ctx.fillText('Victoria · Æternitas', CX + 75, 145.6);

		ctx.textAlign = 'right';
		ctx.fillText('Sephira IX', CX - 16.5, 184.5);
		ctx.fillText('Fundamentum', CX - 16.5, 188.5);

		ctx.textAlign = 'right';
		ctx.fillText('Sephira X', CX - 16.5, 222.5);
		ctx.textAlign = 'left';
		ctx.fillText('Regnum', CX + 16.5, 222.5);

		// 5) Exact Kircher Rectangular Flanking Plaques
		for (const pl of PLAQUES) {
			drawFlankingPlaque(ctx, pl.x, pl.y, pl.w, pl.h, pl.stemToX, pl.stemY, pl.lines);
		}

		// 6) All 10 Sephiroth nodes (double concentric rings + 10 radial Hebrew Sephiroth + inner divine name)
		for (const s of SEPHIROTH) {
			const dg = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, NODE_R);
			dg.addColorStop(0, 'rgba(66, 94, 228, 0.62)');
			dg.addColorStop(0.65, 'rgba(28, 52, 168, 0.56)');
			dg.addColorStop(1, 'rgba(18, 38, 140, 0.44)');
			ctx.fillStyle = dg;
			ctx.beginPath();
			ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
			ctx.fill();

			ctx.strokeStyle = 'rgba(176, 200, 255, 0.5)';
			ctx.lineWidth = 1.65;
			ctx.beginPath();
			ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
			ctx.stroke();

			ctx.strokeStyle = 'rgba(250, 252, 255, 0.98)';
			ctx.lineWidth = 0.74;
			ctx.beginPath();
			ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
			ctx.stroke();

			ctx.strokeStyle = 'rgba(186, 210, 255, 0.46)';
			ctx.lineWidth = 1.1;
			ctx.beginPath();
			ctx.arc(s.x, s.y, INNER_R, 0, Math.PI * 2);
			ctx.stroke();

			ctx.strokeStyle = 'rgba(248, 251, 255, 0.96)';
			ctx.lineWidth = 0.56;
			ctx.beginPath();
			ctx.arc(s.x, s.y, INNER_R, 0, Math.PI * 2);
			ctx.stroke();

			const ringR = (INNER_R + NODE_R) * 0.5;
			ctx.save();
			ctx.font = '700 2.55px "Times New Roman", "Frank Ruhl Libre", serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(248, 251, 255, 0.96)';
			for (let g = 0; g < 10; g++) {
				const a = (g / 10) * Math.PI * 2 - Math.PI * 0.5;
				const gx = s.x + Math.cos(a) * ringR;
				const gy = s.y + Math.sin(a) * ringR;
				ctx.save();
				ctx.translate(gx, gy);
				ctx.rotate(a + Math.PI * 0.5);
				ctx.fillText(ANNULUS_NAMES[g], 0, 0);
				ctx.restore();
			}
			ctx.restore();

			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
			ctx.font = 'italic 600 2.35px "Times New Roman", Georgia, serif';
			ctx.fillText(s.name, s.x, s.y - 3.3, INNER_R * 1.75);

			ctx.font = '700 3.15px "Times New Roman", "Frank Ruhl Libre", serif';
			ctx.fillText(s.divineHebrew, s.x, s.y + 0.15, INNER_R * 1.82);

			ctx.font = 'italic 600 2.15px "Times New Roman", Georgia, serif';
			ctx.fillStyle = 'rgba(235, 245, 255, 0.94)';
			ctx.fillText(s.latinInner, s.x, s.y + 3.45, INNER_R * 1.75);
		}

		return off;
	}

	/**
	 * Draw the 9 Mass Production Eva orbital formation & sacred geometric astrolabe behind the Tree,
	 * rotating continuously at tempo-synced speed (matching EoE Third Impact sky encirclement).
	 */
	function drawNineEvaOrbitalRing(
		ctx: CanvasRenderingContext2D,
		orbitAngle: number,
		energy: number,
		beatFlash: number,
		bandLevels: Float32Array
	) {
		const cy = 118;
		const rx = 186;
		const ry = 98;

		ctx.save();
		ctx.globalCompositeOperation = 'lighter';

		// Delicate outer & inner sacred astrolabe ellipses
		ctx.strokeStyle = `rgba(148, 182, 255, ${(0.12 + energy * 0.2 + beatFlash * 0.16).toFixed(3)})`;
		ctx.lineWidth = 0.65;
		ctx.beginPath();
		ctx.ellipse(CX, cy, rx, ry, 0, 0, Math.PI * 2);
		ctx.stroke();

		ctx.strokeStyle = `rgba(128, 166, 255, ${(0.08 + energy * 0.14).toFixed(3)})`;
		ctx.setLineDash([3, 5]);
		ctx.beginPath();
		ctx.ellipse(CX, cy, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2);
		ctx.stroke();
		ctx.setLineDash([]);

		// 9 Mass Production Eva nodes connected by faint enneagram chords
		const pts: Array<[number, number]> = [];
		for (let i = 0; i < 9; i++) {
			const a = orbitAngle + (i / 9) * Math.PI * 2;
			pts.push([CX + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
		}

		// Faint 9-point star chords pulsing gently on beats
		if (energy > 0.08 || beatFlash > 0.05) {
			ctx.strokeStyle = `rgba(168, 202, 255, ${(0.06 + energy * 0.1 + beatFlash * 0.14).toFixed(3)})`;
			ctx.lineWidth = 0.45;
			ctx.beginPath();
			for (let i = 0; i < 9; i++) {
				const p0 = pts[i];
				const p1 = pts[(i + 2) % 9];
				ctx.moveTo(p0[0], p0[1]);
				ctx.lineTo(p1[0], p1[1]);
			}
			ctx.stroke();
		}

		// Each Mass Production Eva winged silhouette + luminous contrail arc
		for (let i = 0; i < 9; i++) {
			const a = orbitAngle + (i / 9) * Math.PI * 2;
			const [px, py] = pts[i];
			const bLvl = bandLevels[i % 10];

			// Silver-violet orbital contrail behind each Eva
			const trailSpan = 0.16 + energy * 0.16;
			ctx.strokeStyle = `rgba(195, 222, 255, ${(0.22 + bLvl * 0.42).toFixed(3)})`;
			ctx.lineWidth = 0.9 + bLvl * 0.8;
			ctx.beginPath();
			ctx.ellipse(CX, cy, rx, ry, 0, a - trailSpan, a);
			ctx.stroke();

			// Tiny glowing white winged Eva sigil tangent to the orbit
			const tang = Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx);
			ctx.save();
			ctx.translate(px, py);
			ctx.rotate(tang);
			const ws = 3.2 + bLvl * 2.2 + beatFlash * 1.4;
			ctx.fillStyle = `rgba(244, 250, 255, ${(0.68 + bLvl * 0.32).toFixed(3)})`;
			ctx.beginPath();
			ctx.moveTo(2.4, 0);
			ctx.lineTo(-1.8, -ws);
			ctx.lineTo(-0.5, 0);
			ctx.lineTo(-1.8, ws);
			ctx.closePath();
			ctx.fill();
			ctx.restore();
		}

		ctx.restore();
	}

	/**
	 * Draw the blazing crimson-gold Unit-01 Wings of Light / Cross centered on Tiphereth.
	 * Pass 'body' renders BEHIND the 4x Kircher diagram (zero text occlusion!).
	 * Pass 'plasma' renders onto the optical-bloom glow layer with live audio-waveform lightning veins!
	 */
	function drawFieryCross(
		ctx: CanvasRenderingContext2D,
		pass: 'body' | 'plasma',
		tSec: number,
		bass: number,
		mid: number,
		treble: number,
		energy: number,
		specBins: Float32Array,
		waveData: Uint8Array<ArrayBuffer> | null,
		live: boolean
	) {
		const nexusX = CX;
		const nexusY = SEPHIROTH[5].y; // Tiphereth (y = 134)
		const topTipY = 4;
		const bottomTipY = H - 3;

		const wingSpread = 166 + mid * 38 + bass * 22;
		const wingThick = 5.4 + bass * 4.4 + mid * 2.2;
		const spearThick = 3.2 + bass * 2.8;
		const alpha = Math.min(1, 0.78 + energy * 0.22);
		const lift = -5 + Math.sin(tSec * 2.1) * 1.4 + mid * 3.8;

		// Build spectrum-sculpted upper & lower wing contours (20 control stations per wing)
		const traceSculptedWing = (side: -1 | 1, scaleW: number, scaleH: number) => {
			const segs = 20;
			const span = wingSpread * scaleW;
			const th = wingThick * scaleH;
			const upper: Array<[number, number]> = [];
			const lower: Array<[number, number]> = [];

			for (let k = 0; k <= segs; k++) {
				const t = k / segs;
				const px = nexusX + side * span * t;
				// Graceful EoE gull-wing arch tapering to a razor tip
				const spineY = nexusY + (6 + lift * 0.45) * t * t - Math.sin(t * Math.PI * 0.92) * th * 0.45;
				const baseEnv = Math.pow(Math.sin(t * Math.PI), 0.72) * (1 - t * 0.25);
				const specIdx = Math.min(specBins.length - 1, Math.floor(t * specBins.length));
				const specBoost = 1 + specBins[specIdx] * 0.75 * Math.sin(t * Math.PI);
				const halfH = th * baseEnv * specBoost;
				upper.push([px, spineY - halfH * 0.95]);
				lower.push([px, spineY + halfH * 0.85]);
			}

			ctx.beginPath();
			ctx.moveTo(upper[0][0], upper[0][1]);
			for (let k = 1; k <= segs; k++) ctx.lineTo(upper[k][0], upper[k][1]);
			for (let k = segs - 1; k >= 0; k--) ctx.lineTo(lower[k][0], lower[k][1]);
			ctx.closePath();
		};

		const traceVerticalLance = (scaleW: number) => {
			const sw = spearThick * scaleW;
			ctx.beginPath();
			ctx.moveTo(nexusX, topTipY);
			ctx.quadraticCurveTo(nexusX - sw * 1.05, nexusY * 0.55, nexusX - sw * 0.42, nexusY);
			ctx.quadraticCurveTo(nexusX - sw * 1.05, (nexusY + bottomTipY) * 0.5, nexusX, bottomTipY);
			ctx.quadraticCurveTo(nexusX + sw * 1.05, (nexusY + bottomTipY) * 0.5, nexusX + sw * 0.42, nexusY);
			ctx.quadraticCurveTo(nexusX + sw * 1.05, nexusY * 0.55, nexusX, topTipY);
			ctx.closePath();
		};

		ctx.save();
		if (pass === 'body') {
			// Broad crimson atmospheric bloom behind the Tree
			ctx.globalCompositeOperation = 'lighter';
			const glowG = ctx.createRadialGradient(nexusX, nexusY, 3, nexusX, nexusY, 88 + energy * 42);
			glowG.addColorStop(0, `rgba(255, 200, 96, ${(0.38 + energy * 0.28).toFixed(3)})`);
			glowG.addColorStop(0.28, `rgba(255, 42, 26, ${(0.34 + bass * 0.24).toFixed(3)})`);
			glowG.addColorStop(0.66, `rgba(210, 14, 48, ${(0.14 + bass * 0.1).toFixed(3)})`);
			glowG.addColorStop(1, 'rgba(160, 8, 36, 0)');
			ctx.fillStyle = glowG;
			ctx.beginPath();
			ctx.ellipse(nexusX, nexusY, wingSpread * 0.9, 44 + energy * 18, 0, 0, Math.PI * 2);
			ctx.fill();

			// Saturated scarlet-crimson body & molten orange inner core (behind Kircher text!)
			ctx.globalCompositeOperation = 'source-over';
			ctx.fillStyle = `rgba(232, 20, 32, ${(0.86 * alpha).toFixed(3)})`;
			ctx.strokeStyle = `rgba(255, 68, 42, ${(0.95 * alpha).toFixed(3)})`;
			ctx.lineWidth = 1.4;
			traceVerticalLance(1.0);
			ctx.fill();
			ctx.stroke();

			for (const side of [-1, 1] as const) {
				traceSculptedWing(side, 1.0, 1.0);
				ctx.fill();
				ctx.stroke();
			}

			ctx.fillStyle = `rgba(255, 118, 20, ${(0.82 * alpha).toFixed(3)})`;
			traceVerticalLance(0.56);
			ctx.fill();
			for (const side of [-1, 1] as const) {
				traceSculptedWing(side, 0.95, 0.56);
				ctx.fill();
			}
		} else {
			// PLASMA PASS (drawn onto glowCanvas -> half-res optical bloom):
			// Live time-domain oscilloscope waveform crackling as molten golden plasma veins across both wings & vertical lance!
			ctx.globalCompositeOperation = 'lighter';
			const jitter = 0.85 + treble * 1.6 + bass * 0.8;

			for (const side of [-1, 1] as const) {
				const span = wingSpread * 0.96;
				const segs = 36;

				for (let strand = 0; strand < 3; strand++) {
					const sOff = (strand - 1) * 0.44;
					ctx.beginPath();
					for (let k = 0; k <= segs; k++) {
						const t = k / segs;
						const env = Math.sin(t * Math.PI);
						const px = nexusX + side * span * t;
						const spineY = nexusY + (6 + lift * 0.45) * t * t - Math.sin(t * Math.PI * 0.92) * wingThick * 0.45;

						// Live oscilloscope displacement on the primary center strand!
						let waveOff = 0;
						if (live && waveData && strand === 1) {
							const wIdx = Math.min(waveData.length - 1, Math.floor(t * (waveData.length * 0.45)));
							waveOff = (((waveData[wIdx] ?? 128) - 128) / 128) * (7.5 + bass * 7.5) * env;
						}
						const crackle =
							Math.sin(t * 24 + tSec * (6.4 + strand * 2.0) + side * 2.2 + strand * 4.1) *
							wingThick *
							0.32 *
							env *
							jitter;
						const py = spineY + sOff * wingThick * env + crackle + waveOff;
						if (k === 0) ctx.moveTo(px, py);
						else ctx.lineTo(px, py);
					}
					ctx.strokeStyle =
						strand === 1
							? `rgba(255, 250, 185, ${(0.88 + treble * 0.12).toFixed(3)})`
							: `rgba(255, 192, 48, ${(0.62 + mid * 0.3).toFixed(3)})`;
					ctx.lineWidth = strand === 1 ? 1.2 + treble * 0.65 : 0.72 + mid * 0.38;
					ctx.stroke();
				}
			}

			// Vertical Linea Media live oscilloscope plasma spine (En Soph -> Kether -> Tiphereth -> Malchuth)
			for (let strand = 0; strand < 2; strand++) {
				const sOff = strand === 0 ? -0.3 : 0.3;
				const segs = 40;
				ctx.beginPath();
				for (let k = 0; k <= segs; k++) {
					const t = k / segs;
					const py = topTipY + (bottomTipY - topTipY) * t;
					const env = Math.sin(t * Math.PI);
					let waveOff = 0;
					if (live && waveData) {
						const wIdx = Math.min(waveData.length - 1, Math.floor(t * (waveData.length * 0.5)));
						const sign = strand === 0 ? 1 : -1;
						waveOff = (((waveData[wIdx] ?? 128) - 128) / 128) * (4.2 + bass * 4.5) * env * sign;
					}
					const crackle =
						Math.sin(t * 28 - tSec * (7.2 + strand * 2.2) + strand * 3.1) *
						spearThick *
						0.36 *
						env *
						jitter;
					const px = nexusX + sOff * spearThick * env + crackle + waveOff;
					if (k === 0) ctx.moveTo(px, py);
					else ctx.lineTo(px, py);
				}
				ctx.strokeStyle =
					strand === 0
						? `rgba(255, 248, 186, ${(0.8 + bass * 0.2).toFixed(3)})`
						: `rgba(255, 182, 46, ${(0.58 + energy * 0.28).toFixed(3)})`;
				ctx.lineWidth = strand === 0 ? 0.95 + bass * 0.5 : 0.68 + mid * 0.35;
				ctx.stroke();
			}

			// Blazing white-gold Unit-01 star flare at Tiphereth intersection
			const coreR = 5.2 + energy * 7.2 + bass * 4.8;
			const coreG = ctx.createRadialGradient(nexusX, nexusY, 0, nexusX, nexusY, coreR * 2.1);
			coreG.addColorStop(0, 'rgba(255, 255, 245, 0.94)');
			coreG.addColorStop(0.32, 'rgba(255, 228, 124, 0.72)');
			coreG.addColorStop(0.68, 'rgba(255, 78, 32, 0.28)');
			coreG.addColorStop(1, 'rgba(255, 24, 40, 0)');
			ctx.fillStyle = coreG;
			ctx.beginPath();
			ctx.arc(nexusX, nexusY, coreR * 2.1, 0, Math.PI * 2);
			ctx.fill();
		}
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
			timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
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

	interface ChannelPulse {
		chanIdx: number;
		t: number;
		dir: 1 | -1;
		speed: number;
		life: number;
		hue: number; // 0 = white-lavender, 1 = ice-cyan (Serpent ascent), 2 = molten gold (Lightning descent)
	}

	interface SephiraRipple {
		sephiraId: number;
		progress: number;
		intensity: number;
		gold: boolean;
	}

	interface SkyMote {
		x: number;
		y: number;
		vy: number;
		r: number;
		phase: number;
	}

	onMount(() => {
		const skyBackdrop = buildSkyBackdrop();
		const kircherDiagram = buildKircherDiagram();

		// Dedicated emissive glow layer + fast half-res Gaussian optical bloom buffer
		const glowCanvas = document.createElement('canvas');
		const glowCtx = glowCanvas.getContext('2d');
		const bloomCanvas = document.createElement('canvas');
		bloomCanvas.width = Math.round(W * 0.5);
		bloomCanvas.height = Math.round(H * 0.5);
		const bloomCtx = bloomCanvas.getContext('2d');
		let cachedW = 0;
		let cachedH = 0;

		const bandLevels = new Float32Array(10);
		const bandPeaks = new Float32Array(10);
		const prevBands = new Float32Array(10);
		const wingSpecBins = new Float32Array(20);
		let smoothBass = 0;
		let smoothMid = 0;
		let smoothTreble = 0;
		let smoothEnergy = 0;

		// Tempo-locked 9-Eva orbital angle + beat / Lightning Flash cascade state
		let orbitAngle = -Math.PI * 0.5;
		let estimatedBpm = 120;
		let lastBeatMs = 0;
		let beatFlash = 0;
		let prevBassForBeat = 0;
		// Lightning Flash of Creation (Flaming Sword): progresses 0..9 across the 10 Sephiroth on big beat drops
		let lightningActive = false;
		let lightningProgress = 0; // 0..10 (segment index)
		let lightningIntensity = 0;
		let lightningCooldown = 0;

		const pulses: ChannelPulse[] = [];
		const ripples: SephiraRipple[] = [];
		const motes: SkyMote[] = Array.from({ length: 34 }, (_, i) => ({
			x: prand(i * 4.7 + 1) * W,
			y: 18 + prand(i * 9.3 + 2) * (H - 28),
			vy: 4 + prand(i * 15.1 + 3) * 8.5,
			r: 0.6 + prand(i * 21.7 + 4) * 1.1,
			phase: prand(i * 29.3 + 5) * Math.PI * 2
		}));

		for (let i = 0; i < 6; i++) {
			pulses.push({
				chanIdx: (i * 3) % CHANNELS.length,
				t: prand(i * 7.1),
				dir: i % 2 === 0 ? 1 : -1,
				speed: 0.35 + prand(i * 11.9) * 0.35,
				life: 0.9,
				hue: i % 3
			});
		}

		let prevMs = performance.now();

		const tick = (nowMs: number) => {
			const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
			prevMs = nowMs;
			const tSec = nowMs * 0.001;

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			const live = !!activeNode && (isPlaying || externalPlaying);

			if (live && activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				if (!timeBuf || timeBuf.length !== activeNode.fftSize) {
					timeBuf = new Uint8Array(new ArrayBuffer(activeNode.fftSize));
				}
				activeNode.getByteFrequencyData(freqBuf);
				activeNode.getByteTimeDomainData(timeBuf);

				const sr = activeNode.context.sampleRate || 48000;
				const binHz = sr / activeNode.fftSize;

				// 10 logarithmic frequency bands mapped to the 10 Sephiroth (35 Hz -> 14 kHz)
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
					const raw = Math.min(1, avg * 0.62 + peak * 0.48);
					prevBands[b] = bandLevels[b];
					const lerp = raw > bandLevels[b] ? 0.52 : 0.16;
					bandLevels[b] += (raw - bandLevels[b]) * lerp;
					bandPeaks[b] = Math.max(bandLevels[b], bandPeaks[b] - dt * 0.42);
				}

				// 20 finer spectrum bins to sculpt the horizontal fiery Wings of Light
				for (let s = 0; s < 20; s++) {
					const f0 = 50 * Math.pow(220, s / 20);
					const f1 = 50 * Math.pow(220, (s + 1) / 20);
					const k0 = Math.max(1, Math.floor(f0 / binHz));
					const k1 = Math.min(freqBuf.length - 1, Math.max(k0 + 1, Math.ceil(f1 / binHz)));
					let pk = 0;
					for (let k = k0; k <= k1; k++) {
						const v = freqBuf[k] / 255;
						if (v > pk) pk = v;
					}
					wingSpecBins[s] += (pk - wingSpecBins[s]) * Math.min(1, dt * 18);
				}
			} else {
				for (let b = 0; b < 10; b++) {
					prevBands[b] = bandLevels[b];
					const wave =
						0.12 +
						0.09 * Math.sin(tSec * 1.15 - b * 0.55) +
						0.04 * Math.sin(tSec * 2.3 + b * 1.1);
					bandLevels[b] += (wave - bandLevels[b]) * 0.1;
					bandPeaks[b] = Math.max(bandLevels[b], bandPeaks[b] - dt * 0.3);
				}
				for (let s = 0; s < 20; s++) {
					wingSpecBins[s] += (0.08 + 0.06 * Math.sin(tSec * 2.1 + s * 0.4) - wingSpecBins[s]) * 0.12;
				}
			}

			const bassRaw = bandLevels[0] * 0.55 + bandLevels[1] * 0.25 + bandLevels[2] * 0.2;
			const midRaw = (bandLevels[3] + bandLevels[4] + bandLevels[5] + bandLevels[6]) * 0.25;
			const trebleRaw = (bandLevels[7] + bandLevels[8] + bandLevels[9]) / 3;
			const energyRaw = bassRaw * 0.42 + midRaw * 0.38 + trebleRaw * 0.2;

			smoothBass += (bassRaw - smoothBass) * 0.3;
			smoothMid += (midRaw - smoothMid) * 0.26;
			smoothTreble += (trebleRaw - smoothTreble) * 0.32;
			smoothEnergy += (energyRaw - smoothEnergy) * 0.25;

			// Real-time tempo & beat onset detector (drives 9-Eva orbital revolution & Lightning Flash of Creation!)
			const bassFlux = Math.max(0, bassRaw - prevBassForBeat);
			prevBassForBeat = bassRaw;
			beatFlash = Math.max(0, beatFlash - dt * 3.8);
			lightningCooldown = Math.max(0, lightningCooldown - dt);

			if (live && bassFlux > 0.085 && bassRaw > 0.34 && nowMs - lastBeatMs > 260) {
				const intervalMs = nowMs - lastBeatMs;
				if (lastBeatMs > 0 && intervalMs >= 260 && intervalMs <= 1200) {
					const instBpm = 60000 / intervalMs;
					estimatedBpm = estimatedBpm * 0.8 + Math.max(70, Math.min(185, instBpm)) * 0.2;
				}
				lastBeatMs = nowMs;
				beatFlash = Math.min(1, 0.55 + bassRaw * 0.65);

				// Launch the Kabbalistic Lightning Flash of Creation (Kether -> ... -> Malchuth) on strong drops!
				if (lightningCooldown <= 0 && (bassFlux > 0.12 || bassRaw > 0.52)) {
					lightningActive = true;
					lightningProgress = 0;
					lightningIntensity = Math.min(1, 0.65 + bassRaw * 0.55);
					lightningCooldown = 0.72;
				}
			}

			// Tempo-synced 9-Eva orbital rotation (1 full revolution per 16 beats when live; calm drift in standby)
			const beatsPerSec = live ? estimatedBpm / 60 : 0.4;
			orbitAngle += dt * (beatsPerSec / 16) * Math.PI * 2;

			// Advance Lightning Flash of Creation cascade down the 10 Sephiroth
			if (lightningActive) {
				const prevStep = Math.floor(lightningProgress);
				lightningProgress += dt * 16.5;
				const curStep = Math.floor(lightningProgress);
				if (curStep > prevStep && curStep >= 0 && curStep < LIGHTNING_ORDER.length && ripples.length < 22) {
					ripples.push({
						sephiraId: LIGHTNING_ORDER[curStep],
						progress: 0,
						intensity: lightningIntensity,
						gold: true
					});
				}
				if (lightningProgress >= LIGHTNING_ORDER.length + 2.5) {
					lightningActive = false;
				}
			}

			// Spawn per-Sephira transient ripples & directional channel pulses (Lightning descent + Serpent ascent)
			for (let b = 0; b < 10; b++) {
				const delta = bandLevels[b] - prevBands[b];
				if (live && delta > 0.08 && bandLevels[b] > 0.34 && ripples.length < 20) {
					ripples.push({
						sephiraId: b,
						progress: 0,
						intensity: Math.min(1, bandLevels[b] * 1.15),
						gold: b === 5
					});
				}
				if (live && delta > 0.055 && bandLevels[b] > 0.26 && pulses.length < 52) {
					for (let cIdx = 0; cIdx < CHANNELS.length; cIdx++) {
						const ch = CHANNELS[cIdx];
						if ((ch.a === b || ch.b === b) && Math.random() < 0.42) {
							// High bands launch ascending Serpent of Wisdom cyan pulses; low/mid launch descending pulses
							const ascend = b >= 6;
							pulses.push({
								chanIdx: cIdx,
								t: ascend ? 1 : ch.a === b ? 0 : 1,
								dir: ascend ? -1 : ch.a === b ? 1 : -1,
								speed: 0.85 + bandLevels[b] * 1.35,
								life: 1,
								hue: b === 5 ? 2 : ascend ? 1 : 0
							});
							if (pulses.length >= 52) break;
						}
					}
				}
			}

			if (!live && pulses.length < 6 && Math.random() < 0.05) {
				pulses.push({
					chanIdx: Math.floor(Math.random() * CHANNELS.length),
					t: 0,
					dir: 1,
					speed: 0.32 + Math.random() * 0.25,
					life: 0.72,
					hue: Math.floor(Math.random() * 2)
				});
			}

			if (canvasEl) {
				const dpr = Math.max(2, Math.min(window.devicePixelRatio || 2, 3));
				const tw = Math.round(W * dpr);
				const th = Math.round(H * dpr);
				if (canvasEl.width !== tw || canvasEl.height !== th) {
					canvasEl.width = tw;
					canvasEl.height = th;
				}
				if (glowCtx && (cachedW !== tw || cachedH !== th)) {
					glowCanvas.width = tw;
					glowCanvas.height = th;
					cachedW = tw;
					cachedH = th;
				}

				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

					// LAYER 1: Pre-baked deep royal-cobalt EoE sky & volumetric cumulus cloud horizon
					ctx.drawImage(skyBackdrop, 0, 0, W, H);

					// Volumetric celestial god-rays streaming down from the En Soph orb (HORIZON ÆTERNITATIS)
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					const rayAlpha = 0.06 + smoothEnergy * 0.14 + beatFlash * 0.08;
					for (let r = -2; r <= 2; r++) {
						const spread = r * 58 + Math.sin(tSec * 0.55 + r * 1.3) * 14;
						const rg = ctx.createLinearGradient(CX, 4, CX + spread, H);
						rg.addColorStop(0, `rgba(210, 232, 255, ${(rayAlpha * 1.4).toFixed(3)})`);
						rg.addColorStop(0.55, `rgba(128, 174, 255, ${(rayAlpha * 0.5).toFixed(3)})`);
						rg.addColorStop(1, 'rgba(60, 110, 220, 0)');
						ctx.fillStyle = rg;
						ctx.beginPath();
						ctx.moveTo(CX - 5, 2);
						ctx.lineTo(CX + 5, 2);
						ctx.lineTo(CX + spread + 28, H);
						ctx.lineTo(CX + spread - 28, H);
						ctx.closePath();
						ctx.fill();
					}
					ctx.restore();

					// LAYER 2: Tempo-synced 9 Mass Production Eva orbital encirclement & astrolabe
					drawNineEvaOrbitalRing(ctx, orbitAngle, smoothEnergy, beatFlash, bandLevels);

					// LAYER 3: Crimson-gold Unit-01 Wings of Light BODY (composited BEHIND Kircher diagram so text stays 100% legible!)
					drawFieryCross(ctx, 'body', tSec, smoothBass, smoothMid, smoothTreble, smoothEnergy, wingSpecBins, timeBuf, live);

					// LAYER 4: 4x Supersampled Exact Athanasius Kircher (1652) Systema Sephiroticum Diagram
					ctx.drawImage(kircherDiagram, 0, 0, W, H);

					// LAYER 5: Emissive Audio-Visualizer Layer rendered onto glowCanvas -> half-res Gaussian bloom -> additive composite
					if (glowCtx && bloomCtx) {
						glowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
						glowCtx.clearRect(0, 0, W, H);
						glowCtx.globalCompositeOperation = 'lighter';

						// A) Live 22-Channel harmonic conduction glow (each Canalis lights up from its two Sephiroth!)
						for (let cIdx = 0; cIdx < CHANNELS.length; cIdx++) {
							const ch = CHANNELS[cIdx];
							const flux = (bandLevels[ch.a] + bandLevels[ch.b]) * 0.5;
							if (flux < 0.14) continue;
							const sa = SEPHIROTH[ch.a];
							const sb = SEPHIROTH[ch.b];
							const dx = sb.x - sa.x;
							const dy = sb.y - sa.y;
							const dist = Math.hypot(dx, dy);
							if (dist <= NODE_R * 2) continue;
							const ux = dx / dist;
							const uy = dy / dist;
							const x1 = sa.x + ux * NODE_R;
							const y1 = sa.y + uy * NODE_R;
							const x2 = sb.x - ux * NODE_R;
							const y2 = sb.y - uy * NODE_R;

							glowCtx.strokeStyle = `rgba(176, 212, 255, ${((flux - 0.12) * 0.55).toFixed(3)})`;
							glowCtx.lineWidth = 1.6 + flux * 2.4;
							glowCtx.beginPath();
							glowCtx.moveTo(x1, y1);
							glowCtx.lineTo(x2, y2);
							glowCtx.stroke();
						}

						// B) Living 10-Sephiroth Circular Spectrum Instruments (10-sector annulus meter + peak-hold ring)
						for (let i = 0; i < SEPHIROTH.length; i++) {
							const s = SEPHIROTH[i];
							const lvl = bandLevels[s.band];
							const pk = bandPeaks[s.band];
							const litSectors = Math.round(lvl * 10);

							// 10 radial annulus sectors illuminating proportionally to band energy!
							const midR = (INNER_R + NODE_R) * 0.5;
							for (let g = 0; g < litSectors; g++) {
								const a0 = (g / 10) * Math.PI * 2 - Math.PI * 0.5 - Math.PI / 11;
								const a1 = a0 + (Math.PI * 2) / 11.5;
								glowCtx.strokeStyle =
									i === 5
										? `rgba(255, 226, 138, ${(0.28 + lvl * 0.45).toFixed(3)})`
										: `rgba(196, 226, 255, ${(0.24 + lvl * 0.42).toFixed(3)})`;
								glowCtx.lineWidth = NODE_R - INNER_R - 1.2;
								glowCtx.beginPath();
								glowCtx.arc(s.x, s.y, midR, a0, a1);
								glowCtx.stroke();
							}

							// Expanding concentric resonance ring + peak-hold halo around the Sephira
							const auraR = NODE_R * (1.06 + lvl * 0.65);
							const ag = glowCtx.createRadialGradient(s.x, s.y, INNER_R * 0.5, s.x, s.y, auraR);
							if (i === 5) {
								ag.addColorStop(0, `rgba(255, 232, 165, ${(0.22 + lvl * 0.44).toFixed(3)})`);
								ag.addColorStop(0.55, `rgba(255, 132, 68, ${(0.12 + lvl * 0.26).toFixed(3)})`);
								ag.addColorStop(1, 'rgba(255, 60, 40, 0)');
							} else {
								ag.addColorStop(0, `rgba(236, 246, 255, ${(0.12 + lvl * 0.38).toFixed(3)})`);
								ag.addColorStop(0.55, `rgba(148, 186, 255, ${(0.08 + lvl * 0.25).toFixed(3)})`);
								ag.addColorStop(1, 'rgba(95, 132, 255, 0)');
							}
							glowCtx.fillStyle = ag;
							glowCtx.beginPath();
							glowCtx.arc(s.x, s.y, auraR, 0, Math.PI * 2);
							glowCtx.fill();

							// Crisp peak-hold outer resonance arc
							if (pk > 0.22) {
								const pkR = NODE_R + 1.1 + pk * 3.8;
								const sweep = pk * Math.PI * 2;
								glowCtx.strokeStyle =
									i === 5
										? `rgba(255, 236, 152, ${(pk * 0.85).toFixed(3)})`
										: `rgba(195, 236, 255, ${(pk * 0.78).toFixed(3)})`;
								glowCtx.lineWidth = 0.85;
								glowCtx.beginPath();
								glowCtx.arc(s.x, s.y, pkR, -Math.PI * 0.5, -Math.PI * 0.5 + sweep);
								glowCtx.stroke();
							}
						}

						// C) 3-Pillar Live Flanking Plaque Meters (Left Severity vs. Right Mercy spectral balance)
						for (const pl of PLAQUES) {
							const lvl = bandLevels[pl.band];
							if (lvl < 0.14) continue;
							glowCtx.strokeStyle =
								pl.side < 0
									? `rgba(176, 224, 255, ${(lvl * 0.72).toFixed(3)})`
									: `rgba(224, 206, 255, ${(lvl * 0.72).toFixed(3)})`;
							glowCtx.lineWidth = 0.9;
							glowCtx.strokeRect(pl.x - 0.6, pl.y - 0.6, pl.w + 1.2, pl.h + 1.2);

							// Sleek horizontal micro-meter bar along bottom edge of each Kircher plaque
							const barW = (pl.w - 4) * Math.min(1, lvl * 1.15);
							const barX = pl.side < 0 ? pl.x + pl.w - 2 - barW : pl.x + 2;
							glowCtx.fillStyle =
								pl.side < 0
									? `rgba(148, 234, 255, ${(0.55 + lvl * 0.45).toFixed(3)})`
									: `rgba(255, 222, 148, ${(0.55 + lvl * 0.45).toFixed(3)})`;
							glowCtx.fillRect(barX, pl.y + pl.h - 2.1, barW, 1.35);
						}

						// D) Expanding shockwave rings around triggered Sephiroth
						for (let i = ripples.length - 1; i >= 0; i--) {
							const rip = ripples[i];
							rip.progress += dt * 1.55;
							if (rip.progress >= 1) {
								ripples.splice(i, 1);
								continue;
							}
							const s = SEPHIROTH[rip.sephiraId];
							const r = NODE_R * (1.0 + rip.progress * 0.9);
							glowCtx.strokeStyle = rip.gold
								? `rgba(255, 228, 128, ${((1 - rip.progress) * rip.intensity * 0.85).toFixed(3)})`
								: `rgba(198, 232, 255, ${((1 - rip.progress) * rip.intensity * 0.7).toFixed(3)})`;
							glowCtx.lineWidth = rip.gold ? 1.25 : 0.9;
							glowCtx.beginPath();
							glowCtx.arc(s.x, s.y, r, 0, Math.PI * 2);
							glowCtx.stroke();
						}

						// E) Kabbalistic "Lightning Flash of Creation" (Flaming Sword) zigzag cascade down Kether -> Malchuth!
						if (lightningActive) {
							for (let seg = 0; seg < LIGHTNING_ORDER.length - 1; seg++) {
								const age = lightningProgress - seg;
								if (age < 0 || age > 2.4) continue;
								const segAlpha = (age < 0.35 ? age / 0.35 : Math.max(0, 1 - (age - 0.35) / 2.05)) * lightningIntensity;
								if (segAlpha < 0.03) continue;

								const sa = SEPHIROTH[LIGHTNING_ORDER[seg]];
								const sb = SEPHIROTH[LIGHTNING_ORDER[seg + 1]];
								const dx = sb.x - sa.x;
								const dy = sb.y - sa.y;
								const len = Math.max(1, Math.hypot(dx, dy));
								const nx = -dy / len;
								const ny = dx / len;

								// Jagged golden-white Flaming Sword bolt between consecutive Sephiroth
								glowCtx.beginPath();
								const steps = 6;
								for (let k = 0; k <= steps; k++) {
									const u = k / steps;
									const env = Math.sin(u * Math.PI);
									const jag = Math.sin(tSec * 42 + seg * 7.1 + k * 5.3) * 3.2 * env;
									const px = sa.x + dx * u + nx * jag;
									const py = sa.y + dy * u + ny * jag;
									if (k === 0) glowCtx.moveTo(px, py);
									else glowCtx.lineTo(px, py);
								}
								glowCtx.strokeStyle = `rgba(255, 224, 108, ${(segAlpha * 0.72).toFixed(3)})`;
								glowCtx.lineWidth = 2.6;
								glowCtx.stroke();

								glowCtx.strokeStyle = `rgba(255, 255, 238, ${(segAlpha * 0.96).toFixed(3)})`;
								glowCtx.lineWidth = 1.05;
								glowCtx.stroke();
							}
						}

						// F) Traveling directional luminous pulses along the 22 Kircher Canales
						for (let i = pulses.length - 1; i >= 0; i--) {
							const pl = pulses[i];
							pl.t += pl.dir * pl.speed * dt;
							if (pl.t < 0 || pl.t > 1) {
								pulses.splice(i, 1);
								continue;
							}
							const ch = CHANNELS[pl.chanIdx];
							const sa = SEPHIROTH[ch.a];
							const sb = SEPHIROTH[ch.b];

							const tHead = pl.t;
							const tTail = Math.max(0, Math.min(1, pl.t - pl.dir * 0.2));
							const hx = sa.x + (sb.x - sa.x) * tHead;
							const hy = sa.y + (sb.y - sa.y) * tHead;
							const tx = sa.x + (sb.x - sa.x) * tTail;
							const ty = sa.y + (sb.y - sa.y) * tTail;

							const colHead =
								pl.hue === 2
									? `rgba(255, 228, 128, ${(0.94 * pl.life).toFixed(3)})`
									: pl.hue === 1
										? `rgba(155, 244, 255, ${(0.92 * pl.life).toFixed(3)})`
										: `rgba(242, 247, 255, ${(0.92 * pl.life).toFixed(3)})`;
							const colTail =
								pl.hue === 2
									? 'rgba(255, 110, 40, 0)'
									: pl.hue === 1
										? 'rgba(95, 195, 255, 0)'
										: 'rgba(165, 185, 255, 0)';

							const pg = glowCtx.createLinearGradient(tx, ty, hx, hy);
							pg.addColorStop(0, colTail);
							pg.addColorStop(1, colHead);
							glowCtx.strokeStyle = pg;
							glowCtx.lineWidth = 2.1;
							glowCtx.lineCap = 'round';
							glowCtx.beginPath();
							glowCtx.moveTo(tx, ty);
							glowCtx.lineTo(hx, hy);
							glowCtx.stroke();

							const sg = glowCtx.createRadialGradient(hx, hy, 0, hx, hy, 3.4);
							sg.addColorStop(0, colHead);
							sg.addColorStop(1, colTail);
							glowCtx.fillStyle = sg;
							glowCtx.beginPath();
							glowCtx.arc(hx, hy, 3.4, 0, Math.PI * 2);
							glowCtx.fill();
						}

						// G) Drifting luminous sky motes rising gently from the clouds toward En Soph
						for (let i = 0; i < motes.length; i++) {
							const m = motes[i];
							m.y -= (m.vy + smoothEnergy * 16) * dt;
							if (m.y < 8) {
								m.y = H - 8 - prand(i * 3.3 + tSec) * 22;
								m.x = prand(i * 11.7 + tSec * 0.1) * W;
							}
							const mx = m.x + Math.sin(tSec * 1.4 + m.phase) * 3.5;
							const mAlpha = (0.18 + 0.24 * Math.sin(tSec * 2.2 + m.phase) + smoothTreble * 0.34) * Math.min(1, m.y / 42);
							glowCtx.fillStyle = `rgba(225, 238, 255, ${Math.max(0, mAlpha).toFixed(3)})`;
							glowCtx.beginPath();
							glowCtx.arc(mx, m.y, m.r, 0, Math.PI * 2);
							glowCtx.fill();
						}

						// H) Live Waveform & Plasma Veins Pass of the Fiery Cross / Unit-01 Wings of Light
						drawFieryCross(glowCtx, 'plasma', tSec, smoothBass, smoothMid, smoothTreble, smoothEnergy, wingSpecBins, timeBuf, live);

						// Single fast half-res Gaussian optical bloom pass (theatrical 1997 cel halation at 60 FPS)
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
						ctx.globalAlpha = Math.min(0.95, 0.72 + smoothEnergy * 0.26);
						ctx.drawImage(bloomCanvas, 0, 0, W, H);
						ctx.globalAlpha = 0.96;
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

<div class="kb-wrap" class:is-live={isLive}>
	<div class="kb-stage">
		<canvas
			bind:this={canvasEl}
			class="kb-canvas"
			aria-label="Tree of Kabbalah Systema Sephiroticum Audio Visualizer"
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
		background: #010f44;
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
