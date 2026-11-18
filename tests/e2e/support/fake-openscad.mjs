#!/usr/bin/env node
// Stands in for OpenSCAD: `cube(N)` in the file becomes an STL cube N units wide;
// a file that mentions "error" fails like a syntax error does.
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const output = args[args.indexOf('-o') + 1];
const input = args.at(-1);
const source = readFileSync(input, 'utf8');

if (source.includes('error')) {
  console.error('ERROR: Parser error: syntax error in file model.scad, line 1');
  process.exit(1);
}

const size = Number(/cube\((\d+(?:\.\d+)?)\)/.exec(source)?.[1] ?? 10);
const v = (x, y, z) => [x * size, y * size, z * size].join(' ');
// Two triangles per face, six faces.
const faces = [
  [
    [0, 0, 0],
    [1, 1, 0],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
  ],
  [
    [0, 0, 0],
    [1, 0, 0],
    [1, 0, 1],
    [0, 0, 1],
  ],
  [
    [0, 1, 0],
    [0, 1, 1],
    [1, 1, 1],
    [1, 1, 0],
  ],
  [
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, 1],
    [0, 1, 0],
  ],
  [
    [1, 0, 0],
    [1, 1, 0],
    [1, 1, 1],
    [1, 0, 1],
  ],
];
const lines = ['solid model'];
for (const [a, b, c, d] of faces) {
  for (const triangle of [
    [a, b, c],
    [a, d, b],
  ]) {
    lines.push('facet normal 0 0 0', 'outer loop');
    for (const point of triangle) lines.push(`vertex ${v(...point)}`);
    lines.push('endloop', 'endfacet');
  }
}
lines.push('endsolid model');
// Takes a moment, like a real render.
setTimeout(() => writeFileSync(output, lines.join('\n')), 300);
