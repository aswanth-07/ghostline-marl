// A second opinion on a building, on its own fine grid (4 units) and with the player's real size.
const segD=(ax,ay,bx,by,x,y)=>{const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,t=l?Math.min(1,Math.max(0,((x-ax)*dx+(y-ay)*dy)/l)):0;return Math.hypot(x-ax-dx*t,y-ay-dy*t);};
export function ground(L,{cell=4,R=9,shut=null}={}){
  const w=Math.ceil(L.width/cell),h=Math.ceil(L.height/cell),open=new Uint8Array(w*h);
  for(let v=0;v<h;v++){const y=(v+.5)*cell,xs=[];for(const l of L.floor)for(let i=0,j=l.length-1;i<l.length;j=i++){const a=l[j],b=l[i];if((a[1]>y)!==(b[1]>y))xs.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));}xs.sort((a,b)=>a-b);for(let i=0;i+1<xs.length;i+=2)for(let u=Math.max(0,Math.ceil(xs[i]/cell-.5));u<w&&(u+.5)*cell<xs[i+1];u++)open[v*w+u]=1;}
  const near=(a,b)=>{const x0=Math.max(0,Math.floor((Math.min(a[0],b[0])-R)/cell)),x1=Math.min(w-1,Math.floor((Math.max(a[0],b[0])+R)/cell)),y0=Math.max(0,Math.floor((Math.min(a[1],b[1])-R)/cell)),y1=Math.min(h-1,Math.floor((Math.max(a[1],b[1])+R)/cell));for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(open[y*w+x]&&segD(a[0],a[1],b[0],b[1],(x+.5)*cell,(y+.5)*cell)<R)open[y*w+x]=0;};
  for(const l of L.floor)for(let i=0;i<l.length;i++)near(l[i],l[(i+1)%l.length]);
  for(const g of L.glass)near(g.a,g.b); for(const d of L.doors)if(shut&&shut(d))near(d.a,d.b);
  for(const p of L.props)if(p.solid){const c=Math.cos(p.angle),s=Math.sin(p.angle),r=Math.hypot(p.w,p.h)/2+R;for(let y=Math.max(0,Math.floor((p.y-r)/cell));y<=Math.min(h-1,Math.floor((p.y+r)/cell));y++)for(let x=Math.max(0,Math.floor((p.x-r)/cell));x<=Math.min(w-1,Math.floor((p.x+r)/cell));x++){const dx=(x+.5)*cell-p.x,dy=(y+.5)*cell-p.y,u=Math.max(0,Math.abs(dx*c+dy*s)-p.w/2),v=Math.max(0,Math.abs(dy*c-dx*s)-p.h/2);if(u*u+v*v<R*R)open[y*w+x]=0;}}
  return {w,h,cell,open};
}
export function reachable(g,x,y){const {w,h,cell,open}=g,far=new Int32Array(w*h).fill(-1);let s=-1,bd=1e9;for(let v=Math.max(0,Math.floor(y/cell)-4);v<=Math.min(h-1,Math.floor(y/cell)+4);v++)for(let u=Math.max(0,Math.floor(x/cell)-4);u<=Math.min(w-1,Math.floor(x/cell)+4);u++){const d=Math.hypot((u+.5)*cell-x,(v+.5)*cell-y);if(open[v*w+u]&&d<bd){bd=d;s=v*w+u;}}
  if(s<0)return far;const q=[s];far[s]=0;for(let k=0;k<q.length;k++){const i=q[k];for(const n of [i+1,i-1,i+w,i-w])if(open[n]&&far[n]<0){far[n]=far[i]+1;q.push(n);}}return far;}
const cuts=(L,x0,y0,x1,y1)=>{const hit=(a,b)=>{const d=(x1-x0)*(b[1]-a[1])-(y1-y0)*(b[0]-a[0]);if(!d)return false;const t=((a[0]-x0)*(b[1]-a[1])-(a[1]-y0)*(b[0]-a[0]))/d,u=((a[0]-x0)*(y1-y0)-(a[1]-y0)*(x1-x0))/d;return t>0&&t<1&&u>=0&&u<=1;};for(const l of L.floor)for(let i=0;i<l.length;i++)if(hit(l[i],l[(i+1)%l.length]))return true;for(const g of L.glass)if(hit(g.a,g.b))return true;for(const d of L.doors)if(hit(d.a,d.b))return true;
  for(const p of L.props)if(p.tall&&Math.abs(p.x-x1)<160&&Math.abs(p.y-y1)<160){const c=Math.cos(p.angle),s=Math.sin(p.angle),w=p.w/2-1,h=p.h/2-1,k=[[-w,-h],[w,-h],[w,h],[-w,h]].map(([u,v])=>[p.x+u*c-v*s,p.y+u*s+v*c]);for(let i=0;i<4;i++)if(hit(k[i],k[(i+1)%4]))return true;}return false;};
// How much floor (in square units) somebody could stand on to take a thing, within an arm's reach and in sight of it.
export function standing(L,g,far,o,reach){const {w,h,cell}=g;let n=0;for(let v=Math.max(0,Math.floor((o.y-reach)/cell));v<=Math.min(h-1,Math.floor((o.y+reach)/cell));v++)for(let u=Math.max(0,Math.floor((o.x-reach)/cell));u<=Math.min(w-1,Math.floor((o.x+reach)/cell));u++){const x=(u+.5)*cell,y=(v+.5)*cell;if(far[v*w+u]>=0&&Math.hypot(x-o.x,y-o.y)<=reach&&!cuts(L,x,y,o.x,o.y))n++;}return n*cell*cell;}
export function strict(L,least=250){const bad=[],g=ground(L),far=reachable(g,L.spawn.x,L.spawn.y);
  for(const o of L.objectives){const a=standing(L,g,far,o,o.kind==='vault'?34:26);if(a<least)bad.push(`${o.kind} ${o.id} has ${a} to stand on in ${L.rooms[o.room].name}`);}
  for(const o of L.exits){const a=standing(L,g,far,o,o.radius);if(a<150)bad.push(`exit ${o.id} (${o.kind}) has ${a}`);}
  for(const o of L.spots){const a=standing(L,g,far,o,18);if(!a)bad.push(`spot ${o.id} ${o.kind} in ${L.rooms[o.room].name}`);}
  return bad;}
