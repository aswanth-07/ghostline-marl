// Forward pass of the released recurrent policy (models/ghostline-policy.onnx)
// in plain JavaScript: local-grid convolutions, MLP encoders, masked
// attention pooling, fusion LayerNorm, a 384-unit GRU and the actor/critic
// heads. Weights come unmodified from the ONNX initializers; activations are
// stored as float32 like the ONNX graph.

const f32 = Math.fround;

function elu(x) {
  return x > 0 ? x : Math.exp(x) - 1;
}

function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

// y[o] = act(b[o] + W[o, :] . x) for a row-major [out, in] weight.
function dense(weight, bias, input, inSize, out, outSize, activate) {
  for (let o = 0; o < outSize; o++) {
    let sum = bias[o];
    const row = o * inSize;
    let i = 0;
    for (; i + 3 < inSize; i += 4) {
      sum += weight[row + i] * input[i] + weight[row + i + 1] * input[i + 1]
        + weight[row + i + 2] * input[i + 2] + weight[row + i + 3] * input[i + 3];
    }
    for (; i < inSize; i++) sum += weight[row + i] * input[i];
    out[o] = activate ? elu(sum) : sum;
  }
  return out;
}

function conv3x3(input, channels, height, width, weight, bias, outChannels, stride, out) {
  const outH = Math.floor((height - 1) / stride) + 1;
  const outW = Math.floor((width - 1) / stride) + 1;
  const plane = height * width;
  for (let o = 0; o < outChannels; o++) {
    for (let oy = 0; oy < outH; oy++) {
      const y0 = oy * stride - 1;
      for (let ox = 0; ox < outW; ox++) {
        const x0 = ox * stride - 1;
        let sum = bias[o];
        for (let c = 0; c < channels; c++) {
          const w = (o * channels + c) * 9;
          const base = c * plane;
          for (let ky = 0; ky < 3; ky++) {
            const iy = y0 + ky;
            if (iy < 0 || iy >= height) continue;
            const row = base + iy * width;
            const wr = w + ky * 3;
            for (let kx = 0; kx < 3; kx++) {
              const ix = x0 + kx;
              if (ix < 0 || ix >= width) continue;
              sum += weight[wr + kx] * input[row + ix];
            }
          }
        }
        out[(o * outH + oy) * outW + ox] = elu(sum);
      }
    }
  }
  return out;
}

export class PolicyNetwork {
  constructor(buffer, manifest) {
    const all = new Float32Array(buffer);
    this.w = {};
    for (const entry of manifest.tensors) this.w[entry.key] = all.subarray(entry.offset, entry.offset + entry.length);
    this.hiddenSize = manifest.hidden;
    this.parameters = manifest.parameters;
    const H = this.hiddenSize;
    this.hidden = new Float32Array(H);
    this.nextHidden = new Float32Array(H);
    this.conv1 = new Float32Array(32 * 15 * 15);
    this.conv2 = new Float32Array(48 * 8 * 8);
    this.conv3 = new Float32Array(64 * 4 * 4);
    this.fused = new Float32Array(384);
    this.fusedOut = new Float32Array(384);
    this.ego1 = new Float32Array(96);
    this.ego2 = new Float32Array(64);
    this.obj1 = new Float32Array(48);
    this.obj2 = new Float32Array(64);
    this.ray1 = new Float32Array(96);
    this.ray2 = new Float32Array(64);
    this.local = new Float32Array(128);
    this.items1 = new Float32Array(12 * 64);
    this.items2 = new Float32Array(12 * 64);
    this.scores = new Float64Array(12);
    this.pooled = new Float32Array(64);
    this.gates = new Float64Array(6 * H);
    this.decoder = new Float32Array(256);
    this.logits = new Float32Array(36);
    this.probabilities = new Float32Array(36);
    this.value = 0;
  }

  reset() {
    this.hidden.fill(0);
  }

  setEncoder(values, mask, count, features, prefix, out) {
    const w1 = this.w[`${prefix}1.w`];
    const b1 = this.w[`${prefix}1.b`];
    const w2 = this.w[`${prefix}2.w`];
    const b2 = this.w[`${prefix}2.b`];
    const w3 = this.w[`${prefix}3.w`];
    const b3 = this.w[`${prefix}3.b`];
    const items1 = this.items1;
    const items2 = this.items2;
    const scores = this.scores;
    for (let n = 0; n < count; n++) {
      for (let j = 0; j < 64; j++) {
        let sum = 0;
        for (let i = 0; i < features; i++) sum += values[n * features + i] * w1[i * 64 + j];
        items1[n * 64 + j] = f32(elu(f32(b1[j] + f32(sum))));
      }
      for (let j = 0; j < 64; j++) {
        let sum = 0;
        for (let i = 0; i < 64; i++) sum += items1[n * 64 + i] * w2[i * 64 + j];
        items2[n * 64 + j] = f32(elu(f32(b2[j] + f32(sum))));
      }
      let score = 0;
      for (let i = 0; i < 64; i++) score += items2[n * 64 + i] * w3[i];
      scores[n] = mask[n] <= 0 ? -1e9 : f32(b3[0] + f32(score));
    }
    let max = -Infinity;
    for (let n = 0; n < count; n++) if (scores[n] > max) max = scores[n];
    let total = 0;
    for (let n = 0; n < count; n++) {
      scores[n] = Math.exp(scores[n] - max);
      total += scores[n];
    }
    let weightSum = 0;
    for (let n = 0; n < count; n++) {
      scores[n] = f32(f32(scores[n] / total) * (mask[n] > 0 ? 1 : 0));
      weightSum += scores[n];
    }
    const denominator = Math.max(f32(weightSum), f32(1e-6));
    out.fill(0);
    for (let n = 0; n < count; n++) {
      const weight = f32(scores[n] / denominator);
      if (weight === 0) continue;
      for (let j = 0; j < 64; j++) out[j] += items2[n * 64 + j] * weight;
    }
    return out;
  }

  // Returns the greedy action for one observation and advances the GRU.
  step(obs) {
    const w = this.w;
    const H = this.hiddenSize;
    conv3x3(obs.local_grid, 8, 15, 15, w['conv1.w'], w['conv1.b'], 32, 1, this.conv1);
    conv3x3(this.conv1, 32, 15, 15, w['conv2.w'], w['conv2.b'], 48, 2, this.conv2);
    conv3x3(this.conv2, 48, 8, 8, w['conv3.w'], w['conv3.b'], 64, 2, this.conv3);
    dense(w['local.w'], w['local.b'], this.conv3, 1024, this.local, 128, true);
    dense(w['ego1.w'], w['ego1.b'], obs.ego, 24, this.ego1, 96, true);
    dense(w['ego2.w'], w['ego2.b'], this.ego1, 96, this.ego2, 64, true);
    dense(w['obj1.w'], w['obj1.b'], obs.objective, 8, this.obj1, 48, true);
    dense(w['obj2.w'], w['obj2.b'], this.obj1, 48, this.obj2, 64, true);
    dense(w['ray1.w'], w['ray1.b'], obs.rays, 72, this.ray1, 96, true);
    dense(w['ray2.w'], w['ray2.b'], this.ray1, 96, this.ray2, 64, true);

    const fused = this.fused;
    fused.set(this.local, 0);
    for (let i = 0; i < 64; i++) fused[128 + i] = this.ego2[i] + this.obj2[i];
    fused.set(this.ray2, 192);
    fused.set(this.setEncoder(obs.targets, obs.target_mask, 5, 10, 'tgt', this.pooled), 256);
    fused.set(this.setEncoder(obs.entities, obs.entity_mask, 12, 13, 'ent', this.pooled), 320);

    const x = dense(w['fusion.w'], w['fusion.b'], fused, 384, this.fusedOut, 384, true);
    let mean = 0;
    for (let i = 0; i < 384; i++) mean += x[i];
    mean /= 384;
    let variance = 0;
    for (let i = 0; i < 384; i++) variance += (x[i] - mean) ** 2;
    variance /= 384;
    const inverse = 1 / Math.sqrt(variance + 9.999999747378752e-6);
    const gamma = w['norm.g'];
    const beta = w['norm.b'];
    for (let i = 0; i < 384; i++) x[i] = (x[i] - mean) * inverse * gamma[i] + beta[i];

    // ONNX GRU, gate order z, r, h with linear_before_reset = 1.
    const W = w['gru.W'];
    const R = w['gru.R'];
    const B = w['gru.B'];
    const h = this.hidden;
    const gates = this.gates;
    for (let row = 0; row < 3 * H; row++) {
      let sx = B[row];
      let sh = B[3 * H + row];
      const offset = row * 384;
      const offsetH = row * H;
      for (let i = 0; i < 384; i++) sx += W[offset + i] * x[i];
      for (let i = 0; i < H; i++) sh += R[offsetH + i] * h[i];
      gates[row] = sx;
      gates[3 * H + row] = sh;
    }
    const next = this.nextHidden;
    for (let j = 0; j < H; j++) {
      const z = sigmoid(gates[j] + gates[3 * H + j]);
      const r = sigmoid(gates[H + j] + gates[4 * H + j]);
      const n = Math.tanh(gates[2 * H + j] + r * gates[5 * H + j]);
      next[j] = (1 - z) * n + z * h[j];
    }
    this.nextHidden = h;
    this.hidden = next;

    dense(w['pdec.w'], w['pdec.b'], next, H, this.decoder, 256, true);
    dense(w['act.w'], w['act.b'], this.decoder, 256, this.logits, 36, false);
    let action = 0;
    let best = -Infinity;
    for (let a = 0; a < 36; a++) {
      if (obs.action_mask[a] <= 0) this.logits[a] = -1e9;
      if (this.logits[a] > best) {
        best = this.logits[a];
        action = a;
      }
    }
    let total = 0;
    for (let a = 0; a < 36; a++) {
      this.probabilities[a] = Math.exp(this.logits[a] - best);
      total += this.probabilities[a];
    }
    for (let a = 0; a < 36; a++) this.probabilities[a] /= total;
    dense(w['vdec.w'], w['vdec.b'], next, H, this.decoder, 256, true);
    let value = w['val.b'][0];
    for (let i = 0; i < 256; i++) value += w['val.w'][i] * this.decoder[i];
    this.value = value;
    return action;
  }
}
