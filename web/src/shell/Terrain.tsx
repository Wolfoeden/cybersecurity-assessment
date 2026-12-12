'use client'

import React, { useEffect, useRef } from 'react'

export function Terrain({ theme }: { theme:string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current!
    const paint=()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight, c=canvas.getContext('2d')
      if (!w || !h || !c) return
      const scale=Math.min(2,window.devicePixelRatio || 1)
      canvas.width=w*scale; canvas.height=h*scale
      c.scale(scale,scale)
      const css=getComputedStyle(canvas)
      c.strokeStyle=css.getPropertyValue('--xp-art').trim()
      c.fillStyle=css.getPropertyValue('--xp-action').trim()
      const hill=(x:number,center:number,width:number)=>Math.exp(-((x-center)**2)/width)
      const curve=(x:number,v:number)=>h*(.51+.53*v+.15*Math.sin(7*x+1.6*v)+.14*hill(x,.42,.028)-.22*hill(x,.71+.07*v,.012)-.23*hill(x,1.02,.022)+.06*Math.sin(11*x+1.7*v))
      const point=(x:number,y:number,r:number)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
      c.lineWidth=.85
      for(let r=-24;r<=25;r++){
        const v=r/15
        c.globalAlpha=.24*Math.max(.04,1-Math.pow(Math.abs(v)/1.8,1.1))
        c.beginPath()
        for(let x=0;x<=w+3;x+=2)c.lineTo(x,curve(x/w,v))
        c.stroke()
      }
      c.globalAlpha=.17
      for(let x=14;x<w;x+=23)for(let y=18;y<h*.88;y+=23)point(x,y,.9)
      const sx=.695*w,sy=curve(.695,0)
      canvas.parentElement?.style.setProperty('--xp-dot-y', (sy/h*100)+'%')
      c.globalAlpha=.45;c.setLineDash([3,5]);c.lineWidth=1.2;c.beginPath();c.moveTo(.19*w,h*.65)
      c.bezierCurveTo(.36*w,h*.37,.56*w,h*.86,sx,sy);c.quadraticCurveTo(.79*w,h*.1,w,h*.36);c.stroke()
      c.setLineDash([]);c.globalAlpha=.11;point(sx,sy,14);c.globalAlpha=.32;c.beginPath()
      c.arc(sx,sy,11,0,Math.PI*2);c.stroke();c.globalAlpha=.98;point(sx,sy,5)
    }
    const observer=new ResizeObserver(paint)
    observer.observe(canvas)
    paint()
    return ()=>observer.disconnect()
  },[theme])
  return <div aria-hidden className="xp-map"><div className="xp-map-motion">
    <canvas ref={ref}/><span className="xp-beacon"/>
  </div></div>
}
