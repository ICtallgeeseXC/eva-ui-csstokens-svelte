interface Props {
    audioSrc?: string;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaKabbalahVisualizer: import("svelte").Component<Props, {}, "">;
type EvaKabbalahVisualizer = ReturnType<typeof EvaKabbalahVisualizer>;
export default EvaKabbalahVisualizer;
