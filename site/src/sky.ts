// The dotted ground of the whole page: one shader, one fragment per dot.
const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`
const FRAG = `precision highp float;
uniform vec2 uRes,uOrg,uCell,uV,uMouse,uRip;uniform float uStep,uT,uNight,uOn,uAge,uRise,uSmall;uniform sampler2D uMoon;
float bayer(vec2 c){float v=0.;float m=1.;vec2 q=mod(c,8.);for(int i=0;i<3;i++){vec2 b=mod(floor(q/exp2(float(2-i))),2.);v+=(b.x*2.+b.y*3.-4.*b.x*b.y)*exp2(float(2*i));}return (v+.5)/64.;}
float rnd(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
 vec2 f=vec2(gl_FragCoord.x-.5,uRes.y-gl_FragCoord.y-.5);
 vec2 id=f+uCell;                       // this dot's place on the canvas, so dots travel with the camera
 vec2 w=uOrg+(f+.5)*uStep;              // where that is in the world
 float th=bayer(id);
 // Night comes in from the lower left.
 float k=clamp(uNight*2.2-(f.x/uRes.x+1.-f.y/uRes.y)*.6,0.,1.);
 float night=step(th,k*1.02-.01);
 vec3 bg=mix(vec3(.969,.973,.973),vec3(.071,.075,.078),night),ink=mix(vec3(.098,.110,.118),vec3(.933,.941,.945),night),hot=mix(vec3(.949,.255,.106),vec3(1.,.416,.278),night);
 float v=0.;vec3 c=ink;
 // Day: a sun over dunes, along the top row of the canvas.
 float day=1.-smoothstep(.45,1.,uNight);
 vec2 h=w/uV;
 if(day>0.&&h.y>-1.5&&h.y<1.6){
  float s=4.,x=w.x/s,y=w.y/s,H=uV.y/s,W=uV.x/s,t=uT;
  float a=sin(x*.021+t*.22)*.5+sin(x*.047-t*.31)*.28+.5,b=sin(x*.014-t*.17+2.)*.6+sin(x*.061+t*.2)*.16+.5;
  float rise=mix(.35+.95*pow(clamp(x/W/.75,0.,1.),1.6),.42,uSmall);
  float top=H*(.99-a*.24*rise),back=H*(.96-.12*rise-b*.24*rise);
  vec2 sun=vec2(W*mix(.79,.66,uSmall),H*mix(.40,.69,uSmall)+(1.-uRise)*H*.7+sin(t*.12)*2.);float r=min(H*.33,W*mix(.19,.34,uSmall)),d=distance(vec2(x,y),sun);
  if(y<min(top,back)){float q=d<r?.98-.74*(y-sun.y+r)/(2.*r):d<r*2.1?.17*(1.-(d-r)/(r*1.1)):0.;if(q>0.){v=q*day;c=hot;}}
  else{v=(y>top?.64-(y-top)/(H*.42):.3-(y-back)/(H*.8))*day*(1.-smoothstep(.97,1.05,h.y));}
 }
 // Night: stars, and the Moon in the middle of everything.
 if(night>.5){
  float st=rnd(floor(id));if(st>.9993&&v<=0.)v=.5+.6*sin(uT*1.5+st*9e4);
  vec2 m=(w-vec2(1.65,2.72)*uV)/(min(uV.y*1.02,uV.x*1.25));float r=length(m);
  if(r<1.){float z=sqrt(1.-r*r),A=uT*.1-.9,l=max(0.,m.x*cos(A)+z*(sin(A)*.5+.62)+.1),q=texture2D(uMoon,m*.465+.5).r;v=pow(q,1.7)*1.6*min(1.1,l*1.2);c=l<.4?hot:ink;}
  else if(r<1.02)v=0.;
 }
 // The pointer warms the dots near it. A click sends a ring out.
 float pd=distance(f,uMouse);if(uOn>.01&&pd<17.){v+=(1.-pd/17.)*.62*uOn;c=hot;}
 float ring=abs(distance(f,uRip)-uAge*95.);if(uAge<1.4&&ring<9.){v+=(1.-ring/9.)*.8*(1.-uAge/1.4);c=hot;}
 float on=step(th,v);
 vec3 o=mix(bg,c,on);
 if(on<.5&&mod(id.x,7.)<.5&&mod(id.y,7.)<.5)o=mix(vec3(.835,.851,.859),vec3(.169,.180,.188),night);
 gl_FragColor=vec4(o,1.);
}`

export type View = { x: number; y: number; s: number }
export function sky(el: HTMLCanvasElement) {
  const CELL = 4
  const gl = el.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
  if (!gl) return null
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT))
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(prog)
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(prog, 0, 'p')
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0)
  const u = (n: string) => gl.getUniformLocation(prog, n)
  const U = Object.fromEntries(['uRes', 'uOrg', 'uCell', 'uV', 'uMouse', 'uRip', 'uStep', 'uT', 'uNight', 'uOn', 'uAge', 'uRise', 'uSmall'].map((n) => [n, u(n)]))
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array([0]))
  const img = new Image()
  img.onload = () => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, img)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  }
  img.src = 'moon.png'
  let [vw, vh] = [0, 0]
  const mouse = { x: -999, y: -999, on: 0 }
  const rip = { x: 0, y: 0, t: -9 }
  addEventListener('pointermove', (e) => e.pointerType === 'mouse' && Object.assign(mouse, { x: e.clientX, y: e.clientY, on: 1 }), { passive: true })
  addEventListener('pointerdown', (e) => (e.target as HTMLElement).closest('a,button,input,textarea,pre,video') || Object.assign(rip, { x: e.clientX, y: e.clientY, t: performance.now() / 1000 }), { passive: true })
  return {
    size(w: number, h: number) {
      ;[vw, vh] = [w, h]
      el.width = Math.ceil(w / CELL) + 1
      el.height = Math.ceil(h / CELL) + 1
      el.style.width = `${el.width * CELL}px`
      el.style.height = `${el.height * CELL}px`
      gl.viewport(0, 0, el.width, el.height)
    },
    /** cam is the world point at the middle of the window, s its scale. */
    draw(cam: View, night: number, sec: number, rise: number) {
      const [px, py] = [cam.x * cam.s - vw / 2, cam.y * cam.s - vh / 2]
      const [cx, cy] = [Math.floor(px / CELL), Math.floor(py / CELL)]
      const [ox, oy] = [cx * CELL - px, cy * CELL - py]
      el.style.transform = `translate(${ox}px,${oy}px)`
      gl.uniform2f(U.uRes, el.width, el.height)
      gl.uniform2f(U.uOrg, (cx * CELL) / cam.s, (cy * CELL) / cam.s)
      gl.uniform2f(U.uCell, ((cx % 56) + 56) % 56, ((cy % 56) + 56) % 56)
      gl.uniform2f(U.uV, vw, vh)
      gl.uniform2f(U.uMouse, (mouse.x - ox) / CELL, (mouse.y - oy) / CELL)
      gl.uniform2f(U.uRip, (rip.x - ox) / CELL, (rip.y - oy) / CELL)
      gl.uniform1f(U.uStep, CELL / cam.s)
      gl.uniform1f(U.uT, sec)
      gl.uniform1f(U.uNight, night)
      gl.uniform1f(U.uOn, (mouse.on *= 0.965))
      gl.uniform1f(U.uAge, Math.min(9, performance.now() / 1000 - rip.t))
      gl.uniform1f(U.uRise, rise)
      gl.uniform1f(U.uSmall, vw < 760 ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}
