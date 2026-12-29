import {Vector3} from 'three'
import type {OpticalStudy} from './optical-study'

// Each row points at a sleeve on the fitted rail. Gaps leave the loop clear.
const sections=[
  [0,66,'BUSINESS SECTION','Public affairs & outreach'],
  [1.25,15,'ENGINEERING SECTION','Mechanical design & R&D'],
  [12,33,'DEFENSE SECTION','Security operations'],
  [23,135,'HUMAN RESOURCES','Personnel management'],
] as const
const progress=(x:number)=>Math.max(0,Math.min(1,x))
const svgNS='http://www.w3.org/2000/svg'

function makeLabel(){
  const group=document.createElementNS(svgNS,'g')
  group.innerHTML=`
    <circle fill="currentColor" r="3.4"/>
    <path fill="none" stroke="currentColor" stroke-width=".95" vector-effect="non-scaling-stroke" opacity=".76" pathLength="1" stroke-dasharray="1"/>
    <g>
      <path class="section-corner" d="M-13 -34v-21h21v4h-17v17z"/>
      <rect y="-48" width="123" height="15" fill="currentColor"/>
      <text class="section-code" x="5" y="-37" font-size="11">SERVICES SECT.</text>
      <text y="-6" font-size="22"></text>
      <text class="section-description" y="20"></text>
    </g>`
  const [dot,line,block]=group.children
  const [corner,tab,code,title,detail]=block.children
  group.style.display='none'
  return {group,dot,line,block,corner,tab,code,title,detail}
}
function write(node:Element,value:string){
  if(node.textContent!==value)node.textContent=value
}

export class LoopLabels {
  private layer=document.createElementNS(svgNS,'svg')
  private labels=sections.map(makeLabel)
  private point=new Vector3()
  private elapsed=0
  constructor(private root:HTMLElement){
    this.layer.classList.add('loop-labels')
    this.layer.setAttribute('aria-hidden','true')
    this.layer.append(...this.labels.map(l=>l.group))
    root.append(this.layer)
  }
  reset(){
    this.elapsed=0
    this.layer.style.display='none'
  }
  update(study:OpticalStudy,dt:number,reduced:boolean,leftMargin:number,rightMargin:number,opacity=1){
    this.elapsed=reduced?3:(this.elapsed+dt)%35
    const innerWidth=this.root.clientWidth,innerHeight=this.root.clientHeight
    if(!innerHeight)return
    const scale=Math.min(innerWidth/840,Math.max(.56,Math.min(innerWidth/1920,innerHeight/1080)))
    if(!scale)return
    const w=innerWidth/scale,h=innerHeight/scale
    this.layer.style.display=''
    this.layer.style.opacity=opacity<1 ? String(opacity) : ''
    const box='0 0 '+w+' '+h
    if(this.layer.getAttribute('viewBox')!==box)this.layer.setAttribute('viewBox',box)
    for(let i=0;i<sections.length;i++){
      const [start,index,name,info]=sections[i]
      const t=this.elapsed-start
      const l=this.labels[i]
      if(t<0||t>=6.6||!study.projectLeaf(index,this.point)){
        l.group.style.display='none'
        continue
      }
      l.group.style.display=''
      const x=(1+this.point.x)*w/2,y=(1-this.point.y)*h/2
      const left=i%2===0
      const width=262
      const minX=leftMargin*w/100+34,maxX=w*(1-rightMargin/100)-width-22
      const tx=Math.min(w-width-20,Math.max(31,minX,Math.min(maxX,left?x-width-142:x+142)))
      const crowded=w<1530 || (left?tx+width>x-45:tx<x+45)
      // Leave the lower arcs clear as the view tilts toward the pointer.
      const ty=h*(crowded?(left ? .83 : .35):[.49,.28,.83,.83][i])
      const elbow=left?tx+width:tx
      const end=left?tx:tx+width
      l.dot.setAttribute('transform',`translate(${x} ${y}) scale(${Math.min(progress(t*9),progress((6.6-t)*9))})`)
      l.line.setAttribute('d',`M${x} ${y}L${elbow} ${ty}H${end}`)
      l.line.setAttribute('stroke-dashoffset',String(1-Math.min(progress(t/.56),progress((6.5-t)/.55))))
      l.block.setAttribute('transform',`translate(${tx} ${ty})`)
      l.block.setAttribute('opacity',String(progress((6.12-t)*5)))
      const tab=progress((t-.46)/.35)
      l.tab.setAttribute('width',String(123*tab))
      l.corner.setAttribute('opacity',String(progress((t-.33)*8)))
      write(l.code,'SERVICES SECT.'.slice(0,Math.floor(tab*14)))
      write(l.title,name.slice(0,Math.floor(progress((t-.8)/.84)*name.length)))
      write(l.detail,info.slice(0,Math.floor(progress((t-1.35)/.8)*info.length)))
    }
  }
}
