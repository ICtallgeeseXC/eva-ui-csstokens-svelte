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
declare const EvaNetworkCascade: import("svelte").Component<Props, {}, "">;
type EvaNetworkCascade = ReturnType<typeof EvaNetworkCascade>;
export default EvaNetworkCascade;
