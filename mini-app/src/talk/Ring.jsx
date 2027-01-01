import { useEffect, useRef, useState } from 'react';
import { createScene } from './scene';
import picture from './ring.webp';

// Какое оно в покое, остальное добавляет громкость: size — размер, speed — как быстро переливается, power — насколько светится
const MOODS = {
  waiting: { size: 0.42, speed: 0.8, power: 0.6 },
  muted: { size: 0.46, speed: 0.3, power: 0.5 },
  listening: { size: 0.54, speed: 0.6, power: 1 },
  thinking: { size: 0.51, speed: 2, power: 1 },
  speaking: { size: 0.54, speed: 0.7, power: 1.05 },
};
// Размер держит пружина, поэтому от голоса кольцо прыгает, а не растёт
const STIFFNESS = 170;
const DAMPING = 11;

// Большое кольцо помощника. Каждый кадр спрашивает look(): { mood, level } — что происходит и насколько громко
export default function Ring({ look }) {
  const canvas = useRef(null);
  const flat = useRef(null);
  const ask = useRef(look);
  ask.current = look;
  const [isFlat, setFlat] = useState(false); // видеокарты нет: вместо лент картинка, движется и она

  useEffect(() => {
    const scene = !isFlat && createScene(canvas.current);
    if (!isFlat && !scene) {
      setFlat(true);
      return undefined;
    }
    const fit = () => {
      const side = Math.round(canvas.current.clientWidth * Math.min(2, window.devicePixelRatio));
      if (canvas.current.width !== side) canvas.current.width = canvas.current.height = side;
    };
    const lose = () => setFlat(true);
    const ring = { time: Math.random() * 60, level: 0, grow: 0.2, jump: 0, spin: 0, power: 0 };
    let before = performance.now();
    let frame;

    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      const seconds = Math.min(0.04, (now - before) / 1000);
      before = now;
      const { mood, level } = ask.current();
      const calm = MOODS[mood];
      const near = (value, target, speed) => value + (target - value) * (1 - Math.exp(-speed * seconds));
      ring.level = near(ring.level, level, level > ring.level ? 26 : 7);
      ring.power = near(ring.power, calm.power, 4);
      ring.time += seconds * (calm.speed + ring.level * 0.9);
      ring.spin += seconds * (calm.speed * 0.3 + ring.level * 0.7);
      const breath = mood === 'waiting' ? 0.025 * Math.sin(now / 260) : 0.006 * Math.sin(now / 900);
      ring.jump += ((calm.size + breath + ring.level * 0.1 - ring.grow) * STIFFNESS - ring.jump * DAMPING) * seconds;
      ring.grow += ring.jump * seconds;
      if (isFlat) flat.current.style.transform = `translate(-50%, -50%) scale(${ring.grow}) rotate(${ring.spin}rad)`;
      else scene.draw({ time: ring.time, level: ring.level, grow: ring.grow, swing: 0.05 + ring.level * 0.22, spin: ring.spin, power: ring.power });
    };

    if (!isFlat) {
      fit();
      window.addEventListener('resize', fit);
      canvas.current.addEventListener('webglcontextlost', lose);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
      canvas.current?.removeEventListener('webglcontextlost', lose);
      scene?.lose?.();
    };
  }, [isFlat]);

  return isFlat ? <img ref={flat} className="ring" src={picture} alt="" /> : <canvas ref={canvas} className="ring" />;
}
