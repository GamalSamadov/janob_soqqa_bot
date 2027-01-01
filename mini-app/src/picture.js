// Картинки с телефона весят мегабайты, а нужны сотни килобайт: уменьшаем их прямо здесь
const WIDTH = 1000;
const HEIGHT = 630;
const MAX_PIXELS = 16e6; // холст больше этого iPhone не рисует

function paint(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  if (canvas.width * canvas.height > MAX_PIXELS) throw new Error('too long');
  const brush = canvas.getContext('2d');
  brush.fillStyle = '#37383d'; // под прозрачными местами
  brush.fillRect(0, 0, canvas.width, canvas.height);
  brush.imageSmoothingQuality = 'high';
  brush.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function open(file, draw) {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    return draw(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

// ── Снимок для помощника ──
// Чек или экран банка нужен целиком и так, чтобы читались цифры. preview остаётся в разговоре
const PHOTO = 1600;
const PREVIEW = 320;
const MAX_LENGTH = 860e3; // сервер берёт до 700 КБ, а в тексте запроса это на треть больше

export const openPhoto = (file) => open(file, (image, width, height) => {
  const fit = (side) => Math.min(1, side / Math.max(width, height));
  const whole = paint(image, width * fit(PHOTO), height * fit(PHOTO));
  const small = paint(whole, width * fit(PREVIEW), height * fit(PREVIEW));
  let photo;
  for (const quality of [0.85, 0.7, 0.5, 0.3]) {
    photo = whole.toDataURL('image/jpeg', quality);
    if (photo.length < MAX_LENGTH) break;
  }
  const preview = small.toDataURL('image/jpeg', 0.7);
  // iPhone освобождает холсты не сразу, а снимков бывает много: на следующий памяти может не хватить
  [whole, small].forEach((canvas) => { canvas.width = 0; });
  return { photo, preview };
});

// ── Картинка карты ──
// Закрывает всю карту: лишнее потом отрежет cutPicture
export const openPicture = (file) => open(file, (image, width, height) => {
  const scale = Math.max(WIDTH / width, HEIGHT / height);
  return paint(image, width * scale, height * scale);
});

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
