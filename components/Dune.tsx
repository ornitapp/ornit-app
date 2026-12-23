'use client';
import { useEffect, useRef } from 'react';

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FRAG = `precision highp float;
uniform vec2 u_res;uniform float u_t;uniform vec2 u_view;uniform vec3 u_p;uniform vec2 u_s;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
// Grains of sand blown off the ridge
float spray(float d,float k){
 if(d>0.)return 0.;
 vec2 g=gl_FragCoord.xy/u_res.y*330.-vec2(u_t*38.,u_t*9.+sin(gl_FragCoord.x/u_res.y*9.+u_t)*4.);
 return step(.90,hash(floor(g)))*k*exp(d*17.);
}
void main(){
 vec2 uv=gl_FragCoord.xy/u_res;
 float y=u_view.x+(1.-uv.y)*(u_view.y-u_view.x);
 float x=(uv.x-.5)*clamp(u_res.x/u_res.y/1.5,.62,1.12);
 float ax=abs(x),t=u_t*.35;
 // Pointer: light in the sky, and sand rising towards it
 float px=(u_p.x-.5)*clamp(u_res.x/u_res.y/1.5,.62,1.12),py=u_view.x+u_p.y*(u_view.y-u_view.x);
 float lift=exp(-pow((x-px)/.17,2.))*u_p.z;
 // u_s.x: scroll position, u_s.y: its speed
 float gust=u_s.y,wind=min(1.,lift+gust*.8);
 vec3 sky=mix(vec3(.945,.92,.895),vec3(.60,.585,.76),smoothstep(.12,.74,length(vec2(x*1.45,(y-.2)*1.5))));
 float w=noise(vec2(x*3.+t*.15,y*4.));
 sky=mix(sky,vec3(.95,.74,.83),exp(-pow((y-.30-.03*w)/.075,2.))*(.45+.5*w));
 sky=mix(sky,vec3(.92,.56,.43),exp(-pow((y-.405)/.05,2.))*smoothstep(.2,.52,ax)*.85);
 sky+=vec3(.20,.10,.08)*u_p.z*exp(-(pow((x-px)/.16,2.)+pow((y-py)/.12,2.)));
 // Back dune
 float h1=.335+.33*x*x+.013*sin(x*8.5+t)+.009*sin(x*14.-t*.8)-.055*lift-.11*u_s.x+gust*.016*sin(x*22.-u_t*5.);
 float d1=y-h1;
 float m1=smoothstep(-.012-ax*.06,.014+ax*.03,d1);
 vec3 side=mix(vec3(.74,.43,.62),vec3(.90,.42,.43),smoothstep(-.35,.35,x));
 vec3 rim=mix(vec3(.44,.38,.66),side,smoothstep(.04,.36,ax));
 float k=mix(15.,3.4,smoothstep(.12,.56,ax));
 vec3 c1=rim*exp(-max(d1,0.)*k)*1.02+vec3(.018,.010,.008);
 vec3 col=mix(sky,c1,m1);
 col=mix(col,vec3(1.,.80,.80),spray(d1,wind)*.75);
 // Front dune
 float h2=.705-.52*x*x+.012*sin(x*6.-t*1.1)+.007*sin(x*11.+t*.7)-.085*lift-.30*u_s.x+gust*.024*sin(x*17.+u_t*6.);
 float d2=y-h2;
 float m2=smoothstep(-.012,.016,d2);
 vec3 rim2=mix(vec3(.80,.38,.47),vec3(.86,.50,.36),smoothstep(-.1,.5,x));
 vec3 c2=rim2*exp(-max(d2,0.)*(17.-6.*smoothstep(0.,.5,x)))*(.55+.45*smoothstep(-.6,.1,x));
 col=mix(col,c2,m2);
 col+=col*lift*.7*max(m1,m2);
 col=mix(col,vec3(1.,.72,.62),spray(d2,wind)*.9);
 // Sand grain
 float l=dot(col,vec3(.33));
 float g=hash(floor(gl_FragCoord.xy/1.5)+floor(u_t*6.)*.37);
 float s=hash(floor(gl_FragCoord.xy/2.));
 col+=(g-.5)*(.05+.16*l*max(m1,m2)+.02*l);
 col*=1.-.22*step(.86,s)*max(m1,m2*1.);
 col-=.07*step(.93,s)*(1.-m1);
 col*=1.-smoothstep(.80,.96,y);
 gl_FragColor=vec4(col,1.);
}`;

const GLYPHS = '0123456789abcdef##xx000888';

/** view: the part of the scene to show, 0 = top of the sky, 1 = black at the bottom. */
export function Dune({ view = [0, 1], glyphs = true }: { view?: [number, number]; glyphs?: boolean }) {
  const glRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLCanvasElement>(null);
  const [from, to] = view;

  useEffect(() => {
    const canvas = glRef.current!;
    const box = canvas.parentElement!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
    let program: WebGLProgram | null = null;
    if (gl) {
      program = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.bindAttribLocation(program, 0, 'a');
        gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
      } else program = null; // the CSS background stays visible
    }

    const text = textRef.current;
    const ctx = text?.getContext('2d') ?? null;
    const cellW = 11, cellH = 19;
    let cols = 0, rows = 0, cells: string[] = [], w = 0, h = 0;

    const drawCell = (i: number) => {
      if (!ctx) return;
      const cx = i % cols, cy = Math.floor(i / cols);
      ctx.clearRect(cx * cellW, cy * cellH, cellW, cellH);
      if (cells[i]) ctx.fillText(cells[i], cx * cellW, cy * cellH + 14);
    };
    const trail: number[] = [];
    const inSky = (i: number) => {
      const x = ((i % cols) / cols - 0.5) * Math.min(1.12, Math.max(0.62, w / h / 1.5));
      return from + ((Math.floor(i / cols) + 1.6) / rows) * (to - from) <= 0.325 + 0.33 * x * x;
    };
    const pick = (i: number) => {
      const cx = i % cols, cy = Math.floor(i / cols);
      if (!inSky(i)) return '';
      const group = Math.sin(cx * 0.31 + cy * 1.7) + Math.sin(cx * 0.13 - cy * 2.3);
      return group + Math.random() > 0.55 ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : '';
    };
    const resize = () => {
      w = box.clientWidth; h = box.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = w * ratio; canvas.height = h * ratio;
      gl?.viewport(0, 0, canvas.width, canvas.height);
      if (text && ctx) {
        text.width = w * ratio; text.height = h * ratio;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.font = `15px ${getComputedStyle(document.documentElement).getPropertyValue('--font-geist-pixel-square') || 'monospace'}`;
        ctx.fillStyle = 'rgba(255,255,255,.78)';
        cols = Math.ceil(w / cellW); rows = Math.ceil(h / cellH);
        cells = Array.from({ length: cols * rows }, (_, i) => pick(i));
        cells.forEach((_, i) => drawCell(i));
      }
      paint(performance.now());
    };
    const aim = { x: 0.5, y: 0.3, z: 0 }, now3 = { x: 0.5, y: 0.3, z: 0 };
    let slide = 0, gust = 0, drawn = -9;
    const paint = (now: number) => {
      if (!gl || !program) return;
      gl.uniform2f(gl.getUniformLocation(program, 'u_res'), canvas.width, canvas.height);
      gl.uniform2f(gl.getUniformLocation(program, 'u_view'), from, to);
      gl.uniform1f(gl.getUniformLocation(program, 'u_t'), still.matches ? 0 : (now / 1000) % 3600);
      gl.uniform3f(gl.getUniformLocation(program, 'u_p'), now3.x, now3.y, now3.z);
      gl.uniform2f(gl.getUniformLocation(program, 'u_s'), slide, gust);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.style.opacity = '1';
    };

    let frame = 0, last = 0, visible = false;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - last < 33) return; // 30 fps is enough for motion this slow
      last = now;
      // 0 when the scene fills the screen, 1 once it has left at the top, -1 just before it enters from below.
      const goal = Math.max(-1, Math.min(1, -box.getBoundingClientRect().top / h));
      const before = slide;
      slide += (goal - slide) * 0.22;
      gust += (Math.min(1, Math.abs(slide - before) * 28) - gust) * 0.12;
      if (Math.abs(slide - drawn) > 0.001) {
        drawn = slide;
        box.parentElement?.style.setProperty('--s', slide.toFixed(3));
      }
      for (const k of ['x', 'y', 'z'] as const) now3[k] += (aim[k] - now3[k]) * 0.09;
      paint(now);
      while (trail.length > 70) { const i = trail.shift()!; if (i < cells.length) { cells[i] = pick(i); drawCell(i); } }
      for (let n = 0; n < 5 && cells.length; n++) {
        const i = Math.floor(Math.random() * cells.length);
        cells[i] = pick(i);
        drawCell(i);
      }
    };
    const move = (e: PointerEvent) => {
      if (!visible || still.matches) return;
      const r = box.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > w || y > h) { aim.z = 0; return; }
      aim.x = x / w; aim.y = y / h; aim.z = 1;
      // Characters light up along the pointer's trail, then fade as they change at random.
      for (let n = 0; n < 5; n++) {
        const cx = Math.floor(x / cellW + (Math.random() - 0.5) * 9), cy = Math.floor(y / cellH + (Math.random() - 0.5) * 5);
        const i = cy * cols + cx;
        if (cx < 0 || cx >= cols || !cells.length || i < 0 || i >= cells.length || !inSky(i)) continue;
        cells[i] = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        drawCell(i);
        trail.push(i);
      }
    };
    const leave = () => { aim.z = 0; };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (visible && !still.matches) frame = requestAnimationFrame(loop);
    };
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
    const sized = new ResizeObserver(resize);
    seen.observe(box);
    sized.observe(box);
    addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    still.addEventListener('change', sync);
    document.fonts.ready.then(resize);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      sized.disconnect();
      removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      still.removeEventListener('change', sync);
    };
  }, [from, to]);

  return (
    <div className="dune" aria-hidden="true">
      <canvas ref={glRef} className="dune-gl" />
      {glyphs && <canvas ref={textRef} className="dune-text" />}
    </div>
  );
}
