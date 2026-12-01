interface Props {
    audioSrc?: string;
    hexRadius?: number;
    rippleStrength?: number;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaHexSpectrum: import("svelte").Component<Props, {}, "">;
type EvaHexSpectrum = ReturnType<typeof EvaHexSpectrum>;
export default EvaHexSpectrum;
