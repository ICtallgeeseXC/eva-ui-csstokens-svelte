interface Props {
    audioSrc?: string;
    ridges?: number;
    spikeIntensity?: number;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaTerrainWave: import("svelte").Component<Props, {}, "">;
type EvaTerrainWave = ReturnType<typeof EvaTerrainWave>;
export default EvaTerrainWave;
