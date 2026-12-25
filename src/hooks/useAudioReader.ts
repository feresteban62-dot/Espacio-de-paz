import { useCallback, useEffect, useState } from 'react';
import {
  audioReader,
  type AudioContentKind,
  type AudioStatusSnapshot,
  type PlayAudioRequest,
} from '../services/audio';

/**
 * Hook para controlar el motor de audio híbrido ("Cero robots") y detener
 * automáticamente tanto <audio> como speechSynthesis al cambiar de pantalla o desmontar.
 */
export function useAudioReader() {
  const [snapshot, setSnapshot] = useState<AudioStatusSnapshot>(() =>
    audioReader.getSnapshot()
  );

  useEffect(() => {
    const unsubscribe = audioReader.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      audioReader.stop();
    };
  }, []);

  const canPlay = useCallback(
    (kind: AudioContentKind, fallbackId?: string) => audioReader.canPlay(kind, fallbackId),
    // Dependencia en capabilities para re-evaluar cuando lleguen voces/manifiesto/status TTS
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      snapshot.capabilities.cloudTtsAvailable,
      snapshot.capabilities.hasNaturalBrowserVoice,
      snapshot.capabilities.manifestLoaded,
    ]
  );

  const play = useCallback((request: PlayAudioRequest) => {
    void audioReader.play(request);
  }, []);

  const pause = useCallback(() => {
    audioReader.pause();
  }, []);

  const resume = useCallback(() => {
    audioReader.resume();
  }, []);

  const stop = useCallback(() => {
    audioReader.stop();
  }, []);

  const setPreferredVoice = useCallback((voiceURI: string | null) => {
    audioReader.setPreferredVoice(voiceURI);
  }, []);

  return {
    ...snapshot,
    canPlay,
    play,
    pause,
    resume,
    stop,
    setPreferredVoice,
  };
}
