import { useId } from 'react'
import type { Mode } from './api'

function Cube({ x, y, scale, colors }: { x: number; y: number; scale: number; colors: string[] }) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`} strokeLinejoin="round" strokeWidth="2">
    <path d="M0 0 52 29 0 58 -52 29Z" fill={colors[0]} stroke={colors[0]} />
    <path d="M-52 29 0 58 V116 L-52 87Z" fill={colors[1]} stroke={colors[1]} />
    <path d="M52 29 0 58 V116 L52 87Z" fill={colors[2]} stroke={colors[2]} />
  </g>
}

function Blocks({ id }: { id: string }) {
  return <>
    <defs>
      <linearGradient id={id + 'top'} x2="1" y2=".45">
        <stop stopColor="#c2f8d0" /><stop offset="1" stopColor="#54d6ad" />
      </linearGradient>
      <linearGradient id={id + 'left'} x2=".4" y2="1">
        <stop stopColor="#4ed5ab" /><stop offset="1" stopColor="#168979" />
      </linearGradient>
      <linearGradient id={id + 'right'} x2=".1" y2="1">
        <stop stopColor="#13927e" /><stop offset="1" stopColor="#07524f" />
      </linearGradient>
    </defs>
    <g stroke="#24806d" strokeWidth="1" opacity=".26" fill="none">
      <path d="m14 120 98 54 98-54M14 120l98-54 98 54" strokeDasharray="4 5" />
      <path d="M58 145l98-54M68 91l98 54" />
    </g>
    <path d="m112 102 59 32-59 33-59-33Z" fill="#156857" opacity=".12" />
    <g className="guess-art__object">
      <Cube x={112} y={24} scale={1.08} colors={['top', 'left', 'right'].map(key => `url(#${id}${key})`)} />
      <path d="m57 56 55 31 55-31m-55 31v61" stroke="#ccfff0" strokeWidth="2" fill="none" opacity=".55" />
      <path d="m75 46 56 31v61M92 35l56 31v60m-92-50 56 31 56-31M56 97l56 31 56-31" fill="none" stroke="#e7fff8" opacity=".18" />
      <g transform="translate(112 87) skewY(-29)" fill="#eafff6">
        <path d="M13 21c0-16 29-17 29-1 0 10-11 10-11 17h-8c0-11 10-11 10-17 0-6-11-5-11 1Z" />
        <circle cx="27" cy="47" r="4.5" />
      </g>
    </g>
    <Cube x={49} y={105} scale={.31} colors={['#fce4a6', '#ffc064', '#d57e36']} />
    <Cube x={181} y={28} scale={.22} colors={['#adf1d8', '#69d9bc', '#21a889']} />
    <Cube x={178} y={121} scale={.15} colors={['#a8decf', '#70c8b5', '#3ca690']} />
    <path d="M37 56h15m-7.5-7.5v15M187 88h10m-5-5v10" stroke="#55af94" strokeWidth="2.2" strokeLinecap="round" />
  </>
}

function Flask({ id }: { id: string }) {
  return <>
    <defs>
      <linearGradient id={id + 'glass'} x2="1" y2=".1">
        <stop stopColor="#99b8e6" /><stop offset=".17" stopColor="#f5fbff" /><stop offset=".56" stopColor="#dbefff" /><stop offset="1" stopColor="#90b0e6" />
      </linearGradient>
      <linearGradient id={id + 'fluid'} x2=".35" y2="1">
        <stop stopColor="#639df9" /><stop offset="1" stopColor="#244fa8" />
      </linearGradient>
    </defs>
    <ellipse cx="112" cy="161" rx="64" ry="9" fill="#3155a9" opacity=".12" />
    <ellipse cx="111" cy="96" rx="101" ry="33" transform="rotate(-23 111 96)" stroke="#588cdc" opacity=".45" strokeDasharray="4 5" fill="none" />
    <g className="guess-art__object">
      <path d="M94 40h36v36l37 56q12 19-11 22a257 257 0 0 1-88 0q-22-3-11-22l37-56Z" fill={`url(#${id}glass)`} stroke="#84a7dd" strokeWidth="2" />
      <path d="M85 103q17-14 54-1l22 34q6 11-8 12a242 242 0 0 1-82 0q-14-1-8-12Z" fill={`url(#${id}fluid)`} />
      <path d="M85 103q16-13 54-1-24 13-54 1" fill="#84cffa" />
      <path d="M102 51v28l-26 41" stroke="white" strokeWidth="5" fill="none" strokeLinecap="round" opacity=".7" />
      <path d="M122 56h8m-6 9h6m-8 9h8m-8 9h11M121 92h18" stroke="#628ac4" strokeWidth="2" />
      <ellipse cx="112" cy="41" rx="23" ry="7" fill="#91acdf" />
      <ellipse cx="112" cy="38" rx="23" ry="7" fill="#f4fbff" stroke="#84a7dd" strokeWidth="1.5" />
      <ellipse cx="112" cy="38" rx="16" ry="3.5" fill="#7da4dc" />
      <g fill="#d4efff">
        <circle cx="89" cy="134" r="4" /><circle cx="131" cy="121" r="5" /><circle cx="141" cy="137" r="2" />
      </g>
      <path d="M102 119c0-11 19-11 19-1 0 8-8 6-8 12" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="5" />
      <circle cx="113" cy="139" r="3" fill="white" />
    </g>
    <g stroke="#608bd0" strokeWidth="3" fill="none"><path d="m33 87 22-19 16 12m93-30 23 14-1 26" /></g>
    <g fill="#588cdf"><circle cx="33" cy="87" r="6" /><circle cx="70" cy="80" r="5" /><circle cx="187" cy="64" r="8" /></g>
    <g fill="#52c6af"><circle cx="54" cy="68" r="9" /><circle cx="164" cy="50" r="6" /><circle cx="186" cy="90" r="5" /></g>
    <g fill="#83b0ef"><circle cx="114" cy="21" r="5" /><circle cx="101" cy="11" r="3" /></g>
    <path d="M70 27h12m-6-6v12m104 84h14m-7-7v14" stroke="#719ae1" strokeWidth="2" strokeLinecap="round" />
  </>
}

export function GuessArt({ mode }: { mode: Mode }) {
  const id = useId()
  return <svg className="guess-art" aria-hidden="true" viewBox="0 0 224 184">
    {mode === 'block' ? <Blocks id={id} /> : <Flask id={id} />}
  </svg>
}
