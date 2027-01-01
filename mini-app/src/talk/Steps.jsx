// Что помощник делает, по шагам: слева — что сделал, справа — с чем. Строки приходят с сервера, см. src/core/steps.js
import { useEffect, useState } from 'react';
import { glued } from '../format';

const STEP_MS = 350;
const ALL_MS = 3000; // сколько бы их ни было
const NONE = [];

// Делает он всё сразу, а шаги появляются по одному: так видно, что происходит. Первый — сразу
export function useOneByOne(steps = NONE) {
  const [count, setCount] = useState(0);
  const { length } = steps;
  useEffect(() => {
    if (count > length) setCount(length); // началась новая фраза
    if (count >= length) return undefined;
    const timer = setTimeout(() => setCount(count + 1), count && Math.min(STEP_MS, ALL_MS / length));
    return () => clearTimeout(timer);
  }, [count, length]);
  return steps.slice(0, count);
}

export const Step = ({ step: { did, what } }) => <><small>{did}</small> <span>{glued(what)}</span></>;

export default function Steps({ steps }) {
  return <ul className="steps">{steps.map((step, i) => <li key={i}><Step step={step} /></li>)}</ul>;
}
