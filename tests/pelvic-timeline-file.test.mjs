import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePelvicTimeline, encodePelvicTimeline, PELVIC_TIMELINE_VERSION } from '../app/pelvic-timeline-file.ts';

function frame(index) {
  return { advance: index * 0.001, requested: index * 0.001, inside: 0, outside: 0.135, fullyInside: false,
    pose: new Float32Array(Array.from({ length: 18 }, (_value, at) => at === 0 ? index * 0.001 : at)),
    field: new Float32Array([1.5, 0, 0.008, 0.2]), force: 1, elasticForce: 1, bendingForce: 0, frictionForce: 0,
    dominantOrgan: 'vagina', normalForce: 0, elasticEnergy: 0, bendingEnergy: 0, blocked: false, limit: null,
    exceeded: null, strain: 0.1, tipOrgan: 'vagina', phase: '', residual: 0.0001,
    abdomen: new Float32Array([0, 0.1]), bulge: 0.1, rodResidual: 0.0002, boneClearance: 0.003, volumeRatio: 0.99,
    organContacts: [{ id: 'bladder', active: 2, force: 0.4 }],
    surfacePoints: new Map([['cervix', new Float32Array([index * 0.01, 0, 0, 0, 1, 0])]]) };
}

const timeline = { frames: Array.from({ length: 12 }, (_value, index) => frame(index)), maxAdvance: 0.011, peakFrame: 9, routeLength: 0.09 };

test('pelvic saved timeline preserves every checked pose and surface frame exactly', () => {
  const encoded = encodePelvicTimeline(timeline, { family: 'clear', size: 'M', length: 0.135, rigid: true });
  const decoded = decodePelvicTimeline(encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength));
  assert.equal(decoded.frames.length, 12);
  assert.equal(decoded.maxAdvance, 0.011);
  assert.equal(decoded.peakFrame, 9);
  assert.ok(Math.abs(decoded.frames[5].advance - 0.005) < 1e-12);
  assert.equal(decoded.frames[3].dominantOrgan, 'vagina');
  assert.deepEqual(decoded.frames[3].organContacts, [{ id: 'bladder', active: 2, force: 0.4 }]);
  assert.ok(Math.abs(decoded.frames[4].field[2] - 0.008) < 1e-6);
  for (let index = 0; index < timeline.frames.length; index++) {
    assert.deepEqual(decoded.frames[index].pose, timeline.frames[index].pose);
    assert.deepEqual(decoded.frames[index].surfacePoints.get('cervix'), timeline.frames[index].surfacePoints.get('cervix'));
  }
});

test('saved timeline retains a transient contact correction between former keyframes', () => {
  const source = { ...timeline, frames: timeline.frames.map((value, index) => ({ ...value,
    surfacePoints: new Map([['cervix', Float32Array.from([index === 5 ? 0.00000013 : 0.1, 0.003, 0])]]) })) };
  const encoded = encodePelvicTimeline(source, { family: 'clear', size: 'M', length: 0.135, rigid: true });
  const decoded = decodePelvicTimeline(encoded.buffer);
  assert.deepEqual(decoded.frames[5].surfacePoints.get('cervix'), source.frames[5].surfacePoints.get('cervix'));
});

test('pelvic saved timeline rejects another layout version or magic', () => {
  const encoded = encodePelvicTimeline(timeline, { family: 'clear', size: 'M', length: 0.135, rigid: true });
  const bytes = Uint8Array.from(encoded), version = new TextEncoder().encode(PELVIC_TIMELINE_VERSION);
  const position = bytes.findIndex((_value, index) => version.every((value, at) => bytes[index + at] === value));
  assert.ok(position >= 0);
  bytes[position + version.length - 1] ^= 1;
  assert.throws(() => decodePelvicTimeline(bytes.buffer), /Stale pelvic timeline/);
  bytes[position + version.length - 1] ^= 1;
  bytes[0] = 0;
  assert.throws(() => decodePelvicTimeline(bytes.buffer), /Not a pelvic timeline/);
});
