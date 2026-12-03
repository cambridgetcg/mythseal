import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMapRoadSegments, resolveNextMapNode, createMapStage } from '../map-stage.mjs';

const sampleNodes = [
  { id: 'n1', x: 18, y: 70 },
  { id: 'n2', x: 37, y: 35 },
  { id: 'n3', x: 65, y: 66 },
  { id: 'n4', x: 83, y: 22 },
];

test('computeMapRoadSegments builds cleared golden polyline and active frontier leg', () => {
  const seg = computeMapRoadSegments(sampleNodes, ['n1', 'n2'], id => ['n1', 'n2', 'n3'].includes(id));
  assert.equal(seg.clearedPoints, '18,70 37,35');
  assert.equal(seg.frontierPoints, '37,35 65,66');
  assert.equal(seg.frontierNodeId, 'n3');

  const fresh = computeMapRoadSegments(sampleNodes, [], id => id === 'n1');
  assert.equal(fresh.clearedPoints, '');
  assert.equal(fresh.frontierPoints, '');
  assert.equal(fresh.frontierNodeId, 'n1');

  const finished = computeMapRoadSegments(sampleNodes, ['n1', 'n2', 'n3', 'n4'], () => true);
  assert.equal(finished.clearedPoints, '18,70 37,35 65,66 83,22');
  assert.equal(finished.frontierPoints, '');
  assert.equal(finished.frontierNodeId, null);
});

test('resolveNextMapNode wraps cleanly across realm nodes in both directions', () => {
  assert.equal(resolveNextMapNode(sampleNodes, 'n1', 1), 'n2');
  assert.equal(resolveNextMapNode(sampleNodes, 'n4', 1), 'n1');
  assert.equal(resolveNextMapNode(sampleNodes, 'n1', -1), 'n4');
  assert.equal(resolveNextMapNode(sampleNodes, null, 1), 'n2');
  assert.equal(resolveNextMapNode([], 'n1', 1), null);
});

test('createMapStage remains safely inert under synthetic Node DOM harnesses', () => {
  const stage = createMapStage({ map: null, nodes: sampleNodes, document: {}, window: {} });
  assert.doesNotThrow(() => stage.sparkPin('n1'));
  assert.doesNotThrow(() => stage.destroy());
});
