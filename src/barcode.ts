// GTIN check digit, starting with weight 1 on the check digit itself.
export function validBarcode(code: string) {
  if (!/^(?:\d{8}|\d{12,13})$/.test(code) || /^0+$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < code.length; i++) {
    sum += Number(code[code.length - 1 - i]) * (i % 2 ? 3 : 1);
  }
  return sum % 10 === 0;
}

// Match object-fit: cover and the central strip in the viewfinder.
export function scanRegion(width: number, height: number, aspect: number, zoom: number) {
  const w = Math.min(width, height * aspect) / zoom;
  const h = w / aspect * .52;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}
