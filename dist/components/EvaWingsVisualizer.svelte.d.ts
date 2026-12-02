interface Props {
    audioSrc?: string;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaWingsVisualizer: import("svelte").Component<Props, {}, "">;
type EvaWingsVisualizer = ReturnType<typeof EvaWingsVisualizer>;
export default EvaWingsVisualizer;
