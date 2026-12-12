/* SimpleWhiteboard structured document format.
   Version 1 separates document content from its display/export preview.
   Legacy PNG-only drawings are represented as image elements, not falsely
   described as native editable strokes. */
(() => {
  'use strict';
  const FORMAT = 'simplewhiteboard.document';
  const FORMAT_VERSION = 1;
  const MAX_DIMENSION = 16384;
  const validDimensions = (w,h) => Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w <= MAX_DIMENSION && h <= MAX_DIMENSION;
  function makeId() {
    return window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : 'element-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }
  function fromLegacyImage(dataUrl,width,height) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) throw new TypeError('A valid PNG data URL is required.');
    if (!validDimensions(width,height)) throw new RangeError('The document dimensions are invalid.');
    const now = new Date().toISOString();
    return {
      format: FORMAT, formatVersion: FORMAT_VERSION, id: makeId(),
      createdAt: now, updatedAt: now,
      canvas: { width, height, background: '#ffffff' },
      editability: 'image-based',
      elements: [{ id:makeId(), type:'image', role:'legacy-canvas-import',
        x:0, y:0, width, height, mimeType:'image/png', dataUrl, locked:true }]
    };
  }
  function isDocument(value) {
    return Boolean(value && value.format === FORMAT && value.formatVersion === FORMAT_VERSION &&
      value.canvas && validDimensions(value.canvas.width,value.canvas.height) && Array.isArray(value.elements));
  }
  function normalize(documentData,legacyDataUrl,width,height) {
    if (isDocument(documentData)) return {document:documentData,migrated:false};
    if (typeof legacyDataUrl === 'string' && legacyDataUrl.startsWith('data:image/png;base64,')) {
      return {document:fromLegacyImage(legacyDataUrl,width || 1600,height || 900),migrated:true};
    }
    throw new TypeError('This file is not a supported SimpleWhiteboard document.');
  }
  function getPreviewDataUrl(documentData) {
    if (!isDocument(documentData)) return null;
    const image=documentData.elements.find(item=>item && item.type==='image' && typeof item.dataUrl==='string');
    return image ? image.dataUrl : null;
  }
  function validate(documentData) {
    if (!isDocument(documentData)) return {valid:false,reason:'Invalid document header or canvas dimensions.'};
    const allowed=new Set(['stroke','shape','text','image','fill']);
    for (const element of documentData.elements) {
      if (!element || typeof element.id!=='string' || !allowed.has(element.type)) return {valid:false,reason:'Unsupported document element.'};
      if (element.type==='image' && (typeof element.dataUrl!=='string' || !element.dataUrl.startsWith('data:image/'))) return {valid:false,reason:'Invalid image element.'};
    }
    return {valid:true,reason:null};
  }
  window.SimpleWhiteboardDocument=Object.freeze({
    format:FORMAT,formatVersion:FORMAT_VERSION,fromLegacyImage,normalize,getPreviewDataUrl,validate,isDocument
  });
})();
