<svelte:options customElement={{ tag: 'eva-network-cascade', shadow: 'none' }} />

<script lang="ts">
	import { onMount } from 'svelte';
	import EvaHudBox from './EvaHudBox.svelte';
	import EvaTransportButton from './EvaTransportButton.svelte';

	interface Props {
		audioSrc?: string;
		beamSensitivity?: number;
		orbitSpeed?: number;
		showLabels?: boolean;
		showControls?: boolean;
		externalAnalyser?: AnalyserNode | null;
		externalPlaying?: boolean;
		externalTrackLabel?: string;
	}

	let {
		audioSrc = '/audio/nerv-pulse.mp3',
		beamSensitivity = 1,
		orbitSpeed = 1,
		showLabels = true,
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

	let activeBeams = $state(0);
	let breachCount = $state(0);
	let netStatus = $state<'STANDBY' | 'ACTIVE' | 'BREACH'>('STANDBY');

	let audioEl: HTMLAudioElement | null = null;
	let audioCtx: AudioContext | null = null;
	let analyser: AnalyserNode | null = null;
	let sourceNode: MediaElementAudioSourceNode | null = null;
	let freqBuf: Uint8Array<ArrayBuffer> | null = null;
	let rafId = 0;
	let objectUrl: string | null = null;

	interface Point2D {
		x: number;
		y: number;
		scale: number;
	}

	interface NetNode {
		id: string;
		wx: number;
		wy: number;
		wz: number;
		p: Point2D;
		band: number;
		energy: number;
		children: number[]; // indices into next tier
	}

	interface Edge {
		a: number;
		b: number;
	}

	/** True 3D isometric-perspective camera with live yaw, pitch, and pan */
	function project(
		wx: number,
		wy: number,
		wz: number,
		yaw = 0.24,
		pitch = 0.54,
		panX = 0,
		camDist = 5.4
	): Point2D {
		// 1) Yaw around Y axis (horizontal 3D orbit)
		const cy = Math.cos(yaw);
		const sy = Math.sin(yaw);
		const x1 = wx * cy - wz * sy + panX;
		const z1 = wx * sy + wz * cy;

		// 2) Pitch around X axis (isometric elevation tilt)
		const cp = Math.cos(pitch);
		const sp = Math.sin(pitch);
		const y2 = wy * cp - z1 * sp;
		const z2 = wy * sp + z1 * cp;

		// 3) Perspective divide
		const fov = 370;
		const depth = Math.max(1.6, camDist + z2);
		const scale = fov / depth;
		return {
			x: W * 0.5 + x1 * scale,
			y: H * 0.53 + y2 * scale,
			scale
		};
	}

	function buildHexLayer(
		cols: number,
		rows: number,
		radius: number,
		yPlane: number,
		zOffset: number,
		idStart: number,
		digits: number,
		bandCount: number
	): { nodes: NetNode[]; edges: Edge[] } {
		const nodes: NetNode[] = [];
		const edgeSet = new Set<string>();
		const edges: Edge[] = [];
		const keyMap = new Map<string, number>();

		const dx = radius * Math.sqrt(3);
		const dz = radius * 1.5;

		function getOrAddVertex(wx: number, wz: number): number {
			const k = `${Math.round(wx * 25)},${Math.round(wz * 25)}`;
			const existing = keyMap.get(k);
			if (existing !== undefined) return existing;
			const idx = nodes.length;
			const p = project(wx, yPlane, wz);
			const nx = Math.max(0, Math.min(1, p.x / W));
			const band = Math.min(bandCount - 1, Math.floor(nx * bandCount));
			const code = idStart + ((idx * 37 + 13) % (digits === 4 ? 7900 : 620));
			nodes.push({
				id: String(code).padStart(digits, '0'),
				wx,
				wy: yPlane,
				wz,
				p,
				band,
				energy: 0,
				children: []
			});
			keyMap.set(k, idx);
			return idx;
		}

		for (let r = -Math.floor(rows / 2); r <= Math.ceil(rows / 2); r++) {
			for (let c = -Math.floor(cols / 2); c <= Math.ceil(cols / 2); c++) {
				const cx = c * dx + (r & 1 ? dx * 0.5 : 0);
				const cz = zOffset + r * dz;
				const verts: number[] = [];
				for (let i = 0; i < 6; i++) {
					const a = (Math.PI / 3) * i - Math.PI / 6;
					verts.push(getOrAddVertex(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius));
				}
				for (let i = 0; i < 6; i++) {
					const a = verts[i];
					const b = verts[(i + 1) % 6];
					const ek = a < b ? `${a}-${b}` : `${b}-${a}`;
					if (!edgeSet.has(ek)) {
						edgeSet.add(ek);
						edges.push({ a, b });
					}
				}
			}
		}

		return { nodes, edges };
	}

	function buildTopology() {
		// Tier 0: Single large hovering white/rose apex hexagon
		const apexCodes = ['62', '53', '63', '74', '73', '48'];
		const apexR = 1.65;
		const apexY = -1.18;
		const apexZ = -0.1;
		const tier0: NetNode[] = [];
		const tier0Edges: Edge[] = [];
		for (let i = 0; i < 6; i++) {
			const a = (Math.PI / 3) * i - Math.PI * 0.5;
			const wx = Math.cos(a) * apexR;
			const wz = apexZ + Math.sin(a) * apexR;
			tier0.push({
				id: apexCodes[i],
				wx,
				wy: apexY,
				wz,
				p: project(wx, apexY, wz),
				band: i,
				energy: 0,
				children: []
			});
			tier0Edges.push({ a: i, b: (i + 1) % 6 });
		}

		// Tier 1: Mid bright ice-cyan perspective hex lattice
		const t1 = buildHexLayer(7, 5, 0.72, 0.05, 0.0, 140, 3, 24);
		// Tier 2: Deep steel-teal sub-lattice
		const t2 = buildHexLayer(9, 6, 0.52, 0.88, 0.05, 1040, 4, 24);

		// Wire Apex -> nearest 5 Tier 1 vertices (fan-tree cascades)
		for (const aNode of tier0) {
			const ranked = t1.nodes
				.map((n, idx) => ({
					idx,
					d: Math.hypot((n.wx - aNode.wx) * 1.0, (n.wz - aNode.wz) * 1.25)
				}))
				.sort((u, v) => u.d - v.d);
			aNode.children = ranked.slice(0, 6).map((r) => r.idx);
		}

		// Wire Tier 1 -> nearest 4 Tier 2 vertices (secondary fan-trees)
		for (const mNode of t1.nodes) {
			const ranked = t2.nodes
				.map((n, idx) => ({
					idx,
					d: Math.hypot((n.wx - mNode.wx) * 1.0, (n.wz - mNode.wz) * 1.2)
				}))
				.sort((u, v) => u.d - v.d);
			mNode.children = ranked.slice(0, 4).map((r) => r.idx);
		}

		return {
			tier0,
			tier0Edges,
			tier1: t1.nodes,
			tier1Edges: t1.edges,
			tier2: t2.nodes,
			tier2Edges: t2.edges
		};
	}

	onMount(() => {
		const topo = buildTopology();
		const bands = new Float32Array(24);
		const apexBands = new Float32Array(6);
		let prev = performance.now();
		let camTime = 0;
		let smoothBass = 0;
		let hudAcc = 0;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			const activeNode = isPlaying ? analyser : externalPlaying ? externalAnalyser : null;
			let bassNow = 0;

			if (activeNode) {
				if (!freqBuf || freqBuf.length !== activeNode.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(activeNode.frequencyBinCount));
				}
				activeNode.getByteFrequencyData(freqBuf);

				const binCount = freqBuf.length;
				const sens = Math.max(0.4, Math.min(2.2, beamSensitivity));

				for (let b = 0; b < 24; b++) {
					const i0 = Math.max(1, Math.floor(Math.pow(b / 24, 1.55) * 104));
					const i1 = Math.max(i0 + 1, Math.floor(Math.pow((b + 1) / 24, 1.55) * 104));
					let sum = 0;
					let pk = 0;
					for (let k = i0; k < i1 && k < binCount; k++) {
						const v = freqBuf[k] ?? 0;
						sum += v;
						if (v > pk) pk = v;
					}
					const avg = sum / Math.max(1, i1 - i0) / 255;
					const tilt = 1 + (b / 24) * 0.65;
					const rawVal = (avg * 0.52 + (pk / 255) * 0.48) * tilt * sens;
					const gated = rawVal <= 0.08 ? 0 : (rawVal - 0.08) / 0.92;
					const target = gated === 0 ? 0 : Math.min(1.25, Math.pow(gated, 1.32));
					const rate = target > bands[b] ? 22 : 7.5;
					bands[b] += (target - bands[b]) * Math.min(1, dt * rate);
					if (b < 4) bassNow += bands[b];
				}
				bassNow /= 4;

				for (let a = 0; a < 6; a++) {
					const target =
						bands[a * 2] * 0.5 + bands[a * 2 + 1] * 0.35 + bands[Math.min(23, a * 3 + 6)] * 0.25;
					const rate = target > apexBands[a] ? 24 : 8;
					apexBands[a] += (target - apexBands[a]) * Math.min(1, dt * rate);
				}
			} else {
				// Authentic zero-signal baseline: golden beams fade to 0, perspective planes stay calm
				for (let b = 0; b < 24; b++) {
					bands[b] *= Math.max(0, 1 - dt * 8);
					if (bands[b] < 0.002) bands[b] = 0;
				}
				for (let a = 0; a < 6; a++) {
					apexBands[a] *= Math.max(0, 1 - dt * 8);
					if (apexBands[a] < 0.002) apexBands[a] = 0;
				}
			}

			// Advance isometric orbiting / panning 3D camera
			smoothBass += (bassNow - smoothBass) * Math.min(1, dt * 6);
			const speedMult = activeNode ? 1.35 + smoothBass * 0.5 : 0.6;
			camTime += dt * orbitSpeed * speedMult;

			const yaw = 0.22 + Math.sin(camTime * 0.34) * 0.46;
			const pitch = 0.55 + Math.cos(camTime * 0.23) * 0.08;
			const panX = Math.cos(camTime * 0.27) * 0.26;
			const camDist = 5.45 - smoothBass * 0.38;

			// Re-project all 3 tiers in live 3D camera space + update energies
			for (let i = 0; i < topo.tier0.length; i++) {
				const n = topo.tier0[i];
				n.energy = apexBands[i];
				n.p = project(n.wx, n.wy, n.wz, yaw, pitch, panX, camDist);
			}
			for (let i = 0; i < topo.tier1.length; i++) {
				const n = topo.tier1[i];
				n.energy = bands[n.band];
				n.p = project(n.wx, n.wy, n.wz, yaw, pitch, panX, camDist);
			}
			for (let i = 0; i < topo.tier2.length; i++) {
				const n = topo.tier2[i];
				n.energy = bands[n.band];
				n.p = project(n.wx, n.wy, n.wz, yaw, pitch, panX, camDist);
			}

			// Render 3D perspective MAGI network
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

					let beamTotal = 0;
					let breaches = 0;

					// 1) Tier 2 deep steel-teal hex lattice
					ctx.lineWidth = 0.85;
					ctx.strokeStyle = 'rgba(46, 114, 148, 0.52)';
					ctx.beginPath();
					for (const e of topo.tier2Edges) {
						const pa = topo.tier2[e.a].p;
						const pb = topo.tier2[e.b].p;
						ctx.moveTo(pa.x, pa.y);
						ctx.lineTo(pb.x, pb.y);
					}
					ctx.stroke();

					// Tier 2 sub-node amber rings + 4-digit labels
					if (showLabels) {
						ctx.font = '700 5.5px "IBM Plex Mono", monospace';
						ctx.textAlign = 'center';
					}
					for (let i = 0; i < topo.tier2.length; i++) {
						const n = topo.tier2[i];
						if (n.p.x < 4 || n.p.x > W - 4 || n.p.y < 14 || n.p.y > H - 4) continue;
						const lit = n.energy > 0.2;
						ctx.strokeStyle = lit ? 'rgba(255, 178, 56, 0.85)' : 'rgba(255, 136, 26, 0.42)';
						ctx.lineWidth = 0.75;
						ctx.beginPath();
						ctx.ellipse(n.p.x, n.p.y, 3.2, 1.4, 0, 0, Math.PI * 2);
						ctx.stroke();
						if (showLabels && i % 2 === 0) {
							ctx.fillStyle = lit ? '#ffbe44' : 'rgba(255, 148, 26, 0.62)';
							ctx.fillText(n.id, n.p.x, n.p.y - 2.6);
						}
					}

					// 2) Secondary golden fan-trees: Tier 1 -> Tier 2
					for (let i = 0; i < topo.tier1.length; i++) {
						const m = topo.tier1[i];
						if (m.energy < 0.14) continue;
						const activeKids = Math.min(
							m.children.length,
							Math.max(1, Math.ceil(m.energy * m.children.length))
						);
						for (let ci = 0; ci < activeKids; ci++) {
							const child = topo.tier2[m.children[ci]];
							const alpha = Math.min(0.95, 0.25 + m.energy * 0.72);
							ctx.strokeStyle = `rgba(255, 224, 92, ${alpha.toFixed(2)})`;
							ctx.lineWidth = 0.75 + m.energy * 0.7;
							ctx.beginPath();
							ctx.moveTo(m.p.x, m.p.y);
							ctx.lineTo(child.p.x, child.p.y);
							ctx.stroke();
							beamTotal++;
						}
					}

					// 3) Tier 1 mid bright ice-cyan hex lattice (with subtle CRT glow)
					ctx.save();
					ctx.shadowColor = 'rgba(114, 247, 255, 0.65)';
					ctx.shadowBlur = 5;
					ctx.lineWidth = 1.45;
					ctx.strokeStyle = '#8ef8ff';
					ctx.beginPath();
					for (const e of topo.tier1Edges) {
						const pa = topo.tier1[e.a].p;
						const pb = topo.tier1[e.b].p;
						ctx.moveTo(pa.x, pa.y);
						ctx.lineTo(pb.x, pb.y);
					}
					ctx.stroke();
					ctx.restore();

					// Tier 1 vertex rings, 3-digit IDs, and red BREAK tags on peaks
					if (showLabels) {
						ctx.font = '700 6.5px "IBM Plex Mono", monospace';
						ctx.textAlign = 'center';
					}
					for (let i = 0; i < topo.tier1.length; i++) {
						const n = topo.tier1[i];
						if (n.p.x < 6 || n.p.x > W - 6 || n.p.y < 14 || n.p.y > H - 6) continue;
						const isBreak = n.energy > 0.76;
						if (isBreak) breaches++;

						ctx.strokeStyle = isBreak ? '#ff3333' : '#ffaa2a';
						ctx.lineWidth = isBreak ? 1.35 : 0.95;
						ctx.beginPath();
						ctx.ellipse(n.p.x, n.p.y, isBreak ? 5.8 : 4.2, isBreak ? 2.4 : 1.7, 0, 0, Math.PI * 2);
						ctx.stroke();

						if (showLabels) {
							ctx.fillStyle = isBreak ? '#fff275' : '#ff9c24';
							ctx.fillText(n.id, n.p.x, n.p.y - 3.6);
						}

						if (isBreak) {
							ctx.fillStyle = 'rgba(255, 38, 38, 0.85)';
							ctx.fillRect(n.p.x + 7, n.p.y - 4.5, 16, 4.2);
						}
					}

					// 4) Primary golden laser cascades: Apex (Tier 0) -> Tier 1
					ctx.save();
					ctx.shadowColor = 'rgba(255, 224, 92, 0.75)';
					ctx.shadowBlur = 4;
					for (let i = 0; i < topo.tier0.length; i++) {
						const a = topo.tier0[i];
						if (a.energy < 0.08) continue;
						const activeKids = Math.min(
							a.children.length,
							Math.max(1, Math.ceil(a.energy * a.children.length))
						);
						for (let ci = 0; ci < activeKids; ci++) {
							const child = topo.tier1[a.children[ci]];
							const alpha = Math.min(1, 0.35 + a.energy * 0.7);
							ctx.strokeStyle = `rgba(255, 240, 118, ${alpha.toFixed(2)})`;
							ctx.lineWidth = 0.95 + a.energy * 0.85;
							ctx.beginPath();
							ctx.moveTo(a.p.x, a.p.y);
							ctx.lineTo(child.p.x, child.p.y);
							ctx.stroke();
							beamTotal++;
						}
					}
					ctx.restore();

					// 5) Tier 0 hovering apex white/rose hexagon
					ctx.save();
					ctx.shadowColor = 'rgba(255, 196, 214, 0.8)';
					ctx.shadowBlur = 7;
					ctx.lineWidth = 2.0;
					ctx.strokeStyle = '#fff2f6';
					ctx.beginPath();
					for (let i = 0; i < topo.tier0.length; i++) {
						const p = topo.tier0[i].p;
						if (i === 0) ctx.moveTo(p.x, p.y);
						else ctx.lineTo(p.x, p.y);
					}
					ctx.closePath();
					ctx.stroke();
					ctx.restore();

					// Apex vertex breach rings + IDs
					ctx.font = '700 7.2px "IBM Plex Mono", monospace';
					ctx.textAlign = 'center';
					for (const a of topo.tier0) {
						const hot = a.energy > 0.62;
						if (hot) breaches++;
						ctx.strokeStyle = hot ? '#ff2e2e' : '#ff941a';
						ctx.lineWidth = hot ? 1.5 : 1.0;
						ctx.beginPath();
						ctx.ellipse(a.p.x, a.p.y, 7.2, 2.8, 0, 0, Math.PI * 2);
						ctx.stroke();

						if (showLabels) {
							ctx.fillStyle = hot ? '#fff275' : '#ff9c24';
							ctx.fillText(a.id, a.p.x, a.p.y - 5.2);
						}
						if (hot) {
							ctx.fillStyle = 'rgba(255, 34, 34, 0.9)';
							ctx.fillRect(a.p.x + 9, a.p.y - 6.5, 19, 4.8);
						}
					}

					hudAcc += dt;
					if (hudAcc >= 0.06) {
						hudAcc = 0;
						activeBeams = beamTotal;
						breachCount = breaches;
						netStatus = !activeNode ? 'STANDBY' : breaches > 3 ? 'BREACH' : 'ACTIVE';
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

<div class="nc-wrap" class:is-live={isLive} class:is-breach={netStatus === 'BREACH'}>
	<div class="nc-stage">
		<canvas
			bind:this={canvasEl}
			class="nc-canvas"
			aria-label="MAGI 3D Hexagonal Network Cascade Visualizer"
		></canvas>

		<!-- EoE MAGI top-left amber analysis boxes -->
		<div class="nc-hud-tl">
			<EvaHudBox
				size="xs"
				color="#ff941a"
				borderColor="#ff5e1a"
				text="NETWORK STATUS ANALYSIS"
			/>
			<EvaHudBox
				size="xs"
				eyebrow="2nd EXTERNAL NETWORK"
				color={netStatus === 'BREACH' ? '#fff275' : '#ff941a'}
				borderColor={netStatus === 'BREACH' ? '#ff2b1a' : '#ff5e1a'}
				text={`LINKS: ${String(activeBeams).padStart(3, '0')}`}
				mono
			/>
		</div>

		<!-- EoE MAGI top-right direct connection / break status -->
		<div class="nc-hud-tr">
			<EvaHudBox
				size="xs"
				eyebrow="DIRECT CONNECTION"
				color={netStatus === 'BREACH' ? '#ff2b1a' : isLive ? '#46f76a' : '#ff941a'}
				borderColor={netStatus === 'BREACH' ? '#ff2b1a' : '#ff5e1a'}
				text={netStatus === 'BREACH' ? `BREAK // ${String(breachCount).padStart(2, '0')}` : netStatus}
				mono
			/>
		</div>
	</div>

	{#if showControls}
		<div class="nc-controls">
			<EvaTransportButton playing={isPlaying} label="AUDIO" minWidth="96px" onToggle={togglePlay} />
			<label class="eva-btn">
				LOAD MP3
				<input type="file" accept="audio/*" onchange={handleFile} hidden />
			</label>
			<span class="nc-track">{activeTrack}</span>
		</div>
	{/if}
</div>

<style>
	.nc-wrap {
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

	.nc-wrap.is-live {
		border-color: #72f7ff;
		outline-color: rgba(114, 247, 255, 0.55);
	}

	.nc-wrap.is-breach {
		border-color: #ff2b1a;
		outline-color: rgba(255, 43, 26, 0.65);
		box-shadow: inset 0 0 18px rgba(255, 43, 26, 0.22);
	}

	.nc-stage {
		position: relative;
		width: 100%;
		aspect-ratio: 460 / 236;
		background: #000000;
		overflow: hidden;
		border-radius: 3px;
	}

	.nc-canvas {
		width: 100%;
		height: 100%;
		display: block;
	}

	.nc-hud-tl {
		position: absolute;
		top: 0.4rem;
		left: 0.45rem;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.25rem;
		transform-origin: top left;
		pointer-events: none;
	}

	.nc-hud-tr {
		position: absolute;
		top: 0.4rem;
		right: 0.45rem;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.25rem;
		transform-origin: top right;
		pointer-events: none;
	}

	@container (min-width: 680px) {
		.nc-hud-tl,
		.nc-hud-tr {
			transform: scale(1.18);
		}
	}

	@container (min-width: 860px) {
		.nc-hud-tl,
		.nc-hud-tr {
			transform: scale(1.34);
		}
	}

	.nc-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}

	.nc-track {
		font-family: var(--eva-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		margin-left: auto;
	}
</style>
