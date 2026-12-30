import { DICTATION_SAMPLE_RATE } from '../../../shared/dictation';
import workletUrl from './recorder.worklet?worker&url';

/** Records the microphone until the returned function is called. */
export async function openMicrophone(
  onSamples: (samples: Float32Array) => void,
): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  // The context resamples whatever the microphone gives to the rate the recognizer takes.
  const context = new AudioContext({ sampleRate: DICTATION_SAMPLE_RATE });
  const close = () => {
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  };
  try {
    await context.audioWorklet.addModule(workletUrl);
    const recorder = new AudioWorkletNode(context, 'recorder', { numberOfOutputs: 0 });
    recorder.port.onmessage = (event: MessageEvent<Float32Array>) => onSamples(event.data);
    context.createMediaStreamSource(stream).connect(recorder);
    await context.resume();
    return close;
  } catch (error) {
    close();
    throw error;
  }
}
