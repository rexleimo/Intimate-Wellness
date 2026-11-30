import assert from 'node:assert/strict';
import test from 'node:test';
import { createPelvicCapSectionQuery } from '../app/pelvic-cap-section.ts';
import { add, cross, dot, length, mix, mul, sub, unit } from '../app/contact-math.ts';

for (const [name, point] of [['face', [0.003, 0.002, -0.004]], ['edge', [0.016, 0.007, -0.003]], ['vertex', [0.022, 0, -0.003]]]) {
  test(`cervical section ${name} clearance differentiates rod and face rotation and conserves force and moment`, () => {
    const ring = Array.from({ length: 12 }, (_, index) => [0.014 * Math.cos(index * Math.PI / 6), 0.012 * Math.sin(index * Math.PI / 6), 0]);
    const axis = unit([0.3, -0.4, 0.9]), weight = 0.37, span = 0.008, radius = 0.006;
    const points = [...ring, sub(point, mul(axis, span * weight)), add(point, mul(axis, span * (1 - weight)))];
    const evaluate = () => {
      const first = points.at(-2), second = points.at(-1), direction = unit(sub(second, first));
      const hit = createPelvicCapSectionQuery(points.slice(0, -2), [0, 0, 1])(mix(first, second, weight), direction, radius);
      const rotation = mul(sub(hit.axisGradient, mul(direction, dot(direction, hit.axisGradient))), 1 / length(sub(second, first)));
      return { gap: hit.gap, gradients: [...hit.ringGradients,
        sub(mul(hit.pointGradient, 1 - weight), rotation), add(mul(hit.pointGradient, weight), rotation)] };
    };
    const original = evaluate(), epsilon = 1e-8;
    points.forEach((position, index) => position.forEach((value, component) => {
      position[component] = value + epsilon; const positive = evaluate().gap;
      position[component] = value - epsilon; const negative = evaluate().gap; position[component] = value;
      assert.ok(Math.abs(original.gradients[index][component] - (positive - negative) / (2 * epsilon)) < 2e-7,
        `${name} node ${index} axis ${component}: incorrect contact derivative`);
    }));
    const force = original.gradients.reduce(add, [0, 0, 0]);
    const moment = points.reduce((sum, position, index) => add(sum, cross(position, original.gradients[index])), [0, 0, 0]);
    assert.ok(length(force) < 1e-12, 'internal contact conserves linear momentum');
    assert.ok(length(moment) < 1e-12, 'internal contact conserves angular momentum');
  });
}
