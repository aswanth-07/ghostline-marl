// Minimal ONNX reader: enough protobuf to extract a model's initializers and
// metadata without any dependency. Used only at build and test time.

import { readFileSync } from 'node:fs';

class Reader {
  constructor(bytes, start = 0, end = bytes.length) {
    this.bytes = bytes;
    this.pos = start;
    this.end = end;
  }

  varint() {
    let result = 0;
    let shift = 0;
    for (;;) {
      const byte = this.bytes[this.pos++];
      result += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return result;
      shift += 7;
    }
  }

  // Yields [field, wireType, payloadStart, payloadEnd | value].
  *fields() {
    while (this.pos < this.end) {
      const key = this.varint();
      const field = Math.floor(key / 8);
      const wire = key & 7;
      if (wire === 0) yield [field, wire, this.varint()];
      else if (wire === 1) {
        yield [field, wire, this.pos];
        this.pos += 8;
      } else if (wire === 2) {
        const length = this.varint();
        const start = this.pos;
        this.pos += length;
        yield [field, wire, start, this.pos];
      } else if (wire === 5) {
        yield [field, wire, this.pos];
        this.pos += 4;
      } else throw new Error(`unsupported protobuf wire type ${wire}`);
    }
  }
}

const decoder = new TextDecoder();

function parseTensor(bytes, start, end) {
  const tensor = { name: '', dims: [], dataType: 0, raw: null, floats: [] };
  for (const [field, wire, a, b] of new Reader(bytes, start, end).fields()) {
    if (field === 1) {
      if (wire === 2) {
        const packed = new Reader(bytes, a, b);
        while (packed.pos < packed.end) tensor.dims.push(packed.varint());
      } else tensor.dims.push(a);
    } else if (field === 2) tensor.dataType = a;
    else if (field === 8) tensor.name = decoder.decode(bytes.subarray(a, b));
    else if (field === 9) tensor.raw = bytes.subarray(a, b);
    else if (field === 4) {
      if (wire === 2) {
        const view = new DataView(bytes.buffer, bytes.byteOffset + a, b - a);
        for (let i = 0; i < (b - a) / 4; i++) tensor.floats.push(view.getFloat32(i * 4, true));
      } else tensor.floats.push(new DataView(bytes.buffer, bytes.byteOffset + a, 4).getFloat32(0, true));
    } else if (field === 13 || field === 14) {
      if (field === 14 && a === 1) throw new Error(`tensor ${tensor.name} uses external data`);
    }
  }
  if (tensor.dataType !== 1) throw new Error(`tensor ${tensor.name} is not float32`);
  const count = tensor.dims.reduce((p, d) => p * d, 1);
  const values = new Float32Array(count);
  if (tensor.raw) {
    const view = new DataView(tensor.raw.buffer, tensor.raw.byteOffset, tensor.raw.byteLength);
    for (let i = 0; i < count; i++) values[i] = view.getFloat32(i * 4, true);
  } else values.set(tensor.floats);
  return { name: tensor.name, dims: tensor.dims, values };
}

export function readOnnx(path) {
  const bytes = new Uint8Array(readFileSync(path));
  const initializers = new Map();
  const metadata = {};
  for (const [field, , a, b] of new Reader(bytes).fields()) {
    if (field === 7) {
      for (const [gField, , ga, gb] of new Reader(bytes, a, b).fields()) {
        if (gField === 5) {
          const tensor = parseTensor(bytes, ga, gb);
          initializers.set(tensor.name, tensor);
        }
      }
    } else if (field === 14) {
      let k = '';
      let v = '';
      for (const [mField, , ma, mb] of new Reader(bytes, a, b).fields()) {
        if (mField === 1) k = decoder.decode(bytes.subarray(ma, mb));
        if (mField === 2) v = decoder.decode(bytes.subarray(ma, mb));
      }
      metadata[k] = v;
    }
  }
  return { bytes, initializers, metadata };
}

// Tensors the browser forward pass consumes, in file order, with the graph's
// own names. Set-encoder MatMul weights are stored [in, out] by the exporter.
export const POLICY_TENSORS = [
  ['conv1.w', 'policy.local_encoder.0.weight'],
  ['conv1.b', 'policy.local_encoder.0.bias'],
  ['conv2.w', 'policy.local_encoder.2.weight'],
  ['conv2.b', 'policy.local_encoder.2.bias'],
  ['conv3.w', 'policy.local_encoder.4.weight'],
  ['conv3.b', 'policy.local_encoder.4.bias'],
  ['local.w', 'policy.local_encoder.7.weight'],
  ['local.b', 'policy.local_encoder.7.bias'],
  ['ego1.w', 'policy.ego_encoder.0.weight'],
  ['ego1.b', 'policy.ego_encoder.0.bias'],
  ['ego2.w', 'policy.ego_encoder.2.weight'],
  ['ego2.b', 'policy.ego_encoder.2.bias'],
  ['obj1.w', 'policy.objective_encoder.0.weight'],
  ['obj1.b', 'policy.objective_encoder.0.bias'],
  ['obj2.w', 'policy.objective_encoder.2.weight'],
  ['obj2.b', 'policy.objective_encoder.2.bias'],
  ['ray1.w', 'policy.ray_encoder.0.weight'],
  ['ray1.b', 'policy.ray_encoder.0.bias'],
  ['ray2.w', 'policy.ray_encoder.2.weight'],
  ['ray2.b', 'policy.ray_encoder.2.bias'],
  ['tgt1.w', 'onnx::MatMul_244'],
  ['tgt1.b', 'policy.target_encoder.item.0.bias'],
  ['tgt2.w', 'onnx::MatMul_245'],
  ['tgt2.b', 'policy.target_encoder.item.2.bias'],
  ['tgt3.w', 'onnx::MatMul_246'],
  ['tgt3.b', 'policy.target_encoder.score.bias'],
  ['ent1.w', 'onnx::MatMul_248'],
  ['ent1.b', 'policy.entity_encoder.item.0.bias'],
  ['ent2.w', 'onnx::MatMul_249'],
  ['ent2.b', 'policy.entity_encoder.item.2.bias'],
  ['ent3.w', 'onnx::MatMul_250'],
  ['ent3.b', 'policy.entity_encoder.score.bias'],
  ['fusion.w', 'policy.fusion.0.weight'],
  ['fusion.b', 'policy.fusion.0.bias'],
  ['norm.g', 'policy.fusion.2.weight'],
  ['norm.b', 'policy.fusion.2.bias'],
  ['gru.W', 'onnx::GRU_269'],
  ['gru.R', 'onnx::GRU_270'],
  ['gru.B', 'onnx::GRU_271'],
  ['pdec.w', 'policy.policy_decoder.0.weight'],
  ['pdec.b', 'policy.policy_decoder.0.bias'],
  ['act.w', 'policy.action_head.weight'],
  ['act.b', 'policy.action_head.bias'],
  ['vdec.w', 'policy.value_decoder.0.weight'],
  ['vdec.b', 'policy.value_decoder.0.bias'],
  ['val.w', 'policy.value_head.weight'],
  ['val.b', 'policy.value_head.bias'],
];

// Pack the policy tensors into one little-endian float32 blob plus manifest.
export function packPolicy(path) {
  const { initializers, metadata } = readOnnx(path);
  const entries = [];
  let offset = 0;
  for (const [key, name] of POLICY_TENSORS) {
    const tensor = initializers.get(name);
    if (!tensor) throw new Error(`ONNX policy is missing ${name}`);
    entries.push({ key, dims: tensor.dims, offset, length: tensor.values.length, values: tensor.values });
    offset += tensor.values.length;
  }
  const blob = new Float32Array(offset);
  for (const entry of entries) blob.set(entry.values, entry.offset);
  const manifest = {
    format: 'ghostline-policy-f32le',
    parameters: offset,
    hidden: initializers.get('onnx::GRU_270').dims[2],
    contract: metadata['ghostline.contract'] || '',
    fingerprint: metadata['ghostline.environment_fingerprint'] || '',
    tensors: entries.map(({ key, dims, offset: o, length }) => ({ key, dims, offset: o, length })),
  };
  return { blob, manifest };
}
