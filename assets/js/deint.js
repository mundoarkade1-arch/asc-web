// Canais entrelaçados (1080i/576i, comuns em adultos e 24 h): o navegador mostra os dois campos juntos e a imagem em movimento fica com
// "dentes de pente" (parece piscar). Aplicativos de computador desentrelaçam sozinhos; o navegador não. Aqui há:
//   combScore: mede o pente numa imagem (detector, roda no navegador a cada poucos segundos, só em canal ao vivo);
//   createDeinterlacer: desenha o vídeo num <canvas> WebGL por cima, mantendo um dos campos e interpolando o outro só onde há pente (imagem parada fica intacta).
// Só liga quando o detector achar pente (modo Automático), ou sempre/nunca, conforme Configurações.

export const COMB_ON = 3;   // % de LINHAS com pente a partir do qual a imagem é tratada como entrelaçada (medido: 1080i 16–33% x progressivo com texto e linhas finas 0,2%)

/** L = luminância (0..255) w x h. Um "dente" é um pixel cuja linha difere das DUAS vizinhas, no mesmo sentido, com as vizinhas parecidas entre si. Uma linha tem pente se tiver 4+ dentes.
 *  Devolve a % de linhas com pente: borda em movimento de vídeo entrelaçado atinge muitas linhas; sublinhado ou placar parado atinge 1 ou 2. */
export function combScore(L, w, h, { tooth = 40, flat = 20 } = {}) {
  let rows = 0;
  for (let j = 1; j < h - 1; j++) {
    const o = j * w; let t = 0;
    for (let i = 0; i < w; i += 2) {
      const a = L[o - w + i], m = L[o + i], z = L[o + w + i];
      if (Math.abs(a - z) < flat && ((m - a > tooth && m - z > tooth) || (a - m > tooth && z - m > tooth))) t++;
    }
    if (t >= 4) rows++;
  }
  return h > 2 ? (rows / (h - 2)) * 100 : 0;
}

/** Amostra um quadro do vídeo (largura reduzida a 480, altura original: o pente só aparece na vertical). null se não deu. */
export function createDetector() {
  let cv = null, x = null;
  return {
    sample(video) {
      const vh = video.videoHeight;
      if (!video.videoWidth || !vh || vh > 1200 || video.readyState < 2) return null;
      try {
        if (!cv) cv = document.createElement('canvas');
        if (cv.width !== 480 || cv.height !== vh) { cv.width = 480; cv.height = vh; x = cv.getContext('2d', { willReadFrequently: true }); }
        x.drawImage(video, 0, 0, 480, vh);
        const d = x.getImageData(0, 0, 480, vh).data, L = new Uint8Array(480 * vh);
        for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
        return combScore(L, 480, vh);
      } catch { return null; }
    },
  };
}

const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
const FS = 'precision mediump float;uniform sampler2D t;uniform vec2 px;varying vec2 uv;'
  + 'float L(vec3 c){return dot(c,vec3(.299,.587,.114));}'
  + 'void main(){vec3 c=texture2D(t,uv).rgb,a=texture2D(t,uv-vec2(0.,px.y)).rgb,b=texture2D(t,uv+vec2(0.,px.y)).rgb;'
  + 'float lc=L(c),la=L(a),lb=L(b);float d=min(abs(lc-la),abs(lc-lb))*step(0.,(lc-la)*(lc-lb));'
  + 'float k=smoothstep(.06,.2,d-.5*abs(la-lb))*mod(floor(gl_FragCoord.y),2.);gl_FragColor=vec4(mix(c,(a+b)*.5,k),1.);}';   // só as linhas ímpares são refeitas (média das pares): mantém um campo e interpola o outro; trocar TODAS só inverteria os campos

/** Controla o <canvas> `cv` sobre o `video`. set(true/false) liga/desliga; devolve se ficou ligado (false se o aparelho não tem WebGL). */
export function createDeinterlacer(video, cv) {
  let gl = null, px = null, on = false, gen = 0, vw = 0, vh = 0, failed = false, st = null;
  const init = () => {
    gl = cv.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error('shader'); return o; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    px = gl.getUniformLocation(pr, 'px');
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    return true;
  };
  const draw = (my) => {
    if (!on || my !== gen) return;
    try {
      /* Autoproteção: se o desenho não acompanha o vídeo (aparelho sem GPU/fraco), desliga e não tenta de novo nesta sessão. */
      const now = performance.now(), q = video.getVideoPlaybackQuality?.();
      if (q && st) {
        st.drawn++;
        if (now - st.t >= 3000) {
          const dec = q.totalVideoFrames - st.n;
          if (dec >= 30 && st.drawn / dec < 0.8) { failed = true; off(); return; }
          st = { t: now, n: q.totalVideoFrames, drawn: 0 };
        }
      }
      const w = video.videoWidth, h = video.videoHeight;
      if (w && h && video.readyState >= 2) {
        if (w !== vw || h !== vh) { vw = cv.width = w; vh = cv.height = h; gl.viewport(0, 0, w, h); gl.uniform2f(px, 1 / w, 1 / h); }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    } catch { off(); return; }   // qualquer falha: volta ao vídeo normal
    next(my);
  };
  const next = (my) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(() => draw(my)) : requestAnimationFrame(() => draw(my)));
  const off = () => { on = false; gen++; cv.hidden = true; video.removeAttribute('controlslist'); };
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); off(); gl = null; });
  return {
    get active() { return on; },
    get failed() { return failed; },   // true: o aparelho não aguentou; fica desligado até recarregar a página
    set(v) {
      if (!v) { if (on) off(); return false; }
      if (on) return true;
      if (failed) return false;
      try { if (!gl && !init()) return false; } catch { gl = null; return false; }
      on = true; const my = ++gen; vw = vh = 0; cv.hidden = false;
      { const q = video.getVideoPlaybackQuality?.(); st = q ? { t: performance.now(), n: q.totalVideoFrames, drawn: 0 } : null; }
      video.setAttribute('controlslist', 'nofullscreen');   // a tela cheia nativa pegaria só o vídeo cru: usa o botão "Tela cheia" da barra
      draw(my);
      return true;
    },
  };
}
