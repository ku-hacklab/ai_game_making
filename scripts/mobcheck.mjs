import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader',...(process.argv.includes('raw')?['--disable-frame-rate-limit','--disable-gpu-vsync']:[])]})
try{
const p=await b.newPage({viewport:{width:1280,height:720}})
p.on('pageerror',console.error)
p.on('console',m=>console.log(m.type(),m.text().slice(0,140)))
await p.route('**/src/game/TestScene.ts*',async r=>{const res=await r.fetch();await r.fulfill({response:res,body:(await res.text()).replace('const mobs = new MobManager','const mobs = window.mobs = new MobManager')})})
await p.goto('http://127.0.0.1:5178/')
await p.waitForSelector('#hud')
const key=k=>p.keyboard.press(k)
const shot=async (name,full=false)=>p.screenshot({path:name+'.png',clip:full?undefined:{x:620,y:65,width:430,height:480}})
console.log(await p.evaluate(()=>mobs.actors.map(m=>{
 const step=(n)=>{for(let j=0;j<n;j++)m.update(1/120,player)}
 const player=m.home.clone();player.z+=9
 step(1);if(m.state!=='chase')throw Error(m.state)
 let n=0;while(m.state==='chase'&&n++<600)step(1)
 const dist=m.root.position.distanceTo(player)
 const r=m.root.rotation.y
 if(!m.warning.visible||Math.cos(r)<.97)throw Error('orientation')
 let ticks=0;while(m.warning.visible&&ticks<90){step(1);ticks++}
 if(m.state!=='attack'||Math.abs(ticks-54)>1)throw Error('telegraph '+ticks)
 const first=m.attack
 step(18)
 const pose=m.animator.visual.matrix.clone()
 const clock=m.animator.elapsed
 m.freeze(1);step(110)
 if(m.animator.elapsed!==clock||m.animator.mob.surfaces[0].mesh.material.color.getHex()!==0x67caff)throw Error('freeze')
 step(15)
 let k=0;while(m.attack===first&&k++<400)step(1)
 step(65);if(m.state!=='attack')throw Error('second attack '+m.state)
 const second=m.attack
 m.takeHit();step(3);if(m.state!=='hit')throw Error('hit')
 step(44);if(m.state!=='stagger')throw Error('stagger')
 step(160);player.z+=22;step(1);if(m.state!=='return')throw Error('return '+m.state)
 step(620);if(m.root.position.distanceTo(m.home)>.001)throw Error('home')
 player.z+=70;const time=m.animator.elapsed;step(100);if(m.animator.elapsed!==time)throw Error('far')
 player.copy(m.home);m.kill();step(140)
 const opacity=m.animator.mob.surfaces[0].mesh.material.opacity
 step(75);if(m.root.visible||opacity>=1||opacity<=0)throw Error('fade')
 m.respawn()
 return {model:m.model,dist,ticks,first,second,opacity}
})))
await key('F4')
const [actor,motion]=await p.locator('#anim-preview select').all()
if(!process.argv.includes('perf')){
console.log(await p.evaluate(()=>mobs.actors.map(m=>{const v=m.animator.visual.children[1],g=v.children[0].geometry.boundingBox;return [m.model,g.min.y*v.scale.y+v.position.y,(g.max.y-g.min.y)*v.scale.y,m.root.position.toArray()]})))
for(const [i,a] of (await actor.locator('option').allTextContents()).slice(3).entries()){
await actor.selectOption(a)
for(const name of (await motion.locator('option').allTextContents()).slice(1)){
await motion.selectOption(name)
await p.waitForTimeout(270)
if(['walk','dive','guard','combo','frozen','fireBreath','charge','bite'].includes(name))await shot(i+name)
console.log(a,name,await p.evaluate(i=>mobs.actors[i].animator.state,i))
}
await p.getByText('Respawn',{exact:true}).click()
}
}
await p.locator('#anim-preview input').check()
await key('F3')
await p.waitForTimeout(3200)
await shot('crowd',true)
assert(await p.evaluate(()=>mobs.crowd.length===12&&mobs.crowd.every((m,i)=>{
const a=m.animator.mob.surfaces[0].mesh,b=mobs.crowd[(i+4)%12].animator.mob.surfaces[0].mesh
return a.geometry===b.geometry&&a.material===b.material&&a.skeleton!==b.skeleton
})))
for(let j=0;j<5;j++){await p.waitForTimeout(600);console.log((await p.locator('#fps').textContent()).split('position')[0])}
await key('F4')
console.log(await p.evaluate(()=>mobs.crowd.length))
}finally{await b.close()}
