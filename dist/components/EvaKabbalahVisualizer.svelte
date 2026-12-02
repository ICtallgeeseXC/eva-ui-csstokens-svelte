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

		// Translucent channel band fill
		ctx.fillStyle = 'rgba(130, 158, 255, 0.14)';
		ctx.beginPath();
		ctx.moveTo(x1 + px * hw, y1 + py * hw);
		ctx.lineTo(x2 + px * hw, y2 + py * hw);
		ctx.lineTo(x2 - px * hw, y2 - py * hw);
		ctx.lineTo(x1 - px * hw, y1 - py * hw);
		ctx.closePath();
		ctx.fill();

		// Outer lavender-blue glow border
		ctx.strokeStyle = 'rgba(162, 188, 255, 0.42)';
		ctx.lineWidth = 1.15;
		ctx.beginPath();
		ctx.moveTo(x1 + px * hw, y1 + py * hw);
		ctx.lineTo(x2 + px * hw, y2 + py * hw);
		ctx.moveTo(x1 - px * hw, y1 - py * hw);
		ctx.lineTo(x2 - px * hw, y2 - py * hw);
		ctx.stroke();

		// Crisp white-lavender inner lines
		ctx.strokeStyle = 'rgba(244, 248, 255, 0.94)';
		ctx.lineWidth = 0.52;
		ctx.beginPath();
		ctx.moveTo(x1 + px * hw, y1 + py * hw);
		ctx.lineTo(x2 + px * hw, y2 + py * hw);
		ctx.moveTo(x1 - px * hw, y1 - py * hw);
		ctx.lineTo(x2 - px * hw, y2 - py * hw);
		ctx.stroke();

		// Channel text inscribed neatly inside the double channel
		const mx = (x1 + x2) * 0.5;
		const my = (y1 + y2) * 0.5;
		let angle = Math.atan2(dy, dx);
		// Keep text upright / readable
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
			ctx.fillStyle = 'rgba(246, 250, 255, 0.94)';
			ctx.fillText(ch.innerLabel, 0, 0, Math.max(8, clearLen - 2));
			ctx.restore();
		}

		// Optional flanking Hebrew letter + Latin letter name outside the channel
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
			ctx.fillStyle = 'rgba(235, 243, 255, 0.92)';
			ctx.fillText(ch.outerLabel, 0, 0);
			ctx.restore();
		}
	}

	// Draw twin winged cherubim emblem beneath Kether (exact motif from Kircher 1652 & Image 1)
	function drawCherub(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
		ctx.save();
		ctx.translate(x, y);
		ctx.strokeStyle = 'rgba(242, 247, 255, 0.9)';
		ctx.fillStyle = 'rgba(215, 228, 255, 0.28)';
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
		ctx.fillStyle = 'rgba(246, 250, 255, 0.92)';
		ctx.beginPath();
		ctx.arc(0, 0.3 * s, 1.6 * s, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	// Draw an arched Mosaic Tablet (Tabulae Mosaicae)
	function drawMosaicTablet(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
		ctx.save();
		ctx.translate(x, y);
		ctx.fillStyle = 'rgba(218, 232, 255, 0.25)';
		ctx.strokeStyle = 'rgba(244, 248, 255, 0.9)';
		ctx.lineWidth = 0.55;
		ctx.beginPath();
		ctx.moveTo(-w * 0.5, h * 0.5);
		ctx.lineTo(w * 0.5, h * 0.5);
		ctx.lineTo(w * 0.5, -h * 0.2);
		ctx.arc(0, -h * 0.2, w * 0.5, 0, Math.PI, true);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();

		// Five commandment lines inscribed on each tablet
		ctx.strokeStyle = 'rgba(248, 252, 255, 0.78)';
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

	// Draw a Kircher rectangular flanking plaque with double connector stem
	function drawFlankingPlaque(
		ctx: CanvasRenderingContext2D,
		boxX: number,
		boxY: number,
		boxW: number,
		boxH: number,
		stemToX: number,
		stemY: number,
		lines: string[]
	) {
		const edgeX = stemToX > boxX ? boxX + boxW : boxX;
		// Double horizontal connector stem
		ctx.strokeStyle = 'rgba(242, 247, 255, 0.88)';
		ctx.lineWidth = 0.5;
		ctx.beginPath();
		ctx.moveTo(edgeX, stemY - 1.4);
		ctx.lineTo(stemToX, stemY - 1.4);
		ctx.moveTo(edgeX, stemY + 1.4);
		ctx.lineTo(stemToX, stemY + 1.4);
		ctx.stroke();

		// Plaque box
		ctx.fillStyle = 'rgba(80, 112, 224, 0.22)';
		ctx.strokeStyle = 'rgba(170, 196, 255, 0.45)';
		ctx.lineWidth = 1.2;
		ctx.fillRect(boxX, boxY, boxW, boxH);
		ctx.strokeRect(boxX, boxY, boxW, boxH);

		ctx.strokeStyle = 'rgba(244, 248, 255, 0.94)';
		ctx.lineWidth = 0.55;
		ctx.strokeRect(boxX, boxY, boxW, boxH);

		// Multi-line serif text inside plaque
		ctx.font = 'italic 600 3.35px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = 'rgba(248, 251, 255, 0.96)';
		const lineH = boxH / (lines.length + 0.5);
		for (let i = 0; i < lines.length; i++) {
			ctx.fillText(lines[i], boxX + boxW * 0.5, boxY + lineH * (i + 0.75), boxW - 3);
		}
	}

	// Pre-bake sky, cumulus clouds, and the entire straight-ahead Kircher 1652 Systema Sephiroticum at 4x resolution
	function buildStaticBackdrop(): HTMLCanvasElement {
		const scale = 4;
		const off = document.createElement('canvas');
		off.width = W * scale;
		off.height = H * scale;
		const ctx = off.getContext('2d');
		if (!ctx) return off;

		ctx.scale(scale, scale);

		// 1) Deep royal-cobalt EoE sky gradient (matching Image 2)
		const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
		skyGrad.addColorStop(0.0, '#02124d');
		skyGrad.addColorStop(0.26, '#06237a');
		skyGrad.addColorStop(0.56, '#1544a6');
		skyGrad.addColorStop(0.78, '#4674c6');
		skyGrad.addColorStop(0.91, '#84a8de');
		skyGrad.addColorStop(1.0, '#b4cceb');
		ctx.fillStyle = skyGrad;
		ctx.fillRect(0, 0, W, H);

		// Subtle zenith vignette
		const vig = ctx.createRadialGradient(CX, H * 0.58, 35, CX, H * 0.45, W * 0.72);
		vig.addColorStop(0, 'rgba(72, 122, 224, 0.14)');
		vig.addColorStop(0.65, 'rgba(6, 26, 98, 0.08)');
		vig.addColorStop(1, 'rgba(1, 10, 48, 0.48)');
		ctx.fillStyle = vig;
		ctx.fillRect(0, 0, W, H);

		// 2) Soft luminous cumulus cloud bank along the bottom horizon (matching Image 2)
		for (let i = 0; i < 42; i++) {
			const frac = i / 41;
			const cx = -24 + frac * (W + 48) + (prand(i * 3.1) - 0.5) * 18;
			const edgeLift = Math.pow(Math.abs(frac - 0.5) * 2, 1.8) * 16;
			const cy = H - 20 - edgeLift + (prand(i * 7.7) - 0.5) * 14;
			const r = 16 + prand(i * 11.3) * 22;
			const g = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
			g.addColorStop(0, 'rgba(225, 236, 252, 0.68)');
			g.addColorStop(0.55, 'rgba(164, 190, 228, 0.42)');
			g.addColorStop(1, 'rgba(110, 146, 206, 0)');
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.fill();
		}

		for (let i = 0; i < 60; i++) {
			const frac = i / 59;
			const cx = -18 + frac * (W + 36) + (prand(i * 13.7 + 5) - 0.5) * 18;
			const edgeLift = Math.pow(Math.abs(frac - 0.5) * 2, 2.0) * 14;
			const cy = H - 9 - edgeLift + (prand(i * 19.3 + 2) - 0.5) * 12;
			const r = 11 + prand(i * 23.1 + 9) * 18;

			const sg = ctx.createRadialGradient(cx + 2, cy + r * 0.22, r * 0.1, cx, cy + r * 0.15, r * 1.05);
			sg.addColorStop(0, 'rgba(128, 152, 192, 0.54)');
			sg.addColorStop(0.6, 'rgba(112, 138, 182, 0.28)');
			sg.addColorStop(1, 'rgba(90, 120, 175, 0)');
			ctx.fillStyle = sg;
			ctx.beginPath();
			ctx.arc(cx, cy + r * 0.15, r * 1.05, 0, Math.PI * 2);
			ctx.fill();

			const cg = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.28, r * 0.08, cx, cy - r * 0.06, r * 0.92);
			cg.addColorStop(0, 'rgba(246, 250, 255, 0.76)');
			cg.addColorStop(0.55, 'rgba(214, 227, 246, 0.42)');
			cg.addColorStop(1, 'rgba(176, 198, 232, 0)');
			ctx.fillStyle = cg;
			ctx.beginPath();
			ctx.arc(cx, cy - r * 0.06, r * 0.92, 0, Math.PI * 2);
			ctx.fill();
		}

		// 3) Top En Soph orb + HORIZON ÆTERNITATIS + SYSTEMA SEPHIROTICVM / X DIVINORVM NOMINVM
		const orbG = ctx.createRadialGradient(CX, 3.5, 0, CX, 3.5, 16);
		orbG.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
		orbG.addColorStop(0.45, 'rgba(205, 224, 255, 0.45)');
		orbG.addColorStop(1, 'rgba(120, 160, 255, 0)');
		ctx.fillStyle = orbG;
		ctx.beginPath();
		ctx.arc(CX, 3.5, 16, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = '#f6f9ff';
		ctx.beginPath();
		ctx.arc(CX, 2.5, 7.2, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = 'rgba(246, 250, 255, 0.96)';
		ctx.textBaseline = 'middle';

		// HORIZON ÆTERNITATIS
		ctx.font = '700 4.8px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('HORIZON', CX - 10, 5.5);
		ctx.textAlign = 'left';
		ctx.fillText('ÆTERNITATIS', CX + 10, 5.5);

		// Sephira Prima / Summa Corona
		ctx.font = 'italic 600 3.9px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('Sephira', CX - 10, 12.2);
		ctx.fillText('Summa', CX - 10, 16.4);
		ctx.textAlign = 'left';
		ctx.fillText('Prima', CX + 10, 12.2);
		ctx.fillText('Corona', CX + 10, 16.4);

		// SYSTEMA SEPHIROTICVM / X DIVINORVM NOMINVM
		ctx.font = '700 6.8px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('SYSTEMA', CX - 16, 25.0);
		ctx.fillText('X DIVINO', CX - 16, 33.8);
		ctx.textAlign = 'left';
		ctx.fillText('SEPHIROTICVM', CX + 16, 25.0);
		ctx.fillText('RVM NOMINVM', CX + 16, 33.8);

		// 4) Draw all 22 double-lined Kircher channels
		for (const ch of CHANNELS) {
			drawKircherChannel(ctx, ch);
		}

		// 5) Exact interior inscriptions, cosmic worlds, cherubim, and Mosaic Tablets (Kircher 1652)
		ctx.fillStyle = 'rgba(242, 247, 255, 0.92)';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';

		// Mundus Archetypus + twin cherubim under Kether
		ctx.font = 'italic 600 3.3px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'right';
		ctx.fillText('Mundus Ar', CX - 3.2, 51.0);
		ctx.textAlign = 'left';
		ctx.fillText('chetypus', CX + 3.2, 51.0);

		drawCherub(ctx, CX - 16, 55.2, 0.85);
		drawCherub(ctx, CX + 16, 55.2, 0.85);

		// 50 Portae Lucis (left) / 32 Semitae Sapientiae (right) directly above Canalis 4
		ctx.font = 'italic 600 3.1px "Times New Roman", Georgia, serif';
		ctx.textAlign = 'center';
		ctx.fillText('50 Portæ Lucis', CX - 26, 58.6);
		ctx.fillText('32 Semitæ Sapientiæ', CX + 27, 58.6);

		// Daleth below Canalis 4 (right side, matching Image 1)
		ctx.fillText('Daleth', CX + 24, 67.2);

		// Linea Media vertical label along left of Canalis 3
		ctx.save();
		ctx.translate(CX + 5.2, 84);
		ctx.rotate(Math.PI * 0.5);
		ctx.font = 'italic 600 3.2px "Times New Roman", Georgia, serif';
		ctx.fillText('Linea Media', 0, 0);
		ctx.restore();

		// Tabulae Mosaicae + arched tablets + Lex Moysis Legis / Vmbra aeterna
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

		// Mundus Orbium + 72 mediae potestates + 72 Potestates sinistrae/dextrae
		ctx.font = 'italic 600 3.2px "Times New Roman", Georgia, serif';
		ctx.fillText('Teth', CX - 15, 103.6);
		ctx.fillText('Mundus', CX - 24, 113.8);
		ctx.fillText('Orbium', CX + 24, 113.8);

		ctx.font = 'italic 600 2.6px "Times New Roman", Georgia, serif';
		ctx.fillText('72 mediæ', CX - 10, 119.2);
		ctx.fillText('potestates', CX - 10, 122.0);
		ctx.fillText('72 Potestates', CX - 27, 124.2);
		ctx.fillText('72 Potestates', CX + 27, 124.2);

		// Lower cosmic realms: Mundus Elementaris & Terra Viventium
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

		// 6) Exact Sephira Outer Titles (Sephira II .. Sephira X)
		ctx.font = 'italic 600 3.6px "Times New Roman", Georgia, serif';
		ctx.fillStyle = 'rgba(246, 250, 255, 0.96)';
		ctx.textAlign = 'center';

		// Sephira III (Binah - left) & Sephira II (Cochma - right)
		ctx.fillText('Sephira III', CX - 72, 41.8);
		ctx.fillText('Intelligentia Siue Spiritus', CX - 75, 46.2);
		ctx.fillText('Sephira II', CX + 72, 41.8);
		ctx.fillText('Summa Sapientia', CX + 75, 46.2);

		// Sephira V (Pechad - left) & Sephira IV (Chesed - right)
		ctx.fillText('Sephira V', CX - 72, 87.6);
		ctx.fillText('Timor · Seueritas', CX - 72, 91.8);
		ctx.fillText('Sephira IV', CX + 72, 87.6);
		ctx.fillText('Misericordia · Magnificentia', CX + 74, 91.8);

		// Sephira VI (Tiphereth)
		ctx.textAlign = 'right';
		ctx.fillText('Sephi', CX - 15.5, 134);
		ctx.textAlign = 'left';
		ctx.fillText('ra VI', CX + 15.5, 134);

		// Sephira VIII (Hod - left) & Sephira VII (Nezach - right)
		ctx.textAlign = 'center';
		ctx.fillText('Sephira VIII', CX - 75, 141.6);
		ctx.fillText('Honor · Gloria', CX - 75, 145.6);
		ctx.fillText('Sephira VII', CX + 75, 141.6);
		ctx.fillText('Victoria · Æternitas', CX + 75, 145.6);

		// Sephira IX (Iesod)
		ctx.textAlign = 'right';
		ctx.fillText('Sephira IX', CX - 16.5, 184.5);
		ctx.fillText('Fundamentum', CX - 16.5, 188.5);

		// Sephira X (Malchuth)
		ctx.textAlign = 'right';
		ctx.fillText('Sephira X', CX - 16.5, 222.5);
		ctx.textAlign = 'left';
		ctx.fillText('Regnum', CX + 16.5, 222.5);

		// 7) Exact Kircher Rectangular Flanking Plaques (left & right of the Tree)
		// Left of Pechad (Sephira V)
		drawFlankingPlaque(ctx, 84, 98, 52, 20, CX - 66 - NODE_R, 108, [
			'35 Principes',
			'a seueritate ori-',
			'ginem ducentes'
		]);
		// Right of Chesed (Sephira IV)
		drawFlankingPlaque(ctx, 324, 98, 52, 20, CX + 66 + NODE_R, 108, [
			'35 Principes',
			'a misericordia ori-',
			'ginem ducentes'
		]);
		// Left on Canalis 13 (365 negative commandments)
		drawFlankingPlaque(ctx, 94, 126, 46, 15, CX - 66 - 2, 133.5, [
			'365 Præcepta',
			'Legis negatiua'
		]);
		// Right on Canalis 11 (248 positive commandments)
		drawFlankingPlaque(ctx, 320, 126, 46, 15, CX + 66 + 2, 133.5, [
			'248 Præcepta',
			'Legis affirmatiua'
		]);
		// Left of Hod (Sephira VIII)
		drawFlankingPlaque(ctx, 94, 153, 44, 14, CX - 66 - NODE_R, 160, [
			'Columna Sinistra',
			'Seueritatis'
		]);
		// Right of Nezach (Sephira VII)
		drawFlankingPlaque(ctx, 322, 153, 44, 14, CX + 66 + NODE_R, 160, [
			'Columna Dextra',
			'Clementiæ'
		]);

		// 8) Draw all 10 Sephiroth nodes (double concentric rings + 10 radial Hebrew Sephiroth + inner divine name)
		for (const s of SEPHIROTH) {
			// Translucent indigo-violet inner disc fill
			const dg = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, NODE_R);
			dg.addColorStop(0, 'rgba(92, 118, 240, 0.44)');
			dg.addColorStop(0.65, 'rgba(42, 68, 188, 0.34)');
			dg.addColorStop(1, 'rgba(26, 48, 156, 0.24)');
			ctx.fillStyle = dg;
			ctx.beginPath();
			ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
			ctx.fill();

			// Outer ring (soft glow + crisp white-lavender stroke)
			ctx.strokeStyle = 'rgba(170, 196, 255, 0.46)';
			ctx.lineWidth = 1.6;
			ctx.beginPath();
			ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
			ctx.stroke();

			ctx.strokeStyle = 'rgba(248, 251, 255, 0.98)';
			ctx.lineWidth = 0.72;
			ctx.beginPath();
			ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
			ctx.stroke();

			// Inner ring
			ctx.strokeStyle = 'rgba(182, 206, 255, 0.42)';
			ctx.lineWidth = 1.1;
			ctx.beginPath();
			ctx.arc(s.x, s.y, INNER_R, 0, Math.PI * 2);
			ctx.stroke();

			ctx.strokeStyle = 'rgba(246, 250, 255, 0.94)';
			ctx.lineWidth = 0.55;
			ctx.beginPath();
			ctx.arc(s.x, s.y, INNER_R, 0, Math.PI * 2);
			ctx.stroke();

			// 10 radial Hebrew Sephiroth names in the annulus between INNER_R and NODE_R
			const ringR = (INNER_R + NODE_R) * 0.5;
			ctx.save();
			ctx.font = '700 2.55px "Times New Roman", "Frank Ruhl Libre", serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(244, 248, 255, 0.94)';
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

			// Inner circle: Sephira Latin name (top), Hebrew Divine Name (center), Latin attribute (bottom)
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(250, 252, 255, 0.98)';
			ctx.font = 'italic 600 2.35px "Times New Roman", Georgia, serif';
			ctx.fillText(s.name, s.x, s.y - 3.3, INNER_R * 1.75);

			ctx.font = '700 3.15px "Times New Roman", "Frank Ruhl Libre", serif';
			ctx.fillText(s.divineHebrew, s.x, s.y + 0.15, INNER_R * 1.82);

			ctx.font = 'italic 600 2.15px "Times New Roman", Georgia, serif';
			ctx.fillStyle = 'rgba(232, 242, 255, 0.92)';
			ctx.fillText(s.latinInner, s.x, s.y + 3.45, INNER_R * 1.75);
		}

		return off;
	}

	// Draw the fiery crimson-gold Cross / Unit-01 Wings of Light centered over Tiphereth (matching Image 2 colors)
	function drawFieryCross(
		ctx: CanvasRenderingContext2D,
		tSec: number,
		bass: number,
		mid: number,
		treble: number,
		energy: number
	) {
		const nexusX = CX;
		const nexusY = SEPHIROTH[5].y; // Tiphereth center (y = 134)
		const topTipY = 2;
		const bottomTipY = H - 2;

		const wingSpread = 158 + mid * 34 + bass * 20;
		const wingThick = 4.2 + bass * 3.8 + mid * 1.8;
		const spearThick = 2.6 + bass * 2.4;
		const alpha = Math.min(1, 0.72 + energy * 0.28);

		ctx.save();
		ctx.globalCompositeOperation = 'lighter';

		// 1) Broad crimson-gold radial bloom at Tiphereth nexus
		const glowG = ctx.createRadialGradient(nexusX, nexusY, 2, nexusX, nexusY, 76 + energy * 38);
		glowG.addColorStop(0, `rgba(255, 215, 115, ${0.34 + energy * 0.26})`);
		glowG.addColorStop(0.3, `rgba(255, 48, 28, ${0.28 + bass * 0.22})`);
		glowG.addColorStop(0.68, `rgba(215, 18, 46, ${0.12 + bass * 0.1})`);
		glowG.addColorStop(1, 'rgba(180, 10, 40, 0)');
		ctx.fillStyle = glowG;
		ctx.beginPath();
		ctx.ellipse(nexusX, nexusY, wingSpread * 0.85, 36 + energy * 16, 0, 0, Math.PI * 2);
		ctx.fill();

		// Helper: horizontal sweeping fiery wing (side = -1 left, +1 right)
		const traceWing = (side: number, scaleW: number, scaleH: number) => {
			const span = wingSpread * scaleW;
			const th = wingThick * scaleH;
			const lift = -4 + Math.sin(tSec * 2.2) * 1.2 + mid * 3.5;

			ctx.beginPath();
			ctx.moveTo(nexusX, nexusY - th * 0.34);
			ctx.bezierCurveTo(
				nexusX + side * span * 0.24,
				nexusY - th * 1.38 + lift * 0.3,
				nexusX + side * span * 0.58,
				nexusY - th * 0.55 + lift,
				nexusX + side * span,
				nexusY + 5 + lift * 0.4
			);
			ctx.bezierCurveTo(
				nexusX + side * span * 0.58,
				nexusY + th * 1.12 + lift * 0.5,
				nexusX + side * span * 0.24,
				nexusY + th * 1.05,
				nexusX,
				nexusY + th * 0.36
			);
			ctx.closePath();
		};

		// Helper: slender vertical crimson-gold lance along Linea Media (Kether -> Tiphereth -> Malchuth)
		const traceVerticalLance = (scaleW: number) => {
			const sw = spearThick * scaleW;
			ctx.beginPath();
			ctx.moveTo(nexusX, topTipY);
			ctx.quadraticCurveTo(nexusX - sw * 0.95, nexusY * 0.55, nexusX - sw * 0.38, nexusY);
			ctx.quadraticCurveTo(nexusX - sw * 0.95, (nexusY + bottomTipY) * 0.5, nexusX, bottomTipY);
			ctx.quadraticCurveTo(nexusX + sw * 0.95, (nexusY + bottomTipY) * 0.5, nexusX + sw * 0.38, nexusY);
			ctx.quadraticCurveTo(nexusX + sw * 0.95, nexusY * 0.55, nexusX, topTipY);
			ctx.closePath();
		};

		// Crimson-scarlet outer wing & lance silhouette (semi-translucent so Kircher text stays legible underneath!)
		ctx.fillStyle = `rgba(245, 24, 34, ${0.56 * alpha})`;
		ctx.strokeStyle = `rgba(255, 62, 46, ${0.84 * alpha})`;
		ctx.lineWidth = 1.25;
		traceVerticalLance(1.0);
		ctx.fill();
		ctx.stroke();

		for (const side of [-1, 1]) {
			traceWing(side, 1.0, 1.0);
			ctx.fill();
			ctx.stroke();
		}

		// Molten orange inner plasma body
		ctx.fillStyle = `rgba(255, 112, 22, ${0.58 * alpha})`;
		traceVerticalLance(0.55);
		ctx.fill();
		for (const side of [-1, 1]) {
			traceWing(side, 0.94, 0.54);
			ctx.fill();
		}

		// Crackling golden-yellow plasma veins along wings & vertical pillar
		const jitter = 0.9 + treble * 1.65 + bass * 0.75;
		for (const side of [-1, 1]) {
			const span = wingSpread * 0.96;
			const lift = -4 + Math.sin(tSec * 2.2) * 1.2 + mid * 3.5;
			for (let strand = 0; strand < 3; strand++) {
				const sOff = (strand - 1) * 0.42;
				ctx.beginPath();
				const segs = 18;
				for (let k = 0; k <= segs; k++) {
					const t = k / segs;
					const env = Math.sin(t * Math.PI);
					const px = nexusX + side * span * t;
					const archY = nexusY + (5 + lift * 0.4) * t * t - Math.sin(t * Math.PI * 0.9) * wingThick * 0.18;
					const crackle =
						Math.sin(t * 22 + tSec * (6.2 + strand * 1.9) + side * 2.1 + strand * 4.2) *
						wingThick *
						0.38 *
						env *
						jitter;
					const py = archY + sOff * wingThick * env + crackle;
					if (k === 0) ctx.moveTo(px, py);
					else ctx.lineTo(px, py);
				}
				ctx.strokeStyle =
					strand === 1
						? `rgba(255, 248, 175, ${0.86 + treble * 0.14})`
						: `rgba(255, 194, 52, ${0.65 + mid * 0.28})`;
				ctx.lineWidth = strand === 1 ? 1.15 + treble * 0.65 : 0.75 + mid * 0.4;
				ctx.stroke();
			}
		}

		// Vertical crackling plasma veins along Linea Media
		for (let strand = 0; strand < 2; strand++) {
			const sOff = strand === 0 ? -0.28 : 0.28;
			ctx.beginPath();
			const segs = 26;
			for (let k = 0; k <= segs; k++) {
				const t = k / segs;
				const py = topTipY + (bottomTipY - topTipY) * t;
				const env = Math.sin(t * Math.PI);
				const crackle =
					Math.sin(t * 30 - tSec * (7.0 + strand * 2.2) + strand * 3.1) *
					spearThick *
					0.55 *
					env *
					jitter;
				const px = nexusX + sOff * spearThick * env + crackle;
				if (k === 0) ctx.moveTo(px, py);
				else ctx.lineTo(px, py);
			}
			ctx.strokeStyle =
				strand === 0
					? `rgba(255, 248, 185, ${0.82 + bass * 0.18})`
					: `rgba(255, 188, 48, ${0.64 + energy * 0.25})`;
			ctx.lineWidth = strand === 0 ? 0.95 + bass * 0.55 : 0.7 + mid * 0.35;
			ctx.stroke();
		}

		// Blazing white-gold star flare at Tiphereth
		const coreR = 5.5 + energy * 7.5 + bass * 4.5;
		const coreG = ctx.createRadialGradient(nexusX, nexusY, 0, nexusX, nexusY, coreR * 2.2);
		coreG.addColorStop(0, 'rgba(255, 255, 245, 0.96)');
		coreG.addColorStop(0.3, 'rgba(255, 230, 128, 0.78)');
		coreG.addColorStop(0.65, 'rgba(255, 82, 34, 0.3)');
		coreG.addColorStop(1, 'rgba(255, 24, 40, 0)');
		ctx.fillStyle = coreG;
		ctx.beginPath();
		ctx.arc(nexusX, nexusY, coreR * 2.2, 0, Math.PI * 2);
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

	interface ChannelPulse {
		chanIdx: number;
		t: number;
		dir: 1 | -1;
		speed: number;
		life: number;
		hue: number;
	}

	interface SephiraRipple {
		sephiraId: number;
		progress: number;
		intensity: number;
	}

	interface SkyMote {
		x: number;
		y: number;
		vy: number;
		r: number;
		phase: number;
	}

	onMount(() => {
		const staticBackdrop = buildStaticBackdrop();

		const bandLevels = new Float32Array(10);
		const prevBands = new Float32Array(10);
		let smoothBass = 0;
		let smoothMid = 0;
		let smoothTreble = 0;
		let smoothEnergy = 0;

		const pulses: ChannelPulse[] = [];
		const ripples: SephiraRipple[] = [];
		const motes: SkyMote[] = Array.from({ length: 32 }, (_, i) => ({
			x: prand(i * 4.7 + 1) * W,
			y: 20 + prand(i * 9.3 + 2) * (H - 30),
			vy: 4 + prand(i * 15.1 + 3) * 8,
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
				activeNode.getByteFrequencyData(freqBuf);
				const sr = activeNode.context.sampleRate || 48000;
				const binHz = sr / activeNode.fftSize;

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
				for (let b = 0; b < 10; b++) {
					prevBands[b] = bandLevels[b];
					const wave =
						0.12 +
						0.09 * Math.sin(tSec * 1.15 - b * 0.55) +
						0.04 * Math.sin(tSec * 2.3 + b * 1.1);
					bandLevels[b] += (wave - bandLevels[b]) * 0.1;
				}
			}

			const bassRaw = bandLevels[0] * 0.55 + bandLevels[1] * 0.25 + bandLevels[2] * 0.2;
			const midRaw = (bandLevels[3] + bandLevels[4] + bandLevels[5] + bandLevels[6]) * 0.25;
			const trebleRaw = (bandLevels[7] + bandLevels[8] + bandLevels[9]) / 3;
			const energyRaw = bassRaw * 0.42 + midRaw * 0.38 + trebleRaw * 0.2;

			smoothBass += (bassRaw - smoothBass) * 0.28;
			smoothMid += (midRaw - smoothMid) * 0.25;
			smoothTreble += (trebleRaw - smoothTreble) * 0.3;
			smoothEnergy += (energyRaw - smoothEnergy) * 0.24;

			// Spawn audio-reactive ripples & traveling channel energy pulses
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
					for (let cIdx = 0; cIdx < CHANNELS.length; cIdx++) {
						const ch = CHANNELS[cIdx];
						if ((ch.a === b || ch.b === b) && Math.random() < 0.38) {
							pulses.push({
								chanIdx: cIdx,
								t: ch.a === b ? 0 : 1,
								dir: ch.a === b ? 1 : -1,
								speed: 0.8 + bandLevels[b] * 1.25,
								life: 1,
								hue: b === 5 ? 2 : b <= 2 ? 0 : 1
							});
							if (pulses.length >= 44) break;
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
				// Use at least 2x internal DPR so the fine Kircher typography stays razor-sharp
				const dpr = Math.max(2, Math.min(window.devicePixelRatio || 2, 3));
				const tw = Math.round(W * dpr);
				const th = Math.round(H * dpr);
				if (canvasEl.width !== tw || canvasEl.height !== th) {
					canvasEl.width = tw;
					canvasEl.height = th;
				}
				const ctx = canvasEl.getContext('2d');
				if (ctx) {
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

					// A) Blit 4x supersampled sky, clouds, and straight-ahead Kircher Systema Sephiroticum
					ctx.drawImage(staticBackdrop, 0, 0, W, H);

					// B) Subtle royal-indigo atmospheric swell on bass
					if (smoothBass > 0.14) {
						ctx.save();
						ctx.globalCompositeOperation = 'lighter';
						const atm = ctx.createRadialGradient(CX, 118, 14, CX, 118, 210);
						atm.addColorStop(0, `rgba(118, 142, 255, ${smoothBass * 0.16})`);
						atm.addColorStop(0.55, `rgba(68, 92, 230, ${smoothBass * 0.08})`);
						atm.addColorStop(1, 'rgba(20, 40, 160, 0)');
						ctx.fillStyle = atm;
						ctx.fillRect(0, 0, W, H);
						ctx.restore();
					}

					// C) Audio-reactive halos, brightened rings & shockwave ripples on the 10 Sephiroth
					ctx.save();
					ctx.globalCompositeOperation = 'lighter';
					for (let i = 0; i < SEPHIROTH.length; i++) {
						const s = SEPHIROTH[i];
						const lvl = bandLevels[s.band];
						const auraR = NODE_R * (1.1 + lvl * 0.72);
						const ag = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, auraR);
						if (i === 5) {
							ag.addColorStop(0, `rgba(255, 224, 172, ${0.22 + lvl * 0.42})`);
							ag.addColorStop(0.5, `rgba(215, 168, 255, ${0.14 + lvl * 0.26})`);
							ag.addColorStop(1, 'rgba(130, 110, 255, 0)');
						} else {
							ag.addColorStop(0, `rgba(240, 246, 255, ${0.12 + lvl * 0.38})`);
							ag.addColorStop(0.5, `rgba(158, 186, 255, ${0.08 + lvl * 0.26})`);
							ag.addColorStop(1, 'rgba(105, 132, 255, 0)');
						}
						ctx.fillStyle = ag;
						ctx.beginPath();
						ctx.arc(s.x, s.y, auraR, 0, Math.PI * 2);
						ctx.fill();

						if (lvl > 0.25) {
							ctx.strokeStyle = `rgba(232, 244, 255, ${(lvl - 0.22) * 0.75})`;
							ctx.lineWidth = 0.8 + lvl * 1.3;
							ctx.beginPath();
							ctx.arc(s.x, s.y, NODE_R, 0, Math.PI * 2);
							ctx.stroke();
						}
					}

					for (let i = ripples.length - 1; i >= 0; i--) {
						const rip = ripples[i];
						rip.progress += dt * 1.5;
						if (rip.progress >= 1) {
							ripples.splice(i, 1);
							continue;
						}
						const s = SEPHIROTH[rip.sephiraId];
						const r = NODE_R * (1.0 + rip.progress * 0.78);
						ctx.strokeStyle = `rgba(205, 226, 255, ${(1 - rip.progress) * rip.intensity * 0.65})`;
						ctx.lineWidth = 0.9;
						ctx.beginPath();
						ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
						ctx.stroke();
					}

					// D) Traveling luminous pulses along the 22 Kircher Canales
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
						const tTail = Math.max(0, Math.min(1, pl.t - pl.dir * 0.18));
						const hx = sa.x + (sb.x - sa.x) * tHead;
						const hy = sa.y + (sb.y - sa.y) * tHead;
						const tx = sa.x + (sb.x - sa.x) * tTail;
						const ty = sa.y + (sb.y - sa.y) * tTail;

						const colHead =
							pl.hue === 2
								? `rgba(255, 220, 120, ${0.9 * pl.life})`
								: pl.hue === 1
									? `rgba(175, 238, 255, ${0.9 * pl.life})`
									: `rgba(240, 245, 255, ${0.9 * pl.life})`;
						const colTail =
							pl.hue === 2
								? 'rgba(255, 110, 40, 0)'
								: pl.hue === 1
									? 'rgba(110, 195, 255, 0)'
									: 'rgba(165, 185, 255, 0)';

						const pg = ctx.createLinearGradient(tx, ty, hx, hy);
						pg.addColorStop(0, colTail);
						pg.addColorStop(1, colHead);
						ctx.strokeStyle = pg;
						ctx.lineWidth = 2.0;
						ctx.lineCap = 'round';
						ctx.beginPath();
						ctx.moveTo(tx, ty);
						ctx.lineTo(hx, hy);
						ctx.stroke();

						const sg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 3.2);
						sg.addColorStop(0, colHead);
						sg.addColorStop(1, colTail);
						ctx.fillStyle = sg;
						ctx.beginPath();
						ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
						ctx.fill();
					}

					// E) Drifting luminous sky motes rising gently from the cloud bank
					for (let i = 0; i < motes.length; i++) {
						const m = motes[i];
						m.y -= (m.vy + smoothEnergy * 15) * dt;
						if (m.y < 8) {
							m.y = H - 8 - prand(i * 3.3 + tSec) * 22;
							m.x = prand(i * 11.7 + tSec * 0.1) * W;
						}
						const mx = m.x + Math.sin(tSec * 1.4 + m.phase) * 3.5;
						const mAlpha = (0.18 + 0.24 * Math.sin(tSec * 2.2 + m.phase) + smoothTreble * 0.32) * Math.min(1, m.y / 45);
						ctx.fillStyle = `rgba(225, 238, 255, ${Math.max(0, mAlpha)})`;
						ctx.beginPath();
						ctx.arc(mx, m.y, m.r, 0, Math.PI * 2);
						ctx.fill();
					}
					ctx.restore();

					// F) Central Blazing Fiery Crimson-Gold Cross / Unit-01 Wings of Light over Tiphereth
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
