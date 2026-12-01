interface Props {
    audioSrc?: string;
    bars?: number;
    sweepSpeed?: number;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaRadarSweep: import("svelte").Component<Props, {}, "">;
type EvaRadarSweep = ReturnType<typeof EvaRadarSweep>;
export default EvaRadarSweep;
