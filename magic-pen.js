/* SimpleWhiteboard Magic Pen
   Geometry-aware stroke cleanup: straight strokes, connected line segments,
   and noise-reduced curves. No character recognition is claimed here. */
(() => {
  'use strict';

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

  function resample(points, spacing = 3) {
    if (points.length < 3) return points.slice();
    const result = [points[0]];
    let carry = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const length = distance(a, b);
      if (length < 0.001) continue;
      let travelled = spacing - carry;
      while (travelled <= length) {
        const t = travelled / length;
        result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        travelled += spacing;
      }
      carry = (carry + length) % spacing;
    }
    const last = points[points.length - 1];
    if (distance(result[result.length - 1], last) > 0.5) result.push(last);
    return result;
  }

  function denoiseForGeometry(points) {
    if (points.length < 5) return points.slice();
    return points.map((point, index) => {
      if (index < 2 || index >= points.length - 2) return point;
      const p1 = points[index - 1], p2 = points[index + 1];
      const p0 = points[index - 2], p3 = points[index + 2];
      return {
        x: point.x * 0.4 + (p1.x + p2.x) * 0.22 + (p0.x + p3.x) * 0.08,
        y: point.y * 0.4 + (p1.y + p2.y) * 0.22 + (p0.y + p3.y) * 0.08
      };
    });
  }

  function lineStatistics(points) {
    if (points.length < 2) return null;
    const cleanPoints = denoiseForGeometry(points);
    const samples = resample(cleanPoints, 3);
    const mean = samples.reduce((m, p) => ({ x: m.x + p.x / samples.length, y: m.y + p.y / samples.length }), { x: 0, y: 0 });
    let xx = 0, xy = 0, yy = 0;
    for (const p of samples) {
      const x = p.x - mean.x, y = p.y - mean.y;
      xx += x * x; xy += x * y; yy += y * y;
    }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    let ux = Math.cos(angle), uy = Math.sin(angle);
    const first = cleanPoints[0], last = cleanPoints[cleanPoints.length - 1];
    if ((last.x - first.x) * ux + (last.y - first.y) * uy < 0) { ux = -ux; uy = -uy; }
    const projections = samples.map(p => (p.x - mean.x) * ux + (p.y - mean.y) * uy);
    const min = Math.min(...projections), max = Math.max(...projections);
    const errors = samples.map(p => Math.abs((p.x - mean.x) * -uy + (p.y - mean.y) * ux));
    const sorted = errors.slice().sort((a, b) => a - b);
    const rms = Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length);
    const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.90))];
    // Measure path length after resampling. Raw pointer samples contain tiny
    // high-frequency tremors which should not make a straight stroke look indirect.
    const pathLength = samples.reduce((sum, p, i) => sum + (i ? distance(samples[i - 1], p) : 0), 0);
    const directness = pathLength ? distance(samples[0], samples[samples.length - 1]) / pathLength : 0;

    // Average a few endpoint samples to avoid a single noisy first/last pointer event.
    const edgeCount = Math.max(1, Math.min(4, Math.floor(cleanPoints.length * 0.12)));
    const average = slice => slice.reduce((m, p) => ({ x: m.x + p.x / slice.length, y: m.y + p.y / slice.length }), { x: 0, y: 0 });
    const startPoint = average(cleanPoints.slice(0, edgeCount));
    const endPoint = average(cleanPoints.slice(-edgeCount));
    const project = p => (p.x - mean.x) * ux + (p.y - mean.y) * uy;
    const startProjection = project(startPoint), endProjection = project(endPoint);
    return {
      start: { x: mean.x + ux * startProjection, y: mean.y + uy * startProjection },
      end: { x: mean.x + ux * endProjection, y: mean.y + uy * endProjection },
      length: max - min, rms, p90, directness
    };
  }

  function fitLine(points, brushSize, mode = 'whole') {
    const fit = lineStatistics(points);
    if (!fit || fit.length < Math.max(18, Math.min(40, brushSize * 2))) return null;

    if (mode === 'segment') {
      // A segment can include a slightly rounded hand-drawn corner at either end.
      // Keep each candidate leg genuinely straight. This rejects a smooth arc
      // that could otherwise be approximated by two long chords.
      const tolerance = Math.max(2.5, Math.min(4.5, fit.length * 0.02));
      if (fit.rms > tolerance * 0.9 || fit.p90 > tolerance || fit.directness < 0.68) return null;
    } else {
      // Whole-stroke straightening is intentionally stricter so real arcs remain arcs.
      const rmsLimit = Math.max(2.2, Math.min(5.5, fit.length * 0.014));
      const p90Limit = Math.max(3.5, Math.min(9, fit.length * 0.028));
      if (fit.rms > rmsLimit || fit.p90 > p90Limit || fit.directness < 0.87) return null;
    }
    return fit;
  }

  function perpendicularDistance(point, start, end) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (!length) return distance(point, start);
    return Math.abs(dy * point.x - dx * point.y + end.x * start.y - end.y * start.x) / length;
  }

  function simplifyIndices(points, epsilon) {
    const keep = new Set([0, points.length - 1]);
    const stack = [[0, points.length - 1]];
    while (stack.length) {
      const [first, last] = stack.pop();
      let best = epsilon, bestIndex = -1;
      for (let i = first + 1; i < last; i++) {
        const error = perpendicularDistance(points[i], points[first], points[last]);
        if (error > best) { best = error; bestIndex = i; }
      }
      if (bestIndex !== -1) {
        keep.add(bestIndex);
        stack.push([first, bestIndex], [bestIndex, last]);
      }
    }
    return [...keep].sort((a, b) => a - b);
  }

  function turnAngle(a, b, c) {
    const ax = b.x - a.x, ay = b.y - a.y;
    const bx = c.x - b.x, by = c.y - b.y;
    const al = Math.hypot(ax, ay), bl = Math.hypot(bx, by);
    if (!al || !bl) return 0;
    return Math.acos(clamp((ax * bx + ay * by) / (al * bl), -1, 1)) * 180 / Math.PI;
  }

  function localTurnAngle(points, index, windowDistance) {
    let before = index, travelled = 0;
    while (before > 0 && travelled < windowDistance) {
      travelled += distance(points[before], points[before - 1]);
      before--;
    }
    let after = index;
    travelled = 0;
    while (after < points.length - 1 && travelled < windowDistance) {
      travelled += distance(points[after], points[after + 1]);
      after++;
    }
    if (before === index || after === index) return 0;
    return turnAngle(points[before], points[index], points[after]);
  }

  function fitSegments(originalPoints, brushSize) {
    const points = resample(denoiseForGeometry(originalPoints), Math.max(2, Math.min(4, brushSize * 0.35)));
    if (points.length < 7) return null;

    // RDP removes hand jitter but retains the corners of a handwritten 4, 7, etc.
    const epsilon = clamp(brushSize * 0.95, 3, 10);
    const simplified = simplifyIndices(points, epsilon);
    if (simplified.length < 3) return null;

    const minLeg = Math.max(8, Math.min(18, brushSize * 0.65));
    const cornerIndices = [];
    for (let i = 1; i < simplified.length - 1; i++) {
      const prev = points[simplified[i - 1]];
      const corner = points[simplified[i]];
      const next = points[simplified[i + 1]];
      const before = distance(prev, corner), after = distance(corner, next);
      const angle = localTurnAngle(points, simplified[i], clamp(brushSize * 1.8, 12, 30));
      // Measure the turn over a fixed physical distance. This separates a genuine
      // corner in a handwritten 4 from a smooth U-shaped curve's broad chord angle.
      if (angle >= 38 && before >= minLeg && after >= minLeg) cornerIndices.push(simplified[i]);
    }
    if (!cornerIndices.length) return null;

    // A hand-drawn corner is often rounded. RDP may place one vertex at
    // the beginning of the round and the angle detector another at its end.
    // Include nearby simplified vertices, then use the centre of that cluster.
    const clusterGap = Math.max(20, brushSize * 1.5);
    const cornerSet = new Set(cornerIndices);
    for (const index of cornerIndices) {
      const position = simplified.indexOf(index);
      for (const neighborPosition of [position - 1, position + 1]) {
        if (neighborPosition > 0 && neighborPosition < simplified.length - 1) {
          const neighbor = simplified[neighborPosition];
          if (distance(points[index], points[neighbor]) < clusterGap) cornerSet.add(neighbor);
        }
      }
    }
    const cornerCandidates = [...cornerSet].sort((a, b) => a - b);
    const clusters = [];
    for (const index of cornerCandidates) {
      const current = clusters[clusters.length - 1];
      if (current && distance(points[current[current.length - 1]], points[index]) < clusterGap) current.push(index);
      else clusters.push([index]);
    }
    const mergedCorners = clusters.map(cluster =>
      Math.round(cluster.reduce((sum, index) => sum + index, 0) / cluster.length)
    );

    const anchors = [0, ...mergedCorners, points.length - 1];
    if (anchors.length > 6) return null; // Avoid converting busy handwriting into a polygon.

    const segments = [];
    for (let i = 1; i < anchors.length; i++) {
      const section = points.slice(anchors[i - 1], anchors[i] + 1);
      const fit = fitLine(section, brushSize, 'segment');
      if (!fit) return null;
      segments.push({ start: fit.start, end: fit.end });
    }
    return segments.length >= 2 ? segments : null;
  }

  function canvasScale(canvas) {
    const rect = canvas.getBoundingClientRect();
    return rect.width ? canvas.width / rect.width : 1;
  }

  function drawLine(ctx, canvas, stroke, line) {
    const scale = canvasScale(canvas);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(line.start.x, line.start.y);
    ctx.lineTo(line.end.x, line.end.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawSegments(ctx, canvas, stroke, segments) {
    const scale = canvasScale(canvas);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(segments[0].start.x, segments[0].start.y);
    for (const segment of segments) ctx.lineTo(segment.end.x, segment.end.y);
    ctx.stroke();
    ctx.restore();
  }

  function smoothPoints(points, brushSize) {
    const sampled = resample(points, 2.5);
    if (sampled.length < 5) return sampled;
    return sampled.map((point, i) => {
      if (i < 2 || i >= sampled.length - 2) return point;
      const before = sampled[i - 1], after = sampled[i + 1];
      // A light low-pass filter removes pointer jitter without flattening the curve.
      return {
        x: point.x * 0.72 + (before.x + after.x) * 0.14,
        y: point.y * 0.72 + (before.y + after.y) * 0.14
      };
    });
  }

  function drawSmooth(ctx, canvas, stroke) {
    const points = smoothPoints(stroke.points, stroke.size);
    const scale = canvasScale(canvas);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (points.length < 2) {
      ctx.beginPath();
      ctx.arc(points[0].x, points[0].y, stroke.size * scale / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 2) ctx.lineTo(points[1].x, points[1].y);
    else {
      for (let i = 1; i < points.length - 1; i++) {
        const mid = { x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 };
        ctx.quadraticCurveTo(points[i].x, points[i].y, mid.x, mid.y);
      }
      const last = points[points.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function draw(stroke, ctx, canvas) {
    if (!stroke || !stroke.points || !stroke.points.length) return;
    const scale = canvasScale(canvas);
    const brush = stroke.size * scale;

    // Priority 1: a genuinely almost-straight stroke becomes a precise line.
    const line = fitLine(stroke.points, brush, 'whole');
    if (line) { drawLine(ctx, canvas, stroke, line); return; }

    // Priority 2: connected straight legs (for example the three strokes/legs of a 4).
    const segments = fitSegments(stroke.points, brush);
    if (segments) { drawSegments(ctx, canvas, stroke, segments); return; }

    // Priority 3: retain the user's curve, only cleaning small pointer jitter.
    drawSmooth(ctx, canvas, stroke);
  }

  window.MagicPenEnhancer = Object.freeze({ draw, fitLine, fitSegments, lineStatistics });
})();
