/* SimpleWhiteboard structured document format.
   Version 1 separates document content from its display/export preview.
   Legacy PNG-only drawings are represented as image elements, not falsely
   described as native editable strokes. */
(() => {
  'use strict';
  const FORMAT = 'simplewhiteboard.document';
  const FORMAT_VERSION = 1;
  const MAX_DIMENSION = 16384;
  const MAX_ELEMENTS = 100000;
  const MAX_POINTS_PER_STROKE = 100000;
  const validDimensions = (w, h) => Number.isFinite(w) && Number.isFinite(h) &&
    w > 0 && h > 0 && w <= MAX_DIMENSION && h <= MAX_DIMENSION;
  const validNumber = value => Number.isFinite(value);
  const validColor = value => typeof value === 'string' &&
    (/^#[0-9a-f]{6}$/i.test(value) || value === 'transparent');
  const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
  const validImageData = value => typeof value === 'string' &&
    /^data:image\/(png|jpeg|webp);base64,/i.test(value);

  function makeId() {
    return window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : 'element-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  function fromLegacyImage(dataUrl, width, height) {
    if (!validImageData(dataUrl)) throw new TypeError('A valid image data URL is required.');
    if (!validDimensions(width, height)) throw new RangeError('The document dimensions are invalid.');
    const now = new Date().toISOString();
    return {
      format: FORMAT,
      formatVersion: FORMAT_VERSION,
      id: makeId(),
      createdAt: now,
      updatedAt: now,
      canvas: { width, height, background: '#ffffff' },
      editability: 'image-based',
      elements: [{
        id: makeId(), type: 'image', role: 'legacy-canvas-import',
        x: 0, y: 0, width, height, mimeType: 'image/png',
        dataUrl, locked: true
      }]
    };
  }

  function isDocument(value) {
    return Boolean(value && value.format === FORMAT &&
      value.formatVersion === FORMAT_VERSION && value.canvas &&
      validDimensions(value.canvas.width, value.canvas.height) &&
      Array.isArray(value.elements));
  }

  function validateElement(element, canvas) {
    if (!element || !validId(element.id) || typeof element.type !== 'string') return false;
    const inBounds = value => validNumber(value) &&
      value >= -Math.max(canvas.width, canvas.height) * 4 &&
      value <= Math.max(canvas.width, canvas.height) * 5;

    if (element.type === 'stroke') {
      return Array.isArray(element.points) && element.points.length > 0 &&
        element.points.length <= MAX_POINTS_PER_STROKE &&
        element.points.every(point => point && inBounds(point.x) && inBounds(point.y)) &&
        validColor(element.color) && validNumber(element.size) &&
        element.size > 0 && element.size <= 4096 &&
        (element.tool === 'pen' || element.tool === 'eraser' || element.tool === 'magic-pen');
    }

    if (element.type === 'shape') {
      const shapes = new Set([
        'line', 'arrow', 'doubleArrow', 'rectangle', 'roundedRectangle', 'square',
        'ellipse', 'circle', 'triangle', 'rightTriangle', 'diamond', 'pentagon',
        'hexagon', 'star', 'heart', 'speechBubble', 'cloud'
      ]);
      return shapes.has(element.shape) && element.from && element.to &&
        inBounds(element.from.x) && inBounds(element.from.y) &&
        inBounds(element.to.x) && inBounds(element.to.y) &&
        validColor(element.color) && validNumber(element.size) &&
        element.size > 0 && element.size <= 4096;
    }

    if (element.type === 'text') {
      return typeof element.text === 'string' && element.text.length > 0 &&
        element.text.length <= 10000 && inBounds(element.x) && inBounds(element.y) &&
        validColor(element.color) && validNumber(element.fontSize) &&
        element.fontSize > 0 && element.fontSize <= 4096 &&
        typeof element.fontFamily === 'string' && element.fontFamily.length <= 128;
    }

    if (element.type === 'image' || element.type === 'fill') {
      return validImageData(element.dataUrl) &&
        inBounds(element.x) && inBounds(element.y) &&
        validNumber(element.width) && validNumber(element.height) &&
        element.width > 0 && element.height > 0 &&
        element.width <= MAX_DIMENSION * 4 && element.height <= MAX_DIMENSION * 4;
    }

    return false;
  }

  function validate(documentData) {
    if (!isDocument(documentData)) {
      return { valid: false, reason: 'Invalid document header or canvas dimensions.' };
    }
    if (documentData.elements.length > MAX_ELEMENTS) {
      return { valid: false, reason: 'The document contains too many elements.' };
    }
    if (documentData.canvas.background !== undefined &&
        !validColor(documentData.canvas.background)) {
      return { valid: false, reason: 'Invalid canvas background.' };
    }
    for (const element of documentData.elements) {
      if (!validateElement(element, documentData.canvas)) {
        return { valid: false, reason: 'The document contains an invalid or unsupported element.' };
      }
    }
    if (documentData.editability !== 'image-based' &&
        documentData.editability !== 'mixed' &&
        documentData.editability !== 'native') {
      return { valid: false, reason: 'Invalid document editability metadata.' };
    }
    return { valid: true, reason: null };
  }

  function normalize(documentData, legacyDataUrl, width, height) {
    if (isDocument(documentData)) {
      const result = validate(documentData);
      if (!result.valid) throw new TypeError(result.reason);
      return { document: documentData, migrated: false };
    }
    if (validImageData(legacyDataUrl)) {
      return {
        document: fromLegacyImage(legacyDataUrl, width || 1600, height || 900),
        migrated: true
      };
    }
    throw new TypeError('This file is not a supported SimpleWhiteboard document.');
  }

  function createDocument(width, height, elements, editability) {
    if (!validDimensions(width, height) || !Array.isArray(elements) || elements.length > MAX_ELEMENTS) {
      throw new TypeError('Invalid document dimensions or element collection.');
    }
    const documentData = {
      format: FORMAT,
      formatVersion: FORMAT_VERSION,
      id: makeId(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      canvas: { width, height, background: '#ffffff' },
      editability: editability || (elements.some(element => element.type === 'image' || element.type === 'fill') ? 'mixed' : 'native'),
      elements: JSON.parse(JSON.stringify(elements))
    };
    const result = validate(documentData);
    if (!result.valid) throw new TypeError(result.reason);
    return documentData;
  }

  function getPreviewDataUrl(documentData) {
    if (!isDocument(documentData)) return null;
    const image = documentData.elements.find(item =>
      item && item.type === 'image' && typeof item.dataUrl === 'string');
    return image ? image.dataUrl : null;
  }

  window.SimpleWhiteboardDocument = Object.freeze({
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    fromLegacyImage,
    createDocument,
    normalize,
    getPreviewDataUrl,
    validate,
    isDocument
  });
})();
