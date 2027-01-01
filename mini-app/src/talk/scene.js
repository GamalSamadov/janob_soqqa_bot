// Кольцо помощника: прозрачные ленты, свечение вокруг них и искры. Рисует видеокарта, без библиотек.
// Всё, от чего оно меняется, приходит в draw: время, громкость голоса и то, насколько оно раскачано
const RIBBONS = 7;
const AROUND = 220; // на столько отрезков делится лента по кругу
const ACROSS = 10; // и поперёк
const SPARKS = 64;
const GLOW = 224; // свечение размытое, ему хватает маленькой картинки

// У каждой ленты свой наклон, фаза, ширина и цвет (0 — зелёная, 1 — белая)
const SHAPES = Array.from({ length: RIBBONS }, (_, i) => {
  const wave = (k, shift = 0) => Math.sin(i * k + shift);
  return { turn: (i / RIBBONS) * Math.PI * 2 + 0.3 * wave(2.3), tilt: 0.5 + 0.14 * wave(1.7, 1), phase: i * 2.4, width: 0.225 + 0.035 * wave(2.9, 2), white: [0.15, 1, 0.5, 0.9, 0, 1, 0.6][i % 7] };
});

const COMMON = `#version 300 es
precision highp float;
uniform float uTime, uLevel, uSwing, uSpin;
const float TAU = 6.2831853;
`;

const RIBBON_VERTEX = `${COMMON}
in vec2 aPlace; // по кругу 0…1, поперёк -1…1
uniform vec4 uShape; // наклон к чему, наклон, фаза, ширина
uniform float uGrow;
out vec3 vNormal;
out vec2 vPlace;

vec3 turned(vec3 p, float axis, float angle) {
  vec3 k = vec3(cos(axis), sin(axis), 0.);
  return p * cos(angle) + cross(k, p) * sin(angle) + k * dot(k, p) * (1. - cos(angle));
}

vec3 surface(float a, float v) {
  float phase = uShape.z;
  float t = uTime;
  float r = .735 + .022 * sin(2. * a + phase + t * .31);
  // голос бежит по кольцу волнами
  r += uLevel * (.042 * sin(3. * a + phase + t * 4.1) + .02 * sin(5. * a - phase * 2. - t * 6.3));
  vec3 out_ = vec3(cos(a), sin(a), 0.);
  float twist = phase + 1.05 * sin(a + phase * 1.3 + t * .37) + uLevel * .4 * sin(2. * a + t * 3.);
  float w = uShape.w * (1. + .3 * sin(a + phase * 2.1 - t * .41)) * (1. + .3 * uLevel);
  vec3 across = cos(twist) * out_ + sin(twist) * vec3(0., 0., 1.);
  vec3 bend = -sin(twist) * out_ + cos(twist) * vec3(0., 0., 1.);
  vec3 p = out_ * r + across * w * v + bend * (1. - v * v) * .05;
  p.xy += .05 * vec2(cos(uShape.x + t * .2), sin(uShape.x + t * .2));
  return turned(p, uShape.x + uSpin, uShape.y + uSwing * sin(phase + t * .5));
}

void main() {
  float a = aPlace.x * TAU;
  float v = aPlace.y;
  vec3 p = surface(a, v);
  vec3 along = surface(a + .012, v) - p;
  vec3 over = surface(a, v + .02) - p;
  vNormal = normalize(cross(along, over));
  vPlace = vec2(a, v);
  float depth = 3.4 - p.z;
  gl_Position = vec4(p.xy * uGrow * 3.4 / depth, 0., 1.);
}`;

const RIBBON_FRAGMENT = `${COMMON}
in vec3 vNormal;
in vec2 vPlace;
uniform vec4 uShape;
uniform float uWhite;
out vec4 color;
const vec3 DEEP = vec3(.22, .36, .14);
const vec3 GREEN = vec3(.47, .68, .27);
const vec3 LIME = vec3(.80, .96, .22);
const vec3 WHITE = vec3(.96, 1., .91);

void main() {
  float a = vPlace.x, v = vPlace.y;
  float t = uTime;
  float q = .5 + .5 * v; // 0 — край, который растворяется, 1 — край, который светится
  float thin = pow(1. - abs(normalize(vNormal).z), 2.);
  float pixel = fwidth(v);
  float inside = smoothstep(0., 1.6 * pixel, 1. - abs(v)); // сглаживает край
  // вдоль ленты свет ложится неровно: где-то блик, где-то почти прозрачно
  float gleam = .5 + .5 * sin(a + uShape.z * 2.3 + t * .45);
  float patch_ = .5 + .5 * sin(2. * a - uShape.z * 1.1 - t * .3 + 1.5 * v);
  float silk = .5 + .5 * sin(v * 8. + 2.5 * sin(a * 2. + uShape.z + t * .4));
  float rim = (exp(-(1. - q) * 7.) * .62 + exp(-(1. - q) * 34.) * .5) * (.3 + .7 * gleam);
  float back = (exp(-q * 10.) * .5 + exp(-q * 40.) * .5) * (.2 + .6 * patch_);
  float milk = uWhite * smoothstep(.05, .95, q) * (.3 + .7 * gleam);

  vec3 tint = mix(DEEP, GREEN, .35 + .65 * q * patch_);
  tint = mix(tint, LIME, (1. - uWhite) * (.25 + .55 * gleam * q));
  tint = mix(tint, WHITE, min(1., milk * .85 + thin * .3));
  float alpha = .12 + .10 * silk * q + .50 * milk + .18 * patch_ * q + .25 * thin;
  vec3 light = tint * alpha;
  light += mix(LIME, WHITE, .3 + .7 * uWhite) * (rim + back * .45);
  alpha = min(.92, alpha + rim * .35);
  color = vec4(light * (1. + .1 * uLevel), alpha) * inside;
}`;

const SPARK_VERTEX = `${COMMON}
in vec4 aSpark; // угол, старт, скорость, размер
uniform float uGrow, uPixels;
out float vAlpha;
out float vSize;

void main() {
  float age = fract(aSpark.y + uTime * .05 * aSpark.z);
  float a = aSpark.x + .5 * sin(aSpark.y * 40. + uTime * .13) + uSpin * .6;
  float r = mix(.84, 1.34, age) + .03 * sin(uTime * .9 + aSpark.x * 7.) + uLevel * .12 * age;
  vAlpha = smoothstep(0., .14, age) * (1. - smoothstep(.55, 1., age)) * (.75 + .25 * sin(uTime * (1. + aSpark.z) + aSpark.x * 9.)) * (.85 + .5 * uLevel);
  vSize = aSpark.w * uPixels * (1. + .5 * uLevel);
  gl_Position = vec4(vec2(cos(a), sin(a)) * r * uGrow, 0., 1.);
  gl_PointSize = vSize;
}`;

const SPARK_FRAGMENT = `${COMMON}
in float vAlpha;
in float vSize;
out vec4 color;
void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  float core = 1. - smoothstep(.20, .34, d);
  float halo = pow(max(0., 1. - d), 2.4);
  color = vec4((vec3(.88, 1., .62) * core + vec3(.55, .95, .15) * halo * .8) * vAlpha, core * vAlpha * .8);
}`;

const COPY_VERTEX = `#version 300 es
in vec2 aPlace;
out vec2 vUv;
void main() { vUv = aPlace * .5 + .5; gl_Position = vec4(aPlace, 0., 1.); }`;

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uStep;
out vec4 color;
void main() {
  vec4 sum = texture(uImage, vUv) * .1964;
  sum += (texture(uImage, vUv + uStep * 1.41) + texture(uImage, vUv - uStep * 1.41)) * .2969;
  sum += (texture(uImage, vUv + uStep * 3.29) + texture(uImage, vUv - uStep * 3.29)) * .0945;
  sum += (texture(uImage, vUv + uStep * 5.18) + texture(uImage, vUv - uStep * 5.18)) * .0104;
  color = sum;
}`;

// Свечение только добавляет света: фон под ним остаётся виден
const GLOW_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImage;
uniform float uPower;
out vec4 color;
void main() {
  vec4 blurred = texture(uImage, vUv);
  // под самими лентами его почти нет: иначе они станут сплошными
  float outside = 1. - .8 * smoothstep(.25, .75, blurred.a);
  color = vec4(blurred.rgb * vec3(.66, 1., .16) * outside * uPower, 0.);
}`;

function program(gl, vertex, fragment, names) {
  const built = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(built, shader);
  }
  gl.linkProgram(built);
  return { use: () => gl.useProgram(built), at: Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(built, name)])), place: gl.getAttribLocation(built, names.attribute) };
}

function texture(gl) {
  const image = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, image);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, GLOW, GLOW, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
  return { image, target };
}

// Вернёт null, если телефон так рисовать не умеет: тогда показываем картинку
export function createScene(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const with_ = (attribute, ...names) => Object.assign(names, { attribute });
  const ribbon = program(gl, RIBBON_VERTEX, RIBBON_FRAGMENT, with_('aPlace', 'uTime', 'uLevel', 'uSwing', 'uSpin', 'uShape', 'uGrow', 'uWhite'));
  const spark = program(gl, SPARK_VERTEX, SPARK_FRAGMENT, with_('aSpark', 'uTime', 'uLevel', 'uSpin', 'uGrow', 'uPixels'));
  const blur = program(gl, COPY_VERTEX, BLUR_FRAGMENT, with_('aPlace', 'uImage', 'uStep'));
  const glow = program(gl, COPY_VERTEX, GLOW_FRAGMENT, with_('aPlace', 'uImage', 'uPower'));

  const buffer = (data, place, size) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, 0, 0);
    return array;
  };
  // лента — полосы из треугольников, по одной на каждую долю ширины
  const strip = [];
  for (let j = 0; j < ACROSS; j += 1) {
    const [low, high] = [j, j + 1].map((k) => (k / ACROSS) * 2 - 1);
    for (let i = 0; i <= AROUND; i += 1) strip.push(i / AROUND, low, i / AROUND, high);
  }
  const row = (AROUND + 1) * 2;
  const mesh = buffer(strip, ribbon.place, 2);
  const random = (seed) => { const x = Math.sin(seed * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
  const sparks = buffer(Array.from({ length: SPARKS }, (_, i) => {
    const big = random(i * 5 + 4);
    return [random(i * 5 + 1) * Math.PI * 2, random(i * 5 + 2), 0.6 + random(i * 5 + 3), 0.014 + 0.045 * big ** 4];
  }).flat(), spark.place, 4);
  const square = buffer([-1, -1, 1, -1, -1, 1, 1, 1], blur.place, 2);
  const [first, second] = [texture(gl), texture(gl)];

  gl.enable(gl.BLEND);
  const drawRibbons = ({ time, level, swing, spin, grow }) => {
    ribbon.use();
    gl.uniform1f(ribbon.at.uTime, time);
    gl.uniform1f(ribbon.at.uLevel, level);
    gl.uniform1f(ribbon.at.uSwing, swing);
    gl.uniform1f(ribbon.at.uSpin, spin);
    gl.uniform1f(ribbon.at.uGrow, grow);
    gl.bindVertexArray(mesh);
    for (const { turn, tilt, phase, width, white } of SHAPES) {
      gl.uniform4f(ribbon.at.uShape, turn, tilt, phase, width);
      gl.uniform1f(ribbon.at.uWhite, white);
      for (let j = 0; j < ACROSS; j += 1) gl.drawArrays(gl.TRIANGLE_STRIP, j * row, row);
    }
  };

  const clear = (target, width, height) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  // look: time — секунды, level — громкость 0…1, grow — размер, swing — раскачка, spin — поворот.
  // power — сила свечения, sparks — сколько искр
  function draw({ power = 1, sparks: shown = SPARKS, ...look }) {
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    clear(first.target, GLOW, GLOW);
    drawRibbons(look);
    // размываем трижды, всё шире: свет остаётся и у самой ленты, и далеко от неё
    gl.disable(gl.BLEND);
    blur.use();
    gl.bindVertexArray(square);
    for (const wide of [1, 2, 3.6]) {
      for (const [from, to, x, y] of [[first, second, wide, 0], [second, first, 0, wide]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.target);
        gl.bindTexture(gl.TEXTURE_2D, from.image);
        gl.uniform2f(blur.at.uStep, x / GLOW, y / GLOW);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.enable(gl.BLEND);

    clear(null, canvas.width, canvas.height);
    glow.use();
    gl.bindTexture(gl.TEXTURE_2D, first.image);
    gl.uniform1f(glow.at.uPower, power * (0.85 + 0.3 * look.level));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    drawRibbons(look);

    spark.use();
    gl.uniform1f(spark.at.uTime, look.time);
    gl.uniform1f(spark.at.uLevel, look.level);
    gl.uniform1f(spark.at.uSpin, look.spin);
    gl.uniform1f(spark.at.uGrow, look.grow);
    gl.uniform1f(spark.at.uPixels, canvas.width);
    gl.bindVertexArray(sparks);
    gl.drawArrays(gl.POINTS, 0, shown);
  }

  return { draw, lose: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}
