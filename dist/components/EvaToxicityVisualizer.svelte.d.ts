interface Props {
    audioSrc?: string;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaToxicityVisualizer: import("svelte").Component<Props, {}, "">;
type EvaToxicityVisualizer = ReturnType<typeof EvaToxicityVisualizer>;
export default EvaToxicityVisualizer;
