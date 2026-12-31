// Картинка карты. Снимок с телефона весит мегабайты, а карте хватает сотни килобайт: уменьшаем его и вырезаем то, что видно
const WIDTH = 1000;
const HEIGHT = 630;
const MAX_PIXELS = 16e6; // холст больше этого iPhone не рисует

// Уменьшает картинку так, чтобы она закрыла всю карту
export async function openPicture(file) {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const scale = Math.max(WIDTH / image.naturalWidth, HEIGHT / image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    if (canvas.width * canvas.height > MAX_PIXELS) throw new Error('too long');
    const brush = canvas.getContext('2d');
    brush.fillStyle = '#37383d'; // под прозрачными местами
    brush.fillRect(0, 0, canvas.width, canvas.height);
    brush.imageSmoothingQuality = 'high';
    brush.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

// Что осталось за краем карты шириной width: на столько пикселей картинку можно сдвинуть
export function spare({ width, height }, cardWidth) {
  const scale = cardWidth / WIDTH;
  return { x: (width - WIDTH) * scale, y: (height - HEIGHT) * scale };
}

// x и y — куда картинку сдвинули: 0 — видно её начало, 1 — конец
export function cutPicture(canvas, { x, y }) {
  const card = document.createElement('canvas');
  card.width = WIDTH;
  card.height = HEIGHT;
  card.getContext('2d').drawImage(canvas, (WIDTH - canvas.width) * x, (HEIGHT - canvas.height) * y);
  return card.toDataURL('image/jpeg', 0.85);
}
