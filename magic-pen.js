/* SimpleWhiteboard Magic Pen enhancement engine.
   Geometry is recognized from the complete pointer stroke; uncertain marks remain handwriting. */
(() => {
  'use strict';

  function distance(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  function resample(points, spacing = 3) {
    if (points.length < 3) return points.slice();
    const result = [points[0]];
    let carry = 0;
    for (let i = 1; i < points.length; i++) {
      let a = points[i - 1];
      const b = points[i];
      let segment = distance(a, b);
      if (!segment) continue;
      let travelled = spacing - carry;
      while (travelled <= segment) {
        const t = travelled / segment;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        result.push(p);
        a = p;
        segment = distance(a, b);
        travelled = spacing;
        if (!segment) break;
      }
      carry = segment - (travelled - spacing);
      if (carry < 0 || carry >= spacing) carry = 0;
    }
    const last = points[points.length - 1];
    if (distance(result[result.length - 1], last) > 0.5) result.push(last);
    return result;
  }

  function fitLine(points, brushSize) {
    if (points.length < 3) return null;
    const samples = resample(points, 3);
    const mean = samples.reduce((m,p) => ({x:m.x+p.x/samples.length,y:m.y+p.y/samples.length}),{x:0,y:0});
    let xx=0, xy=0, yy=0;
    for (const p of samples) {
      const x=p.x-mean.x, y=p.y-mean.y;
      xx+=x*x; xy+=x*y; yy+=y*y;
    }
    const angle = 0.5 * Math.atan2(2*xy, xx-yy);
    const ux=Math.cos(angle), uy=Math.sin(angle);
    const projections=samples.map(p => (p.x-mean.x)*ux+(p.y-mean.y)*uy);
    const min=Math.min(...projections), max=Math.max(...projections);
    const length=max-min;
    if (length < Math.max(34, brushSize*8)) return null;

    const start={x:mean.x+ux*min,y:mean.y+uy*min};
    const end={x:mean.x+ux*max,y:mean.y+uy*max};
    const errors=samples.map(p => Math.abs((p.x-mean.x)*(-uy)+(p.y-mean.y)*ux));
    const rms=Math.sqrt(errors.reduce((sum,v)=>sum+v*v,0)/errors.length);
    const sortedErrors=errors.slice().sort((a,b)=>a-b);
    const p95Error=sortedErrors[Math.min(sortedErrors.length-1,Math.floor(sortedErrors.length*0.95))];
    const maxError=sortedErrors[sortedErrors.length-1];
    const pathLength=points.reduce((sum,p,i) => sum+(i?distance(points[i-1],p):0),0);
    const directness=pathLength ? distance(points[0],points[points.length-1])/pathLength : 0;

    // Be deliberately more assertive: remove visible hand wobble from intended lines,
    // while still rejecting broad arcs and curves. Tolerance scales with brush width
    // and stroke length so high-resolution canvases behave consistently.
    const tolerance=Math.max(brushSize*3.5, Math.min(18, length*0.055));

    // Ignore a tiny number of isolated pointer spikes, but reject sustained curvature.
    if (rms > tolerance*0.72 || p95Error > tolerance || directness < 0.70) return null;
    return {start,end,length,rms,maxError,p95Error,tolerance};
  }

  function perpendicularDistance(point, start, end) {
    const dx=end.x-start.x, dy=end.y-start.y;
    const length=Math.hypot(dx,dy);
    if(!length) return distance(point,start);
    return Math.abs(dy*point.x-dx*point.y+end.x*start.y-end.y*start.x)/length;
  }

  // Ramer-Douglas-Peucker simplification keeps genuine corners while removing
  // the small zig-zags caused by hand movement and pointer sampling.
  function simplifyIndices(points, epsilon) {
    const keep=new Set([0,points.length-1]);
    function simplify(first,last) {
      let best=epsilon, bestIndex=-1;
      for(let i=first+1;i<last;i++) {
        const error=perpendicularDistance(points[i],points[first],points[last]);
        if(error>best) { best=error; bestIndex=i; }
      }
      if(bestIndex!==-1) {
        keep.add(bestIndex);
        simplify(first,bestIndex);
        simplify(bestIndex,last);
      }
    }
    simplify(0,points.length-1);
    return [...keep].sort((a,b)=>a-b);
  }

  function cornerTurn(a,b,c) {
    const v1={x:b.x-a.x,y:b.y-a.y};
    const v2={x:c.x-b.x,y:c.y-b.y};
    const l1=Math.hypot(v1.x,v1.y), l2=Math.hypot(v2.x,v2.y);
    if(!l1||!l2) return 0;
    const cosine=Math.max(-1,Math.min(1,(v1.x*v2.x+v1.y*v2.y)/(l1*l2)));
    return Math.acos(cosine)*180/Math.PI;
  }

  function fitSegments(points, brushSize) {
    if(points.length<5) return null;
    const epsilon=Math.max(4,Math.min(11,brushSize*1.8));
    const indices=simplifyIndices(points,epsilon);
    if(indices.length<3) return null;
    const corners=[];
    for(let i=1;i<indices.length-1;i++) {
      const a=points[indices[i-1]], b=points[indices[i]], c=points[indices[i+1]];
      const turn=cornerTurn(a,b,c);
      const incoming=distance(a,b), outgoing=distance(b,c);
      // A real corner must have a clear directional change and useful line
      // length on both sides. Gradual curves are not converted to polygons.
      if(turn>=45 && incoming>=Math.max(22,brushSize*5) && outgoing>=Math.max(22,brushSize*5)) {
        corners.push(indices[i]);
      }
    }
    if(!corners.length) return null;
    const anchors=[0,...corners,points.length-1];
    const segments=[];
    for(let i=1;i<anchors.length;i++) {
      const first=anchors[i-1], last=anchors[i];
      const section=points.slice(first,last+1);
      if(section.length<2 || distance(section[0],section[section.length-1])<Math.max(22,brushSize*5)) return null;
      const fitted=fitLine(section,brushSize);
      // Each side of the corner must independently be line-like.
      if(!fitted) return null;
      segments.push({start:section[0],end:section[section.length-1]});
    }
    return segments;
  }

  function drawSegments(ctx, canvas, stroke, segments) {
    const scale=canvas.width/canvas.getBoundingClientRect().width;
    ctx.save();
    ctx.globalCompositeOperation='source-over';
    ctx.strokeStyle=stroke.color;
    ctx.lineWidth=stroke.size*scale;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.beginPath();
    ctx.moveTo(segments[0].start.x,segments[0].start.y);
    for(const segment of segments) ctx.lineTo(segment.end.x,segment.end.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawLine(ctx, canvas, stroke, line) {
    const scale=canvas.width/canvas.getBoundingClientRect().width;
    ctx.save();
    ctx.globalCompositeOperation='source-over';
    ctx.strokeStyle=stroke.color;
    ctx.lineWidth=stroke.size*scale;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.beginPath();
    ctx.moveTo(line.start.x,line.start.y);
    ctx.lineTo(line.end.x,line.end.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawSmooth(ctx, canvas, stroke) {
    const points=stroke.points;
    const scale=canvas.width/canvas.getBoundingClientRect().width;
    ctx.save();
    ctx.globalCompositeOperation='source-over';
    ctx.strokeStyle=stroke.color;
    ctx.fillStyle=stroke.color;
    ctx.lineWidth=stroke.size*scale;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    if (points.length < 2) {
      ctx.beginPath();
      ctx.arc(points[0].x,points[0].y,stroke.size*scale/2,0,Math.PI*2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(points[0].x,points[0].y);
    if (points.length===2) ctx.lineTo(points[1].x,points[1].y);
    else {
      for(let i=1;i<points.length-1;i++){
        const mid={x:(points[i].x+points[i+1].x)/2,y:(points[i].y+points[i+1].y)/2};
        ctx.quadraticCurveTo(points[i].x,points[i].y,mid.x,mid.y);
      }
      const last=points[points.length-1];
      ctx.lineTo(last.x,last.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function draw(stroke, ctx, canvas) {
    if (!stroke || !stroke.points || !stroke.points.length) return;
    const line=fitLine(stroke.points,stroke.size);
    if(line) {
      drawLine(ctx,canvas,stroke,line);
      return;
    }
    const segments=fitSegments(stroke.points,stroke.size);
    if(segments) {
      drawSegments(ctx,canvas,stroke,segments);
      return;
    }
    drawSmooth(ctx,canvas,stroke);
  }

  window.MagicPenEnhancer = Object.freeze({draw, fitLine, fitSegments});
})();
