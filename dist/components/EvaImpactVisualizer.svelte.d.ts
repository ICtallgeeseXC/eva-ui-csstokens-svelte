interface Props {
    audioSrc?: string;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaImpactVisualizer: import("svelte").Component<Props, {}, "">;
type EvaImpactVisualizer = ReturnType<typeof EvaImpactVisualizer>;
export default EvaImpactVisualizer;
