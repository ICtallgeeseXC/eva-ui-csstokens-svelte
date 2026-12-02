interface Props {
    audioSrc?: string;
    screenCode?: string;
    spinSpeed?: number;
    showControls?: boolean;
    externalAnalyser?: AnalyserNode | null;
    externalPlaying?: boolean;
    externalTrackLabel?: string;
}
declare const EvaFirewallScreen: import("svelte").Component<Props, {}, "">;
type EvaFirewallScreen = ReturnType<typeof EvaFirewallScreen>;
export default EvaFirewallScreen;
