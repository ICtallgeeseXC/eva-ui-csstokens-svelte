<script lang="ts">
	import '$lib/styles/tokens.css';
	import '$lib/styles/base.css';
	import { page } from '$app/state';
	import { EVA_THEMES, EvaCrtControl, EvaTitleCard, type EvaTheme } from '$lib';
	import type { Snippet } from 'svelte';

	interface Props {
		children?: Snippet;
	}

	let { children }: Props = $props();
	let activeTheme = $state<EvaTheme>('nerv');
	let headerHidden = $state(false);

	function setTheme(theme: EvaTheme) {
		activeTheme = theme;
		if (typeof document !== 'undefined') {
			document.documentElement.removeAttribute('data-eva-motif');
			document.documentElement.setAttribute('data-eva-theme', theme);
		}
	}
</script>

<svelte:head>
	<link rel="stylesheet" href="/analysis/motif-tokens.css" />
</svelte:head>

<div class="app-shell eva-root eva-grid-bg">
	{#if !headerHidden}
		<header class="topbar">
			<div class="topbar__inner">
				<div class="brand">
					<EvaTitleCard
						variant="compact"
						kicker="NERV // UI-LIB"
						line1="EVA-UI"
						line2=""
						subtitle="NERV INTERFACE SYSTEM"
					/>
				</div>

				<nav class="nav" aria-label="Primary">
					<a href="/" class="nav__link" class:is-active={page.url.pathname === '/'}>
						00 // UI LIBRARY
					</a>
					<a
						href="/explorer"
						class="nav__link"
						class:is-active={page.url.pathname.startsWith('/explorer')}
					>
						01 // FRAME & MOTIF EXPLORER
					</a>
					<a
						href="/philosophies"
						class="nav__link"
						class:is-active={page.url.pathname.startsWith('/philosophies')}
					>
						02 // CORE PHILOSOPHIES
					</a>
					<a
						href="/visualizer"
						class="nav__link"
						class:is-active={page.url.pathname.startsWith('/visualizer')}
					>
						03 // AUDIO VISUALIZER
					</a>
					<a
						href="/command"
						class="nav__link"
						class:is-active={page.url.pathname.startsWith('/command')}
					>
						04 // COMMAND CONSOLE
					</a>
					<a
						href="https://github.com/ICtallgeeseXC/eva-ui-csstokens-svelte"
						target="_blank"
						rel="noopener noreferrer"
						class="nav__link nav__link--ext"
						title="View source code on GitHub"
					>
						<svg class="nav__gh" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
							<path
								fill="currentColor"
								d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
							/>
						</svg>
						<span>SRC // GITHUB</span>
					</a>
				</nav>

				<div class="theme-bar" role="group" aria-label="Theme Switcher">
					{#each EVA_THEMES as t}
						<button
							type="button"
							class="theme-pill"
							class:is-active={activeTheme === t.id}
							style="--pill-color: {t.primary}"
							onclick={() => setTheme(t.id)}
							title={t.label}
						>
							<span class="theme-pill__dot"></span>
							<span class="theme-pill__label">{t.label}</span>
						</button>
					{/each}
					<EvaCrtControl compact />
				</div>
			</div>
		</header>
	{/if}

	<button
		type="button"
		class="eva-btn hdr-toggle hdr-toggle--tab"
		onclick={() => (headerHidden = !headerHidden)}
		aria-expanded={!headerHidden}
		title={headerHidden ? 'Restore top navigation header' : 'Collapse top navigation header'}
	>
		<span class="hdr-toggle__arrow" aria-hidden="true">{headerHidden ? '▼' : '▲'}</span>
		<span>{headerHidden ? 'SHOW HEADER' : 'HIDE HEADER'}</span>
	</button>

	<main class="main-content">
		{#if children}
			{@render children()}
		{/if}
	</main>
</div>

<style>
	.app-shell {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		overflow-x: clip;
	}

	.topbar {
		position: sticky;
		top: 0;
		z-index: 40;
		background: #000000;
		border-bottom: 1.5px solid var(--eva-border-strong);
		box-shadow: 0 2px 14px var(--eva-primary-dim);
	}

	.topbar__inner {
		max-width: 1400px;
		margin: 0 auto;
		padding: 0.6rem 1.25rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.brand {
		display: flex;
		align-items: center;
	}

	.nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}

	.nav__link {
		text-decoration: none;
		padding: 0.34rem 0.85rem;
		font-family: var(--eva-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.04em;
		color: var(--eva-primary);
		border: 1.5px solid var(--eva-border);
		border-radius: 4px;
		background: #000000;
		transition: all 120ms ease;
	}

	.nav__link:hover,
	.nav__link.is-active {
		color: #000000;
		background: var(--eva-primary);
		border-color: var(--eva-border-strong);
		box-shadow: 0 0 12px var(--eva-primary-dim);
	}

	.theme-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}

	.nav__link--ext {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.nav__gh {
		flex-shrink: 0;
	}

	.hdr-toggle {
		min-height: 1.65rem;
		padding: 0.18rem 0.55rem;
		font-size: 0.7rem;
		gap: 0.34rem;
		width: 7.7rem;
		justify-content: center;
		--btn-c: var(--eva-primary);
	}

	.hdr-toggle__arrow {
		font-size: 0.62rem;
		line-height: 1;
	}

	.hdr-toggle--tab {
		position: fixed;
		top: 0;
		right: 1rem;
		z-index: 45;
		border-top: none;
		border-top-left-radius: 0;
		border-top-right-radius: 0;
		outline-offset: 0;
		background: rgba(0, 0, 0, 0.94);
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.92);
	}

	@media (max-width: 1680px) {
		.topbar__inner {
			padding-right: 9.2rem;
		}
	}

	.theme-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.22rem 0.6rem;
		font-family: var(--eva-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--eva-text-muted);
		background: #000000;
		border: 1.5px solid var(--eva-border);
		border-radius: 4px;
		cursor: pointer;
	}

	.theme-pill.is-active {
		color: var(--pill-color);
		border-color: var(--pill-color);
		outline: 1px solid color-mix(in srgb, var(--pill-color) 50%, transparent);
		outline-offset: 1px;
		background: #000000;
		box-shadow: 0 0 10px color-mix(in srgb, var(--pill-color) 35%, transparent);
	}

	.theme-pill__dot {
		width: 5px;
		height: 11px;
		border-radius: 999px;
		background: var(--pill-color);
	}

	.main-content {
		flex: 1;
		max-width: 1400px;
		width: 100%;
		margin: 0 auto;
		padding: 1.5rem 1.25rem 3rem;
		box-sizing: border-box;
	}

	@media (max-width: 1000px) {
		.topbar__inner {
			padding: 0.45rem 8.7rem 0.45rem 0.9rem;
			gap: 0.5rem 0.75rem;
		}

		.nav {
			gap: 0.32rem;
		}

		.nav__link {
			padding: 0.24rem 0.54rem;
			font-size: 0.74rem;
			letter-spacing: 0.03em;
		}

		.theme-bar {
			gap: 0.3rem;
		}

		.theme-pill {
			padding: 0.16rem 0.45rem;
			font-size: 0.68rem;
			gap: 0.26rem;
		}

		.theme-pill__dot {
			width: 4px;
			height: 9px;
		}

		.hdr-toggle {
			min-height: 1.48rem;
			padding: 0.14rem 0.45rem;
			font-size: 0.66rem;
			width: 7.1rem;
		}

		.theme-bar :global(.eva-crt) {
			transform: scale(0.88);
			transform-origin: left center;
		}
	}

	@media (max-width: 640px) {
		.topbar__inner {
			padding: 0.42rem 8.3rem 0.42rem 0.7rem;
			gap: 0.45rem;
		}

		.main-content {
			padding: 1rem 0.75rem 2.5rem;
		}
	}
</style>
