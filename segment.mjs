import * as ort from './ort.wasm.min.mjs';

ort.env.wasm.numThreads = 1;
const size = 320;
const plane = size * size;
let session;

self.onmessage = async ({ data: pixels }) => {
  try {
    session ??= await ort.InferenceSession.create(new URL('./u2netp.onnx', import.meta.url).href, {
      executionProviders: ['wasm'],
    });
    let peak = 1;
    for (let i = 0; i < pixels.length; i += 4) {
      peak = Math.max(peak, pixels[i], pixels[i + 1], pixels[i + 2]);
    }
    const input = new Float32Array(plane * 3);
    const mean = [0.485, 0.456, 0.406];
    const deviation = [0.229, 0.224, 0.225];
    for (let channel = 0; channel < 3; channel++) {
      for (let i = 0; i < plane; i++) {
        input[channel * plane + i] = (pixels[4 * i + channel] / peak - mean[channel]) / deviation[channel];
      }
    }
    const outputs = await session.run({
      [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, size, size]),
    }, [session.outputNames[0]]);
    const prediction = outputs[session.outputNames[0]].data;
    let low = Infinity;
    let high = -Infinity;
    for (const value of prediction) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const mask = new Uint8ClampedArray(plane * 4);
    for (let i = 0; i < plane; i++) {
      mask[i * 4 + 3] = 255 * (high > low ? (prediction[i] - low) / (high - low) : prediction[i]);
    }
    self.postMessage({ mask }, [mask.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
